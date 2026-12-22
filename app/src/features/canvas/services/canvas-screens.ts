import { translate } from '../../i18n/i18n-store'
/**
 * Canvas em várias telas: uma janela por monitor, cada uma com a própria vista
 * (x, y e zoom) dos MESMOS blocos. Nada daqui toca o Electron: os monitores
 * entram como dados, para testar com listas fabricadas (vertical + horizontal,
 * escalas diferentes, monitor desconectado).
 */

export type ScreenDisplay = {
  id: number
  label: string
  bounds: { x: number; y: number; width: number; height: number }
  workArea: { x: number; y: number; width: number; height: number }
  scaleFactor: number
  rotation: number
  internal: boolean
  primary: boolean
  orientation: 'vertical' | 'horizontal' | 'quadrado'
}

export type ScreenView = { x: number; y: number; zoom: number }

/** Janela principal no registro de vistas. */
export const MAIN_VIEW_ID = 'principal'
/** Id da superfície destacável de cada tela (`screen:<n>`); a persistência é a das superfícies. */
export const SCREEN_SURFACE_PREFIX = 'screen:'

const VIEWS_KEY = 'felixo.canvas.telas'
const MAX_SCREENS = 6

export const screenSurfaceId = (number: number): string => `${SCREEN_SURFACE_PREFIX}${number}`

export function screenNumberOf(surfaceId: string): number | null {
  if (!surfaceId.startsWith(SCREEN_SURFACE_PREFIX)) return null
  const number = Number(surfaceId.slice(SCREEN_SURFACE_PREFIX.length))
  return Number.isInteger(number) && number >= 2 ? number : null
}

/** "Tela 2 · LG 27 · 1920×1080 horizontal · 150%": o que a pessoa reconhece do monitor dela. */
export function describeDisplay(display: ScreenDisplay, position: number): string {
  const name = display.label.trim() || (display.internal ? translate('blocos.telas.notebook') : 'Monitor')
  const { width, height } = display.bounds
  const orientation = display.orientation === 'quadrado' ? '' : ` ${display.orientation}`
  return `Monitor ${position} · ${name} · ${width}×${height}${orientation} · ${Math.round(display.scaleFactor * 100)}%`
}

export type ScreenTarget = {
  display: ScreenDisplay
  label: string
  /** O monitor onde a janela principal está. */
  main: boolean
  /** A tela do canvas aberta neste monitor, se houver. */
  openScreen: number | null
}

/**
 * Os monitores como destinos do "Abrir o canvas em outra tela": o da principal
 * primeiro, e cada um com a tela que já está aberta nele.
 */
export function planScreenTargets(
  displays: readonly ScreenDisplay[],
  mainDisplayId: number | null,
  openScreens: readonly { number: number; displayId: number | null }[],
): ScreenTarget[] {
  const ordered = [...displays].sort((a, b) => Number(b.id === mainDisplayId) - Number(a.id === mainDisplayId))
  return ordered.map((display, index) => ({
    display,
    label: describeDisplay(display, index + 1),
    main: display.id === mainDisplayId,
    openScreen: openScreens.find((screen) => screen.displayId === display.id)?.number ?? null,
  }))
}

/** Menor número de tela (a principal é a 1) que ainda não está em uso. */
export function nextScreenNumber(inUse: readonly number[]): number | null {
  for (let number = 2; number <= MAX_SCREENS; number += 1) if (!inUse.includes(number)) return number
  return null
}

// --- vista de cada tela (x, y e zoom), lembrada entre execuções -------------

const isView = (value: unknown): value is ScreenView => {
  const view = value as ScreenView | null
  return [view?.x, view?.y, view?.zoom].every((item) => typeof item === 'number' && Number.isFinite(item)) && (view as ScreenView).zoom > 0
}

type Stored = Record<string, { view?: ScreenView; displayId?: number }>

function readStored(): Stored {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(
      Object.entries(raw as Record<string, { view?: unknown; displayId?: unknown }>).map(([key, value]) => [
        key,
        { view: isView(value?.view) ? value.view : undefined, displayId: typeof value?.displayId === 'number' ? value.displayId : undefined },
      ]),
    )
  } catch {
    return {}
  }
}

function writeStored(stored: Stored): void {
  try {
    localStorage.setItem(VIEWS_KEY, JSON.stringify(stored))
  } catch {
    // Sem armazenamento a tela só abre na vista inicial.
  }
}

export function readScreenView(number: number): ScreenView | undefined {
  return readStored()[String(number)]?.view
}

export function readScreenDisplayId(number: number): number | null {
  return readStored()[String(number)]?.displayId ?? null
}

export function saveScreenView(number: number, view: ScreenView): void {
  if (!isView(view)) return
  const stored = readStored()
  writeStored({ ...stored, [String(number)]: { ...stored[String(number)], view } })
}

export function saveScreenDisplay(number: number, displayId: number): void {
  const stored = readStored()
  writeStored({ ...stored, [String(number)]: { ...stored[String(number)], displayId } })
}

/**
 * A tela já usada neste monitor e hoje fechada: reabrir nele devolve a mesma
 * vista (x, y e zoom), em vez de uma tela nova. É o que o monitor que volta pede.
 */
export function rememberedScreenFor(displayId: number, inUse: readonly number[]): number | null {
  const found = Object.entries(readStored())
    .map(([key, value]) => ({ number: Number(key), displayId: value.displayId }))
    .filter((item) => item.displayId === displayId && Number.isInteger(item.number) && item.number >= 2 && !inUse.includes(item.number))
    .sort((a, b) => a.number - b.number)[0]
  return found?.number ?? null
}

/** Pedidos de posição ainda não atendidos: a tela os lê ao abrir a janela, uma vez. */
const placements = new Map<number, number>()
export const requestPlacement = (number: number, displayId: number): void => void placements.set(number, displayId)
export function takePlacement(number: number): number | null {
  const displayId = placements.get(number) ?? null
  placements.delete(number)
  return displayId
}

// --- onde cada vista está olhando ------------------------------------------

const centers = new Map<string, () => { x: number; y: number } | null>()

/** Cada janela com vista registra aqui o centro dela, em coordenadas do canvas. Devolve o cancelamento. */
export function registerViewCenter(id: string, center: () => { x: number; y: number } | null): () => void {
  centers.set(id, center)
  return () => {
    if (centers.get(id) === center) centers.delete(id)
  }
}

export const viewCenter = (id: string): { x: number; y: number } | null => centers.get(id)?.() ?? null

/** Janelas com vista, na ordem: principal e depois as telas por número. */
export function windowsWithView(): string[] {
  const screens = [...centers.keys()].filter((id) => id !== MAIN_VIEW_ID).sort((a, b) => (screenNumberOf(a) ?? 0) - (screenNumberOf(b) ?? 0))
  return centers.has(MAIN_VIEW_ID) ? [MAIN_VIEW_ID, ...screens] : screens
}

/** A janela seguinte, dando a volta: principal → tela 2 → … → principal. `null` se só há uma. */
export function nextWindowWithView(from: string, ids: readonly string[] = windowsWithView()): string | null {
  if (ids.length < 2) return null
  const index = ids.indexOf(from)
  return ids[(index + 1) % ids.length] ?? null
}

/** O ponto do canvas que está no meio da vista (a caixa mede a janela; x, y e zoom são os do React Flow). */
export function viewCenterOf(view: ScreenView, size: { width: number; height: number }): { x: number; y: number } {
  return { x: (size.width / 2 - view.x) / view.zoom, y: (size.height / 2 - view.y) / view.zoom }
}

// --- mover blocos entre telas ----------------------------------------------

type Movable = {
  id: string
  position: { x: number; y: number }
  parentId?: string
  measured?: { width?: number; height?: number }
  width?: number | null
  height?: number | null
}

/**
 * Novas posições para que o conjunto de blocos fique centrado em `target`. Só os
 * blocos de topo andam: o filho de um grupo acompanha o grupo, e o que sobra de
 * filho de grupo fora da seleção não se mexe sozinho.
 */
export function positionsCenteredOn(nodes: readonly Movable[], ids: ReadonlySet<string>, target: { x: number; y: number }): Map<string, { x: number; y: number }> {
  const moving = nodes.filter((node) => ids.has(node.id) && !node.parentId)
  const result = new Map<string, { x: number; y: number }>()
  if (moving.length === 0) return result
  const sizeOf = (node: Movable) => ({ width: node.measured?.width ?? node.width ?? 0, height: node.measured?.height ?? node.height ?? 0 })
  const left = Math.min(...moving.map((node) => node.position.x))
  const top = Math.min(...moving.map((node) => node.position.y))
  const right = Math.max(...moving.map((node) => node.position.x + sizeOf(node).width))
  const bottom = Math.max(...moving.map((node) => node.position.y + sizeOf(node).height))
  const dx = target.x - (left + right) / 2
  const dy = target.y - (top + bottom) / 2
  for (const node of moving) result.set(node.id, { x: Math.round(node.position.x + dx), y: Math.round(node.position.y + dy) })
  return result
}
