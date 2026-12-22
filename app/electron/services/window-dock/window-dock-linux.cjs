'use strict'

/**
 * @module window-dock-linux
 * Adaptador do Linux. O trabalho é do ajudante (`linux/helper.cjs`), que
 * escolhe o driver do ambiente: X11, sway, Hyprland, KDE ou GNOME. Aqui só se
 * junta o que o processo principal sabe e o ajudante não: onde está o conteúdo
 * da janela do Felixo e, no GNOME, instalar e remover a extensão.
 */

const childProcess = require('node:child_process')
const path = require('node:path')
const { appText } = require('../../core/app-locale.cjs')
const { createNodeEnv } = require('../../core/node-runtime.cjs')
const { createHelperPipe } = require('./window-dock-helper.cjs')
const { installExtension, removeExtension } = require('./linux/gnome-extension.cjs')
const { detectSession } = require('./linux/session.cjs')
const { scaleRect } = require('./window-dock-service.cjs')

const HELPER = path.join(__dirname, 'linux', 'helper.cjs')

const MENSAGENS = {
  get closed() {
    return appText('A janela já foi fechada.', 'The window has already been closed.')
  },
  get host() {
    return appText('O compositor não informou onde está a janela do Felixo: sem isso não dá para encaixar.', "The compositor didn't say where Felixo's window is: without that, docking isn't possible.")
  },
  get compositor() {
    return appText('O gerenciador de janelas não respondeu: não deu para encaixar.', "The window manager didn't respond: docking wasn't possible.")
  },
}

function createLinuxDockAdapter({ spawn = childProcess.spawn, env = process.env, execPath = process.execPath, ownPid = process.pid, hostWindow, hostHandle }) {
  const session = detectSession(env)
  // No X11 a tela e as janelas falam a mesma língua; no Wayland o painel vai relativo ao conteúdo.
  const relative = session !== 'x11'
  const pipe = createHelperPipe({
    spawn: (command, args, options) => spawn(command, args, { ...options, env: { ...createNodeEnv(env), FELIXO_IDIOMA: appText('pt-BR', 'en') } }),
    command: execPath,
    args: [HELPER],
    messages: MENSAGENS,
  })
  const { send, sendIfRunning } = pipe

  const host = () => {
    const win = hostWindow()
    if (!win) return undefined
    if (!relative) return { pid: ownPid, xid: hostHandle() }
    const bounds = win.getBounds()
    const content = win.getContentBounds()
    return { pid: ownPid, title: win.getTitle(), offset: { x: content.x - bounds.x, y: content.y - bounds.y } }
  }

  return {
    availability: () => send('availability').catch(() => ({ available: false, reason: appText('O ajudante de janelas não abriu.', "The window helper didn't open.") })),
    list: async () => (await send('list', { pid: ownPid })) ?? [],
    dock: (id) => send('dock', { id, host: host() }),
    place: (id, rect) => (hostWindow() ? sendIfRunning('place', { id, rect, host: host() }) : Promise.resolve()),
    minimize: (id) => sendIfRunning('minimize', { id }),
    release: (id) => sendIfRunning('release', { id }),
    releaseAll: () => sendIfRunning('release-all'),
    focusHost: () => sendIfRunning('focus-host', { host: host() }),
    /** Pixels CSS do painel: físicos no X11, do conteúdo da janela no Wayland. */
    toScreen(win, screen, rect) {
      const zoom = win.webContents.getZoomFactor()
      if (relative) return scaleRect(rect, zoom)
      const scale = screen.getDisplayMatching(win.getBounds()).scaleFactor
      const content = win.getContentBounds()
      return scaleRect(rect, zoom * scale, { x: content.x * scale, y: content.y * scale })
    },
    dispose: pipe.dispose,
    onEvent: pipe.onEvent,
    ...(session === 'gnome'
      ? { gnomeExtension: { install: () => installExtension({ env, execPath }), remove: () => removeExtension({ env }) } }
      : {}),
  }
}

module.exports = { HELPER, createLinuxDockAdapter }
