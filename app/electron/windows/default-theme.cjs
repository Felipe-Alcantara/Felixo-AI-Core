'use strict'

/**
 * A saída de um tema importado que ficou ilegível, sem depender de ler a tela: o item "Voltar ao tema padrão" do menu
 * Exibir, que o sistema desenha com as cores dele, e o atalho. Quem troca o tema é o renderer da janela principal.
 *
 * O atalho passa pelo `before-input-event`, como o do zoom: com o foco num terminal, o xterm ficaria com a tecla.
 */
const DEFAULT_THEME_ACCELERATOR = 'CmdOrCtrl+Alt+Shift+T'

let getMainWindow = () => null

function registerDefaultTheme(deps) {
  getMainWindow = deps.getMainWindow
}

function resetToDefaultTheme() {
  const mainWindow = getMainWindow()
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('settings:reset-theme')
}

function isDefaultThemeKey(input) {
  return input.type === 'keyDown' && input.code === 'KeyT' && Boolean(input.control || input.meta) && Boolean(input.alt && input.shift)
}

function registerDefaultThemeShortcut(browserWindow) {
  browserWindow.webContents.on('before-input-event', (event, input) => {
    if (!isDefaultThemeKey(input)) return
    event.preventDefault()
    if (!input.isAutoRepeat) resetToDefaultTheme()
  })
}

module.exports = { DEFAULT_THEME_ACCELERATOR, registerDefaultTheme, registerDefaultThemeShortcut, resetToDefaultTheme }
