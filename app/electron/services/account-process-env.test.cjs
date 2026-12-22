'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Painel × terminal: para uma conta com perfil, todo processo auxiliar que
 * mede ou confere a conta (login e uso do painel, uso ao vivo do Claude,
 * /status e app-server do Codex) nasce com o MESMO ambiente do terminal dela
 * (decisão do Felipe, 12/11/2026: "o que é conferido é o que será lançado").
 * O Login do sistema continua com o ambiente da pessoa, chaves incluídas.
 *
 * Cada lado é capturado no ponto de chamada real, com o spawn trocado por um
 * dublê: nada roda CLI de verdade.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const { createAccountCliEnv, createCliEnv } = require('./cli-process-manager.cjs')
const { buildAccountProcessEnv } = require('./cli-account-profiles.cjs')
const { createCliAccountStore } = require('./cli-account-store.cjs')
const { PtyProcessManager } = require('./pty-process-manager.cjs')
const { collectProviderSnapshot } = require('./agent-usage-service.cjs')
const { createClaudeUsageQuery } = require('./claude-usage-query.cjs')
const { createCodexStatusScreenQuery } = require('./codex-status-screen.cjs')
const { runCodexAppServerSession } = require('./codex-app-server-client.cjs')
const { getAdapter } = require('../core/platform/index.cjs')

const SENTINELAS = {
  OPENAI_API_KEY: 'sk-sentinela-openai',
  CODEX_API_KEY: 'sk-sentinela-codex',
  ANTHROPIC_API_KEY: 'sk-ant-sentinela',
  GEMINI_API_KEY: 'sentinela-gemini',
}

/** Troca variáveis do processo durante o teste e devolve quem as restaura. */
function withProcessEnv(values) {
  const previous = Object.fromEntries(Object.keys(values).map((name) => [name, process.env[name]]))
  for (const [name, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
  return () => {
    for (const [name, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[name]
      else process.env[name] = value
    }
  }
}

function fakePty() {
  return { pid: 1, onData() {}, onExit() {}, write() {}, resize() {}, kill() {} }
}

/** Ambiente com que o terminal da conta nasce, pelo PtyProcessManager. */
function terminalEnv(store, account) {
  const calls = []
  const manager = new PtyProcessManager({
    spawnPty: (file, args, options) => {
      calls.push(options.env)
      return fakePty()
    },
    validateAccount: (accountId, providerId) => store.validateAccount(accountId, providerId),
    buildAccountEnv: (accountId, providerId) => store.buildEnv(accountId, providerId),
  })
  try {
    manager.spawn(`terminal-${account.providerId}`, { command: account.providerId, accountId: account.id })
  } finally {
    manager.killAll({ force: true })
  }
  // A identidade do terminal (felixo github pedir) e a ponte com o editor (só do Claude) são só do PTY;
  // o resto do ambiente deve bater.
  const { FELIXO_TERMINAL_ID: _terminalId, CLAUDE_CODE_AUTO_CONNECT_IDE: ponte, ...env } = calls[0]
  assert.equal(ponte, account.providerId === 'claude' ? 'false' : undefined)
  return semCopias(env)
}

/** No macOS o shell recebe cópias das variáveis da conta e as apaga antes da CLI (undoRcFiles). */
function semCopias(env) {
  return env && Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('FELIXO_CONTA_')))
}

/** Ambientes do painel (login e uso) para a conta, pelo collectProviderSnapshot. */
async function panelEnvs(providerId, profileEnv, targetAccountId) {
  const envs = []
  await collectProviderSnapshot({
    providerId,
    profileEnv,
    targetAccountId,
    probe: () => null,
    now: () => 0,
    runCommand: async ({ env }) => {
      envs.push(env)
      return { ok: false, stdout: '', stderr: 'dublê' }
    },
  })
  return envs
}

/** Ambiente que um consultor ao vivo passou ao spawn (o dublê recusa o spawn logo depois). */
async function captureSpawnEnv(run) {
  let captured = null
  await run((file, args, options) => {
    captured = options.env
    throw new Error('dublê de spawn')
  }).catch(() => {})
  return captured
}

function assertSameEnv(actual, expected, label, extras = []) {
  assert.ok(actual, `${label}: o ambiente não foi capturado`)
  const extraKeys = Object.keys(actual).filter((key) => !(key in expected))
  assert.deepEqual(extraKeys.sort(), [...extras].sort(), `${label}: variáveis a mais que o terminal`)
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(actual[key], value, `${label}: ${key} diferente do terminal`)
  }
}

test('conta com perfil: painel, uso ao vivo, /status e app-server nascem com o ambiente do terminal; o Login do sistema fica intacto', async (t) => {
  // Sem os IDs de um terminal do app: a suíte também roda dentro de um, e o terminal novo troca os dele.
  // O SKIP_PROMPT_HISTORY é o único a mais do uso ao vivo: herdado da sessão, o terminal também o teria.
  const restore = withProcessEnv({
    ...SENTINELAS,
    FELIXO_TERMINAL_ID: undefined,
    FELIXO_PTY_SESSION_ID: undefined,
    CLAUDE_CODE_SKIP_PROMPT_HISTORY: undefined,
  })
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-ambiente-da-conta-'))
  t.after(() => {
    restore()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const store = createCliAccountStore({ userData: path.join(root, 'userData'), homeDir: path.join(root, 'home') })

  for (const providerId of ['codex', 'claude']) {
    const account = store.create({ providerId, label: 'trabalho' })
    const profileEnv = store.buildEnv(account.id, providerId)
    const terminal = terminalEnv(store, account)
    assert.deepEqual(terminal, createAccountCliEnv({ providerId, profileEnv }))

    const panel = await panelEnvs(providerId, profileEnv, account.id)
    assert.ok(panel.length > 0, `${providerId}: o painel não rodou comando nenhum`)
    panel.forEach((env, index) => assertSameEnv(env, terminal, `${providerId}: comando ${index + 1} do painel`))

    // Login do sistema: o painel herda as chaves da pessoa, como o terminal sem conta.
    for (const env of await panelEnvs(providerId, {}, null)) {
      for (const [name, value] of Object.entries(SENTINELAS)) assert.equal(env[name], value, `${providerId}: o Login do sistema perdeu ${name}`)
    }
  }

  const claude = store.list().find((account) => account.providerId === 'claude')
  const claudeTerminal = terminalEnv(store, claude)
  const claudeLive = await captureSpawnEnv((spawnPty) =>
    createClaudeUsageQuery({ runCommand: async ({ command, args, ...options }) => spawnPty(command, args, options) })({
      env: store.buildEnv(claude.id, 'claude'),
    }),
  )
  assertSameEnv(claudeLive, claudeTerminal, 'uso ao vivo do Claude', ['CLAUDE_CODE_SKIP_PROMPT_HISTORY'])

  const codex = store.list().find((account) => account.providerId === 'codex')
  const codexTerminal = terminalEnv(store, codex)
  const codexStatus = await captureSpawnEnv((spawnPty) =>
    createCodexStatusScreenQuery({ spawnPty })({ env: store.buildEnv(codex.id, 'codex'), timeoutMs: 50 }),
  )
  assertSameEnv(semCopias(codexStatus), codexTerminal, '/status do Codex')
  const appServer = await captureSpawnEnv((spawnProcess) =>
    runCodexAppServerSession({ spawnProcess, accountEnv: store.buildEnv(codex.id, 'codex'), timeoutMs: 50, requests: [] }),
  )
  assertSameEnv(appServer, codexTerminal, 'app-server do Codex')
})

test('macOS: o .zshrc não devolve a chave de API nem troca a pasta da conta, no terminal e na tela do /status', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-ambiente-rc-'))
  const home = path.join(root, 'home')
  const bin = path.join(root, 'bin')
  fs.mkdirSync(home)
  fs.mkdirSync(bin)
  // CLI de mentira: só mostra o ambiente com que foi chamada.
  fs.writeFileSync(path.join(bin, 'codex'), '#!/bin/sh\nenv\n', { mode: 0o755 })
  const rc = `export PATH="${bin}:$PATH"\nexport OPENAI_API_KEY=sk-do-rc\nexport CODEX_HOME=/pasta-do-rc\n`
  for (const name of ['.zshrc', '.bash_profile']) fs.writeFileSync(path.join(home, name), rc)
  fs.mkdirSync(path.join(home, '.config', 'fish'), { recursive: true })
  fs.writeFileSync(path.join(home, '.config', 'fish', 'config.fish'), `set -gx PATH "${bin}" $PATH\nset -gx OPENAI_API_KEY sk-do-rc\nset -gx CODEX_HOME /pasta-do-rc\n`)
  const restore = withProcessEnv({ ...SENTINELAS, HOME: home, ZDOTDIR: undefined, XDG_CONFIG_HOME: undefined })
  t.after(() => {
    restore()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const store = createCliAccountStore({ userData: path.join(root, 'userData'), homeDir: home })
  const account = store.create({ providerId: 'codex', label: 'trabalho' })
  const mac = getAdapter('darwin')

  /** Linhas de shell do terminal e da tela do /status, com o ambiente de cada uma. */
  async function macLaunches(shell, accountId) {
    process.env.SHELL = shell
    const launches = []
    const spawnPty = (file, args, options) => {
      launches.push({ file, args, env: options.env })
      return fakePty()
    }
    const manager = new PtyProcessManager({
      platform: mac,
      spawnPty,
      validateAccount: (id, providerId) => store.validateAccount(id, providerId),
      buildAccountEnv: (id, providerId) => (id ? store.buildEnv(id, providerId) : {}),
    })
    manager.spawn('terminal', { command: 'codex', ...(accountId ? { accountId } : {}) })
    manager.killAll({ force: true })
    await createCodexStatusScreenQuery({ spawnPty, platform: mac })({
      env: accountId ? store.buildEnv(accountId, 'codex') : {},
      timeoutMs: 50,
    })
    assert.equal(launches.length, 2)
    return launches
  }

  const previousShell = process.env.SHELL
  t.after(() => (previousShell === undefined ? delete process.env.SHELL : (process.env.SHELL = previousShell)))

  for (const { args } of await macLaunches('/bin/zsh', account.id)) {
    assert.match(args.at(-1), /^unset OPENAI_API_KEY CODEX_API_KEY CODEX_ACCESS_TOKEN; export CODEX_HOME="\$FELIXO_CONTA_CODEX_HOME"; unset FELIXO_CONTA_CODEX_HOME; exec /)
  }
  // O `set -e` do fish apagaria uma variável universal da pessoa: a retirada é só neste processo.
  for (const { args } of await macLaunches('/usr/local/bin/fish', account.id)) {
    assert.match(args.at(-1), /^set -gx CODEX_HOME "\$FELIXO_CONTA_CODEX_HOME"; set -e FELIXO_CONTA_CODEX_HOME; exec env -u OPENAI_API_KEY -u CODEX_API_KEY -u CODEX_ACCESS_TOKEN /)
  }
  for (const { args } of await macLaunches('/bin/zsh', null)) assert.match(args.at(-1), /^exec /)

  // A prova num shell de verdade: onde existir um, o rc roda, a chave não chega à CLI e a pasta é a da conta.
  const shells = ['/bin/zsh', '/bin/bash', '/usr/bin/fish', '/opt/homebrew/bin/fish', '/usr/local/bin/fish']
  for (const shell of process.platform === 'win32' ? [] : shells.filter((file) => fs.existsSync(file))) {
    for (const [accountId, expected] of [[account.id, false], [null, true]]) {
      const [terminal] = await macLaunches(shell, accountId)
      const { stdout } = spawnSync(terminal.file, terminal.args, { env: terminal.env, encoding: 'utf8', timeout: 20_000 })
      assert.match(stdout, /^HOME=/m, `${shell}: a CLI de mentira não rodou`)
      assert.equal(/^OPENAI_API_KEY=sk-do-rc$/m.test(stdout), expected, `${shell}, ${accountId ? 'conta com perfil' : 'Login do sistema'}`)
      const folder = accountId ? store.buildEnv(accountId, 'codex').CODEX_HOME : '/pasta-do-rc'
      assert.ok(stdout.split('\n').includes(`CODEX_HOME=${folder}`), `${shell}, ${accountId ? 'conta com perfil' : 'Login do sistema'}: pasta errada`)
      assert.doesNotMatch(stdout, /^FELIXO_CONTA_/m, `${shell}: a cópia da variável chegou à CLI`)
    }
  }
})

test('perfil que troca o HOME (Gemini): o PATH vem da home real, como no terminal, e não da home do perfil', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-ambiente-home-'))
  const realHome = path.join(root, 'home-real')
  const profileHome = path.join(root, 'perfil-gemini')
  // `~/.volta/bin` é uma pasta de CLI que vem da home em todos os sistemas.
  const userCliDir = path.join(realHome, '.volta', 'bin')
  fs.mkdirSync(userCliDir, { recursive: true })
  fs.mkdirSync(profileHome, { recursive: true })
  const restore = withProcessEnv({ HOME: realHome, USERPROFILE: realHome, VOLTA_HOME: undefined })
  t.after(() => {
    restore()
    fs.rmSync(root, { recursive: true, force: true })
  })
  const profileEnv = { HOME: profileHome, USERPROFILE: profileHome }
  const pathOf = (env) => (env[Object.keys(env).find((key) => key.toUpperCase() === 'PATH')] ?? '').split(path.delimiter)

  const account = createAccountCliEnv({ providerId: 'gemini', profileEnv })
  assert.ok(pathOf(account).includes(userCliDir), 'a CLI instalada na home real some do PATH')
  assert.equal(account.HOME, profileHome)
  // O caminho antigo dos comandos de uso montava o PATH com a home do perfil (medido: perdia a pasta).
  assert.equal(pathOf(createCliEnv(buildAccountProcessEnv(process.env, { providerId: 'gemini', profileEnv }))).includes(userCliDir), false)
  // Sem perfil é o Login do sistema: o ambiente do app, sem filtro.
  assert.deepEqual(createAccountCliEnv({ providerId: 'gemini', profileEnv: {} }), createCliEnv())
})
