require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')

const {
  chooseNewestPublishedVersion,
  createManagedInstallEnv,
  createNpmInstallArgs,
  createNpmViewChannelsArgs,
  createNpmViewIntegrityArgs,
  installManagedPackage,
  readInstalledPackageVersion,
  resolveLatestManagedPackage,
  runCommand,
  verifyManagedPackageIntegrity,
} = require('./managed-cli-installer.cjs')

const LAYOUT = {
  root: '/data/clis',
  packagesBin: '/data/clis/bin',
  runtimeBin: '/data/clis/runtime-bin',
}

function createFakeChild({ code = 0, stdout = '' } = {}) {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => {}

  setImmediate(() => {
    if (stdout) child.stdout.emit('data', stdout)
    child.emit('close', code)
  })

  return child
}

describe('managed-cli-installer', () => {
  it('installs into the app folder instead of the system global', () => {
    const args = createNpmInstallArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code',
      prefix: LAYOUT.root,
    })

    assert.equal(args[0], '/opt/app/resources/npm/bin/npm-cli.js')
    assert.deepEqual(args.slice(1, 5), ['install', '--global', '--prefix', '/data/clis'])
    assert.equal(args.at(-1), '@anthropic-ai/claude-code')
  })

  // Caso de 15/11/2026: com `ignore-scripts=true` no .npmrc da pessoa, o npm deu
  // sucesso e deixou o placeholder no `bin/claude.exe` (medido com o npm 11.21.2).
  it('roda os scripts de instalação mesmo com ignore-scripts na configuração da pessoa', () => {
    const args = createNpmInstallArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code',
      prefix: LAYOUT.root,
    })

    assert.ok(args.includes('--ignore-scripts=false'))
    assert.ok(args.indexOf('--ignore-scripts=false') < args.indexOf('@anthropic-ai/claude-code'))
  })

  // Fatia 2/5 e 4/5 de "cache offline por perfil": sem cacheDir, nada muda —
  // o comportamento de antes continua valendo pra quem não passa a opção.
  it('não usa cache offline quando cacheDir não é passado', () => {
    const args = createNpmInstallArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code',
      prefix: LAYOUT.root,
    })

    assert.ok(!args.includes('--cache'))
    assert.ok(!args.includes('--prefer-offline'))
  })

  it('aponta o npm pro cache offline do app quando cacheDir é passado', () => {
    const args = createNpmInstallArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code',
      prefix: LAYOUT.root,
      cacheDir: '/data/cli-cache/npm-registry-cache',
    })

    const cacheIndex = args.indexOf('--cache')
    assert.ok(cacheIndex !== -1)
    assert.equal(args[cacheIndex + 1], '/data/cli-cache/npm-registry-cache')
    assert.ok(args.includes('--prefer-offline'))
    // O cache vem antes do pacote-alvo, nunca depois — senão o npm o
    // interpretaria como argumento do próprio pacote.
    assert.ok(args.indexOf('--prefer-offline') < args.indexOf('@anthropic-ai/claude-code'))
  })

  // Caso real de 14/10/2026: o cache tinha a lista de versões de antes da 2.1.300 e
  // o `--prefer-offline` a usou sem perguntar ao registry ("cache stale"), então o
  // npm respondeu ETARGET para a versão que o próprio registry tinha acabado de dar.
  it('com alvo confirmado no registry, revalida a lista de versões em vez de confiar no cache', () => {
    const args = createNpmInstallArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code@2.1.300',
      prefix: LAYOUT.root,
      cacheDir: '/data/cli-cache/npm-registry-cache',
      preferOnline: true,
    })

    assert.equal(args[args.indexOf('--cache') + 1], '/data/cli-cache/npm-registry-cache')
    assert.ok(args.includes('--prefer-online'))
    assert.ok(!args.includes('--prefer-offline'))
    assert.ok(args.indexOf('--prefer-online') < args.indexOf('@anthropic-ai/claude-code@2.1.300'))
  })

  // Fatia 3/5 de "cache offline por perfil": auditoria com teste, não
  // afirmação — confirma que o ambiente da instalação gerenciada (a mesma
  // que escreve no cache offline) nunca carrega nenhuma das variáveis de
  // credencial/login por conta que cli-account-profiles.cjs usa. Login vive
  // isolado num processo completamente separado (o próprio PTY da CLI,
  // depois de instalada) — a instalação nunca deveria nem ver essas chaves.
  it('o ambiente da instalação gerenciada nunca carrega credencial de conta', () => {
    const CHAVES_DE_CREDENCIAL = [
      'CODEX_HOME',
      'CLAUDE_CONFIG_DIR',
      'OPENROUTER_API_KEY',
      'FELIXO_REAL_HOME',
    ]

    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: {
        PATH: '/usr/bin',
        // Simula o processo principal já ter essas variáveis setadas por
        // outra sessão (cenário realista: terminais de contas diferentes
        // rodando ao mesmo tempo) — a instalação não deveria herdá-las.
        CODEX_HOME: '/home/pessoa/.config/felixo-ai-core/cli-profiles/codex/perfil-x',
        CLAUDE_CONFIG_DIR: '/home/pessoa/.config/felixo-ai-core/cli-profiles/claude/perfil-y',
        OPENROUTER_API_KEY: 'segredo-de-teste',
      },
      platformName: 'linux',
    })

    for (const chave of CHAVES_DE_CREDENCIAL) {
      assert.ok(
        !(chave in env),
        `env da instalação não deveria carregar ${chave}`,
      )
    }
  })

  // O npm precisa de um `node` para rodar os scripts de instalacao dos
  // pacotes, e numa maquina sem Node o unico disponivel e o atalho do app —
  // por isso ele vem na frente aqui, ao contrario do PATH normal das CLIs.
  it('puts the app runtime first in the PATH while installing', () => {
    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: { PATH: '/usr/bin' },
      platformName: 'linux',
    })

    assert.equal(env.PATH.split(path.posix.delimiter)[0], LAYOUT.runtimeBin)
    assert.equal(env.ELECTRON_RUN_AS_NODE, '1')
  })

  // Um `.npmrc` com `prefix` configurado mandaria os pacotes para fora da
  // pasta do app, justamente onde eles poderiam sobrescrever a instalacao
  // que a pessoa ja tinha.
  // No Windows o npm precisa de um shell explicito para rodar os scripts de
  // instalacao (`.cmd`/`.bat` dos pacotes): sem isso alguns pacotes falham
  // silenciosamente porque o npm nao sabe qual shell usar para executa-los.
  it('sets npm_config_script_shell to cmd.exe on Windows', () => {
    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: { Path: 'C:\\Windows\\System32', ComSpec: 'C:\\Windows\\System32\\cmd.exe' },
      platformName: 'win32',
    })

    assert.equal(env.npm_config_script_shell, 'C:\\Windows\\System32\\cmd.exe')
  })

  it('does not set npm_config_script_shell outside Windows', () => {
    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: { PATH: '/usr/bin' },
      platformName: 'linux',
    })

    assert.equal(env.npm_config_script_shell, undefined)
  })

  // No Windows o PATH some do ambiente e vira `Path` (case-insensitive), e o
  // separador de entradas e `;`, nao `:` — um codigo que so soubesse ler
  // `PATH`/`:` deixaria a instalacao sem o node/npm do app na frente.
  it('prepends the runtime bin to Path using the Windows separator', () => {
    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: { Path: 'C:\\Windows\\System32;C:\\Windows' },
      platformName: 'win32',
    })

    assert.deepEqual(env.PATH.split(';').slice(0, 1), [LAYOUT.runtimeBin])
    assert.ok(env.PATH.includes('C:\\Windows\\System32'))
  })

  it('pins the prefix so user npm config cannot redirect the install', () => {
    const env = createManagedInstallEnv({
      layout: LAYOUT,
      baseEnv: { PATH: '/usr/bin' },
      platformName: 'linux',
    })

    assert.equal(env.npm_config_prefix, LAYOUT.root)
  })

  it('reports success when npm exits cleanly', async () => {
    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: () => createFakeChild({ stdout: 'added 1 package' }),
    })

    assert.equal(result.ok, true)
    assert.match(result.message, /@google\/gemini-cli/)
    assert.equal(result.output, 'added 1 package')
  })

  it('leva o pedido de revalidar a lista de versões até o comando do npm', async () => {
    const calls = []
    await installManagedPackage({
      npmPackage: '@anthropic-ai/claude-code@2.1.300',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      cacheDir: '/data/cli-cache/npm-registry-cache',
      preferOnline: true,
      spawn: (command, args) => {
        calls.push(args)
        return createFakeChild({ stdout: 'changed 2 packages' })
      },
    })

    assert.equal(calls.length, 1)
    assert.ok(calls[0].includes('--prefer-online'))
    assert.ok(!calls[0].includes('--prefer-offline'))
  })

  it('turns a non-zero exit into a readable failure', async () => {
    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: () => createFakeChild({ code: 1, stdout: 'ENOTFOUND registry' }),
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /Nao foi possivel instalar/)
    assert.match(result.output, /ENOTFOUND/)
  })

  it('builds a plain "npm view dist.integrity" query, without touching disk', () => {
    const args = createNpmViewIntegrityArgs({
      npmCliPath: '/opt/app/resources/npm/bin/npm-cli.js',
      npmPackage: '@anthropic-ai/claude-code@2.1.263',
    })

    assert.deepEqual(args, [
      '/opt/app/resources/npm/bin/npm-cli.js',
      'view',
      '--prefer-online',
      '@anthropic-ai/claude-code@2.1.263',
      'dist.integrity',
    ])
  })

  it('consulta os canais online e o hash da versão mais nova entre eles', async () => {
    const integrity = 'sha512-NWZdi/kxyjv/8EUGFupziGU38YyleugZRM4JXgY5XFH7FUmaFA33NZS2Bmq0HPazf7S3jJQQWsZ/jAK9jsrV3Q=='
    const calls = []

    const result = await resolveLatestManagedPackage({
      npmPackage: '@anthropic-ai/claude-code',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      platformName: 'linux',
      arch: 'arm64',
      spawn: (command, args) => {
        calls.push(args)
        return createFakeChild({
          stdout: args.includes('dist-tags')
            ? JSON.stringify(CANAIS_CLAUDE)
            : `${integrity}\n`,
        })
      },
    })

    assert.deepEqual(calls, [
      createNpmViewChannelsArgs({ npmCliPath: '/npm/bin/npm-cli.js', npmPackage: '@anthropic-ai/claude-code' }),
      // Uma consulta a mais, com todas as versões do binário desta plataforma.
      createNpmViewChannelsArgs({ npmCliPath: '/npm/bin/npm-cli.js', npmPackage: '@anthropic-ai/claude-code-linux-arm64' }),
      createNpmViewIntegrityArgs({ npmCliPath: '/npm/bin/npm-cli.js', npmPackage: '@anthropic-ai/claude-code@2.1.300' }),
    ])
    assert.deepEqual(
      { ok: result.ok, npmPackage: result.npmPackage, version: result.version, integrity: result.integrity },
      { ok: true, npmPackage: '@anthropic-ai/claude-code', version: '2.1.300', integrity },
    )
    assert.match(result.message, /canal next/)
  })

  it('falha legível quando o registry não devolve canal válido', async () => {
    const result = await resolveLatestManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: () => createFakeChild({ stdout: '{"latest":"não é versão"}' }),
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /canais inválidos/)
  })

  it('falha legível quando o hash da versão escolhida não vem', async () => {
    const result = await resolveLatestManagedPackage({
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: (command, args) =>
        createFakeChild({ stdout: args.includes('dist-tags') ? JSON.stringify(CANAIS_GEMINI) : 'sem hash' }),
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /hash/)
  })

  const HASH = 'sha512-NWZdi/kxyjv/8EUGFupziGU38YyleugZRM4JXgY5XFH7FUmaFA33NZS2Bmq0HPazf7S3jJQQWsZ/jAK9jsrV3Q=='
  // `atrasos[n]` é quanto a n-ésima consulta demora; `null` nunca responde.
  const consultarComAtrasos = async (atrasos, { codigo = 0 } = {}) => {
    const calls = []
    const result = await resolveLatestManagedPackage({
      // Sem binário à parte: só as duas consultas que estes testes contam.
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      timeoutMs: 200,
      killTree: async () => {},
      spawn: (command, args) => {
        const atraso = atrasos[calls.length]
        calls.push(args)
        const numero = calls.length
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        process.nextTick(() => child.stderr.emit('data', `npm verbose consulta ${numero}\n`))
        if (atraso !== null) {
          setTimeout(() => {
            child.stdout.emit('data', args.includes('dist-tags') ? JSON.stringify(CANAIS_CLAUDE) : `${HASH}\n`)
            child.emit('close', codigo)
          }, atraso ?? 0)
        }
        return child
      },
    })
    return { result, calls }
  }

  it('repete a consulta que passou do tempo, com uma janela maior', async () => {
    // A segunda demora mais que a primeira janela (200) e menos que a segunda (600).
    const { result, calls } = await consultarComAtrasos([null, 400, 0])

    assert.equal(result.ok, true, result.message)
    assert.equal(result.version, '2.1.300')
    assert.equal(result.retried, true)
    assert.equal(calls.length, 3)
    assert.deepEqual(calls[1], calls[0])
    // O que o npm morto dizia, e não o da repetição que respondeu.
    assert.equal(result.stalledLog, 'npm verbose consulta 1')
  })

  it('não mistura o que o npm escreve no stderr com a resposta', async () => {
    let loglevel
    const result = await resolveLatestManagedPackage({
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: (command, args, options) => {
        loglevel = options.env.npm_config_loglevel
        const child = createFakeChild({
          stdout: args.includes('dist-tags') ? JSON.stringify(CANAIS_CLAUDE) : `${HASH}\n`,
        })
        process.nextTick(() => child.stderr.emit('data', 'npm warn Unknown user config "shamefully-hoist".\n'))
        return child
      },
    })

    assert.equal(result.ok, true, result.message)
    assert.equal(result.integrity, HASH)
    assert.equal(loglevel, 'verbose')
  })

  it('repete também a consulta do hash', async () => {
    const { result, calls } = await consultarComAtrasos([0, null, 0])

    assert.equal(result.ok, true, result.message)
    assert.equal(result.retried, true)
    assert.equal(calls.length, 3)
  })

  it('desiste depois da segunda consulta sem resposta', async () => {
    const { result, calls } = await consultarComAtrasos([null, null])

    assert.equal(result.ok, false)
    assert.match(result.message, /tempo limite/)
    assert.equal(calls.length, 2)
  })

  it('não repete consulta que falhou por erro do npm', async () => {
    const { result, calls } = await consultarComAtrasos([0], { codigo: 1 })

    assert.equal(result.ok, false)
    assert.equal(calls.length, 1)
  })
})

// Canais reais medidos no registry em 14/10/2026 (o Codex resumido: ele publica
// também um canal por plataforma para cada versão).
const CANAIS_CLAUDE = { stable: '2.1.287', latest: '2.1.299', next: '2.1.300' }
const CANAIS_GEMINI = {
  false: '0.42.0-nightly.20260512.g11a9edc80',
  nightly: '0.65.0-nightly.20261014.g42c518220',
  preview: '0.65.0-preview.0',
  latest: '0.64.0',
  'staging-tmp': '0.65.0-nightly.20261014.g42c518220',
}
// Datas reais de publicação (registry, 14/10/2026). A 0.64.0 saiu depois da preview.
const DATAS_GEMINI = {
  '0.42.0-nightly.20260512.g11a9edc80': '2026-05-12T18:26:43.837Z',
  '0.64.0': '2026-10-13T20:48:24.183Z',
  '0.65.0-preview.0': '2026-10-13T20:31:28.212Z',
  '0.65.0-nightly.20261014.g42c518220': '2026-10-14T01:33:01.285Z',
}
const CANAIS_CODEX = {
  beta: '0.1.2505172116',
  native: '0.1.2505291658',
  latest: '0.162.1',
  'win32-x64': '0.162.1-win32-x64',
  alpha: '0.163.0-alpha.11',
  'alpha-win32-x64': '0.163.0-alpha.11-win32-x64',
  'alpha-linux-arm64': '0.163.0-alpha.11-linux-arm64',
  'release-0.162.0-alpha.17.2-alpha-darwin-arm64': '0.162.0-alpha.17.2-darwin-arm64',
}

// O que o instalador, o uv e os logins leem de volta: mensagens, saída misturada e linhas ao vivo.
describe('runCommand com processo de verdade', () => {
  async function roda(codigo, extra = {}) {
    const linhas = []
    const result = await runCommand({
      command: process.execPath,
      args: ['-e', codigo],
      env: process.env,
      cwd: os.tmpdir(),
      spawn: require('cross-spawn'),
      platformName: process.platform,
      timeoutMs: 60_000,
      onLog: (texto) => linhas.push(texto),
      successMessage: 'Instalado.',
      failureMessage: 'Não instalou.',
      ...extra,
    })
    return { result, log: linhas.join('') }
  }
  const PARADO = "process.stdout.write('subindo\\n'); setInterval(() => {}, 1000)"

  it('mistura stdout e stderr na ordem em que chegam, no log ao vivo e no resultado', async () => {
    const { result, log } = await roda(
      "process.stdout.write('um\\n'); setTimeout(() => { process.stderr.write('aviso\\n'); setTimeout(() => process.stdout.write('dois\\n'), 200) }, 200)",
    )
    assert.equal(log, 'um\naviso\ndois\n')
    assert.deepEqual(result, { ok: true, message: 'Instalado.', output: 'um\naviso\ndois', stdout: 'um\ndois', stderr: 'aviso' })
  })

  it('código diferente de zero vai para a mensagem', async () => {
    const { result } = await roda("process.stderr.write('deu ruim\\n'); process.exitCode = 3")
    assert.deepEqual(result, { ok: false, message: 'Não instalou. (codigo 3)', output: 'deu ruim', stdout: '', stderr: 'deu ruim' })
  })

  it('guarda o fim da saída, com o limite pedido por quem chama', async () => {
    const longo = "process.stdout.write('x'.repeat(20000))"
    assert.equal((await roda(longo)).result.output.length, 12000)
    assert.equal((await roda(longo, { outputLimit: 30000 })).result.stdout.length, 20000)
  })

  it('prazo e cancelamento devolvem o que já tinha saído', async () => {
    const parcial = { ok: false, output: 'subindo', stdout: 'subindo', stderr: '' }
    assert.deepEqual((await roda(PARADO, { timeoutMs: 5000 })).result, {
      ...parcial,
      timedOut: true,
      message: 'Não instalou. A instalacao passou do tempo limite.',
    })

    const controller = new AbortController()
    const cancelado = await roda(PARADO, { signal: controller.signal, onLog: () => controller.abort() })
    assert.deepEqual(cancelado.result, { ...parcial, cancelled: true, message: 'Não instalou. A instalacao foi cancelada.' })

    const antes = await roda(PARADO, { signal: controller.signal, spawn: () => assert.fail('não deveria nascer') })
    assert.deepEqual(antes.result, { ok: false, cancelled: true, message: 'Não instalou. A instalacao foi cancelada.', output: '' })
  })

  it('executável que não existe volta com o errorCode', async () => {
    const { result } = await roda('', { command: path.join(os.tmpdir(), 'nao-existe', 'npm') })
    assert.equal(result.ok, false)
    assert.equal(result.errorCode, 'ENOENT')
    assert.match(result.message, /^Não instalou\. spawn .*ENOENT$/)
  })

  it('acento partido entre dois pedaços chega inteiro', async () => {
    const { result, log } = await roda(
      'process.stdout.write(Buffer.from([0xc3])); setTimeout(() => process.stdout.write(Buffer.from([0xa3])), 200)',
    )
    assert.equal(log, 'ã')
    assert.equal(result.stdout, 'ã')
  })
})

describe('chooseNewestPublishedVersion', () => {
  it('pega o pré-lançamento mais novo do Claude (next)', () => {
    assert.deepEqual(chooseNewestPublishedVersion(CANAIS_CLAUDE), { version: '2.1.300', tag: 'next' })
  })

  it('pega a nightly do Gemini: dentro da maior versão principal vale a publicada por último', () => {
    assert.deepEqual(chooseNewestPublishedVersion(CANAIS_GEMINI, DATAS_GEMINI), {
      version: '0.65.0-nightly.20261014.g42c518220',
      tag: 'nightly',
    })
  })

  it('a escolha não depende da ordem em que o registry lista os canais', () => {
    const entradas = Object.entries(CANAIS_GEMINI)
    for (const ordem of [entradas, [...entradas].reverse(), [entradas[2], entradas[1], entradas[3], entradas[0], entradas[4]]]) {
      assert.deepEqual(chooseNewestPublishedVersion(Object.fromEntries(ordem), DATAS_GEMINI)?.version, '0.65.0-nightly.20261014.g42c518220')
    }
  })

  it('a estável publicada depois da preview não vence: a versão principal dela é menor', () => {
    const semNightly = { latest: '0.64.0', preview: '0.65.0-preview.0' }
    assert.deepEqual(chooseNewestPublishedVersion(semNightly, DATAS_GEMINI), {
      version: '0.65.0-preview.0',
      tag: 'preview',
    })
  })

  it('sem as datas vale o semver dentro da mesma versão principal', () => {
    assert.deepEqual(chooseNewestPublishedVersion(CANAIS_GEMINI), { version: '0.65.0-preview.0', tag: 'preview' })
  })

  it('pega o alpha do Codex e nunca um pacote de plataforma, mesmo que ele ordene acima', () => {
    assert.deepEqual(chooseNewestPublishedVersion(CANAIS_CODEX), { version: '0.163.0-alpha.11', tag: 'alpha' })
  })

  it('sem canal válido não inventa versão', () => {
    assert.equal(chooseNewestPublishedVersion({}), null)
    assert.equal(chooseNewestPublishedVersion({ latest: 'x' }), null)
    assert.equal(chooseNewestPublishedVersion(null), null)
  })

  it('confirms integrity when the registry hash matches the manifest', async () => {
    const result = await verifyManagedPackageIntegrity({
      npmPackage: '@google/gemini-cli@0.58.0',
      expectedIntegrity: 'sha512-abc==',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      env: {},
      cwd: LAYOUT.root,
      spawn: () => createFakeChild({ stdout: 'sha512-abc==\n' }),
    })

    assert.equal(result.ok, true)
    assert.equal(result.output, 'sha512-abc==')
  })

  it('refuses a diverging hash instead of trusting the registry blindly', async () => {
    const result = await verifyManagedPackageIntegrity({
      npmPackage: '@google/gemini-cli@0.58.0',
      expectedIntegrity: 'sha512-abc==',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      env: {},
      cwd: LAYOUT.root,
      spawn: () => createFakeChild({ stdout: 'sha512-outro==\n' }),
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /divergiu do manifesto/)
    assert.equal(result.output, 'sha512-outro==')
  })

  it('never spawns npm install when the pinned hash diverges', async () => {
    const spawnCalls = []
    const spawn = (command, args) => {
      spawnCalls.push(args[1]) // 'view' ou 'install'
      return createFakeChild({ stdout: 'sha512-outro==\n' })
    }

    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli@0.58.0',
      expectedIntegrity: 'sha512-abc==',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn,
    })

    assert.equal(result.ok, false)
    assert.deepEqual(spawnCalls, ['view'])
  })

  it('installs normally when the pinned hash matches, checking before installing', async () => {
    const spawnCalls = []
    const spawn = (command, args) => {
      const stdout = args[1] === 'view' ? 'sha512-abc==\n' : 'added 1 package'
      spawnCalls.push(args[1])
      return createFakeChild({ stdout })
    }

    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli@0.58.0',
      expectedIntegrity: 'sha512-abc==',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn,
      readInstalledVersion: () => '0.58.0',
    })

    assert.equal(result.ok, true)
    assert.deepEqual(spawnCalls, ['view', 'install'])
  })

  it('recusa a instalação quando a versão que ficou no disco não é a pedida', async () => {
    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli@0.58.0',
      expectedIntegrity: 'sha512-abc==',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: (command, args) =>
        createFakeChild({ stdout: args[1] === 'view' ? 'sha512-abc==\n' : 'added 1 package' }),
      readInstalledVersion: () => '0.59.0',
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /0\.59\.0.*0\.58\.0/)
  })

  it('lê a versão instalada do package.json da pasta gerenciada', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-installed-'))
    try {
      fs.mkdirSync(path.join(root, '@google', 'gemini-cli'), { recursive: true })
      fs.writeFileSync(path.join(root, '@google', 'gemini-cli', 'package.json'), '{"version":"0.58.0"}')
      assert.equal(readInstalledPackageVersion({ nodeModules: root }, '@google/gemini-cli'), '0.58.0')
      assert.equal(readInstalledPackageVersion({ nodeModules: root }, 'ausente'), null)
    } finally {
      fs.rmSync(root, { recursive: true, force: true })
    }
  })

  it('skips the hash check for a package outside the manifest (no expectedIntegrity)', async () => {
    const spawnCalls = []
    const spawn = (command, args) => {
      spawnCalls.push(args[1])
      return createFakeChild({ stdout: 'added 1 package' })
    }

    const result = await installManagedPackage({
      npmPackage: '@google/gemini-cli',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn,
    })

    assert.equal(result.ok, true)
    assert.deepEqual(spawnCalls, ['install'])
  })

  it('gives up after the timeout instead of hanging the setup forever, matando a ARVORE do processo (nao so o npm)', async () => {
    const killTreeCalls = []
    const result = await installManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      timeoutMs: 5,
      spawn: () => {
        const child = new EventEmitter()
        child.pid = 4242
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.kill = () => assert.fail('o timeout deveria matar pela arvore (killTree), nao por child.kill direto')
        return child
      },
      killTree: async (options) => {
        killTreeCalls.push(options)
      },
    })

    assert.equal(result.ok, false)
    assert.match(result.message, /tempo limite/)
    // Estruturado, para o retry e o smoke não adivinharem o motivo pelo texto.
    assert.equal(result.timedOut, true)
    assert.notEqual(result.cancelled, true)
    assert.deepEqual(killTreeCalls, [{ pid: 4242, platformName: killTreeCalls[0]?.platformName }])
  })

  it('o executável que nem abre volta com o errorCode, para não ser confundido com falha de rede', async () => {
    const result = await installManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      spawn: () => {
        const child = new EventEmitter()
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        setImmediate(() => child.emit('error', Object.assign(new Error('spawn /opt/app/felixo ENOENT'), { code: 'ENOENT' })))
        return child
      },
    })

    assert.equal(result.ok, false)
    assert.equal(result.errorCode, 'ENOENT')
    assert.equal(result.timedOut, undefined)
  })

  // Nasce com `detached: true` no POSIX: é o que torna o processo lider de um
  // grupo proprio, que `killProcessTree` consegue matar por inteiro (`process.kill(-pid)`).
  // No Windows isso nao importa — o `killProcessTree` la usa `taskkill /T`, que nao
  // depende de grupo de processo nenhum — entao o spawn continua sem `detached` la.
  it('spawna detached no POSIX para o kill de grupo alcancar os netos; nao no Windows', () => {
    for (const [platformName, esperado] of [['linux', true], ['darwin', true], ['win32', false]]) {
      let spawnOptions
      void installManagedPackage({
        npmPackage: '@openai/codex',
        npmCliPath: '/npm/bin/npm-cli.js',
        nodeExecutable: '/opt/app/felixo',
        layout: LAYOUT,
        platformName,
        spawn: (command, args, options) => {
          spawnOptions = options
          return createFakeChild({ stdout: 'ok' })
        },
      })

      assert.equal(spawnOptions.detached, esperado, `platformName=${platformName}`)
    }
  })

  it('a instalacao ja cancelada nem chega a nascer o processo', async () => {
    const controller = new AbortController()
    controller.abort()
    let spawnFoiChamado = false

    const result = await installManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      signal: controller.signal,
      spawn: () => {
        spawnFoiChamado = true
        return createFakeChild({ stdout: 'ok' })
      },
    })

    assert.equal(spawnFoiChamado, false)
    assert.equal(result.ok, false)
    assert.equal(result.cancelled, true)
    assert.match(result.message, /cancelada/)
  })

  it('cancelar no meio da instalacao mata a arvore do processo e devolve cancelled:true', async () => {
    const controller = new AbortController()
    const killTreeCalls = []

    const promessa = installManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      signal: controller.signal,
      spawn: () => {
        const child = new EventEmitter()
        child.pid = 9911
        child.stdout = new EventEmitter()
        child.stderr = new EventEmitter()
        child.kill = () => assert.fail('cancelamento deveria matar pela arvore (killTree)')
        return child
      },
      killTree: async (options) => {
        killTreeCalls.push(options)
      },
    })

    controller.abort()
    const result = await promessa

    assert.equal(result.ok, false)
    assert.equal(result.cancelled, true)
    assert.match(result.message, /cancelada/)
    assert.deepEqual(killTreeCalls.map((call) => call.pid), [9911])
  })

  // Caso real do POSIX, visto no CI (macOS e Ubuntu, 21/10/2026): o `killProcessTree`
  // manda SIGTERM no grupo, o npm morre NA HORA e o `close` chega enquanto ele ainda
  // espera os 2 s antes do SIGKILL. Quem resolvia era o `close`, com "(codigo null)" e
  // sem `cancelled`, e antes de a árvore terminar de morrer. Quem mata a árvore é quem
  // resolve, com o motivo certo e só depois do kill.
  describe('quando o processo fecha durante o kill da arvore', () => {
    function createClosingChild(pid) {
      const child = new EventEmitter()
      child.pid = pid
      child.stdout = new EventEmitter()
      child.stderr = new EventEmitter()
      return child
    }

    async function installKilledBy({ timeoutMs, abort }) {
      const controller = new AbortController()
      const events = []
      let child

      const promessa = installManagedPackage({
        npmPackage: '@openai/codex',
        npmCliPath: '/npm/bin/npm-cli.js',
        nodeExecutable: '/opt/app/felixo',
        layout: LAYOUT,
        signal: controller.signal,
        ...(timeoutMs ? { timeoutMs } : {}),
        spawn: () => {
          child = createClosingChild(7001)
          return child
        },
        killTree: async () => {
          events.push('kill-comecou')
          child.emit('close', null) // o SIGTERM derrubou o npm; a graça de 2 s ainda corre
          await new Promise((resolve) => setTimeout(resolve, 20))
          events.push('kill-terminou')
        },
      })

      if (abort) controller.abort()
      const result = await promessa
      events.push('resolveu')
      return { result, events }
    }

    it('cancelar devolve cancelled:true e so resolve depois de o kill terminar', async () => {
      const { result, events } = await installKilledBy({ abort: true })

      assert.equal(result.ok, false)
      assert.equal(result.cancelled, true)
      assert.match(result.message, /cancelada/)
      assert.deepEqual(events, ['kill-comecou', 'kill-terminou', 'resolveu'])
    })

    it('o tempo limite diz que passou do tempo, nao "codigo null", e so resolve depois de o kill terminar', async () => {
      const { result, events } = await installKilledBy({ timeoutMs: 5 })

      assert.equal(result.ok, false)
      assert.notEqual(result.cancelled, true)
      assert.match(result.message, /tempo limite/)
      assert.doesNotMatch(result.message, /codigo/)
      assert.deepEqual(events, ['kill-comecou', 'kill-terminou', 'resolveu'])
    })

    it('um killTree que rejeita nao deixa a instalacao pendurada para sempre', async () => {
      const controller = new AbortController()
      const promessa = installManagedPackage({
        npmPackage: '@openai/codex',
        npmCliPath: '/npm/bin/npm-cli.js',
        nodeExecutable: '/opt/app/felixo',
        layout: LAYOUT,
        signal: controller.signal,
        spawn: () => createClosingChild(7002),
        killTree: async () => {
          throw new Error('taskkill nao existe')
        },
      })

      controller.abort()
      const result = await promessa

      assert.equal(result.cancelled, true)
    })
  })

  it('cancelar DEPOIS que a instalacao ja terminou nao muda o resultado (nao ha corrida)', async () => {
    const controller = new AbortController()
    const killTreeCalls = []

    const result = await installManagedPackage({
      npmPackage: '@openai/codex',
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      signal: controller.signal,
      spawn: () => createFakeChild({ stdout: 'added 1 package' }),
      killTree: async (options) => {
        killTreeCalls.push(options)
      },
    })

    controller.abort() // depois do close: o listener de abort já foi removido

    assert.equal(result.ok, true)
    assert.deepEqual(killTreeCalls, [])
  })
})

// Respostas gravadas do registry em 22/12/2026. O Codex publica o pacote principal
// primeiro e o binário de cada plataforma minutos depois, como versão do mesmo pacote.
// O app instalou a alpha.24 às 08:56:35, 24 s antes de o binário do Windows existir.
const DATAS_CODEX_22_12 = {
  '0.179.0-darwin-x64': '2026-12-17T23:01:40.683Z',
  '0.179.0-win32-x64': '2026-12-17T23:01:57.428Z',
  '0.179.0': '2026-12-17T23:07:06.769Z',
  // Única entrada que não é gravada: um canal `release-*` da mesma versão principal, como o
  // Codex teve na 0.179.0. Olhar só os canais rebaixaria quem já está na alpha.23 para ela.
  '0.180.0-alpha.5.1': '2026-12-19T00:00:00.000Z',
  '0.180.0-alpha.5.1-win32-x64': '2026-12-19T00:01:00.000Z',
  '0.180.0-alpha.23': '2026-12-22T07:30:13.595Z',
  '0.180.0-alpha.23-win32-x64': '2026-12-22T07:34:50.992Z',
  '0.180.0-alpha.23-darwin-x64': '2026-12-22T08:22:47.592Z',
  '0.180.0-alpha.24': '2026-12-22T08:53:06.877Z',
  '0.180.0-alpha.24-darwin-x64': '2026-12-22T08:54:55.820Z',
  '0.180.0-alpha.24-win32-x64': '2026-12-22T08:56:59.016Z',
}
const CANAIS_CODEX_22_12 = {
  latest: '0.179.0',
  'release-0.180.0-alpha.5.1-alpha': '0.180.0-alpha.5.1',
  alpha: '0.180.0-alpha.24',
}
const DATAS_CLAUDE_22_12 = {
  '2.1.352': '2026-12-17T15:32:57.374Z',
  '2.1.354': '2026-12-21T18:16:34.665Z',
  '2.1.355': '2026-12-22T05:44:20.272Z',
}
const DATAS_CLAUDE_WINDOWS_22_12 = {
  '2.1.352': '2026-12-17T15:32:15.168Z',
  '2.1.354': '2026-12-21T18:21:31.792Z',
  '2.1.355': '2026-12-22T05:48:31.607Z',
}

describe('versão cujo binário desta plataforma ainda não saiu', () => {
  const HASH = 'sha512-NWZdi/kxyjv/8EUGFupziGU38YyleugZRM4JXgY5XFH7FUmaFA33NZS2Bmq0HPazf7S3jJQQWsZ/jAK9jsrV3Q=='
  /** O que o registry tinha publicado naquele instante. */
  const ate = (datas, instante) => Object.fromEntries(Object.entries(datas).filter(([, data]) => data <= instante))

  async function resolver({ npmPackage, instante, platformName = 'win32', arch = 'x64', registro }) {
    const consultas = []
    const result = await resolveLatestManagedPackage({
      npmPackage,
      npmCliPath: '/npm/bin/npm-cli.js',
      nodeExecutable: '/opt/app/felixo',
      layout: LAYOUT,
      platformName,
      arch,
      spawn: (command, args) => {
        const pacote = args[3]
        consultas.push(pacote)
        if (args.includes('dist.integrity')) return createFakeChild({ stdout: `${HASH}\n` })
        const { canais = {}, datas } = registro[pacote]
        return createFakeChild({
          stdout: JSON.stringify({ 'dist-tags': canais, ...(datas ? { time: ate(datas, instante) } : {}) }),
        })
      },
    })
    return { ...result, consultas }
  }

  const codex = (instante, platformName, arch) =>
    resolver({
      npmPackage: '@openai/codex',
      instante,
      platformName,
      arch,
      registro: { '@openai/codex': { canais: CANAIS_CODEX_22_12, datas: DATAS_CODEX_22_12 } },
    })

  it('às 08:56:35 o Codex do Windows fica na alpha.23, a mais nova completa', async () => {
    const result = await codex('2026-12-22T08:56:35.000Z')

    assert.equal(result.ok, true, result.message)
    assert.equal(result.version, '0.180.0-alpha.23')
    assert.equal(result.publishingVersion, '0.180.0-alpha.24')
    assert.match(result.message, /0\.180\.0-alpha\.24 ainda está sem o binário de win32-x64/)
    // Nenhuma consulta por versão: a lista de canais e o hash da escolhida.
    assert.deepEqual(result.consultas, ['@openai/codex', '@openai/codex@0.180.0-alpha.23'])
  })

  it('na verificação seguinte, com o binário publicado, pega a alpha.24', async () => {
    const result = await codex('2026-12-22T08:57:00.000Z')

    assert.equal(result.version, '0.180.0-alpha.24')
    assert.equal(result.publishingVersion, undefined)
  })

  it('cada plataforma espera só o binário dela', async () => {
    const noMesmoInstante = '2026-12-22T08:56:35.000Z'
    assert.equal((await codex(noMesmoInstante, 'darwin', 'x64')).version, '0.180.0-alpha.24')
    // Às 08:00 o Mac Intel ainda não tinha nem a alpha.23, que demorou 52 min.
    const datas = Object.fromEntries(
      Object.entries(DATAS_CODEX_22_12).filter(([versao]) => !versao.startsWith('0.180.0-alpha.24')),
    )
    const mac = await resolver({
      npmPackage: '@openai/codex',
      instante: '2026-12-22T08:00:00.000Z',
      platformName: 'darwin',
      registro: { '@openai/codex': { canais: { latest: '0.179.0', alpha: '0.180.0-alpha.23' }, datas } },
    })
    assert.equal(mac.version, '0.179.0')
    assert.equal(mac.publishingVersion, '0.180.0-alpha.23')
  })

  it('o Claude publica o binário num pacote separado: uma consulta a mais, não uma por versão', async () => {
    const registro = {
      '@anthropic-ai/claude-code': {
        canais: { stable: '2.1.352', latest: '2.1.355', next: '2.1.355' },
        datas: DATAS_CLAUDE_22_12,
      },
      '@anthropic-ai/claude-code-win32-x64': { datas: DATAS_CLAUDE_WINDOWS_22_12 },
    }
    const claude = (instante) => resolver({ npmPackage: '@anthropic-ai/claude-code', instante, registro })

    const antes = await claude('2026-12-22T05:46:00.000Z')
    assert.equal(antes.version, '2.1.354')
    assert.equal(antes.publishingVersion, '2.1.355')
    assert.deepEqual(antes.consultas, [
      '@anthropic-ai/claude-code',
      '@anthropic-ai/claude-code-win32-x64',
      '@anthropic-ai/claude-code@2.1.354',
    ])

    const depois = await claude('2026-12-22T05:49:00.000Z')
    assert.equal(depois.version, '2.1.355')
    assert.equal(depois.publishingVersion, undefined)
  })

  it('registry que não informa as datas não segura a atualização', async () => {
    const result = await resolver({
      npmPackage: '@openai/codex',
      registro: { '@openai/codex': { canais: CANAIS_CODEX_22_12 } },
    })

    assert.equal(result.version, '0.180.0-alpha.24')
    assert.equal(result.publishingVersion, undefined)
  })
})
