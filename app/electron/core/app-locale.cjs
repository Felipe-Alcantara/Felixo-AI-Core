'use strict'

/**
 * O idioma do app no processo principal, para o que o renderer não traduz: diálogos nativos e frases dos serviços.
 * O renderer é quem sabe a escolha (`settings:set-locale`); ela fica gravada para valer já na próxima abertura.
 */
const APP_LOCALE_KEY = 'app.locale'
const LOCALES = ['pt-BR', 'en']

let locale = 'pt-BR'

/** A frase no idioma do app; o português é o padrão. */
function appText(pt, en) {
  return locale === 'en' ? en : pt
}

const ouvintes = new Set()

/** Para o que é montado uma vez (menu e bandeja) se refazer. */
function onAppLocaleChange(ouvinte) {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}

function setAppLocale(value) {
  if (!LOCALES.includes(value) || value === locale) return
  locale = value
  for (const ouvinte of ouvintes) ouvinte()
}

function registerAppLocaleIpc({ ipcMain, settingsRepository }) {
  try {
    setAppLocale(settingsRepository?.get(APP_LOCALE_KEY))
  } catch {
    // Sem ler, o renderer manda o idioma assim que carregar.
  }
  ipcMain.on('settings:set-locale', (_event, value) => {
    if (!LOCALES.includes(value)) return
    setAppLocale(value)
    try {
      settingsRepository?.set(APP_LOCALE_KEY, value)
    } catch {
      // Vale só para esta sessão.
    }
  })
}

module.exports = { APP_LOCALE_KEY, appText, onAppLocaleChange, registerAppLocaleIpc, setAppLocale }
