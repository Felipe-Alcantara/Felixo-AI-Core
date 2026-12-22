'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const { test } = require('node:test')
const assert = require('node:assert/strict')

const { EXCALIDRAW_CHUNK, excalidrawWorkerChunkName, findPageCodeInSubsetWorker } = require('./excalidraw-worker.cjs')

const PROD = '/app/node_modules/@excalidraw/excalidraw/dist/prod/'
const WORKER = `${PROD}subset-worker.chunk.js`

test('ganha chunk próprio o módulo que o worker importa, direta ou indiretamente; os outros não', () => {
  const importers = {
    [`${PROD}chunk-DIRETO.js`]: [`${PROD}index.js`, WORKER],
    [`${PROD}chunk-FUNDO.js`]: [`${PROD}chunk-DIRETO.js`],
    [`${PROD}chunk-PAGINA.js`]: [`${PROD}index.js`],
    [`${PROD}index.js`]: ['/app/src/ExcalidrawCanvas.tsx'],
  }
  const context = { getModuleInfo: (id) => (importers[id] ? { importers: importers[id] } : null) }

  assert.equal(excalidrawWorkerChunkName(`${PROD}chunk-DIRETO.js`, context), 'chunk-DIRETO')
  assert.equal(excalidrawWorkerChunkName(`${PROD}chunk-FUNDO.js`, context), 'chunk-FUNDO')
  assert.equal(excalidrawWorkerChunkName(`${PROD}chunk-PAGINA.js`, context), null)
  assert.ok(EXCALIDRAW_CHUNK.test(`${PROD}chunk-DIRETO.js`.replaceAll('/', '\\')))
})

test('acusa o chunk com código da página que o worker carregaria, mesmo de segunda mão', () => {
  const chunk = (fileName, moduleIds, imports = []) => ({ [fileName]: { fileName, moduleIds, imports } })
  const worker = chunk('worker.js', [WORKER], ['dep.js'])
  const limpo = { ...worker, ...chunk('dep.js', [`${PROD}chunk-A.js`, '\0rolldown/runtime.js']) }
  assert.deepEqual(findPageCodeInSubsetWorker(limpo), [])

  // Como o build saía: a dependência do worker importava o chunk do canvas.
  const sujo = {
    ...worker,
    ...chunk('dep.js', [`${PROD}chunk-A.js`], ['canvas.js']),
    ...chunk('canvas.js', ['/app/src/ExcalidrawCanvas.tsx', `${PROD}chunk-B.js`]),
  }
  assert.deepEqual(findPageCodeInSubsetWorker(sujo), ['canvas.js'])

  assert.equal(findPageCodeInSubsetWorker(chunk('canvas.js', ['/app/src/ExcalidrawCanvas.tsx'])), null)
})
