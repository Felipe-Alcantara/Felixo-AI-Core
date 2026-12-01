require('../../scripts/test-support/pasta-do-teste.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')

test('push e pull com a conta global deslogada falham com a mensagem, sem rodar git', async () => {
  const handlers = new Map()
  const original = Module._load
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) } }
    return original.call(this, request, ...rest)
  }
  try {
    const { registerGitIpcHandlers } = require('./git-ipc-handlers.cjs')
    registerGitIpcHandlers({ getGitEnv: () => ({ ok: false, message: 'Entre na conta do GitHub.' }) })
  } finally {
    Module._load = original
  }
  for (const canal of ['git:push', 'git:pull']) {
    const resposta = await handlers.get(canal)({}, { projectPath: 'Z:/nao-existe' })
    assert.deepEqual(resposta, { ok: false, message: 'Entre na conta do GitHub.' })
  }
})
