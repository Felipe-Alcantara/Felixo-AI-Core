'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const {
  GITHUB_PROVIDER_ID,
  GLOBAL_SESSION_SETTING_KEY,
  createGithubSessions,
} = require('./github-sessions.cjs')

const USER_DATA = path.join(path.sep, 'dados')

function criar({ contas, global = null, ghPath = '/usr/bin/gh', comHosts } = {}) {
  const guardado = new Map(global ? [[GLOBAL_SESSION_SETTING_KEY, global]] : [])
  const contasGithub = contas ?? [
    { id: 'a', providerId: 'github', label: 'felipe', githubLogin: 'felipe', githubName: 'Felipe', avatarUrl: 'http://x/a.png', commitName: 'Felipe', commitEmail: '1+felipe@users.noreply.github.com' },
    { id: 'b', providerId: 'github', label: 'trabalho', githubLogin: 'trabalho', commitName: 'Trabalho', commitEmail: '2+trabalho@users.noreply.github.com' },
  ]
  const comArquivo = new Set(comHosts ?? contasGithub.map((conta) => conta.id))

  return {
    sessions: createGithubSessions({
      cliAccounts: { list: (providerId) => contasGithub.filter((conta) => !providerId || conta.providerId === providerId) },
      settings: {
        get: (chave) => guardado.get(chave) ?? null,
        set: (chave, valor) => (valor === null ? guardado.delete(chave) : guardado.set(chave, valor)),
        delete: (chave) => guardado.delete(chave),
      },
      resolveGhPath: () => ghPath,
      userData: USER_DATA,
      fileSystem: {
        existsSync: (arquivo) => [...comArquivo].some((id) => arquivo === path.join(USER_DATA, 'cli-profiles', 'github', id, 'hosts.yml')),
      },
    }),
    guardado,
  }
}

test('list mostra a sessão com a marca de global e se está logada', () => {
  const { sessions } = criar({ global: 'b', comHosts: ['b'] })
  const lista = sessions.list()

  assert.equal(GITHUB_PROVIDER_ID, 'github')
  assert.deepEqual(lista.map((item) => [item.id, item.loggedIn, item.isGlobal]), [['a', false, false], ['b', true, true]])
  assert.equal(lista[1].login, 'trabalho')
  assert.equal(lista[1].avatarUrl, null)
})

test("'default' com global definida resolve para a global", () => {
  const { sessions } = criar({ global: 'b' })
  assert.deepEqual(sessions.resolveChoice('default'), { ok: true, sessionId: 'b' })
  assert.deepEqual(sessions.resolveChoice(undefined), { ok: true, sessionId: 'b' })
})

test("global null e 'system' não injetam nada", () => {
  const { sessions } = criar()
  assert.deepEqual(sessions.buildEnvForChoice('default', {}), { ok: true, patch: null })
  assert.deepEqual(sessions.buildEnvForChoice('system', {}), { ok: true, patch: null })
  assert.deepEqual(sessions.resolveChoice('system'), { ok: true, sessionId: null })
})

test('id da conta devolve o patch da pasta dela', () => {
  const { sessions } = criar()
  const resposta = sessions.buildEnvForChoice('a', { GIT_CONFIG_COUNT: '1' })

  assert.equal(resposta.ok, true)
  assert.equal(resposta.patch.GH_CONFIG_DIR, path.join(USER_DATA, 'cli-profiles', 'github', 'a'))
  assert.equal(resposta.patch.GIT_AUTHOR_EMAIL, '1+felipe@users.noreply.github.com')
  assert.equal(resposta.patch.GIT_CONFIG_COUNT, '5')
})

test('id removido recusa citando a escolha, sem cair na global', () => {
  const { sessions } = criar({ global: 'b' })
  const resposta = sessions.resolveChoice('fantasma')

  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /fantasma/)
})

test('sessão sem hosts.yml está deslogada e recusa com "saiu"', () => {
  const { sessions } = criar({ comHosts: ['b'] })
  const resposta = sessions.buildEnvForChoice('a', {})

  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /saiu/)
})

test('global deslogada recusa o padrão, nunca vira Login do sistema', () => {
  const { sessions } = criar({ global: 'a', comHosts: ['b'] })
  const resposta = sessions.buildEnvForChoice('default', {})

  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /global/)
  assert.equal(sessions.buildGlobalGitEnv({ PATH: 'x' }).ok, false)
})

test('sem gh instalado, escolher uma sessão recusa; Login do sistema segue', () => {
  const { sessions } = criar({ ghPath: null, global: 'a' })

  const recusa = sessions.buildEnvForChoice('a', {})
  assert.equal(recusa.ok, false)
  assert.match(recusa.message, /GitHub CLI \(gh\) não está instalado/)
  assert.deepEqual(sessions.buildEnvForChoice('system', {}), { ok: true, patch: null })
})

test('setGlobalSessionId grava, aceita null e lança com id inexistente', () => {
  const { sessions, guardado } = criar()

  sessions.setGlobalSessionId('a')
  assert.equal(sessions.getGlobalSessionId(), 'a')
  assert.equal(guardado.get(GLOBAL_SESSION_SETTING_KEY), 'a')

  sessions.setGlobalSessionId(null)
  assert.equal(sessions.getGlobalSessionId(), null)

  assert.throws(() => sessions.setGlobalSessionId('inexistente'), /inexistente|não existe/)
})

test('buildGlobalGitEnv devolve o ambiente completo sem tokens, ou o ambiente de base no Login do sistema', () => {
  const { sessions } = criar({ global: 'a' })
  const base = { PATH: 'x', GH_TOKEN: 'ghp_segredo', GIT_CONFIG_COUNT: '1' }
  const com = sessions.buildGlobalGitEnv(base)

  assert.equal(com.ok, true)
  assert.equal(com.env.PATH, 'x')
  assert.equal('GH_TOKEN' in com.env, false)
  assert.equal(com.env.GIT_CONFIG_COUNT, '5')
  assert.equal(com.env.GH_CONFIG_DIR, path.join(USER_DATA, 'cli-profiles', 'github', 'a'))

  const { sessions: semGlobal } = criar()
  const sistema = semGlobal.buildGlobalGitEnv(base)
  assert.equal(sistema.ok, true)
  assert.equal(sistema.env.GH_TOKEN, 'ghp_segredo')
})
