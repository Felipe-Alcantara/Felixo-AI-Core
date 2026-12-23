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
      pid: file === 'conecta-depois' ? 0 : 1000 + all.length,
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

test('o pid que só existe depois de a ConPTY conectar chega a quem abriu no primeiro pedaço', async (t) => {
  const { fake, connect } = await startHost(t)
  const client = await connect()

  const pty = client.spawnPty('conecta-depois', [], {})
  const seen = watch(pty)
  await esperarAte(() => pty.pid === 0, 'o aviso de abertura chegar')
  fake.all[0].pid = 4242
  fake.all[0].emit('oi')
  await esperarAte(() => seen.output === 'oi', 'o pedaço chegar')

  assert.equal(pty.pid, 4242)

  // Sem nenhuma saída, o pid tem de chegar junto do fim.
  const mudo = client.spawnPty('conecta-depois', [], {})
  const fim = watch(mudo)
  await esperarAte(() => mudo.pid === 0, 'o aviso de abertura chegar')
  fake.all[1].pid = 4343
  fake.all[1].end(3)
  await esperarAte(() => fim.exit, 'o fim chegar')
  assert.equal(mudo.pid, 4343)
})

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
  // Pasta privada: o impostor aqui é quem não tem o token, não quem criou a pasta.
  if (process.platform !== 'win32') fs.mkdirSync(path.dirname(address), { recursive: true, mode: 0o700 })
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

test('o serviço guarda o meta e diz quanto da saída ninguém viu', async (t) => {
  const { fake, connect } = await startHost(t)
  const first = await connect()
  const pty = first.spawnPty('claude', [], {})
  pty.setMeta({ sessionId: 'canvas:1', agentSession: null })
  pty.setMeta({ sessionId: 'canvas:1', agentSession: { sessionId: 'abc' } })
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  fake.all[0].emit('vista ')
  await first.list()
  first.close()
  await new Promise((resolve) => setTimeout(resolve, 50))
  fake.all[0].emit('não vista')

  const second = await connect()
  const again = await second.attach(pty.id)
  assert.deepEqual(again.meta, { sessionId: 'canvas:1', agentSession: { sessionId: 'abc' } })
  assert.deepEqual([again.tail.slice(-again.missed), again.chars], ['não vista', 'vista não vista'.length])
  assert.equal((await second.attach(pty.id)).missed, 0, 'contado uma vez')
})

test('sem app de volta no prazo, o agente é encerrado; o fim de um no meio não renova o prazo', async (t) => {
  const { fake, connect, state } = await startHost(t, { idleMs: 60_000, orphanMs: 300 })
  const client = await connect()
  client.spawnPty('claude', [], {})
  client.spawnPty('codex', [], {})
  await esperarAte(() => fake.all.length === 2, 'os PTYs abrirem')
  const left = Date.now()
  client.close()
  await new Promise((resolve) => setTimeout(resolve, 150))
  assert.deepEqual([state.idle, fake.all[1].killed], [false, false], 'antes do prazo nada é encerrado')
  fake.all[0].end(0)

  await esperarAte(() => state.idle, 'o serviço encerrar o que sobrou')
  assert.equal(fake.all[1].killed, true)
  assert.ok(Date.now() - left < 2_000, 'o prazo conta desde que o app saiu')
})

test('voltar antes do prazo mantém o agente, e o "Sair" encerra tudo na hora', async (t) => {
  const { fake, connect, state } = await startHost(t, { orphanMs: 200 })
  const first = await connect()
  first.spawnPty('claude', [], {})
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir')
  first.close()
  const second = await connect()
  await new Promise((resolve) => setTimeout(resolve, 350))
  assert.equal(state.idle, false, 'com o app olhando não há prazo')

  await second.shutdown()
  await esperarAte(() => state.idle, 'o serviço sair')
  assert.equal(fake.all[0].killed, true)
})

test('a versão do protocolo decide se o app se entende com o serviço, e o "Sair" vale nas duas', async (t) => {
  const same = await startHost(t, { version: wire.PROTOCOL_VERSION + 1, minVersion: wire.PROTOCOL_VERSION })
  assert.equal((await same.connect()).server.compatible, true, 'serviço mais novo que ainda aceita este app')

  const { connect, state } = await startHost(t, { version: 99, minVersion: 99 })
  const client = await connect()
  assert.deepEqual([client.server.compatible, client.server.version, client.server.pid], [false, 99, process.pid])
  await client.shutdown()
  await esperarAte(() => state.idle, 'o serviço velho sair')
})

test('a conpty.dll que não abre não derruba o terminal do serviço', async (t) => {
  const tried = []
  const fake = fakeSpawn()
  const spawnPty = (file, args, options) => {
    tried.push(options.useConptyDll)
    if (options.useConptyDll) throw new Error('conpty.dll ausente')
    return fake.spawnPty(file, args, options)
  }
  const { connect } = await startHost(t, { spawnPty })
  const client = await connect()
  client.spawnPty('claude', [], { useConptyDll: true })
  await esperarAte(() => fake.all.length === 1, 'o PTY abrir sem a DLL')
  assert.deepEqual(tried, [true, false])
})

test('o app não fala com um socket em pasta que não é só dele', { skip: process.platform === 'win32' }, async (t) => {
  const { address, host } = await startHost(t)
  t.after(() => host.close())
  fs.chmodSync(path.dirname(address), 0o755)
  await assert.rejects(connectPtyHost({ address, token: TOKEN }), /não é privada/)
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
