'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * O que o pty-host promete, com processo separado e node-pty de verdade: matar o
 * processo principal não mata o agente, quem reabre o reencontra com a saída
 * continuada, e o serviço sai quando não sobra nada.
 */

const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const wire = require('./pty-host-wire.cjs')
const { connectPtyHost, launchPtyHost } = require('./pty-host-client.cjs')
const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { esperarAte } = require('../../scripts/test-support/esperar-ate.cjs')

const FIXTURE = path.join(__dirname, '..', '__fixtures__', 'pty-host-app.cjs')
const vivo = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const lastTick = (text) => Number([...text.matchAll(/tick (\d+)/g)].pop()?.[1] ?? 0)

test('matar o processo principal deixa o agente vivo, e quem reabre reanexa', { timeout: 90_000 }, async (t) => {
  const posix = process.platform !== 'win32'
  // No macOS o temporário do teste passa do limite de um socket Unix.
  const dir = fs.mkdtempSync(path.join(posix ? '/tmp' : os.tmpdir(), 'fx-'))
  const address = posix ? path.join(dir, 's', 'host.sock') : wire.hostAddress(dir)
  const tokenFile = path.join(dir, 'token')

  const app = spawn(process.execPath, [FIXTURE, address, tokenFile], { stdio: ['ignore', 'pipe', 'inherit'] })
  let printed = ''
  app.stdout.on('data', (data) => (printed += data))
  let client = null
  let pty = null
  t.after(() => {
    app.kill('SIGKILL')
    pty?.kill('SIGKILL')
    client?.close()
    removeTreeSync(dir)
  })
  await esperarAte(() => printed.includes('\n'), 'o processo principal abrir o agente', { prazoMs: 30_000 })
  const id = printed.split(/\r?\n/)[0]

  app.kill('SIGKILL')
  await new Promise((resolve) => app.once('exit', resolve))

  client = await connectPtyHost({ address, token: wire.readOrCreateToken(tokenFile) })
  const [session] = await client.list()
  assert.deepEqual([session.id, session.meta.sessionId, session.exited], [id, 'canvas:agente', false])

  pty = await client.attach(id)
  let output = ''
  let exit = null
  pty.onData((data) => (output += data))
  pty.onExit((event) => (exit = event))
  const before = lastTick(pty.tail)
  assert.ok(before >= 3, `a cauda devia ter a saída de antes: ${JSON.stringify(pty.tail.slice(-200))}`)
  await esperarAte(() => lastTick(output) > before + 3, 'o agente continuar trabalhando')

  pty.write('continua\r')
  await esperarAte(() => output.includes('eco:continua'), 'o agente ler o que foi digitado')

  pty.kill('SIGKILL')
  await esperarAte(() => exit, 'o fim do agente chegar')
  const servico = client.server.pid
  client.close()

  // Sem processo vivo nem cliente o serviço sai sozinho (10 s).
  let gone = false
  const deadline = Date.now() + 30_000
  while (!gone && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 12_000))
    gone = await connectPtyHost({ address, token: wire.readOrCreateToken(tokenFile), timeoutMs: 2_000 }).then(
      (again) => (again.close(), false),
      () => true,
    )
  }
  assert.ok(gone, 'o serviço continuou rodando sem nada para segurar')
  // Não atender mais não basta: no Windows 11 o processo parava no meio da saída e ficava no computador.
  await esperarAte(() => !vivo(servico), 'o processo do serviço sair')
})

for (const [caso, encerrar] of [
  ['o app manda sair', (client) => client.shutdown()],
  ['o app não volta no prazo', (client) => client.close()],
]) {
  test(`${caso}: o agente e o próprio serviço saem do computador`, { timeout: 60_000 }, async (t) => {
    const posix = process.platform !== 'win32'
    const dir = fs.mkdtempSync(path.join(posix ? '/tmp' : os.tmpdir(), 'fx-'))
    const address = posix ? path.join(dir, 's', 'host.sock') : wire.hostAddress(dir)
    const tokenFile = path.join(dir, 'token')
    const client = await connectPtyHost({ address, token: wire.readOrCreateToken(tokenFile), timeoutMs: 30_000, launch: () => launchPtyHost({ address, tokenFile, orphanMs: 2_000 }) })
    const servico = client.server.pid
    t.after(() => {
      if (vivo(servico)) process.kill(servico, 'SIGKILL')
      removeTreeSync(dir)
    })
    const pty = client.spawnPty(process.execPath, ['-e', 'setInterval(() => console.log("x".repeat(200)), 20)'], { cwd: dir, env: process.env, cols: 80, rows: 24 })
    let output = ''
    pty.onData((data) => (output += data))
    await esperarAte(() => output.length > 20_000, 'o agente escrever')

    await encerrar(client)
    await esperarAte(() => !vivo(pty.pid), 'o agente sair', { prazoMs: 15_000 })
    // Não atender mais não basta: no Windows 11 o processo parava no meio da saída e ficava no computador.
    await esperarAte(() => !vivo(servico), 'o processo do serviço sair')
  })
}
