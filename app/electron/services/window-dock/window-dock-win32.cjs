'use strict'

/**
 * @module window-dock-win32
 * Adaptador do Windows do encaixe de janelas (contrato em
 * `window-dock-service.cjs`). Quem fala com o user32 é um PowerShell que fica
 * vivo (`window-dock-win32.ps1`): sem módulo nativo para compilar, e uma janela
 * travada nunca segura o processo principal, que só escreve num cano.
 */

const childProcess = require('node:child_process')
const path = require('node:path')
const { appText } = require('../../core/app-locale.cjs')

// O PowerShell não lê de dentro do asar (`asarUnpack` no package.json).
const SCRIPT = path.join(__dirname, 'window-dock-win32.ps1').replace('app.asar', 'app.asar.unpacked')

const MENSAGENS = {
  get closed() {
    return appText('A janela já foi fechada.', 'The window has already been closed.')
  },
  get elevated() {
    return appText('Aberta como administrador: o Windows não deixa um programa comum mexer nela.', "Opened as administrator: Windows doesn't let a regular program touch it.")
  },
}

function createWindowsDockAdapter({ spawn = childProcess.spawn, env = process.env, ownPid = process.pid, hostHandle }) {
  let helper = null
  let seq = 0
  const pending = new Map()
  const listeners = new Set()
  const emit = (event) => listeners.forEach((listener) => listener(event))

  function start() {
    if (helper) return helper
    const powershell = path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
    const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let buffer = ''
    let errors = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) receive(line)
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      errors = (errors + chunk).slice(-500)
    })
    // Sem este ouvinte, um cano quebrado derrubaria o app.
    child.stdin.on('error', () => {})
    const stopped = () => {
      if (helper !== child) return
      helper = null
      const reason = new Error(errors.trim() || appText('O ajudante de janelas parou.', 'The window helper stopped.'))
      for (const request of pending.values()) request.reject(reason)
      pending.clear()
      emit({ type: 'lost' })
    }
    child.on('error', stopped)
    child.on('exit', stopped)
    helper = child
    return child
  }

  function receive(line) {
    let message
    try {
      message = JSON.parse(line)
    } catch {
      return
    }
    if (message.type) return emit(message)
    const request = pending.get(message.seq)
    if (!request) return undefined
    pending.delete(message.seq)
    if (message.ok) request.resolve(message.result)
    else request.reject(new Error(MENSAGENS[message.error] ?? message.error))
    return undefined
  }

  function send(cmd, fields = {}) {
    const child = start()
    const id = ++seq
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject })
      child.stdin.write(`${JSON.stringify({ seq: id, cmd, ...fields })}\n`)
    })
  }

  // Sem ajudante vivo não há janela encaixada: nada a fazer, e nada de subir um.
  const sendIfRunning = (cmd, fields) => (helper ? send(cmd, fields) : Promise.resolve())

  return {
    availability() {
      // Já sobe o ajudante: compilar o C# leva segundos, e a lista vem em seguida.
      start()
      return Promise.resolve({ available: true })
    },
    async list() {
      const windows = (await send('list', { pid: ownPid })) ?? []
      return windows.map((w) => ({
        id: w.id,
        title: w.title,
        app: w.app,
        resizable: w.resizable,
        ...(w.elevated ? { unavailable: MENSAGENS.elevated } : {}),
      }))
    },
    dock: (id) => send('dock', { id }),
    place: (id, rect) => sendIfRunning('place', { id, rect, host: hostHandle() }),
    minimize: (id) => sendIfRunning('minimize', { id }),
    release: (id) => sendIfRunning('release', { id }),
    releaseAll: () => sendIfRunning('release-all'),
    /** Fecha a entrada: o ajudante devolve o que sobrou e sai. */
    dispose() {
      helper?.stdin.end()
      helper = null
    },
    onEvent(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}

module.exports = { SCRIPT, createWindowsDockAdapter }
