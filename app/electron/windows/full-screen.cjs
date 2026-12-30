/**
 * Tela cheia da janela principal: sem barra de tarefas, barra de título nem barra de menu.
 * O renderer esconde a barra superior do app (`shared/tela-cheia`).
 *
 * No Windows e no Linux o Electron deixa a barra de menu à vista na tela cheia, por isso ela
 * sai e volta aqui; os atalhos do menu continuam valendo com ela escondida.
 */

const CANAL_MUDOU = 'window-full-screen:changed'

/**
 * F11 sem modificador, no Windows e no Linux. O terminal com o foco consumia a tecla antes do
 * atalho do menu. No macOS o F11 é do sistema, e o ⌃⌘F do menu passa pelo terminal intacto.
 */
function isFullScreenKey(input, platformName) {
  return (
    platformName !== 'darwin' &&
    input.type === 'keyDown' &&
    input.key === 'F11' &&
    !(input.control || input.meta || input.alt || input.shift)
  )
}

function toggleFullScreen(browserWindow) {
  browserWindow.setFullScreen(!browserWindow.isFullScreen())
}

/** Chamar antes de a janela aparecer: ela pode nascer em tela cheia (estado gravado). */
function registerFullScreen(browserWindow, { platformName = process.platform } = {}) {
  const aoMudar = (cheia) => {
    if (browserWindow.isDestroyed()) return
    // Depois do Electron: no Windows ele avisa antes de mudar, e guardaria a barra já escondida como a "de antes".
    if (platformName !== 'darwin') {
      setImmediate(() => {
        if (!browserWindow.isDestroyed()) browserWindow.setMenuBarVisibility(!cheia)
      })
    }
    browserWindow.webContents.send(CANAL_MUDOU, cheia)
  }
  if (platformName === 'linux') {
    // No Linux, `show()` na janela já à vista a tira da tela cheia se ela estava maximizada (o Electron pede
    // "maximizada" de novo). Quem a chama só quer trazê-la para a frente: a pergunta do Sair, um aviso, a segunda abertura.
    const show = browserWindow.show
    browserWindow.show = () => (browserWindow.isVisible() && browserWindow.isFullScreen() ? browserWindow.focus() : show.call(browserWindow))
  }
  browserWindow.on('enter-full-screen', () => aoMudar(true))
  browserWindow.on('leave-full-screen', () => aoMudar(false))
  browserWindow.webContents.on('before-input-event', (event, input) => {
    if (!isFullScreenKey(input, platformName)) return
    // Impede também o atalho do menu, que alternaria de volta.
    event.preventDefault()
    if (!input.isAutoRepeat) toggleFullScreen(browserWindow)
  })
}

function registerFullScreenIpc({ ipcMain, getMainWindow }) {
  ipcMain.handle('window-full-screen:get', () => Boolean(getMainWindow()?.isFullScreen()))
  ipcMain.on('window-full-screen:toggle', () => {
    const mainWindow = getMainWindow()
    if (mainWindow) toggleFullScreen(mainWindow)
  })
}

module.exports = { registerFullScreen, registerFullScreenIpc }
