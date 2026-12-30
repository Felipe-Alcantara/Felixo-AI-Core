const MAIN_WINDOW_STATE_KEY = 'window.main.state'
const WINDOW_STATE_SAVE_DELAY_MS = 250

function normalizeBounds(value) {
  if (!value || typeof value !== 'object') return null

  const { x, y, width, height } = value
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    return null
  }

  return { x, y, width, height }
}

function normalizeWindowState(value) {
  if (!value || typeof value !== 'object') return null

  const bounds = normalizeBounds(value.bounds)
  if (!bounds) return null

  return {
    bounds,
    isMaximized: value.isMaximized === true,
    isFullScreen: value.isFullScreen === true,
  }
}

function displayWorkArea(display) {
  return normalizeBounds(display?.workArea ?? display?.bounds)
}

function boundsIntersect(left, right) {
  return (
    left.x < right.x + right.width &&
    left.x + left.width > right.x &&
    left.y < right.y + right.height &&
    left.y + left.height > right.y
  )
}

function isBoundsVisible(bounds, displays) {
  return displays
    .map(displayWorkArea)
    .filter(Boolean)
    .some((workArea) => boundsIntersect(bounds, workArea))
}

function centerBounds(defaultBounds, display) {
  const workArea = displayWorkArea(display)
  if (!workArea) {
    return { x: 0, y: 0, width: defaultBounds.width, height: defaultBounds.height }
  }

  const width = Math.min(defaultBounds.width, workArea.width)
  const height = Math.min(defaultBounds.height, workArea.height)
  return {
    x: Math.round(workArea.x + (workArea.width - width) / 2),
    y: Math.round(workArea.y + (workArea.height - height) / 2),
    width,
    height,
  }
}

/**
 * Tamanho mínimo que cabe em todas as telas. Com escala ou "Tamanho do texto" grandes no Windows a área útil
 * fica menor que o mínimo, e o rodapé do app descia para trás da barra de tarefas (medido: 500 de altura em 448).
 */
function fitMinimumSize({ minWidth, minHeight }, displays) {
  const areas = displays.map(displayWorkArea).filter(Boolean)
  return {
    minWidth: Math.min(minWidth, ...areas.map((area) => area.width)),
    minHeight: Math.min(minHeight, ...areas.map((area) => area.height)),
  }
}

/**
 * Pure decision for restoring a window safely in a changing multi-monitor setup.
 */
function resolveWindowState(savedState, displays, primaryDisplay, defaultBounds) {
  const normalized = normalizeWindowState(savedState)
  const fallbackBounds = centerBounds(defaultBounds, primaryDisplay ?? displays[0])
  const bounds = normalized && isBoundsVisible(normalized.bounds, displays)
    ? normalized.bounds
    : fallbackBounds

  return {
    bounds,
    isMaximized: normalized?.isMaximized === true,
    isFullScreen: normalized?.isFullScreen === true,
  }
}

function captureWindowState(browserWindow) {
  const isMaximized = browserWindow.isMaximized()
  const isFullScreen = browserWindow.isFullScreen()
  const bounds = (isMaximized || isFullScreen) && browserWindow.getNormalBounds
    ? browserWindow.getNormalBounds()
    : browserWindow.getBounds()

  return { bounds, isMaximized, isFullScreen }
}

function applyWindowState(browserWindow, state, platformName = process.platform) {
  // Com a tela cheia, só no Windows: lá o "maximizada" é lido antes de ela entrar. No Linux os dois juntos a perdiam.
  if (state.isMaximized && (!state.isFullScreen || platformName === 'win32')) browserWindow.maximize()
  if (!state.isFullScreen) return
  browserWindow.setFullScreen(true)
  // A janela que nasce em tela cheia não tem para onde voltar: o sistema a deixava do tamanho da tela.
  browserWindow.once('leave-full-screen', () => {
    // Depois da mudança: no Windows o aviso sai antes.
    setImmediate(() => {
      if (browserWindow.isDestroyed()) return
      browserWindow.setBounds(state.bounds)
      if (state.isMaximized) browserWindow.maximize()
    })
  })
}

const REVEAL_TIMEOUT_MS = 3_000

/**
 * Mostra a janela criada com `show: false` só depois do primeiro quadro pronto
 * (`ready-to-show`), já com o estado gravado. Mostrar e maximizar antes de o
 * renderer desenhar deixava, às vezes, a janela preta até recarregar (Windows e
 * macOS, 26/11/2026). O limite de tempo garante que ela nunca fique invisível.
 */
function revealWhenPainted(browserWindow, state, { schedule = (fn, ms) => setTimeout(fn, ms).unref?.(), platformName } = {}) {
  let revealed = false
  const reveal = () => {
    if (revealed || browserWindow.isDestroyed()) return
    revealed = true
    applyWindowState(browserWindow, state, platformName)
    browserWindow.show()
  }
  browserWindow.once('ready-to-show', reveal)
  schedule(reveal, REVEAL_TIMEOUT_MS)
}

function registerWindowStatePersistence(browserWindow, settingsRepository, key = MAIN_WINDOW_STATE_KEY) {
  if (!settingsRepository) return () => {}

  let saveTimer = null
  // Em tela cheia o sistema não diz mais o tamanho de antes nem se a janela estava maximizada.
  let beforeFullScreen = null
  const save = () => {
    saveTimer = null
    try {
      const state = captureWindowState(browserWindow)
      if (!state.isFullScreen) beforeFullScreen = state
      // Já nasceu em tela cheia: o de antes é o que está gravado.
      else beforeFullScreen ??= normalizeWindowState(settingsRepository.get(key))
      settingsRepository.set(key, state.isFullScreen && beforeFullScreen ? { ...beforeFullScreen, isFullScreen: true } : state)
    } catch {
      // Persisting convenience state must never prevent closing or moving.
    }
  }
  const scheduleSave = () => {
    if (saveTimer) clearTimeout(saveTimer)
    saveTimer = setTimeout(save, WINDOW_STATE_SAVE_DELAY_MS)
  }
  const saveNow = () => {
    if (saveTimer) clearTimeout(saveTimer)
    save()
  }
  const deferredEvents = ['resize', 'move']
  const immediateEvents = ['maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen', 'close']

  deferredEvents.forEach((event) => browserWindow.on(event, scheduleSave))
  immediateEvents.forEach((event) => browserWindow.on(event, saveNow))
  return () => {
    if (saveTimer) clearTimeout(saveTimer)
    deferredEvents.forEach((event) => browserWindow.removeListener(event, scheduleSave))
    immediateEvents.forEach((event) => browserWindow.removeListener(event, saveNow))
  }
}

module.exports = {
  MAIN_WINDOW_STATE_KEY,
  applyWindowState,
  boundsIntersect,
  captureWindowState,
  fitMinimumSize,
  isBoundsVisible,
  normalizeWindowState,
  registerWindowStatePersistence,
  resolveWindowState,
  revealWhenPainted,
}
