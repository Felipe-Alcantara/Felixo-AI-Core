'use strict'
const test = require('node:test')
const assert = require('node:assert')
const { appText, onAppLocaleChange, registerAppLocaleIpc, setAppLocale } = require('./app-locale.cjs')

test('o idioma vem do que está gravado, muda pelo IPC e ignora valor desconhecido', (t) => {
  t.after(() => setAppLocale('pt-BR'))
  const gravado = new Map([['app.locale', 'en']])
  let receber
  registerAppLocaleIpc({
    ipcMain: { on: (_channel, handler) => { receber = handler } },
    settingsRepository: { get: (key) => gravado.get(key), set: (key, value) => gravado.set(key, value) },
  })
  assert.strictEqual(appText('Sim', 'Yes'), 'Yes')
  receber({}, 'fr')
  assert.strictEqual(appText('Sim', 'Yes'), 'Yes')
  receber({}, 'pt-BR')
  assert.strictEqual(appText('Sim', 'Yes'), 'Sim')
  assert.strictEqual(gravado.get('app.locale'), 'pt-BR')
})

test('quem monta texto uma vez é avisado só quando o idioma muda', (t) => {
  t.after(() => setAppLocale('pt-BR'))
  let avisos = 0
  t.after(onAppLocaleChange(() => { avisos += 1 }))
  setAppLocale('pt-BR')
  setAppLocale('en')
  setAppLocale('en')
  assert.strictEqual(avisos, 1)
})
