/**
 * Modo contínuo do canvas em várias telas: as janelas viram vigias de um plano
 * só, cada uma presa à posição real dela na área de trabalho (em DIP). Pan e
 * zoom em qualquer janela movem todas; quando uma janela muda de lugar ou de
 * tamanho, a principal é a âncora. Nada aqui toca o Electron: janelas e
 * monitores entram como dados.
 */

import { MAIN_VIEW_ID, type ScreenView } from './canvas-screens'

export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
/** `physical` (px do monitor) só existe no Windows, onde cada monitor tem a própria escala. */
export type MonitorGeometry = { bounds: Rect; scaleFactor: number; physical?: Rect }
/** `windows`: a área de desenho de cada janela do canvas, por 'principal' ou pelo id da auxiliar. */
export type ScreenLayout = { available: boolean; windows: Record<string, Rect>; monitors: MonitorGeometry[] }

export type ContinuousWindow = {
  layoutKey: string
  /** A caixa em que o React Flow desenha. */
  container: () => HTMLElement | null
  /** A parte da caixa sem barras por cima (px da janela); sem ela, a caixa toda. */
  usableArea?: () => { left: number; top: number; width: number; height: number } | undefined
  view: () => ScreenView | null
  setView: (view: ScreenView) => void
}

const PREFERENCE_KEY = 'felixo.canvas.telas.continuo'
const MIN_ZOOM = 0.05
const MAX_ZOOM = 2
const POINTER_EVENTS = ['mousemove', 'mouseup', 'pointermove', 'pointerup'] as const

// --- geometria -------------------------------------------------------------

/** Vista de uma janela (px CSS dela) para a área de trabalho (DIP). `factor` é o zoom da janela. */
export const toShared = (view: ScreenView, origin: Point, factor: number): ScreenView => ({
  x: origin.x + view.x * factor,
  y: origin.y + view.y * factor,
  zoom: view.zoom * factor,
})

export const toLocal = (shared: ScreenView, origin: Point, factor: number): ScreenView => ({
  x: (shared.x - origin.x) / factor,
  y: (shared.y - origin.y) / factor,
  zoom: shared.zoom / factor,
})

const contains = (rect: Rect, point: Point): boolean =>
  point.x >= rect.x && point.x < rect.x + rect.width && point.y >= rect.y && point.y < rect.y + rect.height

/**
 * No Windows, o ponteiro preso a uma janela e levado para um monitor de outra
 * escala chega medido com a escala de origem. Devolve o ponto em DIP do monitor
 * onde o cursor está de verdade; o mesmo objeto quando não há o que corrigir.
 */
export function pointOnRealMonitor(point: Point, windowBounds: Rect, monitors: readonly MonitorGeometry[]): Point {
  const center = { x: windowBounds.x + windowBounds.width / 2, y: windowBounds.y + windowBounds.height / 2 }
  const home = monitors.find((monitor) => contains(monitor.bounds, center))
  if (!home?.physical || contains(home.bounds, point)) return point
  const pixel = {
    x: home.physical.x + (point.x - home.bounds.x) * home.scaleFactor,
    y: home.physical.y + (point.y - home.bounds.y) * home.scaleFactor,
  }
  const target = monitors.find((monitor) => monitor !== home && monitor.physical && contains(monitor.physical, pixel))
  if (!target?.physical) return point
  return {
    x: target.bounds.x + (pixel.x - target.physical.x) / target.scaleFactor,
    y: target.bounds.y + (pixel.y - target.physical.y) / target.scaleFactor,
  }
}

/**
 * Vista (na área de trabalho) que enquadra `content` no melhor retângulo contido
 * na UNIÃO das telas, nunca no retângulo que as envolve, que tem área morta.
 */
export function fitIntoUnion(content: Rect, screens: readonly Rect[]): ScreenView | null {
  if (!(content.width > 0 && content.height > 0)) return null
  // Bordas em px inteiros: uma fresta de fração de px não pode separar duas telas vizinhas.
  const boxes = screens.map((s) => ({ left: Math.round(s.x), top: Math.round(s.y), right: Math.round(s.x + s.width), bottom: Math.round(s.y + s.height) }))
  const xs = [...new Set(boxes.flatMap((b) => [b.left, b.right]))].sort((a, b) => a - b)
  const ys = [...new Set(boxes.flatMap((b) => [b.top, b.bottom]))].sort((a, b) => a - b)
  const filled = xs.slice(1).map((right, i) =>
    ys.slice(1).map((bottom, j) => boxes.some((b) => b.left <= xs[i] && b.right >= right && b.top <= ys[j] && b.bottom >= bottom)),
  )
  let best: { zoom: number; area: number; x: number; y: number } | null = null
  for (let left = 0; left < xs.length; left += 1) {
    for (let right = left + 1; right < xs.length; right += 1) {
      for (let top = 0; top < ys.length; top += 1) {
        for (let bottom = top + 1; bottom < ys.length; bottom += 1) {
          const width = xs[right] - xs[left]
          const height = ys[bottom] - ys[top]
          const zoom = Math.min(MAX_ZOOM, (width / content.width) * 0.9, (height / content.height) * 0.9)
          const area = width * height
          if (best && (zoom < best.zoom || (zoom === best.zoom && area <= best.area))) continue
          if (!filled.slice(left, right).every((column) => column.slice(top, bottom).every(Boolean))) continue
          best = { zoom, area, x: xs[left] + width / 2, y: ys[top] + height / 2 }
        }
      }
    }
  }
  if (!best) return null
  const zoom = Math.max(MIN_ZOOM, best.zoom)
  return { x: best.x - (content.x + content.width / 2) * zoom, y: best.y - (content.y + content.height / 2) * zoom, zoom }
}

// --- preferência -----------------------------------------------------------

const listeners = new Set<() => void>()

export function isContinuousEnabled(): boolean {
  try {
    return localStorage.getItem(PREFERENCE_KEY) === '1'
  } catch {
    return false
  }
}

export function setContinuousEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(PREFERENCE_KEY, enabled ? '1' : '0')
  } catch {
    // Sem armazenamento a escolha não dura: nada a fazer.
  }
  for (const listener of listeners) listener()
}

export function subscribeContinuous(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

// --- janelas ligadas -------------------------------------------------------

const registry = new Map<string, ContinuousWindow>()
let layout: ScreenLayout | null = null
let applying = false

export function setScreenLayout(next: ScreenLayout | null): void {
  // Janela minimizada não vem no layout: vale a última posição conhecida dela.
  layout = next && { ...next, windows: { ...layout?.windows, ...next.windows } }
}

export const continuousActive = (): boolean => registry.size > 1 && layout?.available === true && isContinuousEnabled()

/** A janela na área de trabalho: os limites dela, o zoom e a caixa do canvas, em DIP. */
function measure(entry: ContinuousWindow, usableOnly = false) {
  const bounds = layout?.windows[entry.layoutKey]
  const element = entry.container()
  if (!bounds || !element) return null
  const inner = element.ownerDocument.defaultView?.innerWidth
  const factor = inner ? Math.round((bounds.width / inner) * 100) / 100 : 1
  const box = (usableOnly ? entry.usableArea?.() : undefined) ?? element.getBoundingClientRect()
  const rect = { x: bounds.x + box.left * factor, y: bounds.y + box.top * factor, width: box.width * factor, height: box.height * factor }
  return { bounds, factor, rect }
}

/** Leva as outras janelas ao mesmo plano da janela `id`. O movimento que isso causa nelas não volta. */
export function syncContinuousFrom(id: string): void {
  if (applying || !continuousActive()) return
  const source = registry.get(id)
  const view = source?.view()
  const from = source && measure(source)
  if (!view || !from) return
  const shared = toShared(view, from.rect, from.factor)
  applying = true
  try {
    for (const [other, entry] of registry) {
      const to = other === id ? null : measure(entry)
      if (to) entry.setView(toLocal(shared, to.rect, to.factor))
    }
  } finally {
    applying = false
  }
}

/** "Enquadrar todos" do modo contínuo; `false` quando ele não está valendo. */
export function fitContinuous(content: Rect): boolean {
  if (!continuousActive()) return false
  const main = registry.get(MAIN_VIEW_ID)
  const at = main && measure(main)
  const shared = fitIntoUnion(content, [...registry.values()].flatMap((entry) => measure(entry, true)?.rect ?? []))
  if (!main || !at || !shared) return false
  main.setView(toLocal(shared, at.rect, at.factor))
  syncContinuousFrom(MAIN_VIEW_ID)
  return true
}

/** Reescreve clientX/Y antes do React Flow ler: sem isto o bloco "pula" ao entrar no monitor de outra escala. */
function correctPointer(entry: ContinuousWindow, event: MouseEvent): void {
  if (!continuousActive() || !layout?.monitors.some((monitor) => monitor.physical)) return
  if (event.buttons === 0 && !event.type.endsWith('up')) return
  const at = measure(entry)
  if (!at) return
  const seen = { x: at.bounds.x + event.clientX * at.factor, y: at.bounds.y + event.clientY * at.factor }
  const real = pointOnRealMonitor(seen, at.bounds, layout.monitors)
  if (real === seen) return
  Object.defineProperties(event, {
    clientX: { configurable: true, value: (real.x - at.bounds.x) / at.factor },
    clientY: { configurable: true, value: (real.y - at.bounds.y) / at.factor },
  })
}

export function registerContinuousWindow(id: string, entry: ContinuousWindow): () => void {
  registry.set(id, entry)
  const element = entry.container()
  const view = element?.ownerDocument.defaultView
  // Janela ou gaveta mudando de tamanho move o canto do canvas: a principal volta a mandar.
  const Observer = view?.ResizeObserver ?? globalThis.ResizeObserver
  const observer = element && Observer ? new Observer(() => syncContinuousFrom(MAIN_VIEW_ID)) : null
  if (element) observer?.observe(element)
  const correct = (event: Event) => correctPointer(entry, event as MouseEvent)
  for (const type of POINTER_EVENTS) view?.addEventListener(type, correct, true)
  return () => {
    if (registry.get(id) === entry) registry.delete(id)
    observer?.disconnect()
    for (const type of POINTER_EVENTS) view?.removeEventListener(type, correct, true)
  }
}
