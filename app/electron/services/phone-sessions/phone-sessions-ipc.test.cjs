const assert = require('node:assert/strict')
const test = require('node:test')
const { registerPhoneSessionsIpc } = require('./phone-sessions-ipc.cjs')

function harness({ picked = null, configure = async () => ({ ok: true }) } = {}) {
  const handlers = new Map()
  const calls = []
  const record = (name, result) => (...args) => (calls.push([name, ...args]), result)
  registerPhoneSessionsIpc({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    service: {
      status: async () => ({ ok: true, enabled: false }),
      configure: async (patch) => (calls.push(['configure', patch]), configure(patch)),
      retry: record('retry'),
      list: () => [{ id: 'a', title: 'Oi' }],
      placed: record('placed'),
      conversation: async (id) => ({ ok: true, id }),
    },
    pickFolder: async () => picked,
  })
  return { calls, call: (channel, payload) => handlers.get(`phone-sessions:${channel}`)({}, payload) }
}

test('só passa adiante o que a tela pode mudar, com o tipo certo', async () => {
  const { call, calls } = harness()
  assert.deepEqual(await call('configure', { enabled: true, fullAccess: false, accountId: null }), { ok: true })
  assert.deepEqual(calls, [['configure', { enabled: true, fullAccess: false, accountId: null }]])
  for (const bad of [null, 'x', {}, { enabled: 'sim' }, { fullAccess: 1 }, { accountId: 3 }, { removeFolder: {} }, { addFolder: '' }, { folders: [] }, { enabled: true, outra: 1 }]) {
    const result = await call('configure', bad)
    assert.equal(result.ok, false, JSON.stringify(bad))
  }
  assert.equal(calls.length, 1)
})

test('escolher pasta adiciona a escolhida; cancelar não muda nada', async () => {
  const chosen = harness({ picked: '/projetos' })
  assert.deepEqual(await chosen.call('pick-folder'), { ok: true })
  assert.deepEqual(chosen.calls, [['configure', { addFolder: '/projetos' }]])
  const cancelled = harness()
  assert.deepEqual(await cancelled.call('pick-folder'), { ok: true, cancelled: true })
  assert.deepEqual(cancelled.calls, [])
})

test('lista, bloco criado, conversa e nova tentativa; id e pasta precisam ser texto', async () => {
  const { call, calls } = harness()
  assert.deepEqual(await call('list'), { ok: true, sessions: [{ id: 'a', title: 'Oi' }] })
  assert.deepEqual(await call('conversation', 'a'), { ok: true, id: 'a' })
  await call('placed', 'a')
  await call('retry', '/projetos')
  assert.deepEqual(calls, [['placed', 'a'], ['retry', '/projetos']])
  for (const channel of ['conversation', 'placed', 'retry']) assert.equal((await call(channel, { a: 1 })).ok, false)
})

test('falha no serviço vira mensagem, não exceção', async () => {
  const { call } = harness({ configure: async () => { throw new Error('disco cheio') } })
  assert.deepEqual(await call('configure', { enabled: true }), { ok: false, message: 'disco cheio' })
})
