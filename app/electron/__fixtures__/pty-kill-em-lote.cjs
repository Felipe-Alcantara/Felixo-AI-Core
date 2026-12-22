'use strict'

/**
 * Filho de `pty-kill.integration.test.cjs` e de `repro-pty-kill.cjs --sessoes`:
 * abre N PTYs com o shell do sistema, encerra todas no mesmo tick, espera as
 * saídas e repete M lotes. Recebe `<sessões> <lotes>` e imprime uma linha JSON
 * por lote concluído, com quantos shells ainda viviam logo depois dos `kill()`.
 * Escreve direto no descritor 1 para a linha não se perder se o processo cair.
 *
 * `FELIXO_PTY_KILL_SEM_CORRECAO=1` usa o `spawn` cru do node-pty (controle) e
 * `FELIXO_PTY_KILL_DLL=1` abre com a `conpty.dll` do node-pty.
 */
const fs = require('node:fs')
const nodePty = require('node-pty')
const { createNodePtySpawn } = require('../services/node-pty-windows-kill.cjs')

const [sessoes, lotes] = process.argv.slice(2).map(Number)
const spawn =
  process.env.FELIXO_PTY_KILL_SEM_CORRECAO === '1'
    ? (file, args, options) => nodePty.spawn(file, args, options)
    : createNodePtySpawn(nodePty)
const shell = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : '/bin/sh'

function vivo(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function main() {
  for (let lote = 1; lote <= lotes; lote += 1) {
    const abertas = Array.from({ length: sessoes }, () => {
      const comDll = process.env.FELIXO_PTY_KILL_DLL === '1'
      const sessao = spawn(shell, [], {
        cols: 80, rows: 24, cwd: process.cwd(), env: process.env,
        ...(comDll ? { useConptyDll: true } : {}),
      })
      return {
        sessao,
        // Com a DLL o primeiro dado é só o preâmbulo dela: espera o prompt e responde a pergunta que ela faz.
        pronta: new Promise((resolve) => sessao.onData((dados) => {
          if (dados.includes('\x1b[c')) sessao.write('\x1b[?1;2c')
          if (!comDll || dados.includes('>')) resolve()
        })),
        saiu: new Promise((resolve) => sessao.onExit(resolve)),
      }
    })
    await Promise.all(abertas.map(({ pronta }) => pronta))
    for (const { sessao } of abertas) sessao.kill()
    const vivos = abertas.filter(({ sessao }) => vivo(sessao.pid)).length
    await Promise.all(abertas.map(({ saiu }) => saiu))
    fs.writeSync(1, `${JSON.stringify({ lote, vivos })}\n`)
  }
  // O `spawn` cru deixa o timer de 5 s do node-pty armado.
  process.exit(0)
}

main()
