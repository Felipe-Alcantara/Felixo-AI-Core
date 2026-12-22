'use strict'

/**
 * Carga de processos da medição `pty-output-loss-benchmark.cjs`, carregada no app
 * por `NODE_OPTIONS=--require`: os 20 `Get-Process` saem do processo principal,
 * o mesmo que lê o ConPTY, que é de onde o app cria processos de verdade.
 * Só age no processo principal e enquanto o arquivo de sinal existir.
 */

const fs = require('node:fs')
const os = require('node:os')
const { execFile } = require('node:child_process')

const PARALLEL = 20
const INTERVAL_MS = 250
// Abaixo disto a leva não sai: a medição não pode derrubar o PC de quem roda.
const MIN_FREE_BYTES = 500 * 1024 ** 2

const flag = process.env.FELIXO_MEDICAO_CARGA

if (flag && process.versions.electron && !process.env.ELECTRON_RUN_AS_NODE) {
  let busy = false
  let created = 0
  setInterval(() => {
    if (busy || process.type !== 'browser' || !fs.existsSync(flag) || os.freemem() < MIN_FREE_BYTES) return
    busy = true
    let pending = PARALLEL
    const done = (error) => {
      if (!error) created += 1
      if (--pending > 0) return
      fs.writeFileSync(`${flag}.processos`, String(created))
      busy = false
    }
    for (let index = 0; index < PARALLEL; index += 1) {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).WorkingSet64`], { windowsHide: true }, done)
    }
  }, INTERVAL_MS).unref()
}
