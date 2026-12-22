'use strict'
const { appText } = require('../core/app-locale.cjs')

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
    ? { placement: false, motivo: appText('No Wayland o sistema não deixa o app escolher o monitor da janela. Arraste a janela para a tela desejada: a vista dela fica lembrada, o monitor não.', "On Wayland the system doesn't let the app choose the window's monitor. Drag the window to the desired screen: its view is remembered, the monitor isn't.") }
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
  // No Windows, sair da tela cheia é restaurar: o retângulo de trás precisa ser menor que o monitor.
  const { x, y, width, height } = display.workArea
  child.setBounds(platformName === 'win32'
    ? { x: x + Math.round(width * 0.1), y: y + Math.round(height * 0.1), width: Math.round(width * 0.8), height: Math.round(height * 0.8) }
    : { x, y, width, height })
  child.maximize()
  return true
}

/**
 * "Tela cheia" de UMA tela do canvas, sem esvaziar as outras. macOS: a simples (a
 * nativa cria um Space e apaga os outros monitores). Linux: a do sistema (no
 * Wayland, o compositor decide o monitor). Windows: maximizada, sem modo
 * exclusivo. Sem `valor`, só lê.
 * @returns {boolean} se a tela está, ou vai ficar, cheia
 */
function screenFullScreen(child, platformName, valor) {
  const mac = platformName === 'darwin'
  const linux = platformName === 'linux'
  if (typeof valor !== 'boolean') return mac ? child.isSimpleFullScreen() : linux ? child.isFullScreen() : child.isMaximized()
  if (mac) child.setSimpleFullScreen(valor)
  else if (linux) child.setFullScreen(valor)
  else if (valor) child.maximize()
  else child.unmaximize()
  // No Linux a troca é assíncrona: ler agora devolveria o estado antigo.
  return valor
}

module.exports = { SCREEN_AUX_PREFIX, describeDisplays, isScreenAuxId, orientationOf, placeOnDisplay, placementSupport, screenFullScreen }
