'use strict'

/**
 * Faz o papel do processo principal em `pty-host.integration.test.cjs`: sobe o
 * serviço de verdade, abre um PTY nativo, imprime o id dele e fica vivo até ser
 * morto à força.
 *
 * Uso: `node pty-host-app.cjs <endereço> <arquivo-do-token>`.
 */
const wire = require('../services/pty-host-wire.cjs')
const { connectPtyHost, launchPtyHost } = require('../services/pty-host-client.cjs')

// O próprio Node faz de agente: conta sem parar e repete cada linha digitada.
const AGENTE = "let n = 0; setInterval(() => console.log('tick ' + ++n), 100); process.stdin.on('data', (d) => console.log('eco:' + String(d).trim()))"

async function main([address, tokenFile]) {
  const client = await connectPtyHost({
    address,
    token: wire.readOrCreateToken(tokenFile),
    launch: () => launchPtyHost({ address, tokenFile }),
  })
  const pty = client.spawnPty(process.execPath, ['-e', AGENTE], {
    cols: 80,
    rows: 24,
    cwd: process.cwd(),
    env: process.env,
    meta: { sessionId: 'canvas:agente' },
  })
  let seen = ''
  pty.onData((data) => {
    seen += data
    if (seen.includes('tick 3')) {
      console.log(pty.id)
      seen = ''
    }
  })
  setInterval(() => {}, 1000)
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error)
  process.exit(1)
})
