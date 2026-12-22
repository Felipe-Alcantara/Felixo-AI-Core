'use strict'

/**
 * Processo real das provas de fim de saída do PTY
 * (`pty-saida-final.integration.test.cjs` e `scripts/repro-pty-saida-final.cjs`):
 * escreve `antes` linhas numeradas e termina com FIM. Com `depois` > 0, avisa
 * PRONTO, espera um Enter e escreve essas linhas antes do FIM.
 *
 * node pty-saida-final.cjs <antes> [depois]
 */

const fs = require('node:fs')

const [antes, depois = 0] = process.argv.slice(2).map(Number)
const relogio = new Int32Array(new SharedArrayBuffer(4))

// O terminal pode estar em modo não bloqueante: EAGAIN é "tente de novo".
function semBloquear(operacao) {
  for (;;) {
    try {
      return operacao()
    } catch (error) {
      if (error.code !== 'EAGAIN') throw error
      Atomics.wait(relogio, 0, 0, 1)
    }
  }
}

function escrever(texto) {
  let resto = Buffer.from(texto)
  while (resto.length > 0) resto = resto.subarray(semBloquear(() => fs.writeSync(1, resto)))
}

// 59 caracteres por linha: cabe em 80 colunas, sem quebra feita pelo terminal.
function linhas(de, ate) {
  let bloco = ''
  for (let i = de; i <= ate; i += 1) {
    bloco += `${String(i).padStart(8, '0')} ${'x'.repeat(50)}\n`
    if (bloco.length >= 65536 || i === ate) {
      escrever(bloco)
      bloco = ''
    }
  }
}

linhas(1, antes)
if (depois > 0) {
  escrever('PRONTO\n')
  semBloquear(() => fs.readSync(0, Buffer.alloc(64)))
  linhas(antes + 1, antes + depois)
}
escrever('FIM\n')
