'use strict'

/**
 * Apaga, quando o processo terminar, a pasta temporária que um smoke ou benchmark
 * usa até o fim (saída normal, erro ou `process.exit`). Diferente de
 * `pasta-do-teste.cjs`, não muda o `TEMP` do app que o script abre.
 *
 * `removeTreeSync` e não `rmSync`: no Node 25 o `rmSync` não apaga caminho com
 * acento e não avisa (ver `build-output.cjs`).
 */

const { removeTreeSync } = require('../build-output.cjs')

const pastas = new Set()

process.on('exit', () => {
  for (const pasta of pastas) {
    try {
      removeTreeSync(pasta)
    } catch (error) {
      console.warn(`[temporário] não deu para apagar ${pasta}: ${error.message}`)
    }
  }
})

function apagarAoSair(pasta) {
  pastas.add(pasta)
  return pasta
}

module.exports = { apagarAoSair }
