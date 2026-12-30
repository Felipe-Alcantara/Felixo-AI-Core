require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const {
  MAIN_WINDOW_STATE_KEY,
  fitMinimumSize,
  registerWindowStatePersistence,
  resolveWindowState,
  revealWhenPainted,
} = require('./window-state.cjs')

const DEFAULT_BOUNDS = { width: 1320, height: 760 }
const primary = { workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
const vertical = { workArea: { x: 1920, y: 0, width: 1080, height: 1920 } }

test('keeps bounds that still intersect a connected vertical monitor', () => {
  const state = resolveWindowState(
    {
      bounds: { x: 1980, y: 120, width: 900, height: 1500 },
      isMaximized: true,
      isFullScreen: false,
    },
    [primary, vertical],
    primary,
    DEFAULT_BOUNDS,
  )

  assert.deepEqual(state, {
    bounds: { x: 1980, y: 120, width: 900, height: 1500 },
    isMaximized: true,
    isFullScreen: false,
  })
})

test('centers the fallback on the primary monitor when the saved monitor disappeared', () => {
  const state = resolveWindowState(
    {
      bounds: { x: 2400, y: 120, width: 900, height: 1400 },
      isMaximized: false,
      isFullScreen: false,
    },
    [primary],
    primary,
    DEFAULT_BOUNDS,
  )

  assert.deepEqual(state.bounds, { x: 300, y: 160, width: 1320, height: 760 })
})

test('preserves maximized and full-screen state while falling back to a visible monitor', () => {
  const state = resolveWindowState(
    {
      bounds: { x: -3000, y: 0, width: 1200, height: 800 },
      isMaximized: true,
      isFullScreen: true,
    },
    [primary],
    primary,
    DEFAULT_BOUNDS,
  )

  assert.equal(state.isMaximized, true)
  assert.equal(state.isFullScreen, true)
  assert.deepEqual(state.bounds, { x: 300, y: 160, width: 1320, height: 760 })
})

test('o tamanho mínimo encolhe até caber na menor área útil, e só então', () => {
  const minimo = { minWidth: 720, minHeight: 500 }
  // 1920×1080 a 150% de escala e 150% de texto: a área útil é menor que o mínimo.
  const apertada = { workArea: { x: 0, y: 0, width: 854, height: 448 } }

  assert.deepEqual(fitMinimumSize(minimo, [primary]), minimo)
  assert.deepEqual(fitMinimumSize(minimo, [primary, apertada]), { minWidth: 720, minHeight: 448 })
  assert.deepEqual(fitMinimumSize(minimo, []), minimo)
})

test('uses a stable settings key for the main window state', () => {
  assert.equal(MAIN_WINDOW_STATE_KEY, 'window.main.state')
})

test('persists the normal bounds and state immediately when closing', () => {
  const browserWindow = new EventEmitter()
  browserWindow.isMaximized = () => true
  browserWindow.isFullScreen = () => false
  browserWindow.getNormalBounds = () => ({ x: 1920, y: 100, width: 900, height: 1400 })
  browserWindow.getBounds = () => ({ x: 0, y: 0, width: 1, height: 1 })
  const writes = []
  const stop = registerWindowStatePersistence(browserWindow, {
    set: (key, value) => writes.push({ key, value }),
  })

  browserWindow.emit('close')
  stop()

  assert.deepEqual(writes, [
    {
      key: MAIN_WINDOW_STATE_KEY,
      value: {
        bounds: { x: 1920, y: 100, width: 900, height: 1400 },
        isMaximized: true,
        isFullScreen: false,
      },
    },
  ])
})

/** Uma janela com o que o Electron responde no Windows: em tela cheia ele perde o "maximizada" e o tamanho comum. */
function janelaDoSistema(normal) {
  const win = new EventEmitter()
  Object.assign(win, { atual: normal, normal, max: false, cheia: false, menu: true, chamadas: [] })
  win.isDestroyed = () => false
  win.show = () => {}
  win.isMaximized = () => win.max
  win.isFullScreen = () => win.cheia
  win.getBounds = () => win.atual
  win.getNormalBounds = () => (win.cheia ? win.atual : win.normal)
  win.setBounds = (bounds) => Object.assign(win, { atual: bounds, normal: bounds, max: false })
  win.maximize = () => Object.assign(win, { max: true, atual: MAXIMIZADA })
  win.setFullScreen = (cheia) => {
    // No Windows o aviso sai antes da mudança.
    win.emit(cheia ? 'enter-full-screen' : 'leave-full-screen')
    if (cheia) win.antes = win.nasceu ? { max: win.max, atual: win.atual } : { max: false, atual: TELA }
    Object.assign(win, cheia ? { cheia, max: false, atual: TELA } : { cheia, ...win.antes })
  }
  return win
}
const TELA = { x: 0, y: 0, width: 1024, height: 768 }
const MAXIMIZADA = { x: -8, y: -8, width: 1040, height: 736 }
const COMUM = { x: 90, y: 80, width: 900, height: 600 }

for (const maximizada of [false, true]) {
  test(`fechada em tela cheia (${maximizada ? 'maximizada' : 'tamanho comum'} antes), sair dela depois de reabrir volta ao que era`, async () => {
    const guardado = new Map()
    const configuracoes = { get: (chave) => guardado.get(chave) ?? null, set: (chave, valor) => guardado.set(chave, valor) }
    const primeira = Object.assign(janelaDoSistema(COMUM), { nasceu: true })
    registerWindowStatePersistence(primeira, configuracoes)
    if (maximizada) primeira.maximize()
    primeira.setFullScreen(true)
    primeira.emit('close')
    assert.deepEqual(guardado.get(MAIN_WINDOW_STATE_KEY), { bounds: COMUM, isMaximized: maximizada, isFullScreen: true })

    // Reaberta e fechada de novo sem sair da tela cheia: o tamanho de antes continua guardado.
    for (let vez = 0; vez < 2; vez += 1) {
      const estado = resolveWindowState(guardado.get(MAIN_WINDOW_STATE_KEY), [{ workArea: TELA }], { workArea: TELA }, COMUM)
      const reaberta = janelaDoSistema(estado.bounds)
      registerWindowStatePersistence(reaberta, configuracoes)
      revealWhenPainted(reaberta, estado, { schedule: () => {}, platformName: 'win32' })
      reaberta.emit('ready-to-show')
      assert.equal(reaberta.cheia, true)
      reaberta.emit('close')
      if (vez === 0) continue
      reaberta.setFullScreen(false)
      await new Promise(setImmediate)
      assert.deepEqual([reaberta.max, reaberta.normal], [maximizada, COMUM])
      assert.deepEqual(reaberta.atual, maximizada ? MAXIMIZADA : COMUM)
    }
  })
}

function janelaOculta() {
  const win = new EventEmitter()
  win.chamadas = []
  win.isDestroyed = () => false
  win.show = () => win.chamadas.push('show')
  win.maximize = () => win.chamadas.push('maximize')
  win.setFullScreen = () => win.chamadas.push('fullscreen')
  return win
}

test('a janela só aparece depois do primeiro quadro pronto, já maximizada', () => {
  const win = janelaOculta()
  const agendados = []
  revealWhenPainted(win, { isMaximized: true, isFullScreen: false }, { schedule: (fn) => agendados.push(fn) })
  assert.deepEqual(win.chamadas, [])
  win.emit('ready-to-show')
  assert.deepEqual(win.chamadas, ['maximize', 'show'])
  agendados[0]()
  assert.deepEqual(win.chamadas, ['maximize', 'show'], 'o limite de tempo não mostra de novo')
})

test('maximizada e em tela cheia: só o Windows recebe os dois pedidos', () => {
  for (const [platformName, chamadas] of [['win32', ['maximize', 'fullscreen', 'show']], ['linux', ['fullscreen', 'show']], ['darwin', ['fullscreen', 'show']]]) {
    const win = janelaOculta()
    revealWhenPainted(win, { isMaximized: true, isFullScreen: true }, { schedule: () => {}, platformName })
    win.emit('ready-to-show')
    assert.deepEqual(win.chamadas, chamadas, platformName)
  }
})

test('sem o primeiro quadro, o limite de tempo mostra a janela assim mesmo', () => {
  const win = janelaOculta()
  const agendados = []
  revealWhenPainted(win, { isMaximized: false, isFullScreen: false }, { schedule: (fn) => agendados.push(fn) })
  agendados[0]()
  assert.deepEqual(win.chamadas, ['show'])
})
