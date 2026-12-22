'use strict'

/**
 * Prazo de cada arquivo de teste do `npm test` e do `npm run test:native`
 * (pré-carga em cada processo).
 *
 * Por quê: um teste que espera algo que nunca acontece, com qualquer coisa ainda
 * ligada, deixa o `node --test` esperando para sempre, sem dizer nada. Medido em
 * 27/11/2026: no Node 25.3 o `--test-timeout` só encerrou 1 de 6 formas de
 * travar; no 22 (o do CI) encerra as 6, mas sem o nome do teste.
 *
 * O vigia mora numa thread própria, então dispara mesmo com a thread principal
 * presa num laço. Estourado o prazo, ele diz o arquivo, os testes em andamento e
 * a CPU gasta (perto de zero é parado; alta é laço), anota no registro que faz o
 * runner sair como "parado" e encerra o processo e os descendentes (um neto que
 * herde a saída seguraria o runner).
 */

const { execFileSync } = require('node:child_process')
const { isMainThread, Worker } = require('node:worker_threads')

const VARIAVEL = 'FELIXO_TEST_FILE_TIMEOUT_MS'
// Caminho do arquivo onde o vigia anota quem estourou o prazo.
const REGISTRO = 'FELIXO_TEST_STUCK_LOG'

/** Encerra o processo e os descendentes. */
function derrubarArvore(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(pid), '/T', '/F'], { stdio: 'ignore' })
    else {
      const linhas = execFileSync('ps', ['-A', '-o', 'pid=,ppid='], { encoding: 'utf8' }).trim().split('\n')
      const pares = linhas.map((linha) => linha.trim().split(/\s+/).map(Number))
      const arvore = [pid]
      for (const pai of arvore) for (const [filho, ppid] of pares) if (ppid === pai) arvore.push(filho)
      // Um try por processo: a lista traz o próprio ps, já morto, antes dos netos.
      for (const filho of arvore.slice(1)) try { process.kill(filho, 'SIGKILL') } catch {}
    }
  } catch {}
  try { process.kill(pid, 'SIGKILL') } catch {}
}

const VIGIA = `
const fs = require('node:fs')
const { parentPort, workerData: { arquivo, limiteMs, pid, modulo } } = require('node:worker_threads')
const { derrubarArvore, REGISTRO } = require(modulo)
const emAndamento = new Map()
parentPort.on('message', ([acao, id, nome]) => (acao === 'inicio' ? emAndamento.set(id, nome) : emAndamento.delete(id)))

setTimeout(() => {
  const testes = [...emAndamento.values()]
  const { user, system } = process.cpuUsage()
  const aviso = '[test] prazo de ' + limiteMs / 1000 + ' s estourado em ' + arquivo + '. ' +
    (testes.length ? 'Testes em andamento: ' + testes.join(' | ') : 'Nenhum teste em andamento: algo ficou ligado depois deles (timer, servidor ou processo filho).') +
    ' [CPU do processo: ' + ((user + system) / 1e6).toFixed(1) + ' s]'
  try { fs.appendFileSync(process.env[REGISTRO], aviso + '\\n') } catch {}
  fs.writeSync(2, '\\n' + aviso + '\\n')
  derrubarArvore(pid)
}, limiteMs)
`

const arquivo = process.argv[1]
const limiteMs = Number(process.env[VARIAVEL])

// Só o processo de um arquivo de teste: o próprio runner também tem um
// `.test.cjs` em `argv[1]`, mas não tem `NODE_TEST_CONTEXT`.
if (isMainThread && process.env.NODE_TEST_CONTEXT && arquivo?.endsWith('.test.cjs') && limiteMs > 0) {
  const workerData = { arquivo, limiteMs, pid: process.pid, modulo: __filename }
  const vigia = new Worker(VIGIA, { eval: true, execArgv: [], workerData })
  vigia.unref()

  const { beforeEach, afterEach } = require('node:test')
  const ids = new WeakMap()
  let proximo = 0
  beforeEach((t) => {
    ids.set(t.signal, (proximo += 1))
    vigia.postMessage(['inicio', proximo, t.fullName ?? t.name])
  })
  afterEach((t) => vigia.postMessage(['fim', ids.get(t.signal)]))
}

module.exports = { VARIAVEL, REGISTRO, derrubarArvore }
