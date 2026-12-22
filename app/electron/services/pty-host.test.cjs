'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Protocolo do pty-host com PTY falso: o serviço e os clientes no mesmo
 * processo, falando pelo socket (ou named pipe) de verdade.
 * O processo separado e o app morto ficam em `pty-host.integration.test.cjs`.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { createPtyHost } = require('./pty-host-server.cjs')
const { connectPtyHost } = require('./pty-host-client.cjs')
const wire = require('./pty-host-wire.cjs')
const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { esperarAte } = require('../../scripts/test-support/esperar-ate.cjs')

const TOKEN = 'a'.repeat(64)

function fakeSpawn() {
  const all = []
  const spawnPty = (file, args, options) => {
    if (file === 'nao-existe') throw new Error('arquivo não encontrado')
    let onData = () => {}
    let onExit = () => {}
    const pty = {
      pid: 1000 + all.length,
      file,
      args,
      options,
      written: [],
      sizes: [],
      killed: false,
      paused: false,
      onData: (callback) => (onData = callback),
      onExit: (callback) => (onExit = callback),
      write: (data) => pty.written.push(data),
      resize: (cols, rows) => pty.sizes.push([cols, rows]),
      kill: () => {
        pty.killed = true
        onExit({ exitCode: 0 })
      },
      pause: () => (pty.paused = true),
      resume: () => (pty.paused = false),
      emit: (data) => onData(data),
      end: (exitCode) => onExit({ exitCode }),
    }
    all.push(pty)
    return pty
  }
  return { spawnPty, all }
}

function testAddress(t) {
  // No macOS o temporário do teste passa do limite de um socket Unix.
  const dir = fs.mkdtempSync(path.join(process.platform === 'win32' ? os.tmpdir() : '/tmp', 'fx-'))
  t.after(() => removeTreeSync(dir))
  return process.platform === 'win32' ? wire.hostAddress(dir) : path.join(dir, 's', 'host.sock')
}

async function startHost(t, options = {}) {
  const address = testAddress(t)
  const fake = fakeSpawn()
  const state = { idle: false }
  const host = createPtyHost({ spawnPty: fake.spawnPty, token: TOKEN, onIdle: () => (state.idle = true), ...options })
  await host.listen(address)
  t.after(() => host.close())
  const connect = async () => {
    const client = await connectPtyHost({ address, token: TOKEN })
    t.after(() => client.close())
    return client
  }
  return { address, fake, host, state, connect }
}

/** Assina o PTY remoto e junta o que chega. */
function watch(pty) {
  const seen = { output: '', exit: null }
  pty.onData((data) => (seen.output += data))
  pty.onExit((event) => (seen.exit = event))
  return seen
}

test('abre, escreve, redimensiona e encerra pelo serviço como um IPty', async (t) => {
  const { fake, connect } = await startHost(t)
  const client = await connect()

  const pty = client.spawnPty('claude', ['--x'], { cols: 100, rows: 30, env: { A: '1' }, meta: { sessionId: 'canvas:1' } })
  const seen = watch(pty)
  pty.write('oi\r')
  pty.resize(120, 40)
  await esperarAte(() => fake.all[0]?.sizes.length === 1, 'o resize chegar ao PTY')

  const [real] = fake.all
  assert.deepEqual([real.file, real.args, real.options.env, real.written], ['claude', ['--x'], { A: '1' }, ['oi\r']])
  assert.equal(real.options.meta, undefined, 'meta é do app, não do node-pty')
  assert.equal(pty.pid, 1000)
  assert.deepEqual((await client.list()).map(({ id, cols, rows, meta, exited }) => ({ id, cols, rows, meta, exited })), [
    { id: pty.id, cols: 120, rows: 40, meta: { sessionId: 'canvas:1' }, exited: false },
  ])

  real.emit('linha 1\n')
  pty.kill('SIGTERM')
  await esperarAte(() => seen.exit, 'o fim chegar')
  assert.equal(seen.output, 'linha 1\n')
  assert.equal(seen.exit.exitCode, 0)
  assert.deepEqual(await client.list(), [])
})

test('quem reabre recebe a cauda, a saída continuada e volta a escrever', async (t) => {
  const { fake, connect } = await startHost(t)
  const first = await connect()
  const original = first.spawnPty('codex', [], { cols: 80, rows: 24, meta: { sessionId: 'canvas:2' } })
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  fake.all[0].emit('antes ')
  first.close()
  fake.all[0].emit('sem ninguém ')

  const second = await connect()
  const [session] = await second.list()
  assert.equal(session.meta.sessionId, 'canvas:2')
  const reattached = await second.attach(original.id)
  const seen = watch(reattached)
  assert.equal(reattached.tail, 'antes sem ninguém ')

  fake.all[0].emit('depois')
  reattached.write('continue\r')
  await esperarAte(() => fake.all[0].written.length === 1, 'a escrita chegar')
  await esperarAte(() => seen.output === 'depois', 'a saída nova chegar, sem repetir a cauda')
  assert.equal(fake.all[0].killed, false, 'desconectar não encerra o agente')
  assert.equal(await second.attach('desconhecido'), null)
})

test('o fim de quem terminou com o app fechado é entregue no reanexo, uma vez', async (t) => {
  const { fake, connect, state } = await startHost(t, { idleMs: 60_000 })
  const first = await connect()
  const pty = first.spawnPty('claude', [], {})
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  first.close()
  fake.all[0].emit('terminei')
  // A desconexão precisa chegar ao serviço antes do fim do processo.
  const second = await connect()
  await second.list()
  fake.all[0].end(3)

  const reattached = await second.attach(pty.id)
  const seen = watch(reattached)
  await esperarAte(() => seen.exit, 'o fim chegar')
  assert.equal(seen.exit.exitCode, 3)
  assert.equal(reattached.tail, 'terminei')
  assert.deepEqual(await second.list(), [])
  assert.equal(state.idle, false)
})

test('falha ao abrir chega como saída do terminal, sem derrubar o serviço', async (t) => {
  const { connect } = await startHost(t)
  const client = await connect()
  const seen = watch(client.spawnPty('nao-existe', [], {}))
  await esperarAte(() => seen.exit, 'o fim chegar')
  assert.equal(seen.exit.exitCode, 1)
  assert.match(seen.output, /arquivo não encontrado/)
  assert.deepEqual(await client.list(), [])
})

test('sem o token ninguém entra nem abre processo', async (t) => {
  const { address, fake } = await startHost(t)

  await assert.rejects(connectPtyHost({ address, token: 'b'.repeat(64) }), /recusou/)

  // Mandar um spawn direto, sem a prova, só derruba a conexão.
  const socket = net.connect(address)
  socket.on('error', () => {})
  socket.resume()
  socket.write(`${JSON.stringify({ t: 'spawn', id: 'x', file: 'sh', args: [] })}\n`)
  await new Promise((resolve) => socket.on('close', resolve))
  assert.equal(fake.all.length, 0)
})

test('um serviço falso, sem o token, não recebe nada do app', async (t) => {
  const address = testAddress(t)
  if (process.platform !== 'win32') fs.mkdirSync(path.dirname(address), { recursive: true })
  const received = []
  const impostor = net.createServer((socket) => {
    socket.on('error', () => {})
    wire.readMessages(socket, (message) => {
      received.push(message.t)
      wire.send(socket, { t: 'ready', proof: 'inventada' })
    })
    wire.send(socket, { t: 'challenge', v: wire.PROTOCOL_VERSION, nonce: 'n' })
  })
  await new Promise((resolve) => impostor.listen(address, resolve))
  t.after(() => impostor.close())

  await assert.rejects(connectPtyHost({ address, token: TOKEN }), /não provou/)
  assert.deepEqual(received, ['hello'])
})

test('sai quando não há processo vivo nem cliente, e não antes', async (t) => {
  const { fake, connect, state } = await startHost(t, { idleMs: 30 })
  const client = await connect()
  client.spawnPty('claude', [], {})
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  client.close()
  await new Promise((resolve) => setTimeout(resolve, 100))
  assert.equal(state.idle, false, 'com o agente vivo o serviço fica')

  fake.all[0].end(0)
  await esperarAte(() => state.idle, 'o serviço sair')
})

test('quem desconecta pausado não deixa o agente parado', async (t) => {
  const { fake, connect } = await startHost(t)
  const client = await connect()
  const pty = client.spawnPty('claude', [], {})
  pty.pause()
  await esperarAte(() => fake.all[0]?.paused, 'a pausa chegar')
  client.close()
  await esperarAte(() => !fake.all[0].paused, 'o PTY ser retomado')
})

test('a queda do serviço encerra os terminais do lado do app', async (t) => {
  const { fake, host, connect } = await startHost(t)
  const client = await connect()
  const seen = watch(client.spawnPty('claude', [], {}))
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  host.close()
  await esperarAte(() => seen.exit, 'o fim chegar')
  assert.equal(seen.exit.exitCode, 1)
})

test('endereço é local, curto e um por pasta de dados', () => {
  const linux = { platform: 'linux', env: {}, tmpdir: '/tmp' }
  const address = wire.hostAddress('/dados/a', linux)
  assert.match(address, /^[/\\]tmp[/\\]felixo-pty-\d+-[0-9a-f]{16}[/\\]host\.sock$/)
  assert.notEqual(address, wire.hostAddress('/dados/b', linux))
  assert.match(wire.hostAddress('/dados/a', { platform: 'win32' }), /^\\\\\.\\pipe\\felixo-pty-[0-9a-f]{16}$/)
})

test('o token é criado uma vez, fica só para o dono e não aceita lixo', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tk-'))
  t.after(() => removeTreeSync(dir))
  const file = path.join(dir, 'token')
  const token = wire.readOrCreateToken(file)
  assert.match(token, /^[0-9a-f]{64}$/)
  assert.equal(wire.readOrCreateToken(file), token)
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o077, 0)
  fs.writeFileSync(file, 'curto')
  assert.throws(() => wire.readOrCreateToken(file), /inválido/)
})
