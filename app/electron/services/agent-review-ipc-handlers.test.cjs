'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const Module = require('node:module')
const originalLoad = Module._load
const handlers = new Map()
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') return { ipcMain: { handle: (name, handler) => handlers.set(name, handler) } }
  return originalLoad.call(this, request, parent, isMain)
}
const { REVIEWS_CHANNEL, registerAgentReviewIpcHandlers } = require('./agent-review-ipc-handlers.cjs')
Module._load = originalLoad

const { criarRepositorioDeRevisoes } = require('./agent-review-store.cjs')

test('a interface lista o que está em aberto, é avisada de mudanças e libera a escalada', async (t) => {
  handlers.clear()
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-review-ipc-'))
  const pasta = path.join(root, 'agent-reviews')
  const arquivo = path.join(root, 'resultado.md')
  fs.writeFileSync(arquivo, '# resultado')
  const enviados = []
  const controller = registerAgentReviewIpcHandlers({
    getMainWindow: () => ({ isDestroyed: () => false, webContents: { send: (canal, dados) => enviados.push([canal, dados]) } }),
    appPaths: { agentReviews: pasta },
  })
  t.after(() => controller.pararDeObservarPedidos())

  // O checador roda em outro processo: grava direto na pasta.
  const revisoes = criarRepositorioDeRevisoes({ pasta })
  let escalada
  for (let rodada = 1; rodada <= 3; rodada += 1) {
    escalada = revisoes.recusar(revisoes.enviar({ arquivo, papel: 'Produtor 1' }).revisao.id, 'sem fonte').revisao
  }
  for (let i = 0; i < 50 && !enviados.length; i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(enviados.at(-1)?.[0], REVIEWS_CHANNEL)

  const listadas = await handlers.get('canvas:list-reviews')()
  assert.deepEqual(listadas.reviews, [
    { id: escalada.id, nome: 'resultado.md', arquivo, papel: 'Produtor 1', estado: 'escalada', rodada: 3, motivo: 'sem fonte' },
  ])

  const recusada = await handlers.get('canvas:release-review')({}, { id: '../fora' })
  assert.equal(recusada.ok, false)
  const liberada = await handlers.get('canvas:release-review')({}, { id: escalada.id })
  assert.equal(liberada.ok, true)
  assert.deepEqual(liberada.reviews.map((item) => item.estado), ['reaberta'])
})
