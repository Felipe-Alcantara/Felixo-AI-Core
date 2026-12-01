'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { registerGithubSessionsIpcHandlers } = require('./github-sessions-ipc-handlers.cjs')

function montar(extra = {}) {
  const canais = new Map()
  const ipcMain = { handle: (canal, fn) => canais.set(canal, fn) }
  const atualizacoes = []
  const sessoes = [{ id: 'a', login: 'ana' }]
  registerGithubSessionsIpcHandlers({
    ipcMain,
    cliAccounts: { update: (id, patch) => atualizacoes.push([id, patch]) },
    githubSessions: {
      list: () => sessoes,
      getGlobalSessionId: () => 'a',
      setGlobalSessionId: (id) => {
        if (id === 'nada') throw new Error('Sessão inexistente.')
      },
    },
    login: {
      entrar: async ({ onCode }) => (onCode({ code: 'ABCD-1234', url: 'u' }), { ok: true, session: sessoes[0] }),
      cancelar: () => ({ ok: true }),
      sair: async (id, opcoes) => ({ ok: true, id, opcoes }),
      instalarGh: async () => ({ ok: true, message: 'ok' }),
    },
    resolveGhPath: async () => null,
    ...extra,
  })
  return { canais, atualizacoes }
}

test('list devolve sessões, global e se o gh está instalado', async () => {
  const { canais } = montar()
  assert.deepEqual(await canais.get('github-sessions:list')({}), {
    ok: true,
    sessions: [{ id: 'a', login: 'ana' }],
    globalSessionId: 'a',
    gh: { installed: false },
  })
})

test('login repassa o código ao renderer que pediu', async () => {
  const { canais } = montar()
  const enviados = []
  const event = { sender: { isDestroyed: () => false, send: (...args) => enviados.push(args) } }
  const resultado = await canais.get('github-sessions:login')(event)
  assert.equal(resultado.ok, true)
  assert.deepEqual(enviados, [['github-sessions:login-code', { code: 'ABCD-1234', url: 'u' }]])
})

test('set-global: erro vira mensagem', async () => {
  const { canais } = montar()
  assert.deepEqual(await canais.get('github-sessions:set-global')({}, 'nada'), { ok: false, message: 'Sessão inexistente.' })
})

test('update-commit-identity valida e grava só os dois campos', async () => {
  const { canais, atualizacoes } = montar()
  const canal = canais.get('github-sessions:update-commit-identity')
  assert.equal((await canal({}, 'a', { commitName: 'Ana\nRoot', commitEmail: 'a@b.c' })).ok, false)
  assert.equal((await canal({}, 'a', { commitName: 'Ana', commitEmail: 'sem-arroba' })).ok, false)
  assert.equal(atualizacoes.length, 0)
  const ok = await canal({}, 'a', { commitName: ' Ana ', commitEmail: 'a@b.c', extra: 'x' })
  assert.equal(ok.ok, true)
  assert.deepEqual(atualizacoes, [['a', { commitName: 'Ana', commitEmail: 'a@b.c' }]])
})

test('logout só aceita confirmação estrita e ids de terminal em texto', async () => {
  const { canais } = montar()
  const r = await canais.get('github-sessions:logout')({}, 'a', { confirmed: 'sim', acknowledgedSessionIds: ['s', 3, ''] })
  assert.deepEqual(r.opcoes, { confirmed: false, acknowledgedSessionIds: ['s'] })
})
