'use strict'

/**
 * @module window-dock-helper
 * O cano com o ajudante de janelas de cada sistema: um processo que fica vivo,
 * lê um pedido JSON por linha e responde uma linha. Sobe no primeiro pedido;
 * parado, rejeita o que esperava resposta e avisa `lost`.
 */

const childProcess = require('node:child_process')
const { appText } = require('../../core/app-locale.cjs')

function createHelperPipe({ spawn = childProcess.spawn, command, args, messages = {} }) {
  let helper = null
  let seq = 0
  const pending = new Map()
  const listeners = new Set()
  const emit = (event) => listeners.forEach((listener) => listener(event))

  function start() {
    if (helper) return helper
    const child = spawn(command, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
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
    else request.reject(new Error(messages[message.error] ?? message.error))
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

  return {
    start,
    send,
    // Sem ajudante vivo não há janela encaixada: nada a fazer, e nada de subir um.
    sendIfRunning: (cmd, fields) => (helper ? send(cmd, fields) : Promise.resolve()),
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

module.exports = { createHelperPipe }
