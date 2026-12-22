const MIN_ZOOM_LEVEL = -3
const MAX_ZOOM_LEVEL = 3
const ZOOM_STEP = 0.5
const ZOOM_SETTING_KEY = 'window.zoomLevel'

// Ligado pelo main (`registerWindowZoom`): teclado, menu e Configurações gravam pelo mesmo caminho.
let zoomSettings = null

function registerWindowZoom({ ipcMain, settingsRepository }) {
  zoomSettings = settingsRepository
  ipcMain.on('window-zoom:apply', (event, action) => {
    if (action === 'in' || action === 'out' || action === 'reset') applyZoomAction(event.sender, action)
  })
}

function registerWindowZoomShortcuts(browserWindow) {
  // Depois de cada carga: o Chromium guarda o zoom por origem, então só o valor gravado aqui é garantido.
  browserWindow.webContents.on('dom-ready', () => restoreZoomLevel(browserWindow.webContents))
  browserWindow.webContents.on('before-input-event', (event, input) => {
    const action = getZoomAction(input)

    if (!action) {
      return
    }

    event.preventDefault()
    applyZoomAction(browserWindow.webContents, action)
  })
}

function applyZoomAction(webContents, action) {
  const direction = action === 'in' ? 1 : -1
  const nextZoomLevel =
    action === 'reset' ? 0 : clampZoomLevel(webContents.getZoomLevel() + direction * ZOOM_STEP)

  webContents.setZoomLevel(nextZoomLevel)

  try {
    zoomSettings?.set(ZOOM_SETTING_KEY, nextZoomLevel)
  } catch {
    // Sem gravar, o zoom vale só até fechar o app.
  }
}

function restoreZoomLevel(webContents) {
  try {
    const saved = zoomSettings?.get(ZOOM_SETTING_KEY)
    if (Number.isFinite(saved)) webContents.setZoomLevel(clampZoomLevel(saved))
  } catch {
    // Valor ilegível ou banco já fechado: fica o zoom que a janela tem.
  }
}

function getZoomAction(input) {
  if (
    input.type !== 'keyDown' ||
    input.alt ||
    (!input.control && !input.meta)
  ) {
    return null
  }

  const key = normalizeKey(input.key)

  if (key === '+' || key === '=') {
    return 'in'
  }

  // Só o '-': o '_' (Ctrl+Shift+-) é o Ctrl+_ do terminal, que envia 0x1F —
  // o "desfazer" do readline, do emacs e de CLIs de agente. Tratá-lo como zoom
  // fazia o before-input-event engolir a tecla antes de ela chegar ao xterm.
  if (key === '-') {
    return 'out'
  }

  if (key === '0') {
    return 'reset'
  }

  return null
}

function normalizeKey(key) {
  return String(key ?? '').toLowerCase()
}

function clampZoomLevel(value) {
  return Math.min(MAX_ZOOM_LEVEL, Math.max(MIN_ZOOM_LEVEL, value))
}

module.exports = {
  applyZoomAction,
  clampZoomLevel,
  getZoomAction,
  registerWindowZoom,
  registerWindowZoomShortcuts,
}
