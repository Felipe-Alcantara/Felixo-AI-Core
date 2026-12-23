'use strict'

/**
 * Filho de `pty-kill.integration.test.cjs`: abre três PTYs nativas (com e sem a
 * `conpty.dll`, como um Claude ao lado de outros terminais), encerra todas e sai
 * na hora, como o app no `will-quit`. O código de saída é o que o teste lê.
 * `FELIXO_PTY_SAIR_SEM_ESPERA=1` sai sem esperar o fim dos shells: é o controle.
 */
const nodePty = require('node-pty')
const { createNodePtySpawn, holdQuitForShells } = require('../services/node-pty-windows-kill.cjs')

const spawn = createNodePtySpawn(nodePty)
const sair = () => process.exit(0)

const abrir = (opcoes) => new Promise((resolve) => {
  const sessao = spawn(process.env.ComSpec, [], { cols: 80, rows: 24, cwd: process.cwd(), env: process.env, ...opcoes })
  sessao.onData((dados) => {
    if (dados.includes('\x1b[c')) sessao.write('\x1b[?1;2c')
    if (dados.includes('>')) resolve(sessao)
  })
})

Promise.all([abrir({ useConptyDll: true }), abrir({}), abrir({ useConptyDll: true })]).then((sessoes) => {
  for (const sessao of sessoes) sessao.kill()
  const segurou = process.env.FELIXO_PTY_SAIR_SEM_ESPERA !== '1' && holdQuitForShells({ preventDefault() {} }, { quit: sair })
  if (!segurou) sair()
})
