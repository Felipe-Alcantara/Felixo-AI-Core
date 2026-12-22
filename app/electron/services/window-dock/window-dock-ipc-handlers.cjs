'use strict'

/**
 * @module window-dock-ipc-handlers
 * Canais `window-dock:*` e a ligação do encaixe com a janela principal: onde o
 * painel cai no monitor, o que acontece quando o Felixo se move, minimiza ou
 * fecha, e o atalho de voltar. E os canais da imagem ao vivo (`window-live.cjs`).
 */

const { createWindowDockService } = require('./window-dock-service.cjs')
const { createWindowsDockAdapter } = require('./window-dock-win32.cjs')
const { createWindowLive } = require('./window-live.cjs')
const { appText } = require('../../core/app-locale.cjs')

const EVENT_CHANNEL = 'window-dock:event'
const reason = () => appText('Por enquanto, encaixar janelas só funciona no Windows.', 'For now, docking windows only works on Windows.')

/** Nos sistemas sem adaptador a tela só precisa saber que não há o que oferecer. */
function unavailableAdapter() {
  const done = () => Promise.resolve()
  return {
    availability: () => Promise.resolve({ available: false, reason: reason() }),
    list: () => Promise.resolve([]),
    dock: () => Promise.reject(new Error(reason())),
    place: done,
    minimize: done,
    release: done,
    releaseAll: done,
    dispose: () => {},
    onEvent: () => () => {},
  }
}

/** Pixels CSS da página principal para pixels do monitor, arredondando as bordas e não o tamanho. */
function screenRect(win, screen, rect) {
  const content = win.getContentBounds()
  // No macOS as coordenadas de tela já são as do app.
  const scale = screen.dipToScreenRect ? screen.getDisplayMatching(win.getBounds()).scaleFactor : 1
  const origin = screen.dipToScreenRect ? screen.dipToScreenRect(win, content) : content
  const k = win.webContents.getZoomFactor() * scale
  const left = Math.round(origin.x + rect.x * k)
  const top = Math.round(origin.y + rect.y * k)
  return {
    x: left,
    y: top,
    width: Math.round(origin.x + (rect.x + rect.width) * k) - left,
    height: Math.round(origin.y + (rect.y + rect.height) * k) - top,
  }
}

function nativeHandle(win) {
  const handle = win.getNativeWindowHandle()
  return String(handle.length >= 8 ? handle.readBigUInt64LE() : handle.readUInt32LE())
}

function registerWindowDockIpcHandlers({
  ipcMain,
  app,
  screen,
  globalShortcut,
  getMainWindow,
  platform = process.platform,
  adapter,
  session,
  desktopCapturer,
  systemPreferences,
  getAllWindows,
}) {
  const current = () => {
    const win = getMainWindow()
    return win && !win.isDestroyed() ? win : null
  }
  const dockAdapter =
    adapter ?? (platform === 'win32' ? createWindowsDockAdapter({ hostHandle: () => nativeHandle(current()) }) : unavailableAdapter())
  const service = createWindowDockService({
    adapter: dockAdapter,
    toScreen: (rect) => screenRect(current(), screen, rect),
    notify: (event) => current()?.webContents.send(EVENT_CHANNEL, event),
    globalShortcut,
    focusHost: () => {
      const win = current()
      if (!win) return
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    },
  })

  let pendingMove = null
  const reposition = () => {
    // Um por quadro: arrastar a janela dispara dezenas de `move` seguidos.
    pendingMove ??= setTimeout(() => {
      pendingMove = null
      if (current()) service.reposition()
    }, 16)
  }

  let watched = null
  function watch(win) {
    if (win === watched) return
    watched = win
    const show = () => service.setHostVisible(true)
    const hide = () => {
      service.setHostVisible(false)
      // A imagem ao vivo para: no Linux a página segue "visível" com a janela minimizada.
      win.webContents.send(EVENT_CHANNEL, { type: 'host-hidden' })
    }
    const release = () => service.releaseAll()
    win.on('move', reposition)
    win.on('resize', reposition)
    win.on('minimize', hide)
    win.on('hide', hide)
    win.on('restore', show)
    win.on('show', show)
    win.on('closed', release)
    // Recarregar ou cair a tela esquece quem estava encaixado: solta antes.
    win.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) release()
    })
    win.webContents.on('render-process-gone', release)
    service.setHostVisible(win.isVisible() && !win.isMinimized())
  }

  screen.on?.('display-metrics-changed', reposition)
  app.on('will-quit', () => service.dispose())

  const live = createWindowLive({ desktopCapturer, systemPreferences, getMainWindow, getAllWindows, platform })
  // Só a sessão do app: as dos sites do navegador interno ficam sem captura de tela.
  session?.defaultSession.setDisplayMediaRequestHandler((request, callback) => void live.grant(request, callback))

  ipcMain.handle('window-dock:availability', async () => ({ ...(await service.availability()), picker: live.usesSystemPicker }))
  ipcMain.handle('window-dock:live-sources', () => live.sources())
  ipcMain.handle('window-dock:live-choose', (_event, id) => {
    const win = current()
    if (win) watch(win)
    live.choose(id)
  })
  ipcMain.handle('window-dock:live-raise', (_event, id) => live.raise(id))
  ipcMain.handle('window-dock:list', async () => {
    try {
      return { ok: true, windows: await service.list() }
    } catch {
      return { ok: false, message: appText('Não foi possível listar as janelas abertas.', "Couldn't list the open windows.") }
    }
  })
  ipcMain.handle('window-dock:sync', (_event, state) => {
    const win = current()
    if (!win) return { shortcutOk: true }
    watch(win)
    return service.sync(state)
  })
  return service
}

module.exports = { EVENT_CHANNEL, registerWindowDockIpcHandlers, screenRect }
