require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const win32Platform = require('../core/platform/win32.cjs')
const {
  PtyProcessManager,
  AGENT_SESSION_DISCOVERY_MAX_REARMS,
  AGENT_SESSION_DISCOVERY_WINDOW_MS,
  MAX_REPLAY_BUFFER_CHARS,
  PTY_SESSION_ACCOUNT_MISMATCH,
  isClaudeCommandName,
  DEFAULT_COLS,
  DEFAULT_ROWS,
  WIN32_MAX_PATH,
  createPtyLaunchSpec,
  isWindowsLongPathFailure,
  resolveWorkingDirectory,
  resolveWindowsCodexPath,
  codexNoDaemonArgs,
  openCodeArgs,
} = require('./pty-process-manager.cjs')
const { GOOGLE_SEM_CONFIRMACAO } = require('./claude-google-connectors.cjs')
const { discoverAgentSession } = require('./agent-session-discovery.cjs')
const { createCliAccountStore } = require('./cli-account-store.cjs')
const { createAccountOutputWatcher } = require('./accounts/account-output-watcher.cjs')
const { OUTPUT_WATCHER_DEBOUNCE_MS } = require('./accounts/account-chain-constants.cjs')

/**
 * Cria um diretório real acima do MAX_PATH clássico. No Windows,
 * `mkdirSync` sem o prefixo de path estendido `\\?\` falha já na criação
 * (medido ao vivo em release-smoke.cjs) — mesma técnica usada lá.
 */
function criarPastaComPathLongo() {
  const segmento = 'pasta-bem-comprida-para-estourar-o-max-path-classico-do-windows'
  let alvo = os.tmpdir()
  while (alvo.length < WIN32_MAX_PATH + 20) {
    alvo = path.join(alvo, segmento)
  }
  const mkdirAlvo = process.platform === 'win32' ? `\\\\?\\${alvo}` : alvo
  fs.mkdirSync(mkdirAlvo, { recursive: true })
  return alvo
}

/**
 * Build a fake PTY plus a factory that records how it was spawned. The fake
 * mirrors the slice of the `node-pty` surface the manager depends on, so tests
 * never load the native binding.
 */
function createFakePty() {
  const calls = []
  const fakePty = {
    pid: 4242,
    written: [],
    resizes: [],
    kills: [],
    dataListeners: [],
    exitListeners: [],
    write(data) {
      this.written.push(data)
    },
    resize(cols, rows) {
      this.resizes.push({ cols, rows })
    },
    kill(signal) {
      this.kills.push(signal)
    },
    onData(listener) {
      this.dataListeners.push(listener)
    },
    onExit(listener) {
      this.exitListeners.push(listener)
    },
    emitData(data) {
      this.dataListeners.forEach((listener) => listener(data))
    },
    emitExit(event) {
      this.exitListeners.forEach((listener) => listener(event))
    },
  }

  const spawnPty = (file, args, options) => {
    calls.push({ file, args, options })
    return fakePty
  }

  return { fakePty, spawnPty, calls }
}

const fakePosixPlatform = {
  name: 'linux',
  getDefaultShell: () => '/bin/bash',
}

test('isWindowsLongPathFailure só reconhece o erro real de path longo no Windows', () => {
  const erro267 = new Error('Cannot create process, error code: 267')
  const cwdLongo = 'C'.repeat(300)
  const cwdCurto = 'C:\\projeto'

  assert.equal(isWindowsLongPathFailure(erro267, cwdLongo, 'win32'), true)
  // Fora do Windows, mesmo erro/cwd não deve disparar — a mensagem é
  // específica do WindowsPtyAgent.
  assert.equal(isWindowsLongPathFailure(erro267, cwdLongo, 'linux'), false)
  // cwd dentro do limite não deve disparar mesmo com a mensagem batendo —
  // evita falso positivo por coincidência de texto.
  assert.equal(isWindowsLongPathFailure(erro267, cwdCurto, 'win32'), false)
  // Outra falha qualquer, mesmo com cwd longo, não deve virar um aviso
  // enganoso de "path longo".
  assert.equal(
    isWindowsLongPathFailure(new Error('node-pty: dlopen failed'), cwdLongo, 'win32'),
    false,
  )
})

test('processo que o Windows não criou (fim sem pid, node-pty 1.2) é falha de abertura, sem shell de emergência', () => {
  const { fakePty, spawnPty } = createFakePty()
  fakePty.pid = 0
  const calls = []
  const received = []
  const exits = []
  const manager = new PtyProcessManager({
    platform: fakeWin32Platform,
    logger: { warn() {} },
    spawnPty: (...args) => {
      calls.push(args)
      return spawnPty(...args)
    },
  })

  manager.spawn('term-nao-abriu', { cwd: require('node:os').homedir(), onData: (data) => received.push(data), onExit: (event) => exits.push(event) })
  fakePty.exitListeners.forEach((listener) => listener({ exitCode: 193 }))

  assert.equal(calls.length, 1)
  assert.match(received.join(''), /Não foi possível criar a sessão do terminal \(erro 193\)\./)
  assert.equal(exits.length, 1)
})

test('spawn avisa especificamente sobre path longo quando o node-pty recusa com o erro 267 no Windows', () => {
  const cwdLongo = criarPastaComPathLongo()
  try {
    const manager = new PtyProcessManager({
      platform: win32Platform,
      spawnPty: () => {
        throw new Error('Cannot create process, error code: 267')
      },
    })
    const avisos = []

    assert.throws(
      () =>
        manager.spawn('term-long-path', {
          cwd: cwdLongo,
          onData: (data) => avisos.push(data),
        }),
      (error) => {
        assert.match(error.message, /excede o limite de caminho do Windows/)
        return true
      },
    )

    assert.ok(
      avisos.some((aviso) => aviso.includes('caminho longo demais')),
      'esperava um aviso explicando o path longo, não um "não foi possível criar a sessão" genérico',
    )
  } finally {
    fs.rmSync(process.platform === 'win32' ? `\\\\?\\${cwdLongo}` : cwdLongo, {
      recursive: true,
      force: true,
    })
  }
})

test('preserva a causa original quando a fábrica nativa da PTY falha', () => {
  const nativeError = new Error('node-pty: dlopen failed for arm64')
  const manager = new PtyProcessManager({
    spawnPty: () => {
      throw nativeError
    },
  })

  assert.throws(
    () => manager.spawn('term-spawn-error', {}),
    (error) => {
      assert.match(error.message, /não foi possível criar a sessão/)
      assert.match(error.message, /dlopen failed for arm64/)
      assert.equal(error.cause, nativeError)
      return true
    },
  )
})

test('spawn launches the shell by default and streams raw output', () => {
  const { fakePty, spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })
  const received = []

  manager.spawn('term-1', { onData: (data) => received.push(data) })

  assert.equal(calls.length, 1)
  assert.equal(typeof calls[0].file, 'string')
  assert.ok(calls[0].file.length > 0)
  assert.equal(calls[0].options.cols, DEFAULT_COLS)
  assert.equal(calls[0].options.rows, DEFAULT_ROWS)
  assert.equal(manager.has('term-1'), true)
  assert.equal(manager.get('term-1'), fakePty)

  fakePty.emitData('hello\r\n')
  assert.deepEqual(received, ['hello\r\n'])
})

test('Windows falls back to cmd.exe when PowerShell is not present', () => {
  // `() => false` descreve a máquina sem PowerShell: sem isso o teste
  // consultava o disco real e passava só onde ele não estivesse instalado —
  // no Linux por acidente, e no Windows nunca.
  assert.equal(win32Platform.getDefaultShell({}, () => false), 'cmd.exe')
})

test('Windows prefers PowerShell 7 when it is installed', () => {
  const pwsh = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'

  assert.equal(
    win32Platform.getDefaultShell({}, (candidate) => candidate === pwsh),
    pwsh,
  )
})

test('default shell resolution uses the environment passed to the PTY', () => {
  const { calls, spawnPty } = createFakePty()
  let shellEnvironment
  const adapter = {
    name: 'win32',
    getDefaultShell: (env) => {
      shellEnvironment = env
      return 'cmd.exe'
    },
  }
  const manager = new PtyProcessManager({ spawnPty, platform: adapter })

  manager.spawn('term-shell-env', {})

  assert.equal(shellEnvironment, calls[0].options.env)
})

test('Windows starts the default PowerShell without the user profile', () => {
  const { calls, spawnPty } = createFakePty()
  const adapter = {
    name: 'win32',
    getDefaultShell: () => 'powershell.exe',
    getShellArgs: () => ['-NoLogo', '-NoProfile'],
  }
  const manager = new PtyProcessManager({ spawnPty, platform: adapter })

  manager.spawn('term-clean-powershell', {})

  assert.deepEqual(calls[0].args, ['-NoLogo', '-NoProfile'])
})

test('Windows starts the default CMD with AutoRun disabled', () => {
  const { calls, spawnPty } = createFakePty()
  const adapter = {
    name: 'win32',
    getDefaultShell: () => 'cmd.exe',
    getShellArgs: () => ['/d'],
  }
  const manager = new PtyProcessManager({ spawnPty, platform: adapter })

  manager.spawn('term-clean-cmd', {})

  assert.deepEqual(calls[0].args, ['/d'])
})

test('spawn honors an explicit command, args and dimensions', () => {
  const { calls, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('term-2', {
    command: 'claude',
    args: ['--print'],
    cols: 120,
    rows: 40,
  })

  // The explicit command is launched through the current platform's spec
  // (direct on Linux, via the shell on macOS/Windows so the CLI resolves).
  const expected = createPtyLaunchSpec('claude', ['--print'], process.env)
  assert.equal(calls[0].file, expected.command)
  assert.deepEqual(calls[0].args, expected.args)
  assert.equal(calls[0].options.cols, 120)
  assert.equal(calls[0].options.rows, 40)
})

test('spawn não repassa pasta liberada que sumiu e avisa no terminal sem o caminho inteiro', () => {
  const { calls, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, logger: { warn() {} } })
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pasta-liberada-'))
  const output = []

  manager.spawn('term-pastas', {
    command: 'claude',
    args: [`--add-dir=${folder}`, `--add-dir=${path.join(folder, 'sumiu')}`],
    onData: (data) => output.push(data),
  })

  const expected = createPtyLaunchSpec('claude', [`--add-dir=${folder}`], process.env)
  assert.deepEqual(calls[0].args, expected.args)
  assert.match(output.join(''), /pasta "sumiu" não foi liberada/)
  assert.ok(!output.join('').includes(folder))
})

test('macOS launches explicit CLIs through the interactive login shell', () => {
  const adapter = {
    name: 'darwin',
    getDefaultShell: () => '/bin/zsh',
    escapeArg: (value) => `'${value.replaceAll("'", "'\\''")}'`,
  }

  const launch = createPtyLaunchSpec(
    'codex',
    ['--model', 'gpt-5.5'],
    { SHELL: '/bin/zsh' },
    adapter,
  )

  assert.deepEqual(launch, {
    command: '/bin/zsh',
    args: ['-l', '-i', '-c', "exec 'codex' '--model' 'gpt-5.5'"],
  })
})

test('Windows launches explicit CLIs through cmd.exe so PATHEXT resolves .cmd shims', () => {
  const adapter = {
    name: 'win32',
    getDefaultShell: () => 'powershell.exe',
    escapeArg: (value) => (/[" &|<>^%]/.test(value) ? `"${value}"` : value),
  }

  const launch = createPtyLaunchSpec(
    'claude',
    ['--model', 'opus'],
    {},
    adapter,
  )

  // Bare `claude` (installed as claude.cmd) must go through the shell, not be
  // handed straight to CreateProcess — otherwise: "Cannot create process".
  // Bare commands stay separate so node-pty can construct its normal Windows
  // command line and CMD can resolve the `.cmd` shim through PATHEXT.
  assert.deepEqual(launch, {
    command: 'cmd.exe',
    args: ['/d', '/s', '/c', 'claude', '--model', 'opus'],
  })
})

test('Windows dispatches an absolute CLI path with spaces through cmd.exe call', () => {
  const adapter = {
    name: 'win32',
    getDefaultShell: () => 'powershell.exe',
    escapeArg: (value) => (/[^A-Za-z0-9_./:-]/.test(value) ? `"${value}"` : value),
  }

  const launch = createPtyLaunchSpec(
    'C:\\Users\\Pessoa Exemplo\\AppData\\Roaming\\npm\\claude.cmd',
    ['--print'],
    {},
    adapter,
  )

  assert.deepEqual(launch, {
    command: 'cmd.exe',
    args: [
      '/d',
      '/s',
      '/c',
      'call',
      'C:\\Users\\Pessoa Exemplo\\AppData\\Roaming\\npm\\claude.cmd',
      '--print',
    ],
  })
})

test('Linux runs explicit CLIs directly (already on PATH)', () => {
  const adapter = { name: 'linux', getDefaultShell: () => '/bin/bash' }

  const launch = createPtyLaunchSpec('gemini', ['--yolo'], {}, adapter)

  assert.deepEqual(launch, { command: 'gemini', args: ['--yolo'] })
})

test('write forwards input to the active session only', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('term-3', {})

  assert.equal(manager.write('term-3', 'ls\n'), true)
  assert.deepEqual(fakePty.written, ['ls\n'])
  assert.equal(manager.write('missing', 'noop'), false)
})

test('resize updates dimensions and skips redundant resizes', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('term-4', { cols: 80, rows: 24 })

  assert.equal(manager.resize('term-4', 100, 30), true)
  assert.deepEqual(fakePty.resizes, [{ cols: 100, rows: 30 }])

  // Same dimensions: no extra resize call reaches the PTY.
  assert.equal(manager.resize('term-4', 100, 30), true)
  assert.equal(fakePty.resizes.length, 1)

  assert.equal(manager.resize('missing', 100, 30), false)
})

test('invalid dimensions fall back to safe defaults', () => {
  const { calls, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('term-5', { cols: 0, rows: -10 })

  assert.equal(calls[0].options.cols, DEFAULT_COLS)
  assert.equal(calls[0].options.rows, DEFAULT_ROWS)
})

test('missing working directory falls back to the user home', () => {
  const { calls, spawnPty } = createFakePty()
  const warnings = []
  const received = []
  const manager = new PtyProcessManager({
    spawnPty,
    logger: { warn: (...args) => warnings.push(args) },
  })
  const home = require('node:os').homedir()

  manager.spawn('term-invalid-cwd', {
    cwd: require('node:path').join(home, 'felixo-path-that-does-not-exist'),
    onData: (data) => received.push(data),
  })

  assert.equal(calls[0].options.cwd, home)
  assert.equal(resolveWorkingDirectory(home), home)
  assert.equal(
    warnings[0][0],
    'PTY: O caminho salvo não está disponível; usando a pasta do usuário.',
  )
  assert.deepEqual(warnings[0][1], { reason: 'invalid-cwd', platform: process.platform })
  assert.deepEqual(received, [
    '\r\n[Felixo] Camada: diretório de trabalho. O caminho salvo não está disponível; usando a pasta do usuário.\r\n',
  ])
})

test('Windows does not restart an explicit CLI when it prints a file-not-found message', () => {
  const { fakePty, spawnPty } = createFakePty()
  const received = []
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })

  manager.spawn('term-cli-file-error', {
    command: 'codex',
    cwd: require('node:os').homedir(),
    onData: (data) => received.push(data),
  })
  fakePty.emitData('File not found: README.md\r\n')

  assert.deepEqual(received, ['File not found: README.md\r\n'])
  assert.equal(fakePty.kills.length, 0)
})

test('só o terminal do Claude no Windows abre com a conpty.dll do node-pty', () => {
  const casos = [
    [win32Platform, 'claude', true],
    [win32Platform, 'C:\\ferramentas\\claude.cmd', true],
    [win32Platform, 'codex', undefined],
    [win32Platform, undefined, undefined],
    [fakePosixPlatform, 'claude', undefined],
  ]

  for (const [adapter, command, esperado] of casos) {
    const { spawnPty, calls } = createFakePty()
    const manager = new PtyProcessManager({ spawnPty, platform: adapter })
    manager.spawn('canvas-dll', { command })
    assert.equal(calls[0].options.useConptyDll, esperado, `${adapter.name}: ${command}`)
    manager.kill('canvas-dll', { force: true })
  }
})

test('conpty.dll que falta ou não carrega: o Claude abre como antes e o diagnóstico registra, sem caminho', () => {
  const { spawnPty, calls } = createFakePty()
  const registrados = []
  const manager = new PtyProcessManager({
    platform: win32Platform,
    logger: { warn: () => {} },
    logDiagnostic: (entry) => registrados.push(entry),
    spawnPty: (file, args, options) => {
      if (options.useConptyDll) {
        throw new Error('Cannot find conpty.dll at C:\\Users\\Pessoa Exemplo\\app\\conpty\\conpty.dll, error code: 2')
      }
      return spawnPty(file, args, options)
    },
  })

  manager.spawn('canvas-sem-dll', { command: 'claude' })

  assert.equal(calls.length, 1)
  assert.equal('useConptyDll' in calls[0].options, false)
  assert.equal(registrados.length, 1)
  assert.equal(registrados[0].details.reason, 'conpty-dll-fallback')
  assert.equal(registrados[0].details.detail, 'Cannot find conpty.dll at conpty.dll, error code: 2')
  manager.kill('canvas-sem-dll', { force: true })
})

test('finds the Codex Windows shim in the npm user directory', () => {
  const env = {
    Path: 'C:\\Windows\\System32',
    APPDATA: 'C:\\Users\\pessoa\\AppData\\Roaming',
  }
  const expected = 'C:\\Users\\pessoa\\AppData\\Roaming\\npm\\codex.cmd'

  assert.equal(
    resolveWindowsCodexPath('codex', env, (candidate) => candidate === expected),
    expected,
  )
  assert.equal(resolveWindowsCodexPath('claude', env, () => true), null)
})

test('Windows resolves the Codex shim before the first PTY attempt', () => {
  const first = createFakePty()
  const spawnCalls = []
  const resolvedPath = 'C:\\Users\\pessoa\\AppData\\Roaming\\npm\\codex.cmd'
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return first.spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakeWin32Platform,
    logger: { warn() {} },
    resolveCodexPath: () => resolvedPath,
  })

  manager.spawn('term-codex-path', {
    command: 'codex',
    args: ['--model', 'gpt-5.6-luna'],
  })

  assert.equal(spawnCalls.length, 1)
  assert.deepEqual(spawnCalls[0].args, [
    '/d',
    '/s',
    '/c',
    resolvedPath,
    '--no-daemon',
    '--model',
    'gpt-5.6-luna',
  ])
})

test('Windows keeps the terminal usable with a clean shell after every Codex fallback fails', () => {
  const first = createFakePty()
  const second = createFakePty()
  const third = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return [first, second, third][spawnCalls.length - 1].spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakeWin32Platform,
    logger: { warn() {} },
    resolveCodexPath: () => 'C:\\Users\\pessoa\\AppData\\Roaming\\npm\\codex.cmd',
  })

  manager.spawn('term-codex-emergency-shell', {
    command: 'codex',
    args: ['--model', 'gpt-5.6-luna'],
  })
  first.fakePty.emitExit({ exitCode: 1 })
  second.fakePty.emitExit({ exitCode: 1 })

  assert.equal(spawnCalls.length, 3)
  assert.equal(spawnCalls[2].file, 'cmd.exe')
  assert.deepEqual(spawnCalls[2].args, ['/d'])
  assert.equal(spawnCalls[2].options.cwd, require('node:os').homedir())
})

test('force kill terminates immediately and drops the session', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })

  manager.spawn('term-6', {})
  assert.equal(manager.kill('term-6', { force: true }), true)

  assert.deepEqual(fakePty.kills, ['SIGKILL'])
  assert.equal(manager.has('term-6'), false)
  assert.equal(manager.kill('missing'), false)
})

test('Windows force kill omits the unsupported signal and drops the session', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakeWin32Platform,
  })

  manager.spawn('term-win-kill', {})
  assert.equal(manager.kill('term-win-kill', { force: true }), true)

  assert.deepEqual(fakePty.kills, [undefined])
  assert.equal(manager.has('term-win-kill'), false)
})

test('graceful kill sends SIGTERM but keeps the session until exit', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })

  manager.spawn('term-7', {})
  assert.equal(manager.kill('term-7'), true)

  assert.deepEqual(fakePty.kills, ['SIGTERM'])
  // Session is dropped only once the PTY actually exits.
  assert.equal(manager.has('term-7'), true)

  fakePty.emitExit({ exitCode: 0 })
  assert.equal(manager.has('term-7'), true)
  manager.kill('term-7', { force: true })
  assert.equal(manager.has('term-7'), false)
})

test('readStatus acompanha a saída e o fim da sessão, para o `canvas esperar`', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, now: () => 42 })

  assert.equal(manager.readStatus('term-estado'), null)
  manager.spawn('term-estado', {})
  assert.deepEqual(manager.readStatus('term-estado'), { lastOutputAt: null, encerrada: false, exitCode: null })
  fakePty.emitData('oi')
  fakePty.emitExit({ exitCode: 0 })
  assert.deepEqual(manager.readStatus('term-estado'), { lastOutputAt: 42, encerrada: true, exitCode: 0 })
})

test('exit retains the replayable session and notifies the caller', () => {
  const { fakePty, spawnPty } = createFakePty()
  // Plataforma fixa em posix: no Windows uma saída imediata com código != 0
  // aciona o retry de fallback da CLI, que reinicia a sessão em vez de
  // reportar a saída — o comportamento certo lá, mas não o que este teste
  // descreve. Sem fixar, o resultado dependia de onde a suíte roda.
  const manager = new PtyProcessManager({
    spawnPty,
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
  })
  const exits = []

  manager.spawn('term-8', { onExit: (event) => exits.push(event) })
  fakePty.emitExit({ exitCode: 137, signal: 9 })

  assert.deepEqual(exits, [{ exitCode: 137, signal: 9 }])
  assert.equal(manager.has('term-8'), true)
  assert.equal(manager.kill('term-8', { force: true }), true)
  assert.equal(manager.has('term-8'), false)
})

test('reuseExisting reattaches without spawning or replaying the initial process', () => {
  const { fakePty, spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })
  const firstOutput = []
  const secondOutput = []

  manager.spawn('canvas:term-reload', {
    command: 'claude',
    onData: (data) => firstOutput.push(data),
  })
  fakePty.emitData('history before HMR\r\n')

  manager.spawn('canvas:term-reload', {
    command: 'claude',
    reuseExisting: true,
    onData: (data) => secondOutput.push(data),
  })

  assert.equal(calls.length, 1)
  assert.deepEqual(firstOutput, ['history before HMR\r\n'])
  assert.deepEqual(secondOutput, ['history before HMR\r\n'])
  assert.deepEqual(fakePty.kills, [])
})

test('terminal do Claude nasce com a status line do app só nele: --settings antes dos argumentos e o ID no ambiente', () => {
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => ({ settingsPath: '/dados/session-settings.json' }),
  })
  // O app aberto dentro de um terminal dele mesmo (ex.: `felixo devtools launch`) herda o ID
  // do terminal de fora: nenhum terminal de dentro pode gravar a status line com esse ID.
  const herdado = process.env.FELIXO_PTY_SESSION_ID
  process.env.FELIXO_PTY_SESSION_ID = 'terminal-de-fora'

  try {
    manager.spawn('canvas-claude', { command: 'claude', args: ['--model', 'opus'] })
    manager.spawn('canvas-com-settings', { command: 'claude', args: ['--settings', '/meu.json'] })
    manager.spawn('canvas-codex', { command: 'codex', args: ['--model', 'x'] })
    manager.spawn('canvas/id-fora-do-padrao', { command: 'claude', args: [] })

    assert.deepEqual(calls[0].args, ['--settings', '/dados/session-settings.json', '--model', 'opus'])
    assert.equal(calls[0].options.env.FELIXO_PTY_SESSION_ID, 'canvas-claude')
    // A retomada e a lista de sessões continuam vendo só o que o renderer pediu.
    assert.deepEqual(manager.listarSessoesVivas().find((s) => s.sessionId === 'canvas-claude').args, ['--model', 'opus'])
    // Quem já passou --settings e ID que não cabe em nome de arquivo ficam sem as regras, então sem o
    // que no Gmail do claude.ai pediria confirmação. Outro provider fica como estava.
    assert.deepEqual(calls[1].args, [GOOGLE_SEM_CONFIRMACAO, '--settings', '/meu.json'])
    assert.equal(calls[1].options.env.FELIXO_PTY_SESSION_ID, undefined)
    assert.deepEqual(calls[2].args, ['--no-daemon', '--model', 'x'])
    assert.equal(calls[2].options.env.FELIXO_PTY_SESSION_ID, undefined)
    assert.deepEqual(calls[3].args, [GOOGLE_SEM_CONFIRMACAO])
  } finally {
    if (herdado === undefined) delete process.env.FELIXO_PTY_SESSION_ID
    else process.env.FELIXO_PTY_SESSION_ID = herdado
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('claude remote-control nasce sem opção antes do verbo: com uma, o Claude recusa subir', () => {
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => ({ settingsPath: '/dados/s.json', args: ['--chrome'] }),
    buildMcpInjection: () => ({ args: ['--mcp-config', '/dados/mcp.json'], env: {}, dispose() {} }),
    mayRunRemoteControl: (pedido) => !pedido.includes('/dados/respondida.json'),
  })
  // O `--settings` depois do verbo já é o do app (phone-sessions-service.cjs), com as mesmas regras.
  const args = ['remote-control', '--spawn', 'same-dir', '--settings', '/dados/server-a.json']
  try {
    manager.spawn('canvas-celular', { command: 'claude', args })
    assert.deepEqual(calls[0].args, args)
    // Quem exige as regras do preset continua não abrindo sem elas.
    assert.throws(() => manager.spawn('canvas-risco', { command: 'claude', args, confirmRisky: true }), /ações de risco/)
    // Bloco gravado no canvas: na abertura seguinte ele poria um servidor no ar por fora da chave.
    assert.throws(() => manager.spawn('canvas-velho', { command: 'claude', args: ['remote-control', '--settings', '/dados/respondida.json'] }), /já foi respondida/)
    assert.equal(calls.length, 1)
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('padrão da aba Config: o app pede a conta do terminal e põe flag e variável da CLI sem passar por cima do que a pessoa pediu', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto)
      return { settingsPath: '/dados/s.json', args: ['--chrome'], env: { CLAUDE_CODE_AUTO_CONNECT_IDE: '0' } }
    },
  })

  try {
    manager.spawn('canvas-a', { command: 'claude', args: ['--model', 'opus'], accountId: ' conta-a ' })
    manager.spawn('canvas-b', { command: 'claude', args: ['--no-chrome'] })

    assert.deepEqual(pedidos, [
      { accountId: 'conta-a', fastModeConfirmed: false, fastModeByAgent: false, confirmRisky: false },
      { accountId: null, fastModeConfirmed: false, fastModeByAgent: false, confirmRisky: false },
    ])
    assert.deepEqual(calls[0].args, ['--settings', '/dados/s.json', '--chrome', '--model', 'opus'])
    assert.equal(calls[0].options.env.CLAUDE_CODE_AUTO_CONNECT_IDE, '0')
    // `--no-chrome` do próprio comando vence o `--chrome` do padrão.
    assert.deepEqual(calls[1].args, ['--settings', '/dados/s.json', '--no-chrome'])
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('terminal sem `node` no PATH: o preparo é avisado e a pasta do Node do app entra no fim do PATH', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const chave = require('../core/platform/index.cjs').getPathEnvKey(process.env)
  const semNode = path.join(os.tmpdir(), 'pasta-sem-node')
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildAccountEnv: (accountId) => (accountId ? { [chave]: semNode } : {}),
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.semNode)
      return { settingsPath: '/dados/s.json', ...(contexto.semNode ? { pathDir: '/app/node-bin' } : {}) }
    },
  })

  try {
    manager.spawn('com-node', { command: 'claude' })
    manager.spawn('sem-node', { command: 'claude', accountId: 'conta-a' })

    assert.deepEqual(pedidos, [undefined, true])
    assert.equal(calls[1].options.env[chave], `${semNode}${path.delimiter}/app/node-bin`)
    assert.ok(!calls[0].options.env[chave].includes('/app/node-bin'))
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('ponte com o VS Code: só com --ide no comando do Claude; sem ele, nada do terminal de fora liga a ponte', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.denyRules)
      return { settingsPath: '/dados/s.json' }
    },
  })
  // O app aberto de um terminal do VS Code, com a conexão automática pedida no ambiente.
  const deFora = { TERM_PROGRAM: 'vscode', CLAUDE_CODE_SSE_PORT: '4242', CLAUDE_CODE_AUTO_CONNECT_IDE: 'true' }
  const antes = Object.fromEntries(Object.keys(deFora).map((nome) => [nome, process.env[nome]]))
  Object.assign(process.env, deFora)

  try {
    manager.spawn('vscode-desligada', { command: 'claude', args: ['--model', 'opus'] })
    manager.spawn('vscode-ligada', { command: 'claude', args: ['--ide'] })
    manager.spawn('vscode-shell', {})

    assert.deepEqual(
      calls.map(({ options }) => [options.env.CLAUDE_CODE_AUTO_CONNECT_IDE, options.env.TERM_PROGRAM, options.env.CLAUDE_CODE_SSE_PORT]),
      [['false', undefined, undefined], ['true', undefined, undefined], ['true', undefined, undefined]],
    )
    assert.deepEqual(pedidos, [undefined, ['Read(**/.env)', 'Read(**/.env.*)']])
    assert.deepEqual(calls[1].args, ['--settings', '/dados/s.json', '--ide'])
  } finally {
    for (const [nome, valor] of Object.entries(antes)) {
      if (valor === undefined) delete process.env[nome]
      else process.env[nome] = valor
    }
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('só pelo app (Ajustes do PC): o Claude não abre sem a trava; as outras CLIs abrem só com a instrução', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.systemRecipesOnly)
      return { settingsPath: '/dados/s.json' }
    },
  })
  const semPreparo = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, claudeSessionLaunch: () => null })
  try {
    manager.spawn('canvas-ajustes', { command: 'claude', args: [], systemRecipesOnly: true })
    assert.deepEqual(pedidos, [true])
    assert.deepEqual(calls[0].args, ['--settings', '/dados/s.json'])

    assert.throws(() => semPreparo.spawn('canvas-sem-trava', { command: 'claude', args: [], systemRecipesOnly: true }), /só pode mexer no computador pelo app.*não foi aberto/)
    manager.spawn('canvas-gemini', { command: 'gemini', args: [], systemRecipesOnly: true })
    assert.equal(calls.length, 2)
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('parar nas ações de risco: pede as regras ao preparo e, sem poder ligá-las, não abre o agente', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.confirmRisky)
      return { settingsPath: '/dados/s.json' }
    },
  })
  const semPreparo = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, claudeSessionLaunch: () => null })
  const recusa = /para nas ações de risco.*não foi aberto/
  try {
    manager.spawn('canvas-protegido', { command: 'claude', args: [], confirmRisky: true })
    assert.deepEqual(pedidos, [true])
    assert.deepEqual(calls[0].args, ['--settings', '/dados/s.json'])

    assert.throws(() => manager.spawn('canvas-codex', { command: 'codex', args: [], confirmRisky: true }), recusa)
    assert.throws(() => manager.spawn('canvas-meu', { command: 'claude', args: ['--settings', '/meu.json'], confirmRisky: true }), recusa)
    assert.throws(() => semPreparo.spawn('canvas-sem-arquivo', { command: 'claude', args: [], confirmRisky: true }), recusa)
    assert.equal(calls.length, 1)
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('MCP que sempre confirma leva as regras ao preparo do Claude; sem o arquivo, sai do alcance do agente', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const buildMcpInjection = () => ({ args: ['--mcp-config', '/m.json'], env: {}, perguntar: ['mcp__zapier__*'], dispose: () => {} })
  const comPreparo = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildMcpInjection,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.perguntar)
      return { settingsPath: '/dados/s.json' }
    },
  })
  const semPreparo = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, buildMcpInjection, claudeSessionLaunch: () => null })
  try {
    comPreparo.spawn('canvas-zapier', { command: 'claude', args: [] })
    semPreparo.spawn('canvas-sem-arquivo', { command: 'claude', args: [] })
    assert.deepEqual(pedidos, [['mcp__zapier__*']])
    assert.deepEqual(calls[0].args, ['--mcp-config', '/m.json', '--settings', '/dados/s.json'])
    // Sem o arquivo, saem também as regras do Google, que iriam nele (#239, #240).
    // As duas listas chegam numa opção só: a do MCP e a do Google.
    assert.deepEqual(calls[1].args, ['--mcp-config', '/m.json', `--disallowedTools=mcp__zapier__*,${GOOGLE_SEM_CONFIRMACAO.split('=')[1]}`])
  } finally {
    for (const manager of [comPreparo, semPreparo]) {
      for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
    }
  }
})

test('só a confirmação do main chega ao preparo do Claude como fastModeConfirmed', () => {
  const { spawnPty } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: (contexto) => {
      pedidos.push(contexto.fastModeConfirmed)
      return { settingsPath: '/dados/s.json' }
    },
  })
  try {
    manager.spawn('canvas-a', { command: 'claude', args: [], fastModeConfirmed: true })
    manager.spawn('canvas-b', { command: 'claude', args: [], fastModeConfirmed: 'sim' })
    manager.spawn('canvas-c', { command: 'claude', args: [] })
    assert.deepEqual(pedidos, [true, false, false])
  } finally {
    for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
  }
})

test('sem preparo da status line (arquivo não gravou), o Claude abre sem o Gmail que pediria confirmação', () => {
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, claudeSessionLaunch: () => null })

  try {
    manager.spawn('canvas-claude', { command: 'claude', args: ['--model', 'opus'] })
    assert.deepEqual(calls[0].args, [GOOGLE_SEM_CONFIRMACAO, '--model', 'opus'])
    assert.equal(calls[0].options.env.FELIXO_PTY_SESSION_ID, undefined)
  } finally {
    manager.kill('canvas-claude', { force: true })
  }
})

test('a sessão guarda conta, provedor e modo, e a lista de sessões vivas os expõe', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })

  try {
    manager.spawn('canvas:cadeia', { command: 'codex', accountId: ' conta-trabalho ', providerId: 'codex', accountMode: 'chain' })
    manager.spawn('canvas:fixa', { command: 'claude', accountId: 'conta-max' })
    manager.spawn('canvas:sistema', { command: 'codex', accountMode: 'chain' })
    manager.spawn('canvas:modo-estranho', { command: 'codex', accountId: 'conta-x', accountMode: 'automatica' })
    manager.spawn('canvas:shell', {})

    const porId = new Map(manager.listarSessoesVivas().map((sessao) => [sessao.sessionId, sessao]))
    const conta = (id) => {
      const { accountId, providerId, accountMode } = porId.get(id)
      return { accountId, providerId, accountMode }
    }
    assert.deepEqual(conta('canvas:cadeia'), { accountId: 'conta-trabalho', providerId: 'codex', accountMode: 'chain' })
    // Bloco antigo, sem o campo novo: nasce fixo na conta escolhida.
    assert.deepEqual(conta('canvas:fixa'), { accountId: 'conta-max', providerId: 'claude', accountMode: 'pinned' })
    // Login do sistema não é membro da cadeia, mesmo que peçam.
    assert.deepEqual(conta('canvas:sistema'), { accountId: null, providerId: 'codex', accountMode: 'pinned' })
    assert.equal(conta('canvas:modo-estranho').accountMode, 'pinned')
    assert.deepEqual(conta('canvas:shell'), { accountId: null, providerId: null, accountMode: 'pinned' })
    // Nada de caminho de perfil nem ambiente na lista.
    assert.doesNotMatch(JSON.stringify([...porId.values()]), /CODEX_HOME|cli-profiles|env/)

    fakePty.emitExit({ exitCode: 0 })
  } finally {
    manager.killAll({ force: true })
  }
})

test('reanexar a sessão viva em outra conta é recusado; na mesma conta reanexa', () => {
  const { fakePty, spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })
  const originalOutput = []
  const reattachedOutput = []

  try {
    manager.spawn('canvas:bloco', {
      command: 'codex',
      accountId: 'conta-pessoal',
      onData: (data) => originalOutput.push(data),
    })
    fakePty.emitData('trabalho na conta pessoal\r\n')

    for (const outraConta of ['conta-trabalho', undefined, '']) {
      assert.throws(
        () =>
          manager.spawn('canvas:bloco', {
            command: 'codex',
            accountId: outraConta,
            reuseExisting: true,
            onData: (data) => reattachedOutput.push(data),
          }),
        (error) => {
          assert.equal(error.code, PTY_SESSION_ACCOUNT_MISMATCH)
          assert.match(error.message, /outra conta/)
          return true
        },
      )
    }

    // Nada nasceu, nada morreu, e o renderer antigo continua recebendo a saída.
    assert.equal(calls.length, 1)
    assert.deepEqual(fakePty.kills, [])
    assert.deepEqual(reattachedOutput, [])
    fakePty.emitData('ainda na conta pessoal\r\n')
    assert.deepEqual(originalOutput, ['trabalho na conta pessoal\r\n', 'ainda na conta pessoal\r\n'])

    manager.spawn('canvas:bloco', {
      command: 'codex',
      accountId: 'conta-pessoal',
      reuseExisting: true,
      onData: (data) => reattachedOutput.push(data),
    })
    assert.equal(calls.length, 1)
    assert.equal(reattachedOutput.length, 1, 'a mesma conta reanexa com o replay')
  } finally {
    manager.killAll({ force: true })
  }
})

test('a descoberta de conversa recebe as pastas do perfil da conta e a referência leva a conta', async () => {
  const { spawnPty } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildAccountEnv: (accountId) => (accountId === 'conta-trabalho' ? { CODEX_HOME: '/perfis/codex/trabalho' } : {}),
    discoverAgentSession: (request) => {
      pedidos.push(request)
      return { version: 1, provider: 'codex', sessionId: `sessao-${pedidos.length}-abcdef`, cwd: request.cwd, capturedAt: 1 }
    },
  })
  const referencias = new Map()
  const recebida = (id) =>
    new Promise((resolve) => {
      referencias.set(id, resolve)
    })
  const daConta = recebida('conta')
  const doSistema = recebida('sistema')

  try {
    manager.spawn('canvas:conta', {
      command: 'codex',
      cwd: process.cwd(),
      accountId: 'conta-trabalho',
      onSession: (reference) => referencias.get('conta')(reference),
    })
    manager.spawn('canvas:sistema', {
      command: 'codex',
      cwd: process.cwd(),
      onSession: (reference) => referencias.get('sistema')(reference),
    })

    // A descoberta roda num timer `unref` (não segura o app aberto). No Node 22,
    // com só esse timer pendente, o laço de eventos termina e o teste é
    // cancelado; um timer com ref mantém o processo vivo durante a espera.
    const segura = setInterval(() => {}, 1_000)
    let referenciaConta
    let referenciaSistema
    try {
      ;[referenciaConta, referenciaSistema] = await Promise.all([daConta, doSistema])
    } finally {
      clearInterval(segura)
    }
    const pedidoConta = pedidos.find((pedido) => pedido.env?.CODEX_HOME === '/perfis/codex/trabalho')
    assert.ok(pedidoConta, `a descoberta não recebeu a pasta do perfil: ${JSON.stringify(pedidos.map((p) => p.env))}`)
    assert.equal(Object.hasOwn(pedidoConta.env, 'PATH'), false, 'só as pastas de histórico vão para a descoberta')
    assert.equal(referenciaConta.accountId, 'conta-trabalho')
    assert.equal(Object.hasOwn(referenciaSistema, 'accountId'), false, 'login do sistema não tem conta')
    assert.deepEqual(manager.listarSessoesVivas().length, 2)
  } finally {
    manager.killAll({ force: true })
  }
})

/**
 * Gerenciador com relógio manual e descoberta falsa que anota cada pedido. Os
 * timers vêm do `t.mock.timers` do teste: a janela de 15 s passa sem espera.
 */
function criarGerenciadorDeDescoberta(responder = () => null, extras = {}) {
  const relogio = { agora: 1_000_000 }
  const pedidos = []
  const { spawnPty } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    now: () => relogio.agora,
    discoverAgentSession: (pedido) => {
      pedidos.push(pedido)
      return responder(pedido)
    },
    ...extras,
  })
  return { manager, pedidos, relogio }
}

test('bloco novo do Claude não adota a conversa antiga que outro processo acabou de gravar', async () => {
  const configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'claude-config-'))
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'projeto-'))
  const statuslineSessionsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'statusline-'))
  const pasta = path.join(configDir, 'projects', cwd.split(path.sep).join('-').replace(/[^A-Za-z0-9_-]/g, '-'))
  fs.mkdirSync(pasta, { recursive: true })
  const gravar = (id) => fs.appendFileSync(path.join(pasta, `${id}.jsonl`), `${JSON.stringify({ type: 'mode', sessionId: id })}\n`)
  const statusline = (bloco, agentSessionId) => fs.writeFileSync(path.join(statuslineSessionsDir, `${bloco}.json`), JSON.stringify({ measuredAt: new Date().toISOString(), agentSessionId }))
  const esperar = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const manager = new PtyProcessManager({
    spawnPty: createFakePty().spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => ({ settingsPath: '/dados/session-settings.json' }),
    statuslineSessionsDir,
    discoverAgentSession: (pedido) => discoverAgentSession({ ...pedido, env: { CLAUDE_CONFIG_DIR: configDir } }),
  })
  const recebidas = {}
  const abrir = (bloco) => manager.spawn(bloco, { command: 'claude', args: [], cwd, onSession: (referencia) => { recebidas[bloco] = referencia.sessionId } })
  const chegada = async (bloco) => {
    for (let vez = 0; vez < 50 && !recebidas[bloco]; vez += 1) await esperar(100)
    return recebidas[bloco]
  }

  try {
    gravar('conversa-antiga-1')
    await esperar(1_100) // mais velha que a folga da data de criação
    gravar('conversa-antiga-1') // o processo fechado há pouco grava o custo ao sair
    abrir('canvas-novo')
    await esperar(600)
    assert.equal(recebidas['canvas-novo'], undefined, 'a conversa antiga não é deste bloco')

    // A status line diz a conversa do bloco: outra nascida na mesma pasta não passa por ela.
    statusline('canvas-novo', 'conversa-nova-2')
    gravar('conversa-de-fora-3')
    await esperar(600)
    gravar('conversa-nova-2')
    assert.equal(await chegada('canvas-novo'), 'conversa-nova-2')

    // Escolhida no seletor do /resume: nasceu antes do bloco, e a status line é que a aponta.
    abrir('canvas-seletor')
    statusline('canvas-seletor', 'conversa-antiga-1')
    assert.equal(await chegada('canvas-seletor'), 'conversa-antiga-1')
  } finally {
    manager.killAll({ force: true })
  }
})

test('a descoberta reabre quando a primeira mensagem chega depois da janela do spawn, ancorada nela', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta((pedido) =>
    pedido.createdAfter === undefined
      ? null
      : { version: 1, provider: 'claude', sessionId: 'claude-sessao-tardia', cwd: pedido.cwd, capturedAt: pedido.now },
  )
  const recebidas = []

  try {
    const spawnEm = relogio.agora
    manager.spawn('canvas:tardio', { command: 'claude', cwd: process.cwd(), onSession: (ref) => recebidas.push(ref) })

    // A pessoa não escreveu nada nos primeiros 15 s: a janela do spawn fecha.
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 1)
    assert.equal(Object.hasOwn(pedidos[0], 'createdAfter'), false, 'na janela do spawn vale a regra de sempre')
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 1, 'sem mensagem, a descoberta fica parada: nada de busca contínua')

    // Digitar sem Enter não cria arquivo de conversa, então não reabre.
    manager.write('canvas:tardio', 'o')
    t.mock.timers.tick(1_000)
    assert.equal(pedidos.length, 1)

    relogio.agora += 5_000
    const enviadaEm = relogio.agora
    manager.write('canvas:tardio', 'i\r')
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 2)
    assert.equal(pedidos[1].createdAfter, enviadaEm, 'só vale arquivo nascido depois da mensagem')
    assert.equal(pedidos[1].startedAt, spawnEm)
    assert.equal(recebidas.length, 1)
    assert.equal(recebidas[0].sessionId, 'claude-sessao-tardia')

    // Com referência, mensagens seguintes não disparam mais nada.
    manager.write('canvas:tardio', 'mais uma\r')
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 2)
  } finally {
    manager.killAll({ force: true })
  }
})

test('a reabertura pela mensagem tem teto e não empilha tentativas', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta()

  try {
    manager.spawn('canvas:sem-historico', { command: 'codex', cwd: process.cwd() })

    // Enter dentro da janela do spawn (diálogo de confiança, texto inicial)
    // só estica o prazo e não gasta reabertura.
    manager.write('canvas:sem-historico', '\r')
    manager.write('canvas:sem-historico', '\r')
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 1, 'uma tentativa pendente por vez, mesmo com spawn e dois Enters')
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    t.mock.timers.tick(250)
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 2, 'a janela fecha no prazo')

    // Uma CLI cujo histórico nunca aparece: cada mensagem reabre uma janela
    // (tentativas até o prazo) e, passado o teto, nenhuma reabre mais.
    for (let rodada = 1; rodada <= AGENT_SESSION_DISCOVERY_MAX_REARMS + 2; rodada += 1) {
      const antes = pedidos.length
      const enviadaEm = relogio.agora
      manager.write('canvas:sem-historico', `mensagem ${rodada}\r`)
      t.mock.timers.tick(250)
      relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
      t.mock.timers.tick(250)
      t.mock.timers.tick(60_000)
      const novas = pedidos.length - antes
      if (rodada <= AGENT_SESSION_DISCOVERY_MAX_REARMS) {
        assert.equal(novas, 2, `a mensagem ${rodada} reabre uma janela, que fecha no prazo`)
        assert.equal(pedidos.at(-1).createdAfter, enviadaEm)
      } else {
        assert.equal(novas, 0, `depois do teto a mensagem ${rodada} não reabre`)
      }
    }
  } finally {
    manager.killAll({ force: true })
  }
})

test('a conversa já associada a outro terminal não concorre na descoberta deste', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos } = criarGerenciadorDeDescoberta((pedido) =>
    pedidos.length === 1
      ? { version: 1, provider: 'claude', sessionId: 'claude-sessao-vizinha', cwd: pedido.cwd, capturedAt: pedido.now }
      : null,
  )

  try {
    manager.spawn('canvas:vizinho', { command: 'claude', cwd: process.cwd() })
    t.mock.timers.tick(250)
    manager.spawn('canvas:novo', { command: 'claude', cwd: process.cwd() })
    t.mock.timers.tick(250)

    const pedidoDoNovo = pedidos.at(-1)
    assert.deepEqual(pedidoDoNovo.excludeSessionIds, ['claude-sessao-vizinha'])
    assert.deepEqual(pedidos[0].excludeSessionIds, [], 'o próprio terminal não se exclui')
  } finally {
    manager.killAll({ force: true })
  }
})

test('com a varredura em curso nada se empilha, e a conversa que outro terminal levou é descartada', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const respostas = []
  const { manager, pedidos } = criarGerenciadorDeDescoberta(() => new Promise((resolve) => respostas.push(resolve)))
  const achada = { version: 1, provider: 'claude', sessionId: 'claude-sessao-disputada', cwd: process.cwd() }
  const recebidas = []

  try {
    for (const nome of ['um', 'dois']) {
      manager.spawn(`canvas:${nome}`, { command: 'claude', cwd: process.cwd(), onSession: () => recebidas.push(nome) })
    }
    t.mock.timers.tick(250)
    manager.write('canvas:um', '\r')
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 2, 'Enter com a varredura em curso não abre um segundo laço')

    // As duas varreduras viram o mesmo arquivo antes de qualquer uma terminar.
    for (const responder of respostas) responder(achada)
    await new Promise(setImmediate)
    assert.deepEqual(recebidas, ['um'])

    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 3, 'só o terminal sem conversa tenta de novo')
    assert.deepEqual(pedidos[2].excludeSessionIds, [achada.sessionId])
  } finally {
    manager.killAll({ force: true })
  }
})

test('mensagem enviada no meio da varredura descarta o resultado da âncora antiga', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const respostas = []
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta(() => new Promise((resolve) => respostas.push(resolve)))
  const recebidas = []
  const responder = async (indice, sessionId) => {
    respostas[indice](sessionId && { version: 1, provider: 'claude', sessionId, cwd: process.cwd() })
    await new Promise(setImmediate)
  }

  try {
    manager.spawn('canvas:ancora', { command: 'claude', cwd: process.cwd(), onSession: (ref) => recebidas.push(ref.sessionId) })
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    t.mock.timers.tick(250)
    await responder(0, null)

    manager.write('canvas:ancora', '/help\r')
    t.mock.timers.tick(250)
    relogio.agora += 100
    const enviadaEm = relogio.agora
    manager.write('canvas:ancora', 'oi\r')
    await responder(1, 'claude-sessao-do-vizinho')
    assert.deepEqual(recebidas, [])

    t.mock.timers.tick(250)
    assert.equal(pedidos.at(-1).createdAfter, enviadaEm)
    await responder(2, 'claude-sessao-da-mensagem')
    assert.deepEqual(recebidas, ['claude-sessao-da-mensagem'])
  } finally {
    manager.killAll({ force: true })
  }
})

const CR = String.fromCharCode(13)
const LF = String.fromCharCode(10)
const ESC = String.fromCharCode(27)
const CODEX_RETOMADO = '019a1b2c-3d4e-7f00-8a9b-0c1d2e3f4a5b'
const CLAUDE_RETOMADO = 'b7e1c2d3-4f56-4789-9abc-def012345678'
const GEMINI_RETOMADO = '3f0c2a1e-8b7d-4c3e-9a1f-2b3c4d5e6f70'

test('retomada por ID já nasce com a conversa e não roda descoberta nem reabertura', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // Qualquer busca devolveria a conversa de outro terminal da mesma pasta: a
  // CLI grava a retomada no arquivo antigo, que nunca passa na busca ancorada.
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta((pedido) => ({
    version: 1,
    provider: pedido.command,
    sessionId: 'conversa-de-outro-terminal',
    cwd: pedido.cwd,
    capturedAt: pedido.now,
  }))
  const recebidas = { codex: [], claude: [], gemini: [] }

  try {
    const nascidaEm = relogio.agora
    manager.spawn('canvas:codex-retomado', {
      command: 'codex',
      args: ['resume', '--dangerously-bypass-approvals-and-sandbox', CODEX_RETOMADO],
      cwd: process.cwd(),
      accountId: 'conta-trabalho',
      onSession: (ref) => recebidas.codex.push(ref),
    })
    manager.spawn('canvas:claude-retomado', {
      command: 'claude',
      args: ['--resume', CLAUDE_RETOMADO, '--dangerously-skip-permissions'],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.claude.push(ref),
    })
    // Gemini 0.57 em diante, no formato de `buildAgentResumeArgs`.
    manager.spawn('canvas:gemini-retomado', {
      command: 'gemini',
      args: ['--resume', GEMINI_RETOMADO, '--yolo'],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.gemini.push(ref),
    })
    await Promise.resolve()

    // Mesmo caminho da descoberta (onSession → pty:session), com a conta do
    // processo carimbada do mesmo jeito.
    assert.deepEqual(recebidas.codex, [
      {
        version: 1,
        provider: 'codex',
        sessionId: CODEX_RETOMADO,
        cwd: process.cwd(),
        capturedAt: nascidaEm,
        source: 'resume-args',
        accountId: 'conta-trabalho',
      },
    ])
    assert.deepEqual(recebidas.claude, [
      {
        version: 1,
        provider: 'claude',
        sessionId: CLAUDE_RETOMADO,
        cwd: process.cwd(),
        capturedAt: nascidaEm,
        source: 'resume-args',
      },
    ])
    assert.deepEqual(recebidas.gemini, [
      {
        version: 1,
        provider: 'gemini',
        sessionId: GEMINI_RETOMADO,
        cwd: process.cwd(),
        capturedAt: nascidaEm,
        source: 'resume-args',
      },
    ])

    // Nem a janela do spawn nem a primeira mensagem disparam busca.
    t.mock.timers.tick(250)
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    manager.write('canvas:codex-retomado', `continua${CR}`)
    manager.write('canvas:claude-retomado', `continua${CR}`)
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 0)
    assert.equal(recebidas.codex.length, 1)
    assert.equal(recebidas.claude.length, 1)

    // O reanexo reemite a mesma conversa, sem buscar.
    manager.spawn('canvas:codex-retomado', {
      command: 'codex',
      accountId: 'conta-trabalho',
      reuseExisting: true,
      onSession: (ref) => recebidas.codex.push(ref),
    })
    await Promise.resolve()
    assert.equal(recebidas.codex.length, 2)
    assert.equal(recebidas.codex[1].sessionId, CODEX_RETOMADO)
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 0)

    // As conversas retomadas são destes blocos: não concorrem na descoberta
    // de um terminal novo da mesma pasta.
    manager.spawn('canvas:novo', { command: 'claude', cwd: process.cwd() })
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 1)
    assert.deepEqual(
      [...pedidos[0].excludeSessionIds].sort(),
      [CODEX_RETOMADO, CLAUDE_RETOMADO, GEMINI_RETOMADO].sort(),
    )
  } finally {
    manager.killAll({ force: true })
  }
})

test('retomada sem ID válido (a lista da CLI, o latest e o índice do Gemini) segue na descoberta', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos } = criarGerenciadorDeDescoberta()
  const recebidas = []

  try {
    manager.spawn('canvas:lista-codex', {
      command: 'codex',
      args: ['resume', '--last'],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.push(ref),
    })
    manager.spawn('canvas:lista-claude', {
      command: 'claude',
      args: ['--resume', '--dangerously-skip-permissions'],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.push(ref),
    })
    // `latest` e a posição na lista não apontam uma conversa fixa.
    for (const [sessionId, alvo] of [['canvas:gemini-latest', 'latest'], ['canvas:gemini-indice', '3']]) {
      manager.spawn(sessionId, {
        command: 'gemini',
        args: ['--resume', alvo],
        cwd: process.cwd(),
        onSession: (ref) => recebidas.push(ref),
      })
    }
    await Promise.resolve()
    t.mock.timers.tick(250)

    assert.deepEqual(recebidas, [])
    assert.deepEqual(pedidos.map((pedido) => pedido.command).sort(), ['claude', 'codex', 'gemini', 'gemini'])
  } finally {
    manager.killAll({ force: true })
  }
})

test('Shift+Enter e colagem multilinha não contam como mensagem nem gastam reabertura', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta()
  const colar = (texto) => `${ESC}[200~${texto}${ESC}[201~`
  const fecharJanela = () => {
    t.mock.timers.tick(250)
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    t.mock.timers.tick(250)
    t.mock.timers.tick(60_000)
  }

  try {
    manager.spawn('canvas:colagem', { command: 'claude', cwd: process.cwd() })
    fecharJanela()
    assert.equal(pedidos.length, 2, 'a janela do spawn fechou')
    const depoisDoSpawn = pedidos.length

    for (const entrada of [
      LF, // Shift+Enter: nova linha, sem enviar.
      `linha 1${LF}`,
      colar(`linha 1${CR}linha 2${LF}linha 3`),
      // Colagem partida em duas escritas: o CR do meio continua colado.
      `${ESC}[200~começo${CR}`,
      `meio${CR}fim${ESC}[201~`,
    ]) {
      manager.write('canvas:colagem', entrada)
      fecharJanela()
    }
    assert.equal(pedidos.length, depoisDoSpawn, 'nada disso enviou mensagem')

    // O teto ficou inteiro: cada envio de verdade (CR fora da colagem,
    // inclusive logo depois dela) reabre, até o teto.
    const envios = [`${colar(`linha 1${CR}linha 2`)}${CR}`]
    while (envios.length <= AGENT_SESSION_DISCOVERY_MAX_REARMS) envios.push(`mensagem ${envios.length}${CR}`)
    envios.forEach((envio, indice) => {
      const antes = pedidos.length
      const enviadaEm = relogio.agora
      manager.write('canvas:colagem', envio)
      fecharJanela()
      if (indice < AGENT_SESSION_DISCOVERY_MAX_REARMS) {
        assert.ok(pedidos.length > antes, `o envio ${indice + 1} reabre`)
        assert.equal(pedidos[antes].createdAfter, enviadaEm)
      } else {
        assert.equal(pedidos.length, antes, 'passado o teto, não reabre')
      }
    })
  } finally {
    manager.killAll({ force: true })
  }
})

test('o reanexo não reabre a janela do spawn nem desliga a âncora de uma reabertura em curso', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { manager, pedidos, relogio } = criarGerenciadorDeDescoberta()
  const reanexar = () =>
    manager.spawn('canvas:remonte', { command: 'claude', cwd: process.cwd(), reuseExisting: true, onSession: () => {} })

  try {
    manager.spawn('canvas:remonte', { command: 'claude', cwd: process.cwd() })
    relogio.agora += AGENT_SESSION_DISCOVERY_WINDOW_MS + 1_000
    t.mock.timers.tick(250)
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 1)

    // Remonte do canvas depois da janela, sem conversa: nada de 15 s de busca
    // "perto do spawn" com o spawnedAt de minutos atrás.
    reanexar()
    t.mock.timers.tick(250)
    t.mock.timers.tick(60_000)
    assert.equal(pedidos.length, 1, 'o reanexo não abre janela')

    // A mensagem depois do remonte continua fora da janela do spawn, ancorada.
    relogio.agora += 1_000
    const enviadaEm = relogio.agora
    manager.write('canvas:remonte', `oi${CR}`)
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 2)
    assert.equal(pedidos[1].createdAfter, enviadaEm)

    // Remonte no meio da reabertura: a âncora continua a da mensagem.
    relogio.agora += 1_000
    reanexar()
    t.mock.timers.tick(250)
    assert.equal(pedidos.length, 3)
    assert.equal(pedidos[2].createdAfter, enviadaEm, 'o reanexo não desliga a âncora')
    assert.equal(pedidos[2].startedAt, pedidos[0].startedAt)
  } finally {
    manager.killAll({ force: true })
  }
})

test('sessão do login do sistema também não reanexa numa conta própria', () => {
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  try {
    manager.spawn('canvas:sistema', { command: 'claude' })
    assert.throws(
      () => manager.spawn('canvas:sistema', { command: 'claude', accountId: 'conta-max', reuseExisting: true }),
      { code: PTY_SESSION_ACCOUNT_MISMATCH },
    )
    manager.spawn('canvas:sistema', { command: 'claude', reuseExisting: true })
    assert.equal(calls.length, 1)
  } finally {
    manager.killAll({ force: true })
  }
})

test('reattach depois de mais saída que o limite reenvia exatamente a cauda, na ordem', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })
  const emitted = []
  const replayed = []

  manager.spawn('canvas:term-long', { command: 'claude', onData: () => {} })
  // Mais que o limite, em pedaços pequenos como os de uma CLI animando spinner,
  // com um pedaço grande no meio e caracteres fora do BMP (pares UTF-16).
  for (let index = 0; index < 3_000; index += 1) {
    const chunk = index === 1_500
      ? `bloco-grande-${'z'.repeat(MAX_REPLAY_BUFFER_CHARS / 2)}\r\n`
      : `linha ${String(index).padStart(5, '0')} ⠋ 😀 ${'x'.repeat(50)}\r\n`
    emitted.push(chunk)
    fakePty.emitData(chunk)
  }

  manager.spawn('canvas:term-long', {
    command: 'claude',
    reuseExisting: true,
    onData: (data) => replayed.push(data),
  })

  const expected = emitted.join('').slice(-MAX_REPLAY_BUFFER_CHARS)
  assert.equal(replayed.length, 1)
  assert.equal(replayed[0].length, MAX_REPLAY_BUFFER_CHARS)
  assert.equal(replayed[0], expected)
})

test('o limite do replay no processo principal é o mesmo que o renderer anuncia', () => {
  // O aviso de histórico do terminal cita TERMINAL_REPLAY_BUFFER_CHARS; se os
  // dois números divergirem, o aviso promete um replay que o main não guarda.
  const scrollbackSource = fs.readFileSync(
    path.join(__dirname, '..', '..', 'src', 'features', 'canvas', 'terminal', 'terminal-scrollback.ts'),
    'utf8',
  )
  const match = /TERMINAL_REPLAY_BUFFER_CHARS\s*=\s*([\d_]+)/.exec(scrollbackSource)
  assert.ok(match, 'TERMINAL_REPLAY_BUFFER_CHARS não encontrado em terminal-scrollback.ts')
  assert.equal(Number(match[1].replaceAll('_', '')), MAX_REPLAY_BUFFER_CHARS)
})

test('re-spawning the same id replaces the previous session', () => {
  const first = createFakePty()
  const second = createFakePty()
  let spawnCount = 0
  const spawnPty = (...callArgs) => {
    spawnCount += 1
    return (spawnCount === 1 ? first : second).spawnPty(...callArgs)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })

  manager.spawn('term-9', {})
  manager.spawn('term-9', {})

  assert.deepEqual(first.fakePty.kills, ['SIGKILL'])
  assert.equal(manager.get('term-9'), second.fakePty)
})

const fakeWin32Platform = {
  name: 'win32',
  getDefaultShell: () => 'cmd.exe',
  escapeArg: (value) => (/[" &|<>^%]/.test(value) ? `"${value}"` : value),
}

test('Windows: command with args that exits almost immediately retries with the bare command', () => {
  const first = createFakePty()
  const second = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return (spawnCalls.length === 1 ? first : second).spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakeWin32Platform,
    resolveCodexPath: () => null,
  })
  const exits = []

  manager.spawn('term-10', {
    command: 'codex',
    args: ['--model', 'gpt-5.6-sol'],
    onExit: (event) => exits.push(event),
  })

  // Exits right away — the launch never really started.
  first.fakePty.emitExit({ exitCode: 1 })

  assert.equal(spawnCalls.length, 2)
  assert.deepEqual(spawnCalls[1].args, ['/d', '/s', '/c', 'codex', '--no-daemon'])
  assert.equal(manager.get('term-10'), second.fakePty)
  // The failed first attempt's exit is swallowed — the caller only hears
  // about the outcome of the retry, not the throwaway failed attempt.
  assert.deepEqual(exits, [])

  second.fakePty.emitExit({ exitCode: 0 })
  assert.deepEqual(exits, [{ exitCode: 0 }])
})

test('Windows: retomada por ID recusada cedo encerra, sem virar CLI sem argumentos nem shell de emergência', () => {
  for (const [command, args, recusa] of [
    [
      'codex',
      ['resume', '--dangerously-bypass-approvals-and-sandbox', CODEX_RETOMADO],
      `No saved session found with ID ${CODEX_RETOMADO}.`,
    ],
    ['claude', ['--resume', CLAUDE_RETOMADO, '--dangerously-skip-permissions'], `No conversation found with session ID: ${CLAUDE_RETOMADO}`],
  ]) {
    const first = createFakePty()
    const spawnCalls = []
    const spawnPty = (file, spawnArgs, options) => {
      spawnCalls.push({ file, args: spawnArgs, options })
      return (spawnCalls.length === 1 ? first : createFakePty()).spawnPty(file, spawnArgs, options)
    }
    const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform, resolveCodexPath: () => null })
    const exits = []
    const output = []

    manager.spawn(`term-retomada-${command}`, {
      command,
      args,
      onData: (data) => output.push(data),
      onExit: (event) => exits.push(event),
    })
    // A CLI responde à retomada impossível e sai com erro, antes dos 800 ms.
    first.fakePty.emitData(`${recusa}${CR}${LF}`)
    first.fakePty.emitExit({ exitCode: 1 })

    assert.equal(spawnCalls.length, 1, `${command}: a recusa não pode abrir outra coisa no lugar`)
    assert.deepEqual(exits, [{ exitCode: 1 }], `${command}: o fim chega ao renderer, que mostra a faixa`)
    assert.equal(manager.get(`term-retomada-${command}`), first.fakePty)
    assert.doesNotMatch(output.join(''), /argumentos adicionais|shell de emergência/)
  }
})

// O Openia 0.2.0 testa a chave antes de lançar e, com a chave recusada pelo
// OpenRouter, sai com código 3 em ~0,5 s (medido em 08/10/2026: 536, 558, 569
// ms) — abaixo dos 800 ms da saída precoce. Tirar os argumentos abriria o menu
// interativo do Openia no lugar da recusa.
test('Windows: openia run com a chave recusada (código 3) encerra cedo sem retry nem shell de emergência', () => {
  for (const command of ['openia', 'C:\\Users\\Pessoa\\AppData\\Roaming\\Python\\Scripts\\openia.exe']) {
    const first = createFakePty()
    const spawnCalls = []
    const spawnPty = (file, spawnArgs, options) => {
      spawnCalls.push({ file, args: spawnArgs, options })
      return (spawnCalls.length === 1 ? first : createFakePty()).spawnPty(file, spawnArgs, options)
    }
    const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform, resolveCodexPath: () => null })
    const exits = []
    const output = []

    manager.spawn('term-openia-chave', {
      command,
      args: ['run', 'claudecode', '--provider', '--no-model', '--dir', 'C:\\projeto'],
      onData: (data) => output.push(data),
      onExit: (event) => exits.push(event),
    })
    first.fakePty.emitData(`erro: a chave foi rejeitada pelo OpenRouter (inválida, revogada ou sem permissão).${CR}${LF}`)
    first.fakePty.emitExit({ exitCode: 3 })

    assert.equal(spawnCalls.length, 1, `${command}: a recusa não pode abrir outra coisa no lugar`)
    assert.deepEqual(exits, [{ exitCode: 3 }], `${command}: o código 3 chega ao renderer, que mostra a faixa`)
    assert.doesNotMatch(output.join(''), /argumentos adicionais|shell de emergência/)
  }
})

test('Windows: openia run que sai cedo com outro código continua com a recuperação de sempre', () => {
  const first = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, spawnArgs, options) => {
    spawnCalls.push({ file, args: spawnArgs, options })
    return (spawnCalls.length === 1 ? first : createFakePty()).spawnPty(file, spawnArgs, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform, resolveCodexPath: () => null })

  manager.spawn('term-openia-outro', {
    command: 'openia',
    args: ['run', 'claudecode', '--provider', '--no-model'],
    onExit: () => {},
  })
  first.fakePty.emitExit({ exitCode: 1 })

  assert.equal(spawnCalls.length, 2)
  assert.deepEqual(spawnCalls[1].args, ['/d', '/s', '/c', 'openia'])
})

test('Windows: a falha ao abrir no serviço de terminais já vem com o motivo e não vira outra tentativa', () => {
  const { fakePty, spawnPty } = createFakePty()
  let calls = 0
  const manager = new PtyProcessManager({
    spawnPty: (...args) => {
      calls += 1
      return spawnPty(...args)
    },
    platform: fakeWin32Platform,
    resolveCodexPath: () => null,
  })
  const exits = []

  manager.spawn('term-servico', { command: 'codex', args: ['--x'], onExit: (event) => exits.push(event) })
  fakePty.emitExit({ exitCode: 1, spawnError: true })

  assert.equal(calls, 1)
  assert.equal(exits.length, 1)
})

test('Windows: command with args that runs for a while does not trigger a fallback retry', () => {
  const { fakePty, spawnPty } = createFakePty()
  let now = 0
  const manager = new PtyProcessManager({
    spawnPty,
    now: () => now,
    platform: fakeWin32Platform,
  })
  const exits = []

  manager.spawn('term-11', {
    command: 'codex',
    args: ['--model', 'gpt-5.6-sol'],
    onExit: (event) => exits.push(event),
  })

  // Session stayed up well past the early-exit threshold before exiting.
  now += 5000
  fakePty.emitExit({ exitCode: 0 })

  assert.deepEqual(exits, [{ exitCode: 0 }])
})

test('non-Windows: a fast exit with args is reported as-is, no fallback retry', () => {
  const { fakePty, spawnPty } = createFakePty()
  const linuxPlatform = { name: 'linux', getDefaultShell: () => '/bin/bash' }
  const manager = new PtyProcessManager({ spawnPty, platform: linuxPlatform })
  const exits = []

  manager.spawn('term-12', {
    command: 'codex',
    args: ['--version'],
    onExit: (event) => exits.push(event),
  })

  // A legitimately fast-exiting command (e.g. --version) must reach the
  // caller as-is on platforms with no argv-quoting fallback to guard against.
  fakePty.emitExit({ exitCode: 0 })

  assert.deepEqual(exits, [{ exitCode: 0 }])
})

test('Windows: a run-a-file session keeps the shell open with /k instead of /c', () => {
  const launch = createPtyLaunchSpec('py', ['script.py'], {}, fakeWin32Platform, true)

  // /c would close the pane the moment the script ends, leaving the user with
  // nothing to read and nothing to type into.
  assert.deepEqual(launch, {
    command: 'cmd.exe',
    args: ['/d', '/s', '/k', 'py', 'script.py'],
  })
})

test('Windows: a normal CLI launch still uses /c', () => {
  const launch = createPtyLaunchSpec('claude', ['--print'], {}, fakeWin32Platform)

  assert.deepEqual(launch, {
    command: 'cmd.exe',
    args: ['/d', '/s', '/c', 'claude', '--print'],
  })
})

test('POSIX: a run-a-file session hands control back to an interactive shell', () => {
  const linuxPlatform = require('../core/platform/linux.cjs')
  const launch = createPtyLaunchSpec(
    'env',
    ['python3', 'script.py'],
    { SHELL: '/bin/bash' },
    linuxPlatform,
    true,
  )

  assert.equal(launch.command, '/bin/bash')
  // No `exec` on the command itself: the shell must outlive it.
  assert.ok(!launch.args[2].startsWith('exec env'))
  assert.match(launch.args[2], /^env python3 script\.py; exec \/bin\/bash -i$/)
})

test('Windows: a run-a-file session never retries by dropping the file argument', () => {
  const first = createFakePty()
  const second = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return (spawnCalls.length === 1 ? first : second).spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })

  manager.spawn('term-run-1', {
    command: 'py',
    args: ['script.py'],
    keepShellOpen: true,
    onExit: () => {},
  })

  first.fakePty.emitExit({ exitCode: 1 })

  // Dropping the args here would launch a bare `py` REPL — running something
  // the user never asked for. The emergency shell is the only allowed step.
  const retried = spawnCalls[1]
  assert.ok(!retried.args.includes('py') || !retried.args.includes('script.py'))
  assert.ok(!(retried.args.includes('py') && retried.args.length === 4))
})

test('Windows: the failed process output is replayed before the emergency shell', () => {
  const first = createFakePty()
  const second = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return (spawnCalls.length === 1 ? first : second).spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })
  const output = []

  manager.spawn('term-run-2', {
    command: 'py',
    args: ['script.py'],
    keepShellOpen: true,
    onData: (data) => output.push(data),
    onExit: () => {},
  })

  first.fakePty.emitData("ModuleNotFoundError: No module named 'requests'")
  first.fakePty.emitExit({ exitCode: 1 })

  // The traceback is the whole diagnosis; without it the user only sees a
  // clean shell in their home folder and reports "the file doesn't open".
  const replayed = output.join('')
  assert.match(replayed, /ModuleNotFoundError: No module named 'requests'/)
  assert.match(replayed, /encerrou com código 1/)
})

test('Windows: a silent failure says the command produced no output', () => {
  const first = createFakePty()
  const second = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return (spawnCalls.length === 1 ? first : second).spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })
  const output = []

  manager.spawn('term-run-3', {
    command: 'py',
    args: ['script.py'],
    keepShellOpen: true,
    onData: (data) => output.push(data),
    onExit: () => {},
  })

  first.fakePty.emitExit({ exitCode: 9009 })

  assert.match(output.join(''), /sem produzir saída/)
})

test('Windows: `py` failing instantly retries the file with `python`', () => {
  const first = createFakePty()
  const second = createFakePty()
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return (spawnCalls.length === 1 ? first : second).spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })

  manager.spawn('term-run-4', {
    command: 'py',
    args: ['script.py'],
    fallbackCommand: 'python',
    keepShellOpen: true,
    onExit: () => {},
  })

  // `py` is absent on Microsoft Store / conda installs: cmd exits 9009.
  first.fakePty.emitExit({ exitCode: 9009 })

  assert.equal(spawnCalls.length, 2)
  // Still the user's file, still keeping the shell open — only the
  // interpreter changed.
  assert.deepEqual(spawnCalls[1].args, ['/d', '/s', '/k', 'python', 'script.py'])
})

test('Windows: the interpreter fallback is tried only once', () => {
  const ptys = [createFakePty(), createFakePty(), createFakePty()]
  const spawnCalls = []
  const spawnPty = (file, args, options) => {
    spawnCalls.push({ file, args, options })
    return ptys[Math.min(spawnCalls.length - 1, ptys.length - 1)].spawnPty(file, args, options)
  }
  const manager = new PtyProcessManager({ spawnPty, platform: fakeWin32Platform })

  manager.spawn('term-run-5', {
    command: 'py',
    args: ['script.py'],
    fallbackCommand: 'python',
    keepShellOpen: true,
    onExit: () => {},
  })

  ptys[0].fakePty.emitExit({ exitCode: 9009 })
  ptys[1].fakePty.emitExit({ exitCode: 9009 })

  // Neither interpreter exists: the third attempt must be the emergency
  // shell, not an infinite py/python ping-pong.
  assert.equal(spawnCalls.length, 3)
  assert.ok(!spawnCalls[2].args.includes('script.py'))
})

test('killAll terminates every tracked session', () => {
  const { spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('a', {})
  manager.spawn('b', {})
  manager.killAll({ force: true })

  assert.equal(manager.has('a'), false)
  assert.equal(manager.has('b'), false)
})

test('lista as sessões vivas com o comando que cada uma pediu', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })

  manager.spawn('canvas:no-codex', { command: 'codex', cwd: process.cwd() })
  manager.spawn('canvas:no-shell', {})

  const sessoes = manager.listarSessoesVivas()
  const porId = new Map(sessoes.map((sessao) => [sessao.sessionId, sessao]))

  assert.equal(sessoes.length, 2)
  assert.equal(porId.get('canvas:no-codex').command, 'codex')
  // Sessão sem comando explícito é um shell: não pertence a nenhuma CLI, e
  // reportar o shell padrão aqui faria a troca de conta acusar terminal alheio.
  assert.equal(porId.get('canvas:no-shell').command, null)

  fakePty.emitExit({ exitCode: 0 })

  assert.deepEqual(manager.listarSessoesVivas(), [])
})

test('o terminal nasce na conta escolhida, e sem conta segue o login do sistema', () => {
  const { spawnPty, calls } = createFakePty()
  const environmentCalls = []
  const manager = new PtyProcessManager({
    spawnPty,
    buildAccountEnv: (accountId, providerId) => {
      environmentCalls.push({ accountId, providerId })
      return accountId === 'conta-trabalho' ? { CODEX_HOME: '/perfis/trabalho' } : {}
    },
  })

  try {
    manager.spawn('sessao-a', { command: 'codex', accountId: 'conta-trabalho' })
    manager.spawn('sessao-b', { command: 'codex' })

    assert.equal(calls[0].options.env.CODEX_HOME, '/perfis/trabalho')
    // Sem conta é o ambiente da pessoa: o CODEX_HOME dela, se houver (a suíte rodando num terminal de conta).
    assert.equal(calls[1].options.env.CODEX_HOME, process.env.CODEX_HOME)
    // O PATH montado pelo app continua valendo nos dois casos.
    assert.ok(calls[0].options.env.PATH && calls[1].options.env.PATH)
    assert.deepEqual(environmentCalls, [
      { accountId: 'conta-trabalho', providerId: 'codex' },
      { accountId: undefined, providerId: 'codex' },
    ])
  } finally {
    manager.killAll({ force: true })
  }
})

test('terminal com conta própria não herda chave de API do ambiente do app; o login do sistema fica igual', () => {
  // Com a chave no ambiente, o Codex de uma conta ChatGPT cobraria pela chave
  // (e o Claude Max, por uso): a conta escolhida deixaria de ser quem paga.
  const sentinelas = {
    OPENAI_API_KEY: 'sk-sentinela-openai',
    CODEX_API_KEY: 'sk-sentinela-codex',
    CODEX_ACCESS_TOKEN: 'eyJsentinela.codex',
    ANTHROPIC_API_KEY: 'sk-ant-sentinela',
    CLAUDE_CODE_OAUTH_TOKEN: 'sentinela-oauth',
  }
  const anteriores = Object.fromEntries(Object.keys(sentinelas).map((nome) => [nome, process.env[nome]]))
  Object.assign(process.env, sentinelas)
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-credenciais-'))

  try {
    // A loja real de contas, montada como no processo principal.
    const store = createCliAccountStore({ userData: path.join(raiz, 'userData'), homeDir: path.join(raiz, 'home') })
    const codex = store.create({ providerId: 'codex', label: 'trabalho' })
    const claude = store.create({ providerId: 'claude', label: 'max' })
    const { spawnPty, calls } = createFakePty()
    const manager = new PtyProcessManager({
      spawnPty,
      platform: fakePosixPlatform,
      validateAccount: (accountId, providerId) => store.validateAccount(accountId, providerId),
      buildAccountEnv: (accountId, providerId) => store.buildEnv(accountId, providerId),
    })

    try {
      manager.spawn('com-conta-codex', { command: 'codex', accountId: codex.id })
      manager.spawn('com-conta-claude', { command: 'claude', accountId: claude.id })
      manager.spawn('login-do-sistema', { command: 'codex' })

      const [envCodex, envClaude, envSistema] = calls.map((call) => call.options.env)
      assert.match(envCodex.CODEX_HOME, new RegExp(codex.id))
      for (const nome of ['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']) {
        assert.equal(Object.hasOwn(envCodex, nome), false, `${nome} vazou para o terminal da conta Codex`)
      }
      assert.match(envClaude.CLAUDE_CONFIG_DIR, new RegExp(claude.id))
      for (const nome of ['ANTHROPIC_API_KEY', 'CLAUDE_CODE_OAUTH_TOKEN']) {
        assert.equal(Object.hasOwn(envClaude, nome), false, `${nome} vazou para o terminal da conta Claude`)
      }
      // Nenhum valor virou o texto "undefined" (o node-pty serializa assim).
      assert.ok(!Object.values(envCodex).includes(undefined) && !Object.values(envClaude).includes(undefined))

      for (const [nome, valor] of Object.entries(sentinelas)) {
        assert.equal(envSistema[nome], valor, `o login do sistema perdeu ${nome}`)
      }
      assert.ok(envCodex.PATH && envSistema.PATH)
    } finally {
      manager.killAll({ force: true })
    }
  } finally {
    for (const [nome, valor] of Object.entries(anteriores)) {
      if (valor === undefined) delete process.env[nome]
      else process.env[nome] = valor
    }
    fs.rmSync(raiz, { recursive: true, force: true })
  }
})

test('o PTY recusa conta incompatível antes de compor o ambiente', () => {
  const { spawnPty, calls } = createFakePty()
  let ambienteMontado = false
  const manager = new PtyProcessManager({
    spawnPty,
    validateAccount: () => ({
      ok: false,
      message: 'A conta selecionada pertence a outro provedor.',
    }),
    buildAccountEnv: () => {
      ambienteMontado = true
      return { CODEX_HOME: '/perfis/nao-deveria-usar' }
    },
  })

  assert.throws(
    () => manager.spawn('sessao-invalida', { command: 'claude', accountId: 'conta-codex' }),
    /outro provedor/,
  )
  assert.equal(ambienteMontado, false)
  assert.equal(calls.length, 0)
})

test('classicScreen: só o Claude Code recebe CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, e só quando pedido', () => {
  const envDe = (command, classicScreen) => {
    const { calls, spawnPty } = createFakePty()
    new PtyProcessManager({ spawnPty, platform: fakePosixPlatform }).spawn('t', { command, classicScreen })
    return calls[0].options.env
  }
  // Quem roda a suíte num terminal do próprio Felixo com a rolagem clássica
  // herda a variável no ambiente. O teste mede só o que o manager acrescenta.
  const herdada = process.env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN
  delete process.env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN
  try {
    assert.equal(envDe('claude', true).CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, '1')
    assert.equal(envDe('claude', false).CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, undefined)
    assert.equal(envDe('claude', 'true').CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, undefined)
    assert.equal(envDe('codex', true).CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, undefined)
    assert.equal(envDe(undefined, true).CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN, undefined)
  } finally {
    if (herdada !== undefined) process.env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = herdada
  }
})

test('isClaudeCommandName reconhece só o executável do Claude Code', () => {
  for (const c of ['claude', 'claude.exe', 'C:\\a\\claude.cmd', '/usr/bin/claude']) assert.equal(isClaudeCommandName(c), true, c)
  for (const c of ['codex', 'bash', 'claude-helper', 'myclaude', '', undefined, 3]) assert.equal(isClaudeCommandName(c), false, String(c))
})

/**
 * Manager com a vigia real de falha por conta, relógio fixo e agendador
 * manual: os testes disparam os timers quando querem.
 */
function criarManagerComVigia(extra = {}) {
  const { fakePty, spawnPty, calls } = createFakePty()
  const timers = []
  const detections = []
  const created = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    discoverAgentSession: () => null,
    now: () => 5_000,
    createOutputWatcher: (options) => {
      created.push(options.providerId)
      return createAccountOutputWatcher({
        ...options,
        now: () => 5_000 + OUTPUT_WATCHER_DEBOUNCE_MS,
        setTimer: (callback) => {
          const timer = { callback, active: true }
          timers.push(timer)
          return timer
        },
        clearTimer: (timer) => {
          timer.active = false
        },
      })
    },
    onOutputFailure: (detection) => detections.push(detection),
    ...extra,
  })
  const fireTimers = () => {
    for (const timer of timers.filter((item) => item.active)) {
      timer.active = false
      timer.callback()
    }
  }
  return { manager, fakePty, calls, timers, detections, created, fireTimers }
}

const LIMITE_CODEX = '■ You’ve hit your usage limit. Upgrade to Plus to continue using Codex, or try again at 8:04 PM.\r\n'

test('vigia: a detecção sai com a sessão, a conta, o provedor e o modo do bloco', () => {
  const { manager, fakePty, detections, fireTimers } = criarManagerComVigia()
  try {
    manager.spawn('canvas:cadeia', { command: 'codex', accountId: 'conta-a', providerId: 'codex', accountMode: 'chain' })
    fakePty.emitData('trabalhando...\r\n')
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()

    assert.equal(detections.length, 1)
    const [detection] = detections
    assert.equal(detection.kind, 'failure')
    assert.equal(detection.sessionId, 'canvas:cadeia')
    assert.equal(detection.accountId, 'conta-a')
    assert.equal(detection.providerId, 'codex')
    assert.equal(detection.accountMode, 'chain')
    assert.equal(detection.lineageId, null)
    assert.equal(detection.failure.failureClass, 'limit')
    assert.equal(detection.failure.scope, 'account')
    // O horário do último pedaço fica na entrada para a cadeia saber se a
    // origem ainda está produzindo saída.
    assert.equal(manager.sessions.get('canvas:cadeia').lastOutputAt, 5_000)
  } finally {
    manager.killAll({ force: true })
  }
})

test('vigia: o mesmo limite impresso de novo depois de um Enter sai de novo marcado repeat; Enter dentro de colagem não conta', () => {
  const { manager, fakePty, detections, fireTimers } = criarManagerComVigia()
  try {
    manager.spawn('canvas:cadeia', { command: 'codex', accountId: 'conta-a', providerId: 'codex', accountMode: 'chain' })
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()
    assert.equal(detections.length, 1)

    // Enter só dentro de uma colagem entre colchetes: não é envio.
    manager.write('canvas:cadeia', '\u001b[200~linha 1\rlinha 2\u001b[201~')
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()
    assert.equal(detections.length, 1)

    manager.write('canvas:cadeia', 'continua\r')
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()
    assert.equal(detections.length, 2)
    assert.equal(detections[1].repeat, true)
    assert.equal(detections[1].sessionId, 'canvas:cadeia')
    assert.equal(detections[1].failure.evidenceHash, detections[0].failure.evidenceHash)
  } finally {
    manager.killAll({ force: true })
  }
})

test('vigia: o login do sistema também é vigiado (só aviso); shell, Openia e manager sem consumidor não têm vigia', () => {
  const { manager, fakePty, detections, created, fireTimers } = criarManagerComVigia()
  try {
    manager.spawn('canvas:sistema', { command: 'codex' })
    manager.spawn('canvas:shell', {})
    manager.spawn('canvas:openia', { command: 'openia' })
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()

    // O PTY falso é o mesmo para as três sessões; só a do Codex tem vigia.
    assert.deepEqual(created, ['codex', 'openia'])
    assert.equal(detections.length, 1)
    assert.equal(detections[0].sessionId, 'canvas:sistema')
    assert.equal(detections[0].accountId, null)
    assert.equal(detections[0].accountMode, 'pinned')
  } finally {
    manager.killAll({ force: true })
  }

  let criadas = 0
  const semConsumidor = new PtyProcessManager({
    spawnPty: createFakePty().spawnPty,
    platform: fakePosixPlatform,
    discoverAgentSession: () => null,
    createOutputWatcher: () => {
      criadas += 1
      return null
    },
  })
  semConsumidor.spawn('canvas:x', { command: 'codex' })
  semConsumidor.killAll({ force: true })
  assert.equal(criadas, 0)
})

test('vigia: os bytes entregues ao renderer são idênticos com e sem vigia, na mesma ordem', () => {
  const pedacos = [
    '\x1b[2K\r⠋ Thinking… ',
    'ç😀\r\n',
    LIMITE_CODEX,
    '\x1b[?1049h\x1b[H\x1b[2J',
    'Not logged in\r\n',
    '',
    'fim',
  ]
  const entregar = (manager, fakePty) => {
    const recebidos = []
    manager.spawn('canvas:bytes', { command: 'codex', onData: (data) => recebidos.push(data) })
    for (const pedaco of pedacos) fakePty.emitData(pedaco)
    manager.killAll({ force: true })
    return recebidos
  }

  const semVigia = createFakePty()
  const comVigia = criarManagerComVigia()
  const esperado = entregar(
    new PtyProcessManager({ spawnPty: semVigia.spawnPty, platform: fakePosixPlatform, discoverAgentSession: () => null }),
    semVigia.fakePty,
  )
  const obtido = entregar(comVigia.manager, comVigia.fakePty)

  assert.deepEqual(obtido, pedacos)
  assert.deepEqual(obtido, esperado)
})

test('vigia: o replay do attach não realimenta a vigia', () => {
  const { manager, fakePty, detections, timers, fireTimers } = criarManagerComVigia()
  try {
    manager.spawn('canvas:replay', { command: 'codex' })
    fakePty.emitData(LIMITE_CODEX)
    fireTimers()
    assert.equal(detections.length, 1)
    const armados = timers.length

    let replay = ''
    manager.spawn('canvas:replay', { command: 'codex', reuseExisting: true, onData: (data) => { replay += data } })
    assert.equal(replay, LIMITE_CODEX)
    assert.equal(timers.length, armados, 'o replay armou a vigia')
    fireTimers()
    assert.equal(detections.length, 1)
  } finally {
    manager.killAll({ force: true })
  }
})

test('vigia: a saída do processo varre na hora a última mensagem e desliga a vigia; o kill forçado só desliga', () => {
  const { manager, fakePty, detections, timers } = criarManagerComVigia()
  manager.spawn('canvas:sai', { command: 'codex' })
  fakePty.emitData('Not logged in\r\n')
  assert.equal(timers.filter((timer) => timer.active).length, 1)

  fakePty.emitExit({ exitCode: 1 })

  assert.equal(detections.length, 1, 'a última mensagem se perdeu na saída')
  assert.equal(detections[0].failure.failureClass, 'auth')
  assert.equal(timers.filter((timer) => timer.active).length, 0, 'timer ficou armado depois da saída')
  manager.killAll({ force: true })

  const outro = criarManagerComVigia()
  outro.manager.spawn('canvas:morto', { command: 'codex' })
  outro.fakePty.emitData(LIMITE_CODEX)
  outro.manager.kill('canvas:morto', { force: true })
  assert.equal(outro.timers.filter((timer) => timer.active).length, 0)
  assert.deepEqual(outro.detections, [])
})

test('vigia: falha dentro da vigia ou do consumidor não derruba o terminal nem a entrega', () => {
  const { spawnPty, fakePty } = createFakePty()
  const recebidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    discoverAgentSession: () => null,
    createOutputWatcher: () => ({
      push() {
        throw new Error('vigia quebrada')
      },
      flush() {
        throw new Error('vigia quebrada')
      },
      dispose() {
        throw new Error('vigia quebrada')
      },
    }),
    onOutputFailure: () => {},
  })
  manager.spawn('canvas:robusto', { command: 'claude', onData: (data) => recebidos.push(data) })

  assert.doesNotThrow(() => fakePty.emitData('a'))
  assert.doesNotThrow(() => fakePty.emitData('b'))
  assert.doesNotThrow(() => fakePty.emitExit({ exitCode: 0 }))
  assert.deepEqual(recebidos, ['a', 'b'])
  manager.killAll({ force: true })
})

test('a lista de sessões vivas expõe a última saída e a linhagem; o modo muda só em sessão viva com conta', () => {
  const { fakePty, spawnPty } = createFakePty()
  let clock = 1_000
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, now: () => clock })

  try {
    manager.spawn('canvas:conta', { command: 'codex', accountId: 'conta-a', providerId: 'codex' })
    manager.spawn('canvas:sistema', { command: 'codex' })
    const antes = new Map(manager.listarSessoesVivas().map((sessao) => [sessao.sessionId, sessao]))
    // Sem saída ainda: a cadeia nunca bloqueia por uma origem que não imprimiu nada.
    assert.equal(antes.get('canvas:conta').lastOutputAt, null)
    assert.equal(antes.get('canvas:conta').lineageId, null)

    clock = 5_000
    fakePty.emitData('trabalhando\r\n')
    const depois = new Map(manager.listarSessoesVivas().map((sessao) => [sessao.sessionId, sessao]))
    assert.equal(depois.get('canvas:conta').lastOutputAt, 5_000)

    assert.equal(manager.setAccountMode('canvas:conta', 'chain'), true)
    assert.equal(manager.listarSessoesVivas().find((s) => s.sessionId === 'canvas:conta').accountMode, 'chain')
    assert.equal(manager.setAccountMode('canvas:conta', 'pinned'), true)
    // Login do sistema não entra na cadeia; modo fora do contrato e sessão inexistente são recusados.
    assert.equal(manager.setAccountMode('canvas:sistema', 'chain'), false)
    assert.equal(manager.setAccountMode('canvas:conta', 'automatica'), false)
    assert.equal(manager.setAccountMode('canvas:nenhuma', 'pinned'), false)
  } finally {
    manager.killAll({ force: true })
  }
})

test('a linhagem da cadeia fica na sessão só com conta própria e sai na lista de sessões vivas', () => {
  const { spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })

  try {
    manager.spawn('canvas:continuacao', { command: 'codex', accountId: 'conta-b', providerId: 'codex', accountMode: 'chain', lineageId: 'linhagem-1' })
    manager.spawn('canvas:sistema', { command: 'codex', lineageId: 'linhagem-2' })
    const porId = new Map(manager.listarSessoesVivas().map((sessao) => [sessao.sessionId, sessao]))
    assert.equal(porId.get('canvas:continuacao').lineageId, 'linhagem-1')
    assert.equal(porId.get('canvas:sistema').lineageId, null)
  } finally {
    manager.killAll({ force: true })
  }
})

test('a conversa sai com a versão da CLI deste processo, quando ela está no formato', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const versoes = { claude: '2.1.285', codex: 'codex-cli 0.156.1', gemini: '0.57.0' }
  const { manager } = criarGerenciadorDeDescoberta(
    (pedido) => ({ version: 1, provider: pedido.command, sessionId: `${pedido.command}-descoberta-1`, cwd: pedido.cwd, capturedAt: pedido.now }),
    { getCliVersion: (provider) => versoes[provider] ?? null },
  )
  const recebidas = []

  try {
    // Retomada pelo ID: a versão vai junto da referência que nasce com o spawn.
    manager.spawn('canvas:gemini-retomado', {
      command: 'gemini',
      args: ['--resume', GEMINI_RETOMADO],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.push(ref),
    })
    // Descoberta: a versão vai junto da conversa achada no histórico.
    manager.spawn('canvas:claude-novo', { command: 'claude', cwd: process.cwd(), onSession: (ref) => recebidas.push(ref) })
    // Versão fora do formato (a linha crua do `--version`) não vai: o renderer
    // recusaria a referência inteira.
    manager.spawn('canvas:codex-novo', { command: 'codex', cwd: process.cwd(), onSession: (ref) => recebidas.push(ref) })
    await Promise.resolve()
    t.mock.timers.tick(250)

    const porProvider = Object.fromEntries(recebidas.map((ref) => [ref.provider, ref]))
    assert.equal(porProvider.gemini.cliVersion, '0.57.0')
    assert.equal(porProvider.gemini.source, 'resume-args')
    assert.equal(porProvider.claude.cliVersion, '2.1.285')
    assert.equal(Object.hasOwn(porProvider.codex, 'cliVersion'), false)
  } finally {
    manager.killAll({ force: true })
  }
})

test('leitor de versão que falha não derruba o spawn nem a conversa', async () => {
  const { manager } = criarGerenciadorDeDescoberta(() => null, {
    getCliVersion: () => {
      throw new Error('falhou')
    },
  })
  const recebidas = []
  try {
    manager.spawn('canvas:gemini-retomado', {
      command: 'gemini',
      args: ['--resume', GEMINI_RETOMADO],
      cwd: process.cwd(),
      onSession: (ref) => recebidas.push(ref),
    })
    await Promise.resolve()
    assert.equal(recebidas.length, 1)
    assert.equal(Object.hasOwn(recebidas[0], 'cliVersion'), false)
  } finally {
    manager.killAll({ force: true })
  }
})

// Alias `.ps1` (Openia, 07/10/2026): o `cmd.exe` não executa `.ps1`, então
// um comando que só existe como script abre pelo PowerShell com `-File`. A
// prova na ConPTY real fica em `pty-ps1-launch.integration.test.cjs`; aqui a
// forma do lançamento, em qualquer SO, com o adaptador win32 de verdade.
const win32Adapter = require('../core/platform/win32.cjs')
const POWERSHELL_DO_SISTEMA = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

test('Windows: comando que só existe como .ps1 abre pelo PowerShell com -File, interativo', () => {
  const launch = createPtyLaunchSpec(
    'openia',
    ['run', 'llm'],
    { PATH: 'C:\\Users\\Pessoa Teste\\bin', SystemRoot: 'C:\\Windows' },
    win32Adapter,
    false,
    {
      resolvePath: () => 'C:\\Users\\Pessoa Teste\\bin\\openia.ps1',
      exists: (candidate) => candidate === POWERSHELL_DO_SISTEMA,
    },
  )

  // Sem `-NonInteractive`: no terminal o script conversa com a pessoa.
  assert.deepEqual(launch, {
    command: POWERSHELL_DO_SISTEMA,
    args: [
      '-NoLogo', '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', 'C:\\Users\\Pessoa Teste\\bin\\openia.ps1', 'run', 'llm',
    ],
  })
})

test('Windows: sessão de rodar arquivo mantém o PowerShell aberto depois do .ps1', () => {
  const launch = createPtyLaunchSpec(
    'openia',
    [],
    { PATH: 'C:\\bin', SystemRoot: 'C:\\Windows' },
    win32Adapter,
    true,
    {
      resolvePath: () => 'C:\\bin\\openia.ps1',
      exists: (candidate) => candidate === POWERSHELL_DO_SISTEMA,
    },
  )

  assert.ok(launch.args.includes('-NoExit'), JSON.stringify(launch.args))
  assert.ok(launch.args.indexOf('-NoExit') < launch.args.indexOf('-File'))
})

test('Windows: comando que resolve para .cmd/.exe continua pelo cmd.exe como antes', () => {
  const launch = createPtyLaunchSpec(
    'claude',
    ['--print'],
    { PATH: 'C:\\npm', SystemRoot: 'C:\\Windows' },
    win32Adapter,
    false,
    {
      resolvePath: () => 'C:\\npm\\claude.cmd',
      exists: () => true,
    },
  )

  assert.deepEqual(launch, { command: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/s', '/c', 'claude', '--print'] })
})

// 15/10/2026: "File not found: " vazio ao abrir agente. O node-pty devolve
// caminho vazio para um nome relativo que existe na pasta atual do processo, e
// app aberto no login costuma nascer no System32. A prova na ConPTY real fica em
// `pty-pasta-atual-system32.integration.test.cjs`.
test('Windows: o agente vai pelo cmd.exe com caminho absoluto, nunca pelo nome solto', () => {
  const cmdDoSistema = 'D:\\Win\\System32\\cmd.exe'
  const launch = createPtyLaunchSpec(
    'claude',
    ['--print'],
    { PATH: 'C:\\npm', SystemRoot: 'D:\\Win' },
    win32Adapter,
    false,
    {
      resolvePath: () => 'C:\\npm\\claude.cmd',
      exists: (candidate) => candidate === cmdDoSistema,
    },
  )

  assert.equal(launch.command, cmdDoSistema)
})

test('saída que chega depois do encerramento forçado não volta para o arquivo', () => {
  const appended = []
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    outputArchive: { append: (_id, text) => appended.push(text), close: async () => {} },
  })
  manager.spawn('canvas:term-limpo', { command: 'claude', onData: () => {} })
  manager.kill('canvas:term-limpo', { force: true })
  fakePty.emitData('resto do processo morto')

  assert.equal(appended.includes('resto do processo morto'), false)
})

test('a saída inteira vai para o arquivo em disco e o reanexo avisa quando o replay cortou', async () => {
  const { createPtyOutputArchive } = require('./pty-output-archive.cjs')
  const archive = createPtyOutputArchive({
    directory: fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-manager-archive-')),
    logger: { warn: () => {} },
  })
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, outputArchive: archive, now: () => Date.UTC(2026, 10, 11, 12, 0) })
  const emitted = []

  manager.spawn('canvas:term-arquivo', { command: 'claude', onData: () => {} })
  fakePty.emitData('primeira linha\r\n')
  emitted.push('primeira linha\r\n')
  assert.equal(manager.replayTruncated('canvas:term-arquivo'), false)

  for (let index = 0; index < 4_000; index += 1) {
    const chunk = `linha ${String(index).padStart(5, '0')} ⠋ 😀 ${'x'.repeat(50)}\r\n`
    emitted.push(chunk)
    fakePty.emitData(chunk)
  }
  assert.ok(emitted.join('').length > MAX_REPLAY_BUFFER_CHARS)
  assert.equal(manager.replayTruncated('canvas:term-arquivo'), true)

  // O reanexo continua devolvendo só a cauda; o começo mora no arquivo.
  const replayed = []
  manager.spawn('canvas:term-arquivo', { command: 'claude', reuseExisting: true, onData: (data) => replayed.push(data) })
  assert.equal(replayed.join('').includes('primeira linha'), false)

  manager.kill('canvas:term-arquivo', { force: true })
  const page = await archive.read('canvas:term-arquivo', { maxBytes: 4 * 1024 * 1024 })
  assert.equal(page.start, 0)
  assert.match(page.text, /^\u001b\[\?1049l\u001b\[0m\r\n\u001b\[2m── \[Felixo\] novo processo em .+ ──\u001b\[0m\r\n/)
  assert.ok(page.text.endsWith(emitted.join('')), 'a saída do processo inteira, na ordem, depois da marca')
  assert.equal(manager.replayTruncated('canvas:term-arquivo'), false, 'sessão encerrada não tem reanexo')
  await archive.closeAll()
})

test('controle de fluxo: pausa e retoma o PTY uma vez por mudança, e o reanexo retoma sozinho', () => {
  const { fakePty, spawnPty } = createFakePty()
  const calls = []
  fakePty.pause = () => calls.push('pause')
  fakePty.resume = () => calls.push('resume')
  const manager = new PtyProcessManager({ spawnPty })
  manager.spawn('canvas:fluxo', { command: 'claude', onData: () => {} })

  assert.equal(manager.setFlowPaused('canvas:fluxo', true), true)
  assert.equal(manager.setFlowPaused('canvas:fluxo', true), false, 'pausar o que já está pausado não chama de novo')
  assert.equal(manager.setFlowPaused('canvas:fluxo', false), true)
  assert.deepEqual(calls, ['pause', 'resume'])

  // O xterm que pediu a pausa foi recriado: sem retomar, a CLI ficaria presa.
  manager.setFlowPaused('canvas:fluxo', true)
  manager.spawn('canvas:fluxo', { command: 'claude', reuseExisting: true, onData: () => {} })
  assert.deepEqual(calls, ['pause', 'resume', 'pause', 'resume'])

  assert.equal(manager.setFlowPaused('canvas:nao-existe', true), false)
})

test('controle de fluxo: fechado à força enquanto pausado, o resto da saída não chega ao renderer', () => {
  const { fakePty, spawnPty } = createFakePty()
  fakePty.pause = () => {}
  const received = []
  const manager = new PtyProcessManager({ spawnPty })
  manager.spawn('canvas:fechado', { command: 'claude', onData: (data) => received.push(data) })
  manager.setFlowPaused('canvas:fechado', true)

  manager.kill('canvas:fechado', { force: true })
  fakePty.dataListeners.forEach((listener) => listener('sobra'))

  assert.deepEqual(received, [])
})

test('controle de fluxo: PTY sem pause (falso, ou já encerrado) ignora o pedido sem lançar', () => {
  const { fakePty, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty })
  manager.spawn('canvas:sem-pausa', { command: 'claude', onData: () => {} })
  assert.equal(manager.setFlowPaused('canvas:sem-pausa', true), false)

  fakePty.pause = () => {
    throw new Error('pty fechado')
  }
  assert.equal(manager.setFlowPaused('canvas:sem-pausa', true), false)
})

test('o perfil do Codex de uma abertura vem do ambiente da conta; outra CLI não tem perfil', () => {
  const buildAccountEnv = (accountId) => (accountId ? { CODEX_HOME: `/perfis/${accountId}` } : {})
  // PTY injetado (testes, CLI roteirizada do smoke) não renova token: fica fora da vez.
  const comPtyFalso = new PtyProcessManager({ spawnPty: () => { throw new Error('não abre') }, buildAccountEnv })
  assert.equal(comPtyFalso.codexProfileFor({ command: 'codex' }), null)
  const manager = new PtyProcessManager({ buildAccountEnv })
  assert.equal(manager.codexProfileFor({ command: 'codex' }), 'padrao')
  assert.notEqual(manager.codexProfileFor({ accountId: 'a', providerId: 'codex' }), manager.codexProfileFor({ accountId: 'b', providerId: 'codex' }))
  assert.equal(manager.codexProfileFor({ accountId: 'a', providerId: 'codex' }), manager.codexProfileFor({ command: 'codex', accountId: 'a' }))
  assert.equal(manager.codexProfileFor({ command: 'claude', accountId: 'a', providerId: 'claude' }), null)
  assert.equal(manager.codexProfileFor({ command: 'bash' }), null)
})

test('a lista de conversas lê a pasta de histórico da conta do bloco, não a do login do sistema', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-lista-conta-'))
  try {
    const cwd = path.join(root, 'repo')
    const gravar = (home, id) => {
      const file = path.join(home, 'sessions', `rollout-${id}.jsonl`)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      const pedido = { type: 'event_msg', payload: { type: 'user_message', message: 'oi' } }
      fs.writeFileSync(file, `${JSON.stringify({ payload: { id, cwd } })}\n${JSON.stringify(pedido)}\n`)
    }
    const perfil = path.join(root, 'perfil-trabalho')
    gravar(perfil, 'codex-da-conta')
    const manager = new PtyProcessManager({
      spawnPty: createFakePty().spawnPty,
      platform: fakePosixPlatform,
      buildAccountEnv: (accountId) => (accountId === 'conta-trabalho' ? { CODEX_HOME: perfil } : {}),
    })

    const lista = await manager.listAgentSessions({ command: 'codex', cwd, accountId: 'conta-trabalho' })

    assert.deepEqual(lista.folder.map((item) => item.sessionId), ['codex-da-conta'])
    assert.deepEqual(lista.account, [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('a conexão Notion do app entrega NOTION_TOKEN só ao terminal que a pediu', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildNotionEnv: (id) => {
      pedidos.push(id)
      return id === 'conn-1' ? { NOTION_TOKEN: 'ntn_do_cofre' } : null
    },
  })

  try {
    manager.spawn('canvas:com', { command: 'codex', cwd: process.cwd(), notionConnectionId: 'conn-1' })
    manager.spawn('canvas:sem', { command: 'codex', cwd: process.cwd() })
    manager.spawn('canvas:outra', { command: 'codex', cwd: process.cwd(), notionConnectionId: 'inexistente' })

    assert.equal(calls[0].options.env.NOTION_TOKEN, 'ntn_do_cofre')
    assert.equal('NOTION_TOKEN' in calls[1].options.env, false)
    assert.equal('NOTION_TOKEN' in calls[2].options.env, false)
    assert.deepEqual(pedidos, ['conn-1', 'inexistente'])
    // O segredo vai pelo ambiente, nunca pelos argumentos.
    assert.ok(!JSON.stringify(calls[0].args).includes('ntn_do_cofre'))
  } finally {
    manager.killAll({ force: true })
  }
})

test('Codex com a chave do Notion abre sem copiar o ambiente em arquivo e sem o servidor dividido com outros terminais', () => {
  let versao = null
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    getCliVersion: () => versao,
    buildNotionEnv: (id) => (id === 'conn-1' ? { NOTION_TOKEN: 'ntn_do_cofre' } : null),
  })
  const argsDe = (options) => {
    manager.spawn('canvas:task', { args: ['--yolo'], cwd: process.cwd(), ...options })
    return calls.at(-1).args
  }
  const semCopia = ['-c', 'features.shell_snapshot=false']

  try {
    const daTask = { command: 'codex', notionConnectionId: 'conn-1' }
    assert.deepEqual(argsDe(daTask), ['--no-daemon', ...semCopia, '--yolo'])
    assert.deepEqual(argsDe({ ...daTask, args: ['resume', 'id-1', '--no-daemon'] }), [...semCopia, 'resume', 'id-1', '--no-daemon'])
    // Sem a chave, a cópia do ambiente fica como a pessoa a deixou; outro agente nem conhece as flags.
    assert.deepEqual(argsDe({ command: 'codex' }), ['--no-daemon', '--yolo'])
    assert.deepEqual(argsDe({ ...daTask, notionConnectionId: 'inexistente' }), ['--no-daemon', '--yolo'])
    assert.deepEqual(argsDe({ ...daTask, command: 'gemini' }), ['--yolo'])
    // Até a 0.155 não há servidor dividido, e a CLI recusa a flag dele.
    versao = '0.155.0'
    assert.deepEqual(argsDe(daTask), [...semCopia, '--yolo'])
  } finally {
    manager.killAll({ force: true })
  }
})

test('todo Codex sobe com --no-daemon, uma vez só; outras CLIs e o Codex antigo ficam como estavam', () => {
  for (const comando of ['codex', 'codex.cmd', 'C:\\npm\\codex.exe']) assert.deepEqual(codexNoDaemonArgs(comando, []), ['--no-daemon'], comando)
  assert.deepEqual(codexNoDaemonArgs('codex', ['--no-daemon']), [])
  assert.deepEqual(codexNoDaemonArgs('claude', []), [])
  // Até a 0.155 a CLI recusa a flag e o bloco não abriria; sem versão lida, a flag segue.
  assert.deepEqual(codexNoDaemonArgs('codex', [], '0.155.0'), [])
  for (const versao of ['0.156.0', '0.180.0-alpha.27', '1.0.0', null]) {
    assert.deepEqual(codexNoDaemonArgs('codex', [], versao), ['--no-daemon'], String(versao))
  }
})

test('o Codex do macOS e do Linux recebe a marca no lugar do crachá, que só fica no ambiente do processo', () => {
  const { spawnPty, calls } = createFakePty()
  const marca = ['-c', 'shell_environment_policy.set.FELIXO_AGENT_PASS="do-processo"']
  const abrir = (platform, command) => {
    const manager = new PtyProcessManager({ spawnPty, platform, agentPass: () => 'codex.chave' })
    try {
      manager.spawn('canvas:t1', { command, args: ['--yolo'], cwd: process.cwd() })
      assert.equal(calls.at(-1).options.env.FELIXO_AGENT_PASS, 'codex.chave')
      assert.ok(!calls.at(-1).args.join(' ').includes('codex.chave'))
      return calls.at(-1).args
    } finally {
      manager.killAll({ force: true })
    }
  }

  assert.deepEqual(abrir(fakePosixPlatform, 'codex'), ['--no-daemon', ...marca, '--yolo'])
  assert.deepEqual(abrir(fakePosixPlatform, 'gemini'), ['--yolo'])
  // No Windows o Codex não grava o ambiente do terminal: nada muda.
  assert.ok(!abrir({ ...fakePosixPlatform, name: 'win32' }, 'codex').join(' ').includes('shell_environment_policy'))
})

test('OpenCode 2+ sobe com servidor próprio; a 1.x e a versão não lida saem sem as flags que ela recusa', () => {
  assert.deepEqual(openCodeArgs('opencode', '2.6.7', ['--auto']), ['--standalone', '--auto'])
  assert.deepEqual(openCodeArgs('opencode.cmd', '2.0.0', []), ['--standalone'])
  assert.deepEqual(openCodeArgs('opencode', '1.19.6', ['--auto']), [])
  assert.deepEqual(openCodeArgs('opencode', null, ['--auto']), [])
  assert.deepEqual(openCodeArgs('opencode', '2.6.7', ['upgrade']), ['upgrade'])
  assert.deepEqual(openCodeArgs('claude', '2.1.300', ['--auto']), ['--auto'])
})

test('o spawn do Codex põe --no-daemon antes do resume, com e sem conta', () => {
  const { spawnPty, calls } = createFakePty()
  let versao = null
  const manager = new PtyProcessManager({
    spawnPty,
    getCliVersion: () => versao,
    buildAccountEnv: (accountId) => (accountId === 'conta-1' ? { CODEX_HOME: '/perfis/codex/1' } : {}),
  })

  try {
    const args = ['resume', '11111111-2222-4333-8444-555555555555']
    manager.spawn('sessao-com-conta', { command: 'codex', args, accountId: 'conta-1' })
    manager.spawn('sessao-sem-conta', { command: 'codex', args })

    for (const call of calls) assert.match(call.args.join(' '), /--no-daemon.*resume 11111111/)
    versao = '0.155.0'
    manager.spawn('sessao-antiga', { command: 'codex', accountId: 'conta-1' })
    assert.doesNotMatch(calls[2].args.join(' '), /--no-daemon/)
  } finally {
    manager.killAll({ force: true })
  }
})

test('um bloco do canvas do Claude nasce com a captura de consumo, com o ID em forma de nome de arquivo', () => {
  const calls = []
  const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }
  const manager = new PtyProcessManager({
    spawnPty: (file, args, options) => (calls.push({ args, env: options.env }), pty),
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
    claudeSessionLaunch: () => ({ settingsPath: '/app/session-settings.json' }),
  })
  try {
    manager.spawn('canvas:terminal-a', { command: 'claude', args: [], cwd: process.cwd() })
    assert.deepEqual(calls[0].args.slice(0, 2), ['--settings', '/app/session-settings.json'])
    assert.equal(calls[0].env.FELIXO_PTY_SESSION_ID, 'canvas_terminal-a')
  } finally {
    manager.killAll({ force: true })
  }
})

test('a captura de consumo recebe o provedor pelo comando quando o terminal do login do sistema nasce sem providerId', () => {
  const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }
  const manager = new PtyProcessManager({ spawnPty: () => pty, platform: { name: 'linux', getDefaultShell: () => '/bin/bash' } })
  try {
    manager.spawn('canvas:a', { command: 'claude', args: [], cwd: process.cwd() })
    manager.spawn('canvas:b', { command: 'codex', args: [], cwd: process.cwd() })
    manager.spawn('canvas:c', { cwd: process.cwd() })
    assert.deepEqual(manager.listarSessoesParaUso().map((s) => s.providerId), ['claude', 'codex', null])
  } finally {
    manager.killAll({ force: true })
  }
})

test('todo spawn recebe FELIXO_TERMINAL_ID com o id da sessão', () => {
  const { calls, spawnPty } = createFakePty()
  new PtyProcessManager({ spawnPty, platform: fakePosixPlatform }).spawn('terminal-42', {})
  assert.equal(calls[0].options.env.FELIXO_TERMINAL_ID, 'terminal-42')
})

test('o papel do terminal é o nome do bloco, sem controle, e não é herdado de outro', () => {
  const { calls, spawnPty } = createFakePty()
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform })
  const herdado = process.env.FELIXO_TERMINAL_ROLE
  process.env.FELIXO_TERMINAL_ROLE = 'Coordenador'
  try {
    manager.spawn('canvas:a', { blockRole: ' Produtor\u0000\n1 ' })
    manager.spawn('canvas:b', {})
    assert.equal(calls[0].options.env.FELIXO_TERMINAL_ROLE, 'Produtor 1')
    assert.equal('FELIXO_TERMINAL_ROLE' in calls[1].options.env, false)
  } finally {
    if (herdado === undefined) delete process.env.FELIXO_TERMINAL_ROLE
    else process.env.FELIXO_TERMINAL_ROLE = herdado
    manager.killAll({ force: true })
  }
})

test('FELIXO_MEDIA_DIR é a pasta de mídia do bloco, e não é herdada de outro', () => {
  const { calls, spawnPty } = createFakePty()
  const buildMediaDir = (sessionId) => (sessionId === 'canvas:a' ? '/midia/a' : '')
  const manager = new PtyProcessManager({ spawnPty, platform: fakePosixPlatform, buildMediaDir })
  const herdado = process.env.FELIXO_MEDIA_DIR
  process.env.FELIXO_MEDIA_DIR = '/midia/outra'
  try {
    manager.spawn('canvas:a', {})
    manager.spawn('login-1', {})
    assert.equal(calls[0].options.env.FELIXO_MEDIA_DIR, '/midia/a')
    assert.equal('FELIXO_MEDIA_DIR' in calls[1].options.env, false)
  } finally {
    if (herdado === undefined) delete process.env.FELIXO_MEDIA_DIR
    else process.env.FELIXO_MEDIA_DIR = herdado
    manager.killAll({ force: true })
  }
})

test('a sessão do GitHub escolhida entra só no ambiente do terminal, nunca nos argumentos', () => {
  const { spawnPty, calls } = createFakePty()
  const pedidos = []
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildGithubEnv: (escolha, env) => {
      pedidos.push([escolha, typeof env])
      return escolha === 'sessao-1'
        ? { ok: true, patch: { GH_CONFIG_DIR: '/perfis/github/sessao-1' } }
        : { ok: true, patch: null }
    },
  })

  try {
    manager.spawn('canvas:com', { command: 'codex', cwd: process.cwd(), githubSessionChoice: 'sessao-1' })
    manager.spawn('canvas:sem', { command: 'codex', cwd: process.cwd() })

    assert.equal(calls[0].options.env.GH_CONFIG_DIR, '/perfis/github/sessao-1')
    // Sem escolha, o terminal fica com o que o sistema já tem (nada, ou o GH_CONFIG_DIR da pessoa).
    assert.equal(calls[1].options.env.GH_CONFIG_DIR, process.env.GH_CONFIG_DIR)
    assert.ok(!JSON.stringify(calls[0].args).includes('sessao-1'))
    assert.deepEqual(pedidos, [['sessao-1', 'object'], [undefined, 'object']])
  } finally {
    manager.dispose?.()
  }
})

test('sessão do GitHub recusada (ok:false) recusa o spawn com a mensagem', () => {
  const { spawnPty, calls } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildGithubEnv: () => ({ ok: false, message: 'A sessão do GitHub saiu.' }),
  })

  assert.throws(
    () => manager.spawn('canvas:x', { command: 'codex', cwd: process.cwd(), githubSessionChoice: 'sessao-1' }),
    /A sessão do GitHub saiu\./,
  )
  assert.equal(calls.length, 0)
})

test('getClaudeConversationTarget aponta para a pasta da conta do processo, só em terminal Claude', () => {
  const { spawnPty } = createFakePty()
  const manager = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    buildAccountEnv: (accountId) =>
      accountId === 'conta-trabalho' ? { CLAUDE_CONFIG_DIR: '/perfis/claude/trabalho' } : {},
  })
  const conversa = '44444444-2222-4333-8444-555555555555'
  try {
    manager.spawn('canvas:claude', {
      command: 'claude',
      args: ['--resume', conversa],
      cwd: process.cwd(),
      accountId: 'conta-trabalho',
    })
    manager.spawn('canvas:codex', { command: 'codex', cwd: process.cwd() })

    const alvo = manager.getClaudeConversationTarget('canvas:claude')
    assert.equal(alvo.agentSessionId, conversa)
    assert.equal(alvo.configDir, '/perfis/claude/trabalho')
    assert.equal(alvo.ptySessionId, 'canvas:claude')
    assert.equal(typeof alvo.spawnedAt, 'number')
    assert.equal(manager.getClaudeConversationTarget('canvas:codex'), null)
    assert.equal(manager.getClaudeConversationTarget('canvas:nao-existe'), null)
  } finally {
    manager.killAll({ force: true })
  }
})

test('sem o arquivo de regras o Claude segue com o --chrome do padrão, sem duplicar', () => {
  const { spawnPty, calls } = createFakePty()
  const comArquivo = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => ({ settingsPath: '/dados/s.json', args: ['--chrome'] }),
    claudeChromeArgs: (accountId) => (accountId === 'sem-chrome' ? ['--no-chrome'] : ['--chrome']),
  })
  const semArquivo = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => {
      throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
    },
    claudeChromeArgs: () => ['--chrome'],
  })
  const padraoIlegivel = new PtyProcessManager({
    spawnPty,
    platform: fakePosixPlatform,
    claudeSessionLaunch: () => null,
    claudeChromeArgs: () => {
      throw new Error('corrompido')
    },
  })
  const flags = (args) => args.filter((arg) => arg !== GOOGLE_SEM_CONFIRMACAO)

  try {
    comArquivo.spawn('canvas-meu', { command: 'claude', args: ['--settings', '/meu.json'] })
    comArquivo.spawn('canvas-desligado', { command: 'claude', args: ['--settings=/meu.json'], accountId: 'sem-chrome' })
    semArquivo.spawn('canvas-falha', { command: 'claude', args: [] })
    semArquivo.spawn('canvas-pedido', { command: 'claude', args: ['--chrome'] })
    semArquivo.spawn('canvas-recusado', { command: 'claude', args: ['--no-chrome'] })
    semArquivo.spawn('canvas-codex', { command: 'codex', args: [] })
    padraoIlegivel.spawn('canvas-ilegivel', { command: 'claude', args: [] })

    assert.deepEqual(calls.map((call) => flags(call.args)), [
      ['--chrome', '--settings', '/meu.json'],
      ['--no-chrome', '--settings=/meu.json'],
      ['--chrome'],
      ['--chrome'],
      ['--no-chrome'],
      ['--no-daemon'],
      [],
    ])
  } finally {
    for (const manager of [comArquivo, semArquivo, padraoIlegivel]) {
      for (const sessao of manager.listarSessoesVivas()) manager.kill(sessao.sessionId, { force: true })
    }
  }
})
