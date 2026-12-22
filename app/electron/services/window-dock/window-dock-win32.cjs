'use strict'

/**
 * @module window-dock-win32
 * Adaptador do Windows do encaixe de janelas (contrato em
 * `window-dock-service.cjs`). Quem fala com o user32 é um PowerShell que fica
 * vivo (`window-dock-win32.ps1`): sem módulo nativo para compilar, e uma janela
 * travada nunca segura o processo principal, que só escreve num cano.
 */

const path = require('node:path')
const { createHelperPipe } = require('./window-dock-helper.cjs')

// O PowerShell não lê de dentro do asar (`asarUnpack` no package.json).
const SCRIPT = path.join(__dirname, 'window-dock-win32.ps1').replace('app.asar', 'app.asar.unpacked')

const MENSAGENS = {
  closed: 'A janela já foi fechada.',
  elevated: 'Aberta como administrador: o Windows não deixa um programa comum mexer nela.',
}
const ELEVADA = MENSAGENS.elevated

function createWindowsDockAdapter({ spawn, env = process.env, ownPid = process.pid, hostHandle }) {
  const pipe = createHelperPipe({
    spawn,
    command: path.join(env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', SCRIPT],
    messages: MENSAGENS,
  })
  const { send, sendIfRunning } = pipe

  return {
    availability() {
      // Já sobe o ajudante: compilar o C# leva segundos, e a lista vem em seguida.
      pipe.start()
      return Promise.resolve({ available: true })
    },
    async list() {
      const windows = (await send('list', { pid: ownPid })) ?? []
      return windows.map((w) => ({
        id: w.id,
        title: w.title,
        app: w.app,
        resizable: w.resizable,
        ...(w.elevated ? { unavailable: ELEVADA } : {}),
      }))
    },
    dock: (id) => send('dock', { id }),
    place: (id, rect) => sendIfRunning('place', { id, rect, host: hostHandle() }),
    minimize: (id) => sendIfRunning('minimize', { id }),
    release: (id) => sendIfRunning('release', { id }),
    releaseAll: () => sendIfRunning('release-all'),
    dispose: pipe.dispose,
    onEvent: pipe.onEvent,
  }
}

module.exports = { SCRIPT, createWindowsDockAdapter }
