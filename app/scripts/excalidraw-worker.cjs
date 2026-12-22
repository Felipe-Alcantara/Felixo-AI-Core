'use strict'

/**
 * O worker que reduz as fontes do desenho no export é o próprio chunk do build
 * (`new Worker(import.meta.url)`), então tudo o que ele importa precisa rodar
 * sem página. O Rolldown juntava dois módulos pequenos dele no chunk do canvas,
 * e o worker morria com "document is not defined". O `vite.config.ts` usa este
 * módulo para separar esses módulos e reprovar o build se voltar a acontecer.
 */

const path = require('node:path')

const EXCALIDRAW_DIST = /[\\/]@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/]/
const EXCALIDRAW_CHUNK = /[\\/]@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/]chunk-/
const SUBSET_WORKER = /[\\/]@excalidraw[\\/]excalidraw[\\/]dist[\\/]prod[\\/]subset-worker\.chunk\.js$/

/**
 * Nome do chunk de um módulo que o worker importa, direta ou indiretamente
 * (`null`: o Rolldown decide). Um chunk por módulo, como o Excalidraw publica:
 * um só levaria o harfbuzz (~1,8 MB) junto com o canvas.
 */
function excalidrawWorkerChunkName(id, context) {
  const seen = new Set([id])
  // O Set cresce durante o laço, que também visita os que entram.
  for (const current of seen) {
    for (const importer of context.getModuleInfo(current)?.importers ?? []) {
      if (SUBSET_WORKER.test(importer)) return path.basename(id, '.js')
      seen.add(importer)
    }
  }
  return null
}

/**
 * Chunks do bundle que o worker carregaria com código que não é do Excalidraw.
 * `null` quando o worker não está no bundle.
 */
function findPageCodeInSubsetWorker(bundle) {
  const worker = Object.values(bundle).find((output) => output.moduleIds?.some((id) => SUBSET_WORKER.test(id)))
  if (!worker) return null

  const seen = new Set([worker.fileName])
  const intruders = []
  for (const fileName of seen) {
    const chunk = bundle[fileName]
    if (chunk.moduleIds.some((id) => !EXCALIDRAW_DIST.test(id) && !id.includes('rolldown/runtime'))) {
      intruders.push(fileName)
    }
    for (const imported of chunk.imports) seen.add(imported)
  }
  return intruders
}

module.exports = { EXCALIDRAW_CHUNK, excalidrawWorkerChunkName, findPageCodeInSubsetWorker }
