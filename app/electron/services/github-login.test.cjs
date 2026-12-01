'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { createGithubLogin } = require('./github-login.cjs')

const SAIDA_DO_GH = [
  '! One-time code (ABCD-1234) copied to clipboard',
  'Open this URL to continue in your web browser: https://github.com/login/device',
].join('\n')

function montar({ usuario = { login: 'ana', id: 42, name: 'Ana', avatar_url: 'https://a/x.png' }, outrasContas = [], globalAtual = null, loginResultado = { ok: true } } = {}) {
  const chamadas = []
  const removidas = []
  const atualizacoes = []
  const abertas = []
  const codigos = []
  const estado = { global: globalAtual, abortou: false }

  const cliAccounts = {
    create: (dados) => {
      chamadas.push(['create', dados])
      return { id: 'nova', providerId: 'github' }
    },
    list: () => [{ id: 'nova' }, ...outrasContas],
    update: (id, patch) => atualizacoes.push([id, patch]),
    remove: (id, opcoes) => {
      removidas.push([id, opcoes])
      return { removed: true, sessions: [] }
    },
  }
  const githubSessions = {
    list: () => [{ id: 'nova', login: 'ana' }, { id: 'x', login: 'bia' }],
    getGlobalSessionId: () => estado.global,
    setGlobalSessionId: (id) => { estado.global = id },
  }
  const processos = []

  const spawn = (comando, args, opcoes) => {
    const filho = new EventEmitter()
    filho.stdout = new EventEmitter()
    filho.stderr = new EventEmitter()
    // Divide no meio para provar que o código é achado entre pedaços.
    queueMicrotask(() => {
      filho.stderr.emit('data', Buffer.from(SAIDA_DO_GH.slice(0, 20)))
      filho.stderr.emit('data', Buffer.from(SAIDA_DO_GH.slice(20)))
    })
    return filho
  }

  const login = createGithubLogin({
    cliAccounts,
    githubSessions,
    resolveGhPath: async () => 'C:\\Program Files\\GitHub CLI\\gh.exe',
    getProfileDir: (id) => `C:\\dados\\${id}`,
    openExternalUrl: (url) => abertas.push(url),
    runCommand: async (opcoes) => {
      processos.push(opcoes)
      if (opcoes.args[0] === 'auth' && opcoes.args[1] === 'login') {
        // O spawn instrumentado do módulo é exercitado de verdade.
        opcoes.spawn('gh', opcoes.args, { env: opcoes.env })
        await new Promise((resolve) => setTimeout(resolve, 5))
        return loginResultado
      }
      if (opcoes.args[0] === 'api') return { ok: true, stdout: JSON.stringify(usuario) }
      return { ok: true }
    },
    spawn,
    baseEnv: { PATH: 'C:\\bin', GH_TOKEN: 'segredo', github_token: 'outro' },
    platform: 'win32',
  })
  return { login, chamadas, removidas, atualizacoes, abertas, codigos, estado, processos }
}

test('entrar: extrai o código, abre o navegador uma vez e grava a conta', async () => {
  const ctx = montar()
  const resultado = await ctx.login.entrar({ onCode: (p) => ctx.codigos.push(p) })

  assert.equal(resultado.ok, true)
  assert.deepEqual(ctx.codigos, [{ code: 'ABCD-1234', url: 'https://github.com/login/device' }])
  assert.deepEqual(ctx.abertas, ['https://github.com/login/device'])
  const [id, patch] = ctx.atualizacoes[0]
  assert.equal(id, 'nova')
  assert.equal(patch.githubLogin, 'ana')
  assert.equal(patch.commitEmail, '42+ana@users.noreply.github.com')
  assert.equal(patch.commitName, 'Ana')
  assert.equal(ctx.estado.global, 'nova', 'primeira sessão vira a global')
})

test('entrar: não troca a global que já existe', async () => {
  const ctx = montar({ globalAtual: 'x' })
  await ctx.login.entrar()
  assert.equal(ctx.estado.global, 'x')
})

test('entrar: ambiente com pasta própria, gitconfig descartável e sem token; args seguros', async () => {
  const ctx = montar()
  await ctx.login.entrar()
  const processo = ctx.processos.find((p) => p.args?.[0] === 'auth')
  assert.equal(processo.env.GH_CONFIG_DIR, 'C:\\dados\\nova')
  assert.match(processo.env.GIT_CONFIG_GLOBAL, /^C:\\dados\\nova[\\/]gitconfig-descartavel$/)
  assert.equal(processo.env.GH_PROMPT_DISABLED, '1')
  assert.equal(processo.env.GH_TOKEN, undefined)
  assert.equal(processo.env.github_token, undefined)
  assert.equal(processo.env.PATH, 'C:\\bin')
  assert.ok(processo.args.includes('--insecure-storage'))
  assert.ok(processo.args.includes('--web'))
  assert.ok(processo.args.includes('workflow'))
})

test('entrar: githubId repetido remove a conta nova e falha', async () => {
  const ctx = montar({ outrasContas: [{ id: 'velha', githubId: '42' }] })
  const resultado = await ctx.login.entrar()
  assert.equal(resultado.ok, false)
  assert.match(resultado.message, /já está conectada/)
  assert.deepEqual(ctx.removidas, [['nova', { confirmed: true }]])
  assert.equal(ctx.atualizacoes.length, 0)
})

test('entrar: cancelamento remove a conta pela metade', async () => {
  const ctx = montar({ loginResultado: { ok: false, cancelled: true } })
  const resultado = await ctx.login.entrar()
  assert.equal(resultado.ok, false)
  assert.equal(resultado.cancelled, true)
  assert.deepEqual(ctx.removidas, [['nova', { confirmed: true }]])
})

test('entrar: prazo esgotado remove a conta pela metade', async () => {
  const ctx = montar({ loginResultado: { ok: false, timedOut: true } })
  const resultado = await ctx.login.entrar()
  assert.match(resultado.message, /5 minutos/)
  assert.equal(ctx.removidas.length, 1)
})

test('entrar: sem gh recusa sem criar conta', async () => {
  const ctx = montar()
  const login = createGithubLogin({
    cliAccounts: { create: () => assert.fail('não deve criar') },
    githubSessions: {},
    resolveGhPath: async () => null,
  })
  const resultado = await login.entrar()
  assert.equal(resultado.ok, false)
  assert.match(resultado.message, /não está instalado/)
  void ctx
})

test('sair: pede confirmação quando há terminais vivos e não roda o logout', async () => {
  const ctx = montar()
  const cliAccounts = {
    remove: () => ({ removed: false, requiresConfirmation: true, sessions: [{ sessionId: 's', cwd: null }] }),
  }
  const comandos = []
  const login = createGithubLogin({
    cliAccounts,
    githubSessions: { list: () => [{ id: 'nova', login: 'ana' }], getGlobalSessionId: () => null },
    resolveGhPath: async () => 'gh',
    getProfileDir: (id) => id,
    runCommand: async (o) => { comandos.push(o); return { ok: true } },
  })
  const resultado = await login.sair('nova', {})
  assert.equal(resultado.requiresConfirmation, true)
  assert.equal(comandos.length, 0)
  void ctx
})

test('sair confirmado: roda o logout, apaga mesmo se ele falhar e limpa a global', async () => {
  const removidas = []
  const estado = { global: 'nova' }
  const comandos = []
  const login = createGithubLogin({
    cliAccounts: { remove: (id, o) => { removidas.push([id, o]); return { removed: true, sessions: [] } } },
    githubSessions: {
      list: () => [{ id: 'nova', login: 'ana' }],
      getGlobalSessionId: () => estado.global,
      setGlobalSessionId: (id) => { estado.global = id },
    },
    resolveGhPath: async () => 'gh',
    getProfileDir: (id) => `d/${id}`,
    runCommand: async (o) => { comandos.push(o); throw new Error('logout quebrou') },
  })
  const resultado = await login.sair('nova', { confirmed: true, acknowledgedSessionIds: ['s'] })
  assert.equal(resultado.ok, true)
  assert.deepEqual(comandos[0].args, ['auth', 'logout', '--hostname', 'github.com', '--user', 'ana'])
  assert.equal(comandos[0].env.GH_CONFIG_DIR, 'd/nova')
  assert.deepEqual(removidas, [['nova', { confirmed: true, acknowledgedSessionIds: ['s'] }]])
  assert.equal(estado.global, null)
})

test('instalarGh: winget só no Windows; fora dele devolve o endereço', async () => {
  const comandos = []
  let invalidou = 0
  const montarLogin = (platform) =>
    createGithubLogin({
      runCommand: async (o) => { comandos.push(o); return { ok: true } },
      invalidateGhPath: () => { invalidou += 1 },
      platform,
    })

  const linux = await montarLogin('linux').instalarGh()
  assert.equal(linux.ok, false)
  assert.match(linux.message, /cli\.github\.com/)
  assert.equal(comandos.length, 0)

  const win = await montarLogin('win32').instalarGh()
  assert.equal(win.ok, true)
  assert.equal(comandos[0].command, 'winget')
  assert.ok(comandos[0].args.includes('GitHub.cli'))
  assert.equal(invalidou, 1)
})
