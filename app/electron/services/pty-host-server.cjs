'use strict'

/**
 * @module pty-host-server
 * Serviço que é dono dos PTYs num processo separado do app, para que matar o
 * processo principal não mate os agentes. É fino de propósito: guarda o
 * processo e a cauda da saída; contas, descoberta de conversa e fila de escrita
 * continuam no app, que é o cliente (`pty-host-client.cjs`).
 *
 * Sai sozinho quando não há processo vivo nem cliente conectado.
 *
 * Ainda não é usado pelo app: falta ligar o `PtyProcessManager` e o reanexo do
 * canvas (ver `docs/projeto/ARQUITETURA.md`).
 *
 * Uso: `node pty-host-server.cjs <endereço> <arquivo-do-token>`.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createReplayBuffer } = require('./pty-replay-buffer.cjs')
const wire = require('./pty-host-wire.cjs')

const REPLAY_CHARS = 200_000
const IDLE_MS = 10_000
const AUTH_MS = 5_000
/** Cliente que parou de ler não pode fazer o serviço (e os agentes) estourarem a memória. */
const MAX_PENDING_BYTES = 64 * 1024 * 1024

/**
 * @param {{ spawnPty: Function, token: string, idleMs?: number, onIdle?: () => void, platformName?: string }} options
 */
function createPtyHost({ spawnPty, token, idleMs = IDLE_MS, onIdle = () => {}, platformName = process.platform }) {
  const sessions = new Map()
  const sockets = new Set()
  const clients = new Set()
  const server = net.createServer(accept)
  let idleTimer = null
  let closed = false

  function checkIdle() {
    clearTimeout(idleTimer)
    idleTimer = null
    if (closed || clients.size > 0 || [...sessions.values()].some((session) => !session.exit)) return
    idleTimer = setTimeout(() => {
      close()
      onIdle()
    }, idleMs)
  }

  function accept(socket) {
    sockets.add(socket)
    let authenticated = false
    const nonce = crypto.randomBytes(16).toString('hex')
    const deadline = setTimeout(() => socket.destroy(), AUTH_MS)
    socket.on('error', () => socket.destroy())
    socket.on('close', () => {
      clearTimeout(deadline)
      sockets.delete(socket)
      if (!clients.delete(socket)) return
      for (const session of sessions.values()) {
        session.clients.delete(socket)
        release(session, socket)
      }
      checkIdle()
    })
    wire.readMessages(
      socket,
      (message) => {
        if (authenticated) {
          // Uma mensagem ruim nunca derruba o serviço: ele segura todos os agentes.
          try {
            handle(socket, message)
          } catch (error) {
            console.error('[felixo] pty-host: mensagem recusada:', error.message)
          }
          return
        }
        if (message.t !== 'hello' || !wire.sameProof(message.proof, wire.proof(token, 'client', nonce))) {
          socket.destroy()
          return
        }
        authenticated = true
        clearTimeout(deadline)
        clients.add(socket)
        checkIdle()
        wire.send(socket, { t: 'ready', proof: wire.proof(token, 'server', String(message.nonce)) })
      },
      () => (authenticated ? wire.MAX_MESSAGE_CHARS : wire.MAX_UNAUTHENTICATED_CHARS),
    )
    wire.send(socket, { t: 'challenge', v: wire.PROTOCOL_VERSION, nonce })
  }

  function broadcast(session, message) {
    for (const socket of session.clients) {
      wire.send(socket, message)
      if (socket.writableLength > MAX_PENDING_BYTES) socket.destroy()
    }
  }

  function release(session, socket) {
    if (session.pausedBy.delete(socket) && session.pausedBy.size === 0) attempt(() => session.pty.resume?.())
  }

  /** O PTY pode já ter saído: escrever, redimensionar ou encerrar vira nada. */
  function attempt(action) {
    try {
      action()
    } catch {
      // Ver acima.
    }
  }

  function killPty(session, signal) {
    // O node-pty recusa sinal explícito no Windows.
    attempt(() => (platformName === 'win32' ? session.pty.kill() : session.pty.kill(signal)))
  }

  function spawnSession(socket, { id, file, args, options, meta }) {
    if (typeof id !== 'string' || !id || sessions.has(id)) return
    let pty
    try {
      pty = spawnPty(file, args, options)
    } catch (error) {
      wire.send(socket, { t: 'data', id, data: `\r\n${error.message}\r\n` })
      wire.send(socket, { t: 'exit', id, exitCode: 1 })
      return
    }
    const session = {
      pty,
      cols: options?.cols,
      rows: options?.rows,
      meta: meta ?? null,
      tail: createReplayBuffer(REPLAY_CHARS),
      clients: new Set([socket]),
      pausedBy: new Set(),
      exit: null,
    }
    sessions.set(id, session)
    pty.onData((data) => {
      const text = String(data)
      session.tail.append(text)
      broadcast(session, { t: 'data', id, data: text })
    })
    pty.onExit(({ exitCode, signal }) => {
      session.exit = { exitCode, signal }
      // Sem ninguém ouvindo, o fim fica guardado para quem reanexar.
      if (session.clients.size > 0) {
        broadcast(session, { t: 'exit', id, exitCode, signal })
        sessions.delete(id)
      }
      checkIdle()
    })
    wire.send(socket, { t: 'spawned', id, pid: pty.pid })
  }

  function describe(id, { pty, cols, rows, meta, exit }) {
    return { id, pid: pty.pid, cols, rows, meta, exited: Boolean(exit) }
  }

  function handle(socket, message) {
    const { t, id, rid } = message
    if (t === 'spawn') return spawnSession(socket, message)
    if (t === 'list') {
      return wire.send(socket, { t: 'reply', rid, sessions: [...sessions].map((entry) => describe(...entry)) })
    }
    const session = sessions.get(id)
    if (t === 'attach') {
      if (!session) return wire.send(socket, { t: 'reply', rid, session: null })
      session.clients.add(socket)
      // Resposta antes de qualquer dado novo: a cauda e o fluxo não se sobrepõem.
      wire.send(socket, { t: 'reply', rid, session: { ...describe(id, session), tail: session.tail.toString() } })
      if (session.exit) {
        wire.send(socket, { t: 'exit', id, ...session.exit })
        sessions.delete(id)
      }
      return
    }
    if (!session) return
    if (t === 'kill') {
      if (session.exit) sessions.delete(id)
      else killPty(session, message.signal)
    } else if (session.exit) {
      return
    } else if (t === 'write') {
      attempt(() => session.pty.write(String(message.data)))
    } else if (t === 'resize') {
      attempt(() => {
        session.pty.resize(message.cols, message.rows)
        session.cols = message.cols
        session.rows = message.rows
      })
    } else if (t === 'pause') {
      if (session.pausedBy.size === 0) attempt(() => session.pty.pause?.())
      session.pausedBy.add(socket)
    } else if (t === 'resume') {
      release(session, socket)
    }
  }

  async function listen(address) {
    if (!address.startsWith('\\\\.\\pipe\\')) {
      ensurePrivateDir(path.dirname(address))
      // Socket que sobrou de um serviço morto: ninguém atende, pode sair.
      if (!(await answers(address))) attempt(() => fs.unlinkSync(address))
    }
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(address, () => {
        server.off('error', reject)
        resolve()
      })
    })
    checkIdle()
  }

  function close() {
    closed = true
    clearTimeout(idleTimer)
    for (const session of sessions.values()) {
      // O cliente tem de ver a queda da conexão, não um fim normal do terminal.
      session.clients.clear()
      if (!session.exit) killPty(session, 'SIGKILL')
    }
    sessions.clear()
    server.close()
    for (const socket of sockets) socket.destroy()
  }

  return { listen, close }
}

/** O diretório do socket só pode ser nosso: em /tmp outro usuário poderia criá-lo antes. */
function ensurePrivateDir(dir) {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  const stat = fs.lstatSync(dir)
  if (!stat.isDirectory() || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0) {
    throw new Error('A pasta do serviço de terminais não é privada deste usuário.')
  }
}

function answers(address) {
  return new Promise((resolve) => {
    const socket = net.connect(address)
    socket.on('connect', () => {
      socket.destroy()
      resolve(true)
    })
    socket.on('error', () => resolve(false))
  })
}

async function main([address, tokenFile]) {
  // Sem isto, um shell aberto pelo serviço herdaria o modo Node do Electron.
  delete process.env.ELECTRON_RUN_AS_NODE
  // Como no processo principal do app, um erro solto não derruba os agentes.
  process.on('uncaughtException', (error) => console.error('[felixo] pty-host:', error))
  // Não segurar a pasta de instalação (o instalador precisa trocá-la).
  process.chdir(os.homedir())
  const { createNodePtySpawn } = require('./node-pty-windows-kill.cjs')
  require('./pty-native-assets.cjs').ensureNodePtySpawnHelperExecutable({ platformName: process.platform })
  const host = createPtyHost({
    spawnPty: createNodePtySpawn(require('node-pty'), { platformName: process.platform }),
    token: wire.readOrCreateToken(tokenFile),
    onIdle: () => process.exit(0),
  })
  await host.listen(address)
}

if (require.main === module) {
  // Endereço já ocupado (outro serviço subiu primeiro) também cai aqui.
  main(process.argv.slice(2)).catch((error) => {
    console.error('[felixo] pty-host não subiu:', error.message)
    process.exit(1)
  })
}

module.exports = { createPtyHost }
