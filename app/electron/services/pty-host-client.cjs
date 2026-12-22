'use strict'

/**
 * @module pty-host-client
 * Lado do app do pty-host. `spawnPty` devolve na hora um objeto com a mesma
 * forma do `IPty` do node-pty (`onData`, `onExit`, `write`, `resize`, `kill`,
 * `pause`, `resume`, `pid`), que é a costura do `PtyProcessManager`. `list` e
 * `attach` recuperam, depois de reabrir o app, o que continuou rodando.
 *
 * `close()` só desconecta: os processos seguem no serviço.
 */

const crypto = require('node:crypto')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { spawn } = require('node:child_process')
const { createNodeEnv } = require('../core/node-runtime.cjs')
const wire = require('./pty-host-wire.cjs')

const CONNECT_TIMEOUT_MS = 10_000
const RETRY_MS = 100

/** Sobe o serviço solto do app, para que o fim do app não o leve junto. */
function launchPtyHost({ address, tokenFile, execPath = process.execPath }) {
  const child = spawn(execPath, [path.join(__dirname, 'pty-host-server.cjs'), address, tokenFile], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
    cwd: os.homedir(),
    env: createNodeEnv(),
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
    const socket = net.connect(address)
    const nonce = crypto.randomBytes(16).toString('hex')
    let listener = null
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
        if (message.v !== wire.PROTOCOL_VERSION) {
          return fail(Object.assign(new Error('O serviço de terminais é de outra versão.'), { code: 'PTY_HOST_VERSION' }))
        }
        wire.send(socket, { t: 'hello', nonce, proof: wire.proof(token, 'client', String(message.nonce)) })
        return
      }
      // Só depois desta prova o app manda algo (o ambiente do terminal tem segredos).
      if (message.t !== 'ready' || !wire.sameProof(message.proof, wire.proof(token, 'server', nonce))) {
        return fail(new Error('O serviço de terminais não provou quem é.'))
      }
      clearTimeout(timer)
      resolve({ socket, listen: (handler) => (listener = handler) })
    })
  })
}

function createClient({ socket, listen }) {
  const proxies = new Map()
  const replies = new Map()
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
      proxy.exit({ exitCode: message.exitCode, signal: message.signal })
    }
  })

  socket.on('close', () => {
    if (closing) return
    // Serviço caiu: os processos se foram com ele.
    for (const proxy of proxies.values()) proxy.exit({ exitCode: 1 })
    proxies.clear()
    for (const reply of replies.values()) reply.reject(new Error('O serviço de terminais caiu.'))
    replies.clear()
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

  return {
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
      return Object.assign(proxy.handle, { pid: session.pid, cols: session.cols, rows: session.rows, meta: session.meta, tail: session.tail })
    },
    close() {
      closing = true
      // `end` sozinho não basta no named pipe: o serviço só vê o fim com o handle fechado.
      socket.end(() => socket.destroy())
    },
  }
}

module.exports = { connectPtyHost, launchPtyHost }
