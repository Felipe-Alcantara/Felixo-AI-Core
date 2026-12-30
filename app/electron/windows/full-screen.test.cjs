const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const test = require('node:test')
const { registerFullScreen, registerFullScreenIpc } = require('./full-screen.cjs')

function janelaFalsa() {
  const janela = new EventEmitter()
  janela.webContents = new EventEmitter()
  janela.enviados = []
  janela.webContents.send = (canal, valor) => janela.enviados.push([canal, valor])
  janela.cheia = false
  janela.menu = true
  janela.isDestroyed = () => false
  janela.isFullScreen = () => janela.cheia
  janela.setMenuBarVisibility = (visivel) => { janela.menu = visivel }
  janela.setFullScreen = (valor) => {
    janela.cheia = valor
    janela.emit(valor ? 'enter-full-screen' : 'leave-full-screen')
  }
  return janela
}

/** Aperta a tecla e diz se ela foi consumida (não chega ao terminal nem ao menu). */
function apertar(janela, input) {
  let consumida = false
  janela.webContents.emit('before-input-event', { preventDefault: () => { consumida = true } }, { type: 'keyDown', key: 'F11', ...input })
  return consumida
}

for (const platformName of ['win32', 'linux']) {
  test(`${platformName}: F11 entra e sai, esconde a barra de menu e avisa a interface`, async () => {
    const janela = janelaFalsa()
    registerFullScreen(janela, { platformName })

    assert.equal(apertar(janela), true)
    assert.equal(janela.cheia, true)
    await new Promise(setImmediate)
    assert.equal(janela.menu, false)

    assert.equal(apertar(janela), true)
    assert.equal(janela.cheia, false)
    await new Promise(setImmediate)
    assert.equal(janela.menu, true)
    assert.deepEqual(janela.enviados, [['window-full-screen:changed', true], ['window-full-screen:changed', false]])
  })
}

test('no Windows a barra de menu volta: o Electron guarda o estado dela depois de avisar', async () => {
  const janela = janelaFalsa()
  // O que o Electron faz sozinho: avisa, lê a visibilidade, esconde; na saída avisa e repõe o que leu.
  let antes
  janela.setFullScreen = (cheia) => {
    janela.emit(cheia ? 'enter-full-screen' : 'leave-full-screen')
    janela.cheia = cheia
    if (cheia) antes = janela.menu
    janela.menu = cheia ? false : antes
  }
  registerFullScreen(janela, { platformName: 'win32' })
  for (const visivel of [false, true, false, true]) {
    apertar(janela)
    await new Promise(setImmediate)
    assert.equal(janela.menu, visivel)
  }
})

test('no Linux, trazer para a frente a janela em tela cheia não a tira dela', () => {
  for (const [platformName, visivel, cheia, esperado] of [['linux', true, true, 'focus'], ['linux', false, true, 'show'], ['linux', true, false, 'show'], ['win32', true, true, 'show']]) {
    const janela = janelaFalsa()
    const chamadas = []
    Object.assign(janela, { cheia, isVisible: () => visivel, show: () => chamadas.push('show'), focus: () => chamadas.push('focus') })
    registerFullScreen(janela, { platformName })
    janela.show()
    assert.deepEqual(chamadas, [esperado], `${platformName} ${visivel} ${cheia}`)
  }
})

test('Esc, F11 com modificador e soltar a tecla seguem para o terminal', () => {
  const janela = janelaFalsa()
  registerFullScreen(janela, { platformName: 'win32' })
  janela.setFullScreen(true)

  for (const input of [{ key: 'Escape' }, { shift: true }, { control: true }, { alt: true }, { meta: true }, { type: 'keyUp' }]) {
    assert.equal(apertar(janela, input), false, JSON.stringify(input))
  }
  assert.equal(janela.cheia, true)
})

test('segurar o F11 não fica alternando', () => {
  const janela = janelaFalsa()
  registerFullScreen(janela, { platformName: 'win32' })
  apertar(janela)
  assert.equal(apertar(janela, { isAutoRepeat: true }), true)
  assert.equal(janela.cheia, true)
})

test('macOS: o F11 é do sistema e a barra de menu não é mexida', async () => {
  const janela = janelaFalsa()
  registerFullScreen(janela, { platformName: 'darwin' })
  assert.equal(apertar(janela), false)
  janela.setFullScreen(true)
  await new Promise(setImmediate)
  assert.equal(janela.menu, true)
  assert.deepEqual(janela.enviados, [['window-full-screen:changed', true]])
})

test('a interface lê e alterna o estado; sem janela, nada quebra', () => {
  const canais = new Map()
  const registrar = (canal, tratar) => canais.set(canal, tratar)
  let janela = janelaFalsa()
  registerFullScreenIpc({ ipcMain: { handle: registrar, on: registrar }, getMainWindow: () => janela })

  canais.get('window-full-screen:toggle')()
  assert.equal(canais.get('window-full-screen:get')(), true)
  canais.get('window-full-screen:toggle')()
  assert.equal(canais.get('window-full-screen:get')(), false)

  janela = null
  canais.get('window-full-screen:toggle')()
  assert.equal(canais.get('window-full-screen:get')(), false)
})
