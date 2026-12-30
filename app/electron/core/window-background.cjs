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
 * Tema importado ("tema:...") tem o fundo dele, lido do espelho da lista
 * (`app.customThemes`), que também serve para recuperá-la.
 */
const THEME_BACKGROUNDS = { dark: '#09090b', light: '#f3f3f1', high_contrast: '#050505' }
const THEME_SETTING_KEY = 'app.theme'
const CUSTOM_THEMES_SETTING_KEY = 'app.customThemes'
const CUSTOM_THEME_PREFIX = 'tema:'
// Tetos do que a tela manda: os 50 temas de `temas-importados.ts`, com até 16 KB cada.
const MAX_CUSTOM_THEMES = 50
const MAX_CUSTOM_THEMES_CHARS = MAX_CUSTOM_THEMES * 16 * 1024
const SYSTEM_THEME = 'system'
const DEFAULT_BACKGROUND = THEME_BACKGROUNDS.dark

const isCustomTheme = (theme) => typeof theme === 'string' && theme.startsWith(CUSTOM_THEME_PREFIX) && theme.length <= 200

function isThemeChoice(theme) {
  return theme === SYSTEM_THEME || isCustomTheme(theme) || (typeof theme === 'string' && Object.hasOwn(THEME_BACKGROUNDS, theme))
}

/** O fundo do tema importado: a cor dele, ou o da base quando ele não traz uma. `null` se não está na lista. */
function customThemeBackground(theme, customThemes) {
  const custom = (Array.isArray(customThemes) ? customThemes : []).find((item) => `${CUSTOM_THEME_PREFIX}${item?.name}/${item?.author}` === theme)
  if (!custom) return null
  const color = custom.colors?.background
  return /^#[0-9a-f]{6}$/i.test(color) ? color : custom.base === 'light' ? THEME_BACKGROUNDS.light : DEFAULT_BACKGROUND
}

/** O tema do sistema está escuro? Sem Electron (testes, scripts) o padrão é o escuro de sempre. */
function systemPrefersDark() {
  try {
    return require('electron').nativeTheme?.shouldUseDarkColors !== false
  } catch {
    return true
  }
}

function backgroundFor(theme, isSystemDark = systemPrefersDark, customThemes = null) {
  if (isCustomTheme(theme)) return customThemeBackground(theme, customThemes) ?? DEFAULT_BACKGROUND
  if (theme === SYSTEM_THEME) return isSystemDark() ? THEME_BACKGROUNDS.dark : THEME_BACKGROUNDS.light
  return (typeof theme === 'string' && Object.hasOwn(THEME_BACKGROUNDS, theme) && THEME_BACKGROUNDS[theme]) || DEFAULT_BACKGROUND
}

function readWindowBackground(settingsRepository, isSystemDark) {
  try {
    const theme = settingsRepository?.get(THEME_SETTING_KEY)
    return backgroundFor(theme, isSystemDark, isCustomTheme(theme) ? settingsRepository.get(CUSTOM_THEMES_SETTING_KEY) : null)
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
  const readCustomThemes = () => {
    try {
      const saved = settingsRepository?.get(CUSTOM_THEMES_SETTING_KEY)
      return Array.isArray(saved) ? saved : []
    } catch {
      return []
    }
  }
  const paint = (theme) => {
    const background = backgroundFor(theme, isSystemDark, isCustomTheme(theme) ? readCustomThemes() : null)
    for (const win of listWindows()) {
      if (!win.isDestroyed()) win.setBackgroundColor(background)
    }
  }

  ipcMain.on('settings:set-custom-themes', (_event, themes) => {
    if (!Array.isArray(themes) || themes.length > MAX_CUSTOM_THEMES || JSON.stringify(themes).length > MAX_CUSTOM_THEMES_CHARS) return
    try {
      settingsRepository?.set(CUSTOM_THEMES_SETTING_KEY, themes)
      // Importar de novo o tema em uso pode mudar o fundo dele.
      const theme = settingsRepository?.get(THEME_SETTING_KEY)
      if (isCustomTheme(theme)) paint(theme)
    } catch {
      // Sem gravar, os temas continuam no localStorage do renderer.
    }
  })
  ipcMain.handle?.('settings:get-custom-themes', readCustomThemes)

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
