'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { describeDisplays, isScreenAuxId, orientationOf, placeOnDisplay, placementSupport } = require('./screens.cjs')

// Vertical à esquerda (100%) e horizontal à direita (150%): o par que a task descreve.
const VERTICAL = { id: 11, label: 'DELL P2419H', bounds: { x: 0, y: 0, width: 1080, height: 1920 }, workArea: { x: 0, y: 0, width: 1080, height: 1880 }, scaleFactor: 1, rotation: 90, internal: false }
const HORIZONTAL = { id: 22, label: 'LG 27', bounds: { x: 1080, y: 0, width: 1920, height: 1080 }, workArea: { x: 1080, y: 0, width: 1920, height: 1040 }, scaleFactor: 1.5, rotation: 0, internal: false }

function janelaFalsa({ maximizada = false, telaCheia = false } = {}) {
  const chamadas = []
  return {
    chamadas,
    isDestroyed: () => false,
    isMaximized: () => maximizada,
    isFullScreen: () => telaCheia,
    unmaximize: () => chamadas.push(['unmaximize']),
    setFullScreen: (valor) => chamadas.push(['setFullScreen', valor]),
    setBounds: (bounds) => chamadas.push(['setBounds', bounds]),
    maximize: () => chamadas.push(['maximize']),
  }
}

test('orientationOf separa vertical, horizontal e quadrado', () => {
  assert.equal(orientationOf(VERTICAL.bounds), 'vertical')
  assert.equal(orientationOf(HORIZONTAL.bounds), 'horizontal')
  assert.equal(orientationOf({ width: 1000, height: 1000 }), 'quadrado')
  assert.equal(orientationOf(undefined), 'quadrado')
})

test('describeDisplays entrega só dados simples, com escala, orientação e o monitor principal', () => {
  const lista = describeDisplays([VERTICAL, HORIZONTAL], 22)
  assert.deepEqual(
    lista.map(({ id, orientation, scaleFactor, primary }) => ({ id, orientation, scaleFactor, primary })),
    [
      { id: 11, orientation: 'vertical', scaleFactor: 1, primary: false },
      { id: 22, orientation: 'horizontal', scaleFactor: 1.5, primary: true },
    ],
  )
  assert.deepEqual(lista[0].workArea, VERTICAL.workArea)
  assert.deepEqual(describeDisplays(undefined, 1), [])
  // Monitor sem workArea cai nos próprios bounds.
  assert.deepEqual(describeDisplays([{ id: 5, bounds: { x: 0, y: 0, width: 800, height: 600 } }], 5)[0].workArea, { x: 0, y: 0, width: 800, height: 600 })
})

test('isScreenAuxId reconhece só o id de tela do canvas', () => {
  assert.equal(isScreenAuxId('s-screen-2-abc'), true)
  assert.equal(isScreenAuxId('s-tool-search-abc'), false)
  assert.equal(isScreenAuxId(undefined), false)
})

test('placementSupport recusa o Wayland, com o motivo, e aceita o resto', () => {
  assert.equal(placementSupport('win32', {}).placement, true)
  assert.equal(placementSupport('darwin', {}).placement, true)
  assert.equal(placementSupport('linux', { XDG_SESSION_TYPE: 'x11' }).placement, true)
  const wayland = placementSupport('linux', { XDG_SESSION_TYPE: 'wayland' })
  assert.equal(wayland.placement, false)
  assert.match(wayland.motivo, /Wayland/)
  assert.equal(placementSupport('linux', { WAYLAND_DISPLAY: 'wayland-0' }).placement, false)
})

test('placeOnDisplay põe a janela na área útil do monitor e só então maximiza', () => {
  const janela = janelaFalsa({ maximizada: true, telaCheia: true })
  assert.equal(placeOnDisplay(janela, HORIZONTAL, { platformName: 'win32', env: {} }), true)
  assert.deepEqual(janela.chamadas, [['setFullScreen', false], ['unmaximize'], ['setBounds', HORIZONTAL.workArea], ['maximize']])
})

test('placeOnDisplay não mexe na janela no Wayland nem sem monitor', () => {
  const janela = janelaFalsa()
  assert.equal(placeOnDisplay(janela, HORIZONTAL, { platformName: 'linux', env: { XDG_SESSION_TYPE: 'wayland' } }), false)
  assert.equal(placeOnDisplay(janela, undefined, { platformName: 'win32', env: {} }), false)
  assert.equal(placeOnDisplay(null, HORIZONTAL, { platformName: 'win32', env: {} }), false)
  assert.deepEqual(janela.chamadas, [])
})
