'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Processo real que termina com o PTY pausado pelo controle de fluxo: o fim da
 * saída tem de chegar. No Linux e no macOS o node-pty destrói o socket 200 ms
 * depois do fim do processo (ver `node-pty-unix-exit.cjs`). Sem skip por
 * plataforma. A repetição com MB de saída é o `repro:pty-saida`.
 */

const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')
const { setTimeout: sleep } = require('node:timers/promises')
const { PtyProcessManager } = require('./pty-process-manager.cjs')

const EMISSOR = path.join(__dirname, '..', '__fixtures__', 'pty-saida-final.cjs')

test('o fim da saída chega quando o processo termina com o PTY pausado', { timeout: 30_000 }, async () => {
  const manager = new PtyProcessManager()
  let output = ''
  let ended = false
  manager.spawn('fim', {
    command: process.execPath,
    // Nenhuma linha antes de PRONTO; 8 depois, poucas o bastante para caber no buffer do sistema.
    args: [EMISSOR, '0', '8'],
    cwd: process.env.TEMP,
    cols: 80,
    rows: 24,
    onData: (data) => {
      output += data
    },
    onExit: () => {
      ended = true
    },
  })

  try {
    while (!output.includes('PRONTO')) await sleep(10)
    assert.equal(manager.setFlowPaused('fim', true), true)
    manager.write('fim', '\r')
    await sleep(1_000) // bem além dos 200 ms do node-pty
    manager.setFlowPaused('fim', false)
    while (!ended) await sleep(10)

    assert.match(output, /00000008 x{50}/, `a última linha não chegou:\n${output}`)
    assert.match(output, /FIM/, `o FIM não chegou:\n${output}`)
  } finally {
    manager.kill('fim', { force: true })
  }
})
