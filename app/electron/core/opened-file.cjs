/**
 * @module opened-file
 * O arquivo que o sistema mandou o app abrir (duplo clique, "Abrir com"): só o
 * export do canvas. Quem lê o disco é o main; o renderer nunca passa caminho.
 */

const fs = require('node:fs/promises')
const path = require('node:path')

/** Em minúsculas, com o ponto. A associação do instalador está em `build.fileAssociations`. */
const OPENABLE_EXTENSIONS = new Set(['.fxcanvas'])
// Mesmo teto do botão Importar (`useCanvasTransfer`).
const MAX_OPENED_FILE_BYTES = 60 * 1024 * 1024

function isOpenableFile(filePath) {
  return typeof filePath === 'string' && OPENABLE_EXTENSIONS.has(path.extname(filePath).toLowerCase())
}

/**
 * @param {string} filePath
 * @returns {Promise<{ name: string, content: string } | { name: string, error: string }>}
 */
async function readOpenedFile(filePath, maxBytes = MAX_OPENED_FILE_BYTES) {
  const name = path.basename(filePath)
  try {
    if ((await fs.stat(filePath)).size > maxBytes) {
      return { name, error: `O arquivo "${name}" excede o limite de 60 MB.` }
    }
    return { name, content: await fs.readFile(filePath, 'utf8') }
  } catch {
    return { name, error: `Não foi possível ler o arquivo "${name}".` }
  }
}

module.exports = { OPENABLE_EXTENSIONS, isOpenableFile, readOpenedFile }
