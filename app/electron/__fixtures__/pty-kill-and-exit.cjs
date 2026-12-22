'use strict'

/**
 * Filho de `pty-kill.integration.test.cjs` e de `repro-pty-kill.cjs`: abre uma PTY
 * nativa de verdade, usa (escreve e espera o eco), encerra com `kill()` e então só
 * espera. O processo tem que sair sozinho, então qualquer timer ou handle que o
 * caminho do `kill()` deixe vivo aparece como tempo (ou como trava). Imprime uma
 * linha JSON com os instantes, em ms desde o início.
 *
 * `FELIXO_PTY_KILL_SEM_CORRECAO=1` usa o `spawn` cru do node-pty: é o controle
 * que mostra o defeito original (o workflow `pty-kill-windows.yml` o usa para
 * provar que o runner reproduz o problema). `FELIXO_PTY_KILL_DLL=1` abre com a
 * `conpty.dll` do node-pty (o terminal do Claude no Windows).
 * `FELIXO_PTY_KILL_SOZINHA=1` faz o programa sair sozinho depois do eco, e o
 * `kill()` vem depois: é o bloco fechado com a CLI já encerrada.
 */
const nodePty = require('node-pty')
const { createNodePtySpawn } = require('../services/node-pty-windows-kill.cjs')

// Se o eco nunca vier, o kill() vem assim mesmo e o relatório sai com `usouEmMs` nulo.
const TETO_SEM_ECO_MS = 8_000

const semCorrecao = process.env.FELIXO_PTY_KILL_SEM_CORRECAO === '1'
const comDll = process.env.FELIXO_PTY_KILL_DLL === '1'
const sozinha = process.env.FELIXO_PTY_KILL_SOZINHA === '1'
const spawn = semCorrecao
  ? (file, args, options) => nodePty.spawn(file, args, options)
  : createNodePtySpawn(nodePty)

const inicio = Date.now()
const relatorio = { semCorrecao, usouEmMs: null, killEmMs: null, onExitEmMs: null, saiuEmMs: null }

// O próprio Node faz de CLI: existe em todo SO, devolve o que recebe e fica vivo até o kill.
const CLI = `
process.stdin.setRawMode(true)
process.stdin.once('data', (dados) => process.stdout.write('eco:' + dados, () => {
  if (process.env.FELIXO_PTY_KILL_SOZINHA === '1') process.exit(0)
}))
process.stdout.write('pronta')
setInterval(() => {}, 1000)
`
const sessao = spawn(process.execPath, ['-e', CLI], {
  cols: 80,
  rows: 24,
  cwd: process.cwd(),
  env: process.env,
  ...(comDll ? { useConptyDll: true } : {}),
})

function fechar() {
  if (relatorio.killEmMs !== null) return
  relatorio.killEmMs = Date.now() - inicio
  sessao.kill()
}

let saida = ''
let escreveu = false
sessao.onData((dados) => {
  // O xterm do app responde esta pergunta da conpty.dll; sem resposta ela atrasa a abertura.
  if (dados.includes('\x1b[c')) sessao.write('\x1b[?1;2c')
  saida += dados
  if (!escreveu && saida.includes('pronta')) {
    escreveu = true
    sessao.write('x')
  }
  if (relatorio.usouEmMs === null && saida.includes('eco:x')) {
    relatorio.usouEmMs = Date.now() - inicio
    if (!sozinha) fechar()
  }
})
sessao.onExit(() => {
  relatorio.onExitEmMs = Date.now() - inicio
  if (sozinha) setTimeout(fechar, 200)
})
setTimeout(fechar, TETO_SEM_ECO_MS).unref()

process.on('exit', () => {
  relatorio.saiuEmMs = Date.now() - inicio
  console.log(JSON.stringify(relatorio))
})
