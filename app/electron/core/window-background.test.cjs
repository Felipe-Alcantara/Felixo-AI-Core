'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { readWindowBackground, registerWindowThemeIpc } = require('./window-background.cjs')

const repo = (valor) => ({ get: () => valor })

test('lê a cor do tema salvo e cai no escuro quando não há tema válido', () => {
  assert.equal(readWindowBackground(repo('light')), '#f3f3f1')
  assert.equal(readWindowBackground(repo('high_contrast')), '#050505')
  assert.equal(readWindowBackground(repo('dark')), '#09090b')
  assert.equal(readWindowBackground(repo('outro')), '#09090b')
  assert.equal(readWindowBackground(undefined), '#09090b')
  assert.equal(readWindowBackground({ get() { throw new Error('x') } }), '#09090b')
})

test('"Sistema" pinta o fundo pelo tema do sistema na hora de abrir a janela', () => {
  assert.equal(readWindowBackground(repo('system'), () => true), '#09090b')
  assert.equal(readWindowBackground(repo('system'), () => false), '#f3f3f1')
  // Quem já tem tema escolhido não depende do sistema.
  assert.equal(readWindowBackground(repo('light'), () => true), '#f3f3f1')
})

test('"Sistema" é gravado como está, devolvido pelo espelho e repinta quando o sistema muda', () => {
  const handlers = {}
  const ouvintes = {}
  const gravado = new Map()
  const cores = []
  let escuro = true
  registerWindowThemeIpc({
    ipcMain: { on: (canal, fn) => { handlers[canal] = fn }, handle: (canal, fn) => { handlers[canal] = fn } },
    settingsRepository: { get: (k) => gravado.get(k) ?? null, set: (k, v) => gravado.set(k, v) },
    listWindows: () => [{ isDestroyed: () => false, setBackgroundColor: (c) => cores.push(c) }],
    isSystemDark: () => escuro,
    nativeTheme: { on: (evento, fn) => { ouvintes[evento] = fn } },
  })

  assert.equal(handlers['settings:get-theme'](), null)
  handlers['settings:set-theme']({}, 'system')
  assert.equal(gravado.get('app.theme'), 'system')
  assert.equal(handlers['settings:get-theme'](), 'system')
  assert.deepEqual(cores, ['#09090b'])

  escuro = false
  ouvintes.updated()
  assert.deepEqual(cores, ['#09090b', '#f3f3f1'])

  // Com tema fixo o sistema não mexe no fundo.
  handlers['settings:set-theme']({}, 'high_contrast')
  ouvintes.updated()
  assert.deepEqual(cores, ['#09090b', '#f3f3f1', '#050505'])
})

test('o espelho do tema recusa valor desconhecido e devolve nulo quando o banco falha', () => {
  const handlers = {}
  registerWindowThemeIpc({
    ipcMain: { on: (canal, fn) => { handlers[canal] = fn }, handle: (canal, fn) => { handlers[canal] = fn } },
    settingsRepository: { get: () => 'sepia', set: () => assert.fail('não deveria gravar') },
    nativeTheme: null,
  })
  handlers['settings:set-theme']({}, 'sepia')
  assert.equal(handlers['settings:get-theme'](), null)

  const quebrado = {}
  registerWindowThemeIpc({
    ipcMain: { on: () => {}, handle: (canal, fn) => { quebrado[canal] = fn } },
    settingsRepository: { get: () => { throw new Error('banco fechado') } },
    nativeTheme: null,
  })
  assert.equal(quebrado['settings:get-theme'](), null)
})

test('o IPC grava só tema válido e repinta as janelas abertas', () => {
  let handler
  const gravado = []
  const cores = []
  registerWindowThemeIpc({
    ipcMain: { on: (_canal, fn) => { handler = fn } },
    settingsRepository: { set: (k, v) => gravado.push([k, v]) },
    listWindows: () => [{ isDestroyed: () => false, setBackgroundColor: (c) => cores.push(c) }],
  })
  handler({}, 'inválido')
  handler({}, 'constructor')
  assert.deepEqual(gravado, [])
  handler({}, 'light')
  assert.deepEqual(gravado, [['app.theme', 'light']])
  assert.deepEqual(cores, ['#f3f3f1'])
})

test('tema importado: a janela abre e repinta com o fundo dele, e o espelho devolve a lista', () => {
  const handlers = {}
  const gravado = new Map()
  const cores = []
  const settingsRepository = { get: (k) => gravado.get(k) ?? null, set: (k, v) => gravado.set(k, v) }
  registerWindowThemeIpc({
    ipcMain: { on: (canal, fn) => { handlers[canal] = fn }, handle: (canal, fn) => { handlers[canal] = fn } },
    settingsRepository,
    listWindows: () => [{ isDestroyed: () => false, setBackgroundColor: (c) => cores.push(c) }],
    nativeTheme: null,
  })
  const papel = { name: 'Papel', author: 'Felixo', base: 'light', colors: { background: '#f3ecdf' } }

  assert.deepEqual(handlers['settings:get-custom-themes'](), [])
  handlers['settings:set-custom-themes']({}, [papel])
  handlers['settings:set-theme']({}, 'tema:Papel/Felixo')
  assert.deepEqual(cores, ['#f3ecdf'])
  assert.equal(readWindowBackground(settingsRepository), '#f3ecdf')
  assert.equal(handlers['settings:get-theme'](), 'tema:Papel/Felixo')
  assert.deepEqual(handlers['settings:get-custom-themes'](), [papel])

  // Importar de novo o tema em uso repinta; cor que não é #rrggbb cai na base; fora da lista, o padrão.
  handlers['settings:set-custom-themes']({}, [{ ...papel, colors: { background: 'url(x)' } }])
  assert.deepEqual(cores, ['#f3ecdf', '#f3f3f1'])
  handlers['settings:set-custom-themes']({}, [])
  assert.equal(readWindowBackground(settingsRepository), '#09090b')

  // Lista grande demais, ou que não é lista, não é gravada.
  handlers['settings:set-custom-themes']({}, Array(51).fill(papel))
  handlers['settings:set-custom-themes']({}, [{ name: 'x'.repeat(900_000) }])
  handlers['settings:set-custom-themes']({}, 'x')
  assert.deepEqual(gravado.get('app.customThemes'), [])
})
