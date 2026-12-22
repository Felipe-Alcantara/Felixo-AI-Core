'use strict'

const fs = require('node:fs')
const path = require('node:path')

/**
 * Espera uma condição ficar verdadeira, com prazo que falha dizendo o que não
 * aconteceu. No lugar de uma espera fixa antes de checar algo assíncrono: numa
 * máquina carregada o tempo fixo acaba antes do trabalho, e o teste falha (ou,
 * se agir sobre o que ainda não começou, fica preso).
 */
async function esperarAte(condicao, oQue, { prazoMs = 10_000, passoMs = 5 } = {}) {
  const limite = Date.now() + prazoMs
  while (!condicao()) {
    if (Date.now() > limite) throw new Error(`esperou ${prazoMs} ms e não aconteceu: ${oQue}`)
    await new Promise((resolve) => setTimeout(resolve, passoMs))
  }
}

/**
 * Espera o arquivo de pid ter o NÚMERO, não só existir. Quem grava cria o arquivo vazio um
 * instante antes: lido aí vira 0, e `kill(0, 0)` é o próprio processo, "vivo" para sempre.
 */
async function esperarPid(arquivo, { prazoMs = 30_000 } = {}) {
  let pid = 0
  await esperarAte(() => {
    try {
      pid = Number(fs.readFileSync(arquivo, 'utf8'))
    } catch {
      // Ainda não existe.
    }
    return pid > 0
  }, `o pid em ${path.basename(arquivo)}`, { prazoMs, passoMs: 30 })
  return pid
}

module.exports = { esperarAte, esperarPid }
