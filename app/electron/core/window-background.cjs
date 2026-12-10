'use strict'

/**
 * Cor de fundo da janela = a do tema salvo. A escolha da pessoa mora no
 * localStorage do renderer (o `<head>` do index.html a lê antes da primeira
 * pintura); a janela, porém, abre antes de o renderer existir. Por isso o
 * renderer espelha a escolha por IPC e o processo principal a guarda no
 * repositório de configurações (`app.theme`) só para pintar o fundo, e devolve
 * o espelho quando o localStorage chega vazio (`settings:get-theme`).
 * "Sistema" é guardado como "system" e resolvido na hora pelo tema do sistema.
 * Os valores seguem o fundo do boot em index.html e as variáveis dos temas.
 */
const THEME_BACKGROUNDS = { dark: '#09090b', light: '#f3f3f1', high_contrast: '#050505' }
const THEME_SETTING_KEY = 'app.theme'
const SYSTEM_THEME = 'system'
const DEFAULT_BACKGROUND = THEME_BACKGROUNDS.dark

function isThemeChoice(theme) {
  return theme === SYSTEM_THEME || (typeof theme === 'string' && Object.hasOwn(THEME_BACKGROUNDS, theme))
}

/** O tema do sistema está escuro? Sem Electron (testes, scripts) o padrão é o escuro de sempre. */
function systemPrefersDark() {
  try {
    return require('electron').nativeTheme?.shouldUseDarkColors !== false
  } catch {
    return true
  }
}

function backgroundFor(theme, isSystemDark = systemPrefersDark) {
  if (theme === SYSTEM_THEME) return isSystemDark() ? THEME_BACKGROUNDS.dark : THEME_BACKGROUNDS.light
  return (typeof theme === 'string' && Object.hasOwn(THEME_BACKGROUNDS, theme) && THEME_BACKGROUNDS[theme]) || DEFAULT_BACKGROUND
}

function readWindowBackground(settingsRepository, isSystemDark) {
  try {
    return backgroundFor(settingsRepository?.get(THEME_SETTING_KEY), isSystemDark)
  } catch {
    return DEFAULT_BACKGROUND
  }
}

function loadNativeTheme() {
  try {
    return require('electron').nativeTheme ?? null
  } catch {
    return null
  }
}

function registerWindowThemeIpc({
  ipcMain,
  settingsRepository,
  listWindows = () => [],
  isSystemDark,
  nativeTheme = loadNativeTheme(),
}) {
  const paint = (theme) => {
    for (const win of listWindows()) {
      if (!win.isDestroyed()) win.setBackgroundColor(backgroundFor(theme, isSystemDark))
    }
  }

  ipcMain.on('settings:set-theme', (_event, theme) => {
    if (!isThemeChoice(theme)) return
    try {
      settingsRepository?.set(THEME_SETTING_KEY, theme)
    } catch {
      // Sem gravar, a próxima abertura só usa o fundo escuro de sempre.
    }
    paint(theme)
  })

  // "Sistema": quando o tema do sistema muda com o app aberto, o fundo da janela acompanha (o renderer já se ajusta sozinho).
  nativeTheme?.on?.('updated', () => {
    try {
      if (settingsRepository?.get(THEME_SETTING_KEY) === SYSTEM_THEME) paint(SYSTEM_THEME)
    } catch {
      // Sem ler o espelho, o fundo só muda na próxima escolha.
    }
  })

  // O espelho só serve para recuperar a escolha quando o localStorage do renderer chega vazio (origem nova, dados limpos).
  ipcMain.handle?.('settings:get-theme', () => {
    try {
      const saved = settingsRepository?.get(THEME_SETTING_KEY)
      return isThemeChoice(saved) ? saved : null
    } catch {
      return null
    }
  })
}

module.exports = { THEME_BACKGROUNDS, readWindowBackground, registerWindowThemeIpc }
