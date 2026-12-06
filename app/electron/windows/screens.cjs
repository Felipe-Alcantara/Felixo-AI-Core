'use strict'

/**
 * Monitores para o "Canvas em várias telas". Sem `electron`: a lista de
 * monitores e a plataforma entram por parâmetro, e o teste usa listas fabricadas
 * (vertical + horizontal, escalas diferentes).
 */

const SCREEN_AUX_PREFIX = 's-screen-'

/** Id de janela auxiliar de uma tela do canvas (`screen:<n>` passa por `auxIdDaSuperficie`). */
const isScreenAuxId = (id) => typeof id === 'string' && id.startsWith(SCREEN_AUX_PREFIX)

function orientationOf(bounds) {
  if (!bounds || bounds.width === bounds.height) return 'quadrado'
  return bounds.height > bounds.width ? 'vertical' : 'horizontal'
}

/** O que o renderer precisa de cada monitor: nada de objeto do Electron atravessa o IPC. */
function describeDisplays(displays, primaryId) {
  return (Array.isArray(displays) ? displays : []).map((display) => ({
    id: display.id,
    label: typeof display.label === 'string' ? display.label : '',
    bounds: display.bounds,
    workArea: display.workArea ?? display.bounds,
    scaleFactor: display.scaleFactor ?? 1,
    rotation: display.rotation ?? 0,
    internal: display.internal === true,
    primary: display.id === primaryId,
    orientation: orientationOf(display.bounds),
  }))
}

/** No Wayland o app não escolhe o monitor da janela: a pessoa a arrasta uma vez. */
function placementSupport(platformName, env = {}) {
  const wayland = platformName === 'linux' && Boolean(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland')
  return wayland
    ? { placement: false, motivo: 'No Wayland o sistema não deixa o app escolher o monitor da janela. Arraste a janela para a tela desejada uma vez; o app lembra.' }
    : { placement: true, motivo: '' }
}

/**
 * Maximiza a janela na área útil do monitor. `setBounds` antes de `maximize`:
 * é a posição que decide em que monitor a janela maximiza.
 * @returns {boolean} se a janela foi posicionada
 */
function placeOnDisplay(child, display, { platformName, env } = {}) {
  if (!child || child.isDestroyed?.() || !display?.workArea) return false
  if (!placementSupport(platformName, env).placement) return false
  if (child.isFullScreen?.()) child.setFullScreen(false)
  if (child.isMaximized?.()) child.unmaximize?.()
  child.setBounds({ ...display.workArea })
  child.maximize()
  return true
}

module.exports = { SCREEN_AUX_PREFIX, describeDisplays, isScreenAuxId, orientationOf, placeOnDisplay, placementSupport }
