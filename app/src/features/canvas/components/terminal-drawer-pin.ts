import { isFelixoPopoverTarget } from '../../shared/components/felixo-popover-target'
import { FLOATING_LAYER_SELECTOR } from '../../shared/focus/floating-layer'

const PIN_STORAGE_KEY = 'felixo:terminal-drawer-pinned'

export function readPinnedPreference(storage: Pick<Storage, 'getItem'>): boolean {
  return storage.getItem(PIN_STORAGE_KEY) === '1'
}

export function writePinnedPreference(
  storage: Pick<Storage, 'setItem'>,
  pinned: boolean,
): void {
  storage.setItem(PIN_STORAGE_KEY, pinned ? '1' : '0')
}

const COLLAPSED_STORAGE_KEY = 'felixo:terminal-drawer-collapsed'
const WIDTH_STORAGE_KEY = 'felixo:terminal-drawer-width'

/** Width of the collapsed rail: just the header buttons, no terminal. */
export const COLLAPSED_WIDTH = 44
const DRAWER_VIEWPORT_RESERVE = 200

/** Maximum expanded width that leaves the canvas a usable sliver beside it. */
export function getDrawerMaxWidth(
  viewportWidth: number,
  reserve = DRAWER_VIEWPORT_RESERVE,
): number {
  return Math.max(COLLAPSED_WIDTH, viewportWidth - reserve)
}

/** Clamps a width without creating an inverted range on a narrow viewport. */
export function clampDrawerWidth(
  width: number,
  viewportWidth: number,
  minWidth: number,
  reserve = DRAWER_VIEWPORT_RESERVE,
): number {
  const maxWidth = getDrawerMaxWidth(viewportWidth, reserve)
  const effectiveMin = Math.min(minWidth, maxWidth)
  return Math.min(Math.max(width, effectiveMin), maxWidth)
}

/** Teto da largura padrão: em tela larga a gaveta não passa disso ao abrir. */
export const DRAWER_DEFAULT_WIDTH = 720
const DRAWER_DEFAULT_VIEWPORT_SHARE = 0.45

/**
 * Largura com que a gaveta abre sem preferência salva — e a mesma para onde
 * Home e o duplo clique na alça a devolvem. Uma fonte só, para "restaurar"
 * nunca cair numa largura diferente da de abertura.
 */
export function getDefaultDrawerWidth(viewportWidth: number, minWidth: number): number {
  return clampDrawerWidth(
    Math.min(DRAWER_DEFAULT_WIDTH, Math.floor(viewportWidth * DRAWER_DEFAULT_VIEWPORT_SHARE)),
    viewportWidth,
    minWidth,
  )
}

export function readCollapsedPreference(storage: Pick<Storage, 'getItem'>): boolean {
  return storage.getItem(COLLAPSED_STORAGE_KEY) === '1'
}

export function writeCollapsedPreference(
  storage: Pick<Storage, 'setItem'>,
  collapsed: boolean,
): void {
  storage.setItem(COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0')
}

/** Restores the dragged width, ignoring stored values outside the allowed range. */
export function readWidthPreference(
  storage: Pick<Storage, 'getItem'>,
  fallback: number,
  minWidth: number,
  maxWidth: number,
): number {
  const stored = Number(storage.getItem(WIDTH_STORAGE_KEY))
  if (!Number.isFinite(stored) || stored <= 0) {
    return fallback
  }
  return Math.min(Math.max(stored, minWidth), maxWidth)
}

export function writeWidthPreference(
  storage: Pick<Storage, 'setItem'>,
  width: number,
): void {
  storage.setItem(WIDTH_STORAGE_KEY, String(Math.round(width)))
}


/**
 * Controle que só rearranja a moldura (abre ou recolhe a sidebar ou a lista Elementos) ou age no terminal aberto
 * (o microfone do ditado). Clicar nele não é "clicar fora": a gaveta solta fechava junto, o que se abre à mão nunca
 * chegava a dividir a janela com ela e o texto ditado ia para a área de transferência.
 */
export const KEEPS_DRAWER_ATTRIBUTE = 'data-felixo-keeps-drawer'

/**
 * Decides whether a pointerdown outside the drawer should close it.
 * Pinned drawers never close from an outside click, and a click inside a
 * floating layer (the link menu, the agent request card — see
 * `shared/focus/floating-layer.ts`) is not "outside": it is still work on
 * the terminal.
 */
export function shouldCloseOnOutsideClick(
  pinned: boolean,
  container: Node | null,
  target: Node | null,
): boolean {
  if (pinned) {
    return false
  }
  if (keepsDrawerOpen(target)) {
    return false
  }
  if (!container) {
    return true
  }
  return !container.contains(target)
}

function keepsDrawerOpen(target: Node | null): boolean {
  // O alvo pode ser um nó de texto, que não tem `closest`.
  const element = (target as Partial<Element> | null)?.closest
    ? (target as Element)
    : (target?.parentElement ?? null)
  // A lista de um seletor também: ela é desenhada no <body>, fora de quem a abriu.
  return typeof element?.closest === 'function' &&
    (element.closest(FLOATING_LAYER_SELECTOR) !== null ||
      element.closest(`[${KEEPS_DRAWER_ATTRIBUTE}]`) !== null ||
      isFelixoPopoverTarget(element))
}

/** Janela entre o clique que fechou a gaveta e o clique que abre a ferramenta. */
const PIN_HINT_WINDOW_MS = 1500

/**
 * A gaveta fecha no mousedown e a ferramenta abre no click seguinte: se Prompts
 * ou Skills abriram logo depois de a gaveta fechar por clique fora, a pessoa
 * perdeu o terminal sem saber que o Fixar existe.
 */
export function shouldShowPinHint(
  tool: string,
  drawerClosedByOutsideClickAt: number | null,
  now: number,
): boolean {
  return (
    (tool === 'prompts' || tool === 'skills') &&
    drawerClosedByOutsideClickAt !== null &&
    now - drawerClosedByOutsideClickAt <= PIN_HINT_WINDOW_MS
  )
}
