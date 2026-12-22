require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const {
  applyZoomAction,
  clampZoomLevel,
  getZoomAction,
  registerWindowZoom,
  registerWindowZoomShortcuts,
} = require('./window-zoom-shortcuts.cjs')

test('o zoom escolhido é gravado e volta na janela seguinte', (t) => {
  const stored = new Map()
  const channels = new Map()
  const settingsRepository = { get: (key) => stored.get(key) ?? null, set: (key, value) => stored.set(key, value) }
  registerWindowZoom({ ipcMain: { on: (channel, listener) => channels.set(channel, listener) }, settingsRepository })
  t.after(() => registerWindowZoom({ ipcMain: { on() {} }, settingsRepository: null }))

  const openWindow = () => {
    const events = {}
    const webContents = {
      level: 0,
      getZoomLevel: () => webContents.level,
      setZoomLevel: (value) => (webContents.level = value),
      on: (name, listener) => (events[name] = listener),
    }
    registerWindowZoomShortcuts({ webContents })
    events['dom-ready']()
    return webContents
  }

  const first = openWindow()
  assert.equal(first.level, 0, 'sem nada gravado, não mexe no zoom')

  const apply = channels.get('window-zoom:apply')
  apply({ sender: first }, 'in')
  apply({ sender: first }, 'in')
  apply({ sender: first }, 'apagar-tudo')
  assert.equal(first.level, 1)
  assert.equal(openWindow().level, 1)

  apply({ sender: first }, 'reset')
  assert.equal(openWindow().level, 0)

  stored.set('window.zoomLevel', 99)
  assert.equal(openWindow().level, 3, 'valor fora do limite é contido')
})

test('detects zoom shortcuts across common keyboard layouts', () => {
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, key: '=' }),
    'in',
  )
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, key: '+' }),
    'in',
  )
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, key: '-' }),
    'out',
  )
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, key: '0' }),
    'reset',
  )
})

test('ignores non-zoom shortcuts', () => {
  assert.equal(
    getZoomAction({ type: 'keyDown', control: false, meta: false, key: '=' }),
    null,
  )
  assert.equal(
    getZoomAction({ type: 'keyUp', control: true, key: '=' }),
    null,
  )
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, alt: true, key: '=' }),
    null,
  )
})

test('Ctrl+_ (Ctrl+Shift+-) chega ao terminal em vez de virar zoom', () => {
  // No terminal, Ctrl+_ envia 0x1F: é o "desfazer" do readline, do emacs e de
  // CLIs de agente. Tratado como zoom, ele era engolido pelo before-input-event
  // e nunca chegava ao xterm. Diminuir zoom continua no Ctrl+- sem Shift.
  assert.equal(
    getZoomAction({ type: 'keyDown', control: true, shift: true, key: '_' }),
    null,
  )
  assert.equal(
    getZoomAction({ type: 'keyDown', meta: true, shift: true, key: '_' }),
    null,
  )
})

test('clamps zoom level to supported bounds', () => {
  assert.equal(clampZoomLevel(4), 3)
  assert.equal(clampZoomLevel(-4), -3)
  assert.equal(clampZoomLevel(1), 1)
})

test('applies zoom actions to webContents', () => {
  const levels = []
  const webContents = {
    currentZoomLevel: 0,
    getZoomLevel() {
      return this.currentZoomLevel
    },
    setZoomLevel(value) {
      this.currentZoomLevel = value
      levels.push(value)
    },
  }

  applyZoomAction(webContents, 'in')
  applyZoomAction(webContents, 'out')
  applyZoomAction(webContents, 'reset')

  assert.deepEqual(levels, [0.5, 0, 0])
})
