'use strict'

const path = require('node:path')

/**
 * Grava por arquivo temporário + rename, no mesmo diretório (o rename só é
 * atômico dentro do mesmo volume). Se a gravação falhar, o arquivo anterior
 * fica intacto e o temporário é apagado. `options` é o que `writeFileSync`
 * aceita (codificação ou `{ encoding, mode }`); o temporário já nasce com o
 * modo pedido, e o rename o preserva.
 */
function writeFileAtomically(fileSystem, filePath, content, options) {
  fileSystem.mkdirSync(path.dirname(filePath), { recursive: true })
  const temporaryPath = `${filePath}.${process.pid}.tmp`

  try {
    fileSystem.writeFileSync(temporaryPath, content, options)
    fileSystem.renameSync(temporaryPath, filePath)
  } catch (error) {
    try {
      // unlinkSync, não rmSync: no Node 25 do Windows o rmSync não apaga em caminho com acento.
      fileSystem.unlinkSync(temporaryPath)
    } catch {
      // Melhor esforço: o erro que importa é o da gravação.
    }
    throw error
  }
}

module.exports = { writeFileAtomically }
