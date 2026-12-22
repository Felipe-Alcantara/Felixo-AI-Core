require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const platform = require('../core/platform/index.cjs')
const { getManagedCliLayout } = require('../core/managed-cli-paths.cjs')
const {
  CLI_PATH_ORIGINS,
  CliProcessManager,
  createAccountCliEnv,
  createCliEnv,
  describeCliPath,
} = require('./cli-process-manager.cjs')

test('cli env uses configured portable cli paths', (t) => {
  const cliDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cli-path-'))

  t.after(() => {
    fs.rmSync(cliDir, { recursive: true, force: true })
  })

  const env = createCliEnv({
    FELIXO_CLI_PATHS: cliDir,
    HOME: path.join(cliDir, 'home'),
    PATH: '/usr/bin',
  })
  const pathParts = env.PATH.split(path.delimiter)

  assert.equal(pathParts[0], cliDir)
  assert.equal(
    pathParts.includes(path.join(os.homedir(), '.nvm/versions/node/v25.9.0/bin')),
    false,
  )
})

test('cli env discovers fnm, mise and nodenv installations', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-version-managers-'))
  const fnmBin = path.join(
    root,
    'fnm',
    'node-versions',
    'v22.12.0',
    'installation',
    'bin',
  )
  const miseBin = path.join(root, 'mise', 'installs', 'node', '22.12.0', 'bin')
  const nodenvBin = path.join(root, 'nodenv', 'versions', '22.12.0', 'bin')
  fs.mkdirSync(fnmBin, { recursive: true })
  fs.mkdirSync(miseBin, { recursive: true })
  fs.mkdirSync(nodenvBin, { recursive: true })

  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  const env = createCliEnv({
    HOME: path.join(root, 'home'),
    FNM_DIR: path.join(root, 'fnm'),
    MISE_DATA_DIR: path.join(root, 'mise'),
    NODENV_ROOT: path.join(root, 'nodenv'),
    PATH: '',
  })
  const pathParts = env.PATH.split(path.delimiter)

  assert.equal(pathParts.includes(fnmBin), true)
  assert.equal(pathParts.includes(miseBin), true)
  assert.equal(pathParts.includes(nodenvBin), true)
})

test('cli env exposes the agent command directory from the app profile', (t) => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-agent-profile-'))
  const binDir = path.join(userData, 'bin')
  fs.mkdirSync(binDir)

  t.after(() => {
    fs.rmSync(userData, { recursive: true, force: true })
  })

  const env = createCliEnv({
    FELIXO_USER_DATA_DIR: userData,
    HOME: path.join(userData, 'home'),
    PATH: '/usr/bin',
  })

  assert.equal(env.PATH.split(path.delimiter).includes(binDir), true)
})

test('describeCliPath lista cada pasta uma vez, na ordem do createCliEnv e com a origem', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-effective-path-'))
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true })
  })

  const home = path.join(root, 'home')
  // No Windows a lista começa por %APPDATA%\npm, do ambiente real: só a pasta
  // dentro da HOME falsa pode ser criada pelo teste.
  const userBin = platform.getUserCliPaths(home).find((candidate) => candidate.startsWith(home))
  const configured = path.join(root, 'configurada')
  const inherited = path.join(root, 'herdada')
  const agentBin = path.join(root, 'perfil', 'bin')
  const managedRoot = path.join(root, 'gerenciadas')
  const { packagesBin, runtimeBin, nativeBin } = getManagedCliLayout({
    userData: root,
    env: { FELIXO_MANAGED_CLI_ROOT: managedRoot },
  })
  for (const dir of [userBin, configured, inherited, agentBin, packagesBin, runtimeBin, nativeBin]) {
    fs.mkdirSync(dir, { recursive: true })
  }
  const env = {
    FELIXO_CLI_PATHS: configured,
    FELIXO_USER_DATA_DIR: path.join(root, 'perfil'),
    FELIXO_MANAGED_CLI_ROOT: managedRoot,
    HOME: home,
    // A configurada repetida e uma pasta que não existe: nenhuma entra de novo.
    PATH: [inherited, configured, path.join(root, 'nao-existe')].join(path.delimiter),
  }

  const entries = describeCliPath(env)
  const originsOf = (dir) =>
    entries.filter((entry) => entry.path === dir).map((entry) => entry.origin)

  assert.deepEqual(
    entries.map((entry) => entry.position),
    entries.map((_, index) => index + 1),
  )
  assert.equal(entries[0].path, configured)
  assert.deepEqual(originsOf(configured), [CLI_PATH_ORIGINS.CONFIGURED])
  assert.deepEqual(originsOf(userBin), [CLI_PATH_ORIGINS.USER])
  assert.deepEqual(originsOf(inherited), [CLI_PATH_ORIGINS.PROCESS])
  assert.deepEqual(originsOf(agentBin), [CLI_PATH_ORIGINS.APP])
  assert.deepEqual(originsOf(packagesBin), [CLI_PATH_ORIGINS.MANAGED])
  // O atalho nativo do Codex (native-bin) precisa vencer o codex.cmd/.ps1 do
  // npm (packagesBin), e o node do app (runtime-bin) fica por último para um
  // Node de verdade, em qualquer pasta anterior, ter prioridade.
  assert.deepEqual(
    entries.filter((entry) => entry.origin === CLI_PATH_ORIGINS.MANAGED).map((entry) => entry.path),
    [nativeBin, packagesBin, runtimeBin],
  )
  assert.equal(entries.some((entry) => entry.path.endsWith('nao-existe')), false)

  // As origens aparecem na ordem do CLI_PATH_ORIGINS, que é a ordem da junção.
  const ranks = entries.map((entry) => Object.values(CLI_PATH_ORIGINS).indexOf(entry.origin))
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b))

  // Uma fonte só: o PATH entregue às CLIs é exatamente esta lista.
  assert.equal(
    createCliEnv(env).PATH,
    entries.map((entry) => entry.path).join(path.delimiter),
  )
})

test('describeCliPath só lê: o env recebido e o PATH do processo ficam iguais', () => {
  const env = { HOME: os.tmpdir(), PATH: ['/usr/bin', '/bin'].join(path.delimiter) }
  const before = { ...env }
  const processPath = process.env.PATH

  describeCliPath(env)
  createCliEnv(env)

  assert.deepEqual(env, before)
  assert.equal(process.env.PATH, processPath)
})

test('cli process manager keeps stdin closed by default', async () => {
  const manager = new CliProcessManager()
  const childProcess = manager.spawn('default-stdin', process.execPath, [
    '-e',
    'setTimeout(() => process.exit(0), 10)',
  ])

  assert.equal(childProcess.stdin, null)

  await onceClose(childProcess)
})

test('cli process manager opens stdin when requested', async () => {
  const manager = new CliProcessManager()
  const childProcess = manager.spawn(
    'open-stdin',
    process.execPath,
    ['-e', 'process.stdin.resume(); process.stdin.on("end", () => process.exit(0))'],
    process.cwd(),
    { openStdin: true },
  )

  assert.notEqual(childProcess.stdin, null)
  assert.equal(manager.get('open-stdin'), childProcess)
  assert.equal(manager.has('open-stdin'), true)
  assert.equal(manager.write('open-stdin', 'hello\n'), true)
  childProcess.stdin.end()

  await onceClose(childProcess)
  assert.equal(manager.get('open-stdin'), null)
  assert.equal(manager.has('open-stdin'), false)
})

test('parar a CLI derruba também o processo que ela abriu (no Windows, o claude.exe atrás do cmd.exe)', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-arvore-'))
  const roteiro = path.join(pasta, 'cli.js')
  fs.writeFileSync(roteiro, 'console.log(process.pid); setInterval(() => {}, 1000)')
  // A CLI do npm no Windows é um `.cmd`: quem o Node enxerga é o `cmd.exe`, e a CLI é neta.
  const atalho = path.join(pasta, 'cli.cmd')
  fs.writeFileSync(atalho, `@"${process.execPath}" "%~dp0cli.js"\r\n`)
  const [comando, args] = process.platform === 'win32' ? [atalho, []] : ['/bin/sh', ['-c', `"${process.execPath}" "${roteiro}"; true`]]
  const manager = new CliProcessManager()
  const childProcess = manager.spawn('arvore', comando, args)
  const pid = Number(await new Promise((resolve) => childProcess.stdout.once('data', (data) => resolve(String(data)))))
  t.after(() => {
    try {
      process.kill(pid)
    } catch {
      // Já morreu, que é o esperado.
    }
  })

  manager.kill('arvore')

  // Enquanto a neta viver, a saída fica aberta e o `close` não chega.
  let prazo
  await Promise.race([
    onceCloseAny(childProcess),
    new Promise((_, reject) => (prazo = setTimeout(() => reject(new Error('a CLI seguiu viva')), 3_000))),
  ]).finally(() => clearTimeout(prazo))
})

test('cli process manager can force kill a process group', async () => {
  const manager = new CliProcessManager()
  const childProcess = manager.spawn('force-kill', process.execPath, [
    '-e',
    'setInterval(() => {}, 1000)',
  ])

  assert.equal(manager.kill('force-kill', { force: true }), true)

  await onceCloseAny(childProcess)
})

function onceClose(childProcess) {
  return new Promise((resolve, reject) => {
    childProcess.once('error', reject)
    childProcess.once('close', (code) => {
      if (code === 0) {
        resolve()
        return
      }

      reject(new Error(`Process closed with code ${code}`))
    })
  })
}

function onceCloseAny(childProcess) {
  return new Promise((resolve, reject) => {
    childProcess.once('error', reject)
    childProcess.once('close', resolve)
  })
}

test('todo ambiente de CLI desliga a autoatualização do Claude, com ou sem conta', () => {
  assert.equal(createCliEnv({ PATH: '/usr/bin' }).DISABLE_AUTOUPDATER, '1')
  assert.equal(createCliEnv({ PATH: '/usr/bin', DISABLE_AUTOUPDATER: '0' }).DISABLE_AUTOUPDATER, '1')
  assert.equal(createAccountCliEnv({ providerId: 'claude', profileEnv: { CLAUDE_CONFIG_DIR: '/x' } }).DISABLE_AUTOUPDATER, '1')
  assert.equal(createAccountCliEnv({ providerId: 'claude' }).DISABLE_AUTOUPDATER, '1')
})
