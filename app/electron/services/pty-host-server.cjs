'use strict'

/**
 * @module pty-host-server
 * Serviço que é dono dos PTYs num processo separado do app, para que matar ou
 * atualizar o processo principal não mate os agentes. É fino de propósito:
 * guarda o processo, a cauda da saída e o `meta` que o app usa para
 * reconhecê-lo; contas, descoberta de conversa e fila de escrita continuam no
 * app, que é o cliente (`pty-host-client.cjs`). Ligado ao app por
 * `pty-host-keeper.cjs`.
 *
 * Sai sozinho sem processo vivo e sem cliente. Com processo vivo e sem cliente,
 * espera `ORPHAN_MS` por um app e então encerra tudo.
 *
 * Roda de uma cópia fora da pasta de instalação (`pty-host-runtime.cjs`): o que
 * este arquivo passar a importar precisa entrar em `SERVER_FILES` de lá.
 *
 * Uso: `node pty-host-server.cjs [--launch] <endereço> <arquivo-do-token> [prazo-em-ms]`.
 */

const crypto = require('node:crypto')
const { spawn } = require('node:child_process')
const fs = require('node:fs')
const net = require('node:net')
const os = require('node:os')
const path = require('node:path')
const { createReplayBuffer } = require('./pty-replay-buffer.cjs')
const wire = require('./pty-host-wire.cjs')

const REPLAY_CHARS = 200_000
const IDLE_MS = 10_000
// Agente sem tela gasta cota sem ninguém ver. Meia hora cobre atualizar, reinstalar e reabrir depois de travar.
const ORPHAN_MS = 30 * 60_000
const AUTH_MS = 5_000
/** Cliente que parou de ler não pode fazer o serviço (e os agentes) estourarem a memória. */
const MAX_PENDING_BYTES = 64 * 1024 * 1024

/**
 * @param {{ spawnPty: Function, token: string, idleMs?: number, orphanMs?: number, onIdle?: () => void, platformName?: string, version?: number, minVersion?: number, runtime?: string }} options
 */
function createPtyHost({
  spawnPty,
  token,
  idleMs = IDLE_MS,
  orphanMs = ORPHAN_MS,
  onIdle = () => {},
  platformName = process.platform,
  version = wire.PROTOCOL_VERSION,
  minVersion = wire.MIN_CLIENT_VERSION,
  runtime,
}) {
  const sessions = new Map()
  const sockets = new Set()
  const clients = new Set()
  const server = net.createServer(accept)
  let idleTimer = null
  let closed = false
  // Desde quando não há app conectado: o fim de um agente no meio não renova o prazo.
  let aloneSince = null

  function checkIdle() {
    clearTimeout(idleTimer)
    idleTimer = null
    if (closed || clients.size > 0) {
      aloneSince = null
      return
    }
    aloneSince ??= Date.now()
    const alive = [...sessions.values()].some((session) => !session.exit)
    idleTimer = alive
      ? setTimeout(stop, Math.max(0, aloneSince + orphanMs - Date.now()), 'sem app no prazo')
      : setTimeout(stop, idleMs, 'nada para segurar')
  }

  function stop(reason) {
    // Vai para o log do serviço: é o que explica um agente que "sumiu" com o app fechado.
    const alive = [...sessions.values()].filter((session) => !session.exit).length
    console.error(`[felixo] pty-host: encerrando (${reason}; ${alive} processo(s) vivo(s), ${new Date().toISOString()})`)
    close()
    onIdle()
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
      console.error(`[felixo] pty-host: app desconectado (${new Date().toISOString()})`)
      for (const session of sessions.values()) {
        // Daqui em diante ninguém vê a saída: quem reanexar precisa saber quanto perdeu.
        if (session.clients.delete(socket) && session.clients.size === 0) session.missedFrom ??= session.chars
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
        console.error(`[felixo] pty-host: app conectado (${new Date().toISOString()})`)
        checkIdle()
        wire.send(socket, { t: 'ready', proof: wire.proof(token, 'server', String(message.nonce)), pid: process.pid, runtime })
      },
      () => (authenticated ? wire.MAX_MESSAGE_CHARS : wire.MAX_UNAUTHENTICATED_CHARS),
    )
    wire.send(socket, { t: 'challenge', v: version, min: minVersion, nonce })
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

  function openPty(file, args, options) {
    try {
      return spawnPty(file, args, options)
    } catch (error) {
      // A conpty.dll que não carrega: o app não recebe o erro daqui, então a volta à ConPTY do Windows é feita aqui.
      if (!options?.useConptyDll) throw error
      return spawnPty(file, args, { ...options, useConptyDll: false })
    }
  }

  function spawnSession(socket, { id, file, args, options, meta }) {
    if (typeof id !== 'string' || !id || sessions.has(id)) return
    let pty
    try {
      pty = openPty(file, args, options)
    } catch (error) {
      wire.send(socket, { t: 'data', id, data: `\r\n${error.message}\r\n` })
      wire.send(socket, { t: 'exit', id, exitCode: 1, spawnError: true })
      return
    }
    const session = {
      pty,
      cols: options?.cols,
      rows: options?.rows,
      meta: meta ?? null,
      tail: createReplayBuffer(REPLAY_CHARS),
      chars: 0,
      missedFrom: null,
      clients: new Set([socket]),
      pausedBy: new Set(),
      exit: null,
    }
    sessions.set(id, session)
    // No Windows o pid é 0 até a ConPTY conectar (node-pty 1.2): quem abriu recebe o real no primeiro pedaço.
    let pidPendente = !pty.pid
    pty.onData((data) => {
      if (pidPendente && pty.pid) {
        pidPendente = false
        broadcast(session, { t: 'spawned', id, pid: pty.pid })
      }
      const text = String(data)
      session.tail.append(text)
      session.chars += text.length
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

  function describe(id, { pty, cols, rows, meta, exit, chars }) {
    return { id, pid: pty.pid, cols, rows, meta, chars, exited: Boolean(exit) }
  }

  function handle(socket, message) {
    const { t, id, rid } = message
    if (t === 'spawn') return spawnSession(socket, message)
    if (t === 'list') {
      return wire.send(socket, { t: 'reply', rid, sessions: [...sessions].map((entry) => describe(...entry)) })
    }
    // O "Sair" do app: nada fica rodando.
    if (t === 'shutdown') return stop('o app pediu')
    const session = sessions.get(id)
    if (t === 'attach') {
      if (!session) return wire.send(socket, { t: 'reply', rid, session: null })
      session.clients.add(socket)
      // Resposta antes de qualquer dado novo: a cauda e o fluxo não se sobrepõem.
      const missed = session.missedFrom === null ? 0 : session.chars - session.missedFrom
      session.missedFrom = null
      wire.send(socket, { t: 'reply', rid, session: { ...describe(id, session), tail: session.tail.toString(), missed } })
      if (session.exit) {
        wire.send(socket, { t: 'exit', id, ...session.exit })
        sessions.delete(id)
      }
      return
    }
    if (!session) return
    if (t === 'meta') {
      session.meta = message.meta ?? null
    } else if (t === 'kill') {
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
      fs.mkdirSync(path.dirname(address), { recursive: true, mode: 0o700 })
      wire.assertPrivateDir(path.dirname(address))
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

/**
 * O processo do Electron passa adiante descritores que o serviço não pode
 * segurar (soquetes do Chromium, o cano do AppImage): vivos aqui, os processos
 * do app morto não encerram e as portas dele ficam presas. Cada um que está
 * aberto neste intermediário vira `/dev/null` no serviço.
 */
function cleanStdio() {
  const stdio = ['ignore', 'inherit', 'inherit']
  if (process.platform === 'win32') return stdio
  const open = new Set(fs.readdirSync('/dev/fd').map(Number))
  const empty = fs.openSync('/dev/null', 'r+')
  for (let fd = 3; fd <= Math.max(...open); fd += 1) stdio.push(open.has(fd) ? empty : 'ignore')
  return stdio
}

async function main(argv) {
  // O app sobe por um intermediário que sai na hora: sem pai vivo, encerrar a
  // árvore de processos do app (`taskkill /T`) não alcança o serviço.
  if (argv[0] === '--launch') {
    spawn(process.execPath, [__filename, ...argv.slice(1)], {
      detached: true,
      stdio: cleanStdio(),
      windowsHide: true,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    }).unref()
    return
  }
  const [address, tokenFile, orphanMs] = argv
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
    ...(Number(orphanMs) > 0 ? { orphanMs: Number(orphanMs) } : {}),
    runtime: path.dirname(__dirname),
    // No Windows 11 o `process.exit` espera para sempre a thread de leitura da ConPTY recém-fechada: o serviço ficava
    // parado no computador a cada "Sair" (5 de 5 medidos). Já está tudo encerrado aqui, então o processo só termina.
    onIdle: () => (process.platform === 'win32' ? process.kill(process.pid, 'SIGKILL') : process.exit(0)),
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
