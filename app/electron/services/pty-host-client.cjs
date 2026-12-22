'use strict'

/**
 * @module pty-host-client
 * Lado do app do pty-host. `spawnPty` devolve na hora um objeto com a mesma
 * forma do `IPty` do node-pty (`onData`, `onExit`, `write`, `resize`, `kill`,
 * `pause`, `resume`, `pid`), que é a costura do `PtyProcessManager`, mais
 * `setMeta`. `list` e `attach` recuperam, depois de reabrir o app, o que
 * continuou rodando.
 *
 * `close()` só desconecta: os processos seguem no serviço. `shutdown()` encerra
 * o serviço e os processos.
 */

const crypto = require('node:crypto')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createNodeEnv } = require('../core/node-runtime.cjs')
const wire = require('./pty-host-wire.cjs')

const CONNECT_TIMEOUT_MS = 10_000
const SHUTDOWN_TIMEOUT_MS = 3_000
const RETRY_MS = 100

/**
 * Sobe o serviço solto do app, para que o fim do app não o leve junto. `logFd`
 * recebe só os erros dele.
 */
function launchPtyHost({ address, tokenFile, execPath = process.execPath, script = path.join(__dirname, 'pty-host-server.cjs'), orphanMs, env = process.env, logFd = null }) {
  const output = logFd ?? 'ignore'
  const child = spawn(execPath, [script, '--launch', address, tokenFile, String(orphanMs ?? '')], {
    detached: true,
    stdio: ['ignore', output, output],
    windowsHide: true,
    cwd: os.homedir(),
    env: createNodeEnv(env),
  })
  // A falha aparece como o prazo de conexão estourando.
  child.on('error', () => {})
  child.unref()
}

/** Conecta e autentica os dois lados. Sem resposta, chama `launch` uma vez. */
async function connectPtyHost({ address, token, launch, timeoutMs = CONNECT_TIMEOUT_MS }) {
  const deadline = Date.now() + timeoutMs
  let launched = false
  for (;;) {
    try {
      return createClient(await openSocket(address, token, Math.max(1, deadline - Date.now())))
    } catch (error) {
      const absent = error.code === 'ENOENT' || error.code === 'ECONNREFUSED'
      if (!absent || !launch || Date.now() >= deadline) throw error
      if (!launched) launch()
      launched = true
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS))
    }
  }
}

function openSocket(address, token, timeoutMs) {
  return new Promise((resolve, reject) => {
    // Um socket numa pasta que outra pessoa criou não é o nosso serviço.
    if (!address.startsWith('\\\\.\\pipe\\')) wire.assertPrivateDir(path.dirname(address))
    const socket = net.connect(address)
    const nonce = crypto.randomBytes(16).toString('hex')
    let listener = null
    let challenge = null
    const fail = (error) => {
      clearTimeout(timer)
      socket.destroy()
      reject(error)
    }
    const timer = setTimeout(() => fail(new Error('O serviço de terminais não respondeu.')), timeoutMs)
    socket.on('error', fail)
    socket.on('close', () => fail(new Error('O serviço de terminais recusou a conexão.')))
    wire.readMessages(socket, (message) => {
      if (listener) return listener(message)
      if (message.t === 'challenge') {
        challenge = message
        wire.send(socket, { t: 'hello', nonce, proof: wire.proof(token, 'client', String(message.nonce)) })
        return
      }
      // Só depois desta prova o app manda algo (o ambiente do terminal tem segredos).
      if (message.t !== 'ready' || !wire.sameProof(message.proof, wire.proof(token, 'server', nonce))) {
        return fail(new Error('O serviço de terminais não provou quem é.'))
      }
      clearTimeout(timer)
      // Só quem provou o token é comparado: a versão vale para decidir o que mandar, não quem é.
      const compatible = (challenge?.min ?? challenge?.v) <= wire.PROTOCOL_VERSION && challenge?.v >= wire.MIN_SERVER_VERSION
      const server = { version: challenge?.v, compatible, pid: message.pid, runtime: message.runtime }
      resolve({ socket, server, listen: (handler) => (listener = handler) })
    })
  })
}

function createClient({ socket, listen, server }) {
  const proxies = new Map()
  const replies = new Map()
  const closeListeners = []
  let closing = false
  let sequence = 0

  listen((message) => {
    if (message.t === 'reply') {
      replies.get(message.rid)?.resolve(message)
      replies.delete(message.rid)
      return
    }
    const proxy = proxies.get(message.id)
    if (!proxy) return
    if (message.t === 'spawned') proxy.handle.pid = message.pid
    else if (message.t === 'data') proxy.data(message.data)
    else if (message.t === 'exit') {
      proxies.delete(message.id)
      proxy.exit({ exitCode: message.exitCode, signal: message.signal, ...(message.spawnError ? { spawnError: true } : {}) })
    }
  })

  socket.on('close', () => {
    if (closing) return
    // Serviço caiu: os processos se foram com ele.
    for (const proxy of proxies.values()) proxy.exit({ exitCode: 1 })
    proxies.clear()
    for (const reply of replies.values()) reply.reject(new Error('O serviço de terminais caiu.'))
    replies.clear()
    for (const listener of closeListeners) listener()
  })

  function createProxy(id) {
    let onData = null
    let onExit = null
    let ended = null
    // O que chega antes de alguém assinar (a cauda do reanexo) espera aqui.
    let pending = []
    const post = (message) => wire.send(socket, { ...message, id })
    const handle = {
      id,
      pid: undefined,
      onData(callback) {
        onData = callback
        for (const data of pending.splice(0)) callback(data)
      },
      onExit(callback) {
        onExit = callback
        if (ended) callback(ended)
      },
      write: (data) => post({ t: 'write', data }),
      resize: (cols, rows) => post({ t: 'resize', cols, rows }),
      kill: (signal) => post({ t: 'kill', signal }),
      pause: () => post({ t: 'pause' }),
      resume: () => post({ t: 'resume' }),
      setMeta: (meta) => post({ t: 'meta', meta }),
    }
    const proxy = {
      handle,
      data: (data) => (onData ? onData(data) : pending.push(data)),
      exit: (event) => {
        ended = event
        onExit?.(event)
      },
    }
    proxies.set(id, proxy)
    return proxy
  }

  function request(message) {
    return new Promise((resolve, reject) => {
      if (socket.destroyed) return reject(new Error('O serviço de terminais caiu.'))
      sequence += 1
      replies.set(sequence, { resolve, reject })
      wire.send(socket, { ...message, rid: sequence })
    })
  }

  function close() {
    closing = true
    // `end` sozinho não basta no named pipe: o serviço só vê o fim com o handle fechado.
    socket.end(() => socket.destroy())
  }

  return {
    /** Versão do serviço, se este app se entende com ele, o PID e a pasta de onde ele roda. */
    server,
    /** Chamado quando a conexão cai sem o app ter pedido: os processos se foram com o serviço. */
    onClose: (listener) => closeListeners.push(listener),
    /** `meta` é o que o app precisa para reconhecer o processo no reanexo. */
    spawnPty(file, args, { meta, ...options } = {}) {
      const proxy = createProxy(crypto.randomUUID())
      if (socket.destroyed) {
        proxy.exit({ exitCode: 1 })
        return proxy.handle
      }
      wire.send(socket, { t: 'spawn', id: proxy.handle.id, file, args, options, meta })
      return proxy.handle
    },
    async list() {
      return (await request({ t: 'list' })).sessions
    },
    /** @returns O mesmo objeto de `spawnPty` mais `cols`, `rows` e `meta`, ou `null`. */
    async attach(id) {
      // O objeto existe antes da resposta: nada que chegue junto com ela se perde.
      const proxy = createProxy(id)
      const { session } = await request({ t: 'attach', id })
      if (!session) {
        proxies.delete(id)
        return null
      }
      const { pid, cols, rows, meta, tail, chars, missed } = session
      return Object.assign(proxy.handle, { pid, cols, rows, meta, tail, chars, missed })
    },
    /** Encerra o serviço e tudo que roda nele; resolve quando a conexão fecha. */
    shutdown() {
      if (socket.destroyed) return Promise.resolve()
      closing = true
      return new Promise((resolve) => {
        const timer = setTimeout(done, SHUTDOWN_TIMEOUT_MS)
        function done() {
          clearTimeout(timer)
          socket.destroy()
          resolve()
        }
        socket.once('close', done)
        wire.send(socket, { t: 'shutdown' })
      })
    },
    close,
  }
}

module.exports = { connectPtyHost, launchPtyHost }
