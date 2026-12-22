'use strict'

/**
 * @module window-dock-ipc-handlers
 * Canais `window-dock:*` e a ligação do encaixe com a janela principal: onde o
 * painel cai no monitor, o que acontece quando o Felixo se move, minimiza ou
 * fecha, e o atalho de voltar. E os canais da imagem ao vivo (`window-live.cjs`).
 */

const { createWindowDockService, scaleRect } = require('./window-dock-service.cjs')
const { createWindowsDockAdapter } = require('./window-dock-win32.cjs')
const { createMacDockAdapter } = require('./window-dock-darwin.cjs')
const { createLinuxDockAdapter } = require('./window-dock-linux.cjs')
const { createWindowLive } = require('./window-live.cjs')
const { appText } = require('../../core/app-locale.cjs')

const EVENT_CHANNEL = 'window-dock:event'
const reason = () => appText('Neste sistema não dá para encaixar janelas.', "Windows can't be docked on this system.")
const confirmarExtensao = (action) =>
  action === 'install'
    ? {
        buttons: [appText('Instalar', 'Install'), appText('Cancelar', 'Cancel')],
        message: appText('Instalar a extensão do GNOME para encaixar janelas?', 'Install the GNOME extension to dock windows?'),
        detail: appText(
          'Ela deixa o Felixo AI Core mover, redimensionar e minimizar janelas de outros programas. Só responde ao Felixo e pode ser removida aqui mesmo. Vale depois de sair da sessão e entrar de novo.',
          "It lets Felixo AI Core move, resize and minimize other programs' windows. It only answers to Felixo and can be removed right here. It takes effect after you log out and back in.",
        ),
      }
    : {
        buttons: [appText('Remover', 'Remove'), appText('Cancelar', 'Cancel')],
        message: appText('Remover a extensão do GNOME?', 'Remove the GNOME extension?'),
        detail: appText('As janelas encaixadas voltam ao lugar e o painel passa a oferecer só a imagem ao vivo.', 'Docked windows go back to their place and the panel offers only the live image.'),
      }
const AJUSTES_DO_MAC = 'x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility'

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
  return scaleRect(rect, win.webContents.getZoomFactor() * scale, origin)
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
  shell,
  dialog,
}) {
  const current = () => {
    const win = getMainWindow()
    return win && !win.isDestroyed() ? win : null
  }
  const systemAdapter = () => {
    if (platform === 'win32') return createWindowsDockAdapter({ hostHandle: () => nativeHandle(current()) })
    if (platform === 'darwin') return createMacDockAdapter({ systemPreferences, hostWindow: current })
    if (platform === 'linux') return createLinuxDockAdapter({ hostWindow: current, hostHandle: () => nativeHandle(current()) })
    return unavailableAdapter()
  }
  const dockAdapter = adapter ?? systemAdapter()
  const service = createWindowDockService({
    adapter: dockAdapter,
    toScreen: (rect) => (dockAdapter.toScreen ?? screenRect)(current(), screen, rect),
    notify: (event) => current()?.webContents.send(EVENT_CHANNEL, event),
    globalShortcut,
    focusHost: () => {
      const win = current()
      if (!win) return
      if (win.isMinimized()) win.restore()
      win.show()
      // No macOS só a janela não basta: o app em primeiro plano é o da janela encaixada.
      if (platform === 'darwin') app.focus({ steal: true })
      win.focus()
      // No Wayland o app não se traz para a frente sozinho: pede ao compositor.
      dockAdapter.focusHost?.()?.catch(() => {})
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
    // No macOS o `hide` também sai quando outra janela só cobre a do Felixo, e aí ela segue "visível":
    // minimizar as encaixadas a cada troca de programa as mandaria para o Dock.
    win.on('hide', () => {
      if (!(platform === 'darwin' && win.isVisible())) hide()
    })
    win.on('restore', show)
    win.on('show', show)
    // Só no macOS: um diálogo preso à janela ficaria atrás da encaixada, e a tela cheia do sistema é
    // um Espaço à parte, onde a janela de outro programa não entra. Nos dois casos, minimizar.
    win.on('sheet-begin', () => service.setHostVisible(false))
    win.on('sheet-end', show)
    win.on('enter-full-screen', () => platform === 'darwin' && service.setHostVisible(false))
    win.on('leave-full-screen', () => platform === 'darwin' && show())
    win.on('closed', release)
    // Recarregar ou cair a tela esquece quem estava encaixado: solta antes.
    win.webContents.on('did-start-navigation', (details) => {
      if (details.isMainFrame && !details.isSameDocument) release()
    })
    win.webContents.on('render-process-gone', release)
    service.setHostVisible(win.isVisible() && !win.isMinimized() && !(platform === 'darwin' && win.isFullScreen()))
  }

  screen.on?.('display-metrics-changed', reposition)
  app.on('will-quit', () => service.dispose())

  const live = createWindowLive({ desktopCapturer, systemPreferences, getMainWindow, getAllWindows, platform })
  // Só a sessão do app: as dos sites do navegador interno ficam sem captura de tela.
  session?.defaultSession.setDisplayMediaRequestHandler((request, callback) => void live.grant(request, callback))

  ipcMain.handle('window-dock:availability', async () => ({ ...(await service.availability()), picker: live.usesSystemPicker }))
  // Só o macOS pede permissão para mexer na janela dos outros.
  ipcMain.handle('window-dock:request-permission', () => ({ granted: dockAdapter.requestPermission?.() ?? true }))
  ipcMain.handle('window-dock:open-permission', () => shell?.openExternal(AJUSTES_DO_MAC))
  // Instalar ou remover só depois de a pessoa confirmar, no processo principal: a tela apenas pede.
  ipcMain.handle('window-dock:gnome-extension', async (_event, action) => {
    const win = current()
    const extension = dockAdapter.gnomeExtension
    if (!win || !extension || !Object.hasOwn(CONFIRMAR_EXTENSAO, action)) return { ok: false }
    const { response } = await dialog.showMessageBox(win, { type: 'question', defaultId: 1, cancelId: 1, ...confirmarExtensao(action) })
    if (response !== 0) return { ok: false }
    try {
      if (action === 'remove') service.releaseAll()
      await extension[action]()
      return { ok: true }
    } catch {
      return { ok: false, message: appText('Não foi possível mexer na extensão do GNOME. Confira se o `gsettings` funciona neste sistema.', "Couldn't change the GNOME extension. Check that `gsettings` works on this system.") }
    }
  })
  ipcMain.handle('window-dock:live-sources', () => live.sources())
  ipcMain.handle('window-dock:live-choose', (_event, id) => {
    const win = current()
    if (win) watch(win)
    live.choose(id)
  })
  ipcMain.handle('window-dock:live-raise', (_event, id) => live.raise(id))
  ipcMain.handle('window-dock:list', async () => {
    if (platform === 'darwin' && current()?.isFullScreen()) {
      return { ok: false, message: appText('O Felixo está em tela cheia do macOS, onde a janela de outro programa não entra: saia dela (Control+Command+F).', "Felixo is in macOS full screen, where another program's window can't go: leave it (Control+Command+F).") }
    }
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
