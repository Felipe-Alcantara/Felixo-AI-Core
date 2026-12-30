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
const { createHelperPipe } = require('./window-dock-helper.cjs')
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
  const system = path.join(env.SystemRoot || 'C:\\Windows', 'System32')
  const powershell = path.join(system, 'WindowsPowerShell', 'v1.0', 'powershell.exe')
  const pipe = createHelperPipe({
    // Se o Felixo cai, o Windows encerra junto os filhos diretos do Node (o "job" da libuv), mas não os netos: pelo
    // `cmd` o ajudante sobra, vê a entrada fechar e devolve as janelas.
    spawn: (command, args, options) => spawn(command, args, { ...options, windowsVerbatimArguments: true }),
    command: path.join(system, 'cmd.exe'),
    args: ['/d', '/s', '/c', `""${powershell}" -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${SCRIPT}""`],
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
        ...(w.elevated ? { unavailable: MENSAGENS.elevated } : {}),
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
