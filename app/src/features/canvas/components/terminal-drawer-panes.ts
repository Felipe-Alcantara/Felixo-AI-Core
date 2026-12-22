/**
 * O arranjo da gaveta: quais agentes estão vivos lado a lado, qual tem o foco e
 * como se dividem. Lógica pura e sem React (o `vitest` do repositório só roda
 * `.ts`; mesmo padrão de `terminal-fit-lifecycle.ts`). O `CanvasView` guarda
 * este estado; o `TerminalDrawer` só o desenha.
 *
 * O painel em foco é o "terminal aberto" do resto do canvas (Prompts, Skills,
 * ditado, dock e notificações): `expandedTerminalId` é derivado de `focused`.
 */

import {
  insertMosaicPane,
  isEmptyPane,
  moveMosaicPane,
  mosaicPaneIds,
  presetMosaic,
  removeMosaicPane,
  replaceMosaicPane,
  setMosaicRatio,
  swapMosaicPanes,
  type MosaicNode,
  type MosaicRect,
  type MosaicSide,
} from './terminal-mosaic'
import {
  DEFAULT_AGENT_SHORTCUTS,
  focusCombos,
  physicalShortcutFromEvent,
  type AgentShortcuts,
  type ShortcutPlatform,
} from '../services/canvas-shortcuts'

/** Teto de painéis vivos: cada um é um xterm desenhando (renderer DOM, sem WebGL). */
export const MAX_DRAWER_PANES = 8

export type DrawerLayout = 'colunas' | 'linhas' | 'grade'
/** `auto`: mosaico livre (cada agente novo divide o painel ao lado do qual entrou). */
export type DrawerLayoutChoice = 'auto' | DrawerLayout

export type DrawerPanes = {
  /** Ids das folhas (bloco do canvas ou painel vazio), na ordem de leitura. De 1 a `MAX_DRAWER_PANES`. */
  panes: string[]
  /** O mosaico: árvore de divisões cujas folhas são `panes`. */
  tree: MosaicNode
  focused: string
  /** Ids por uso, do mais antigo ao mais recente (último = em foco). */
  recent: string[]
  /** O último arranjo pronto escolhido (o botão aparece marcado); arrastar não o desmarca. */
  layout: DrawerLayoutChoice
  /** O painel em foco ocupa a gaveta inteira; os outros continuam vivos. */
  zoomed: boolean
}

export type DrawerPanesAction =
  /**
   * `sideBySide`: entra no mosaico dividindo `beside` (sem ele, o painel em
   * foco). `area` é o tamanho da gaveta: dela sai o lado mais comprido.
   * `replace`: ocupa o lugar daquele painel (o "+" de um painel vazio).
   */
  | { type: 'open'; id: string; sideBySide?: boolean; beside?: string; area?: MosaicRect; replace?: string }
  /** O conteúdo do painel `id` sumiu (bloco excluído): ele fica, vazio, como `emptyId`. */
  | { type: 'empty'; id: string; emptyId: string }
  | { type: 'close-pane'; id: string }
  | { type: 'focus'; id: string }
  | { type: 'set-layout'; layout: DrawerLayoutChoice; area?: MosaicRect }
  | { type: 'toggle-zoom' }
  /** Arrastar a divisória `path` do mosaico. */
  | { type: 'resize'; path: string; ratio: number }
  /** Troca dois painéis de lugar. */
  | { type: 'swap'; a: string; b: string }
  /** Arrastar para dividir: `id` sai de onde estava e divide `target`, no lado pedido. */
  | { type: 'move'; id: string; target: string | null; side: MosaicSide; area?: MosaicRect }
  /** A gaveta como estava na execução anterior (só com a gaveta fechada). */
  | { type: 'restore'; state: DrawerPanes }

const withTree = (state: DrawerPanes, tree: MosaicNode): DrawerPanes => ({ ...state, tree, panes: mosaicPaneIds(tree) })

function touch(recent: string[], id: string): string[] {
  return [...recent.filter((other) => other !== id), id]
}

/** Devolve `null` quando o último painel fecha (a gaveta fecha junto). */
export function reduceDrawerPanes(
  state: DrawerPanes | null,
  action: DrawerPanesAction,
): DrawerPanes | null {
  switch (action.type) {
    case 'open': {
      if (!state) {
        return {
          panes: [action.id],
          tree: { kind: 'pane', id: action.id },
          focused: action.id,
          recent: [action.id],
          layout: 'auto',
          zoomed: false,
        }
      }
      if (state.panes.includes(action.id)) {
        return { ...state, focused: action.id, recent: touch(state.recent, action.id) }
      }
      let tree: MosaicNode
      let recent = state.recent
      if (action.replace && state.panes.includes(action.replace)) {
        tree = replaceMosaicPane(state.tree, action.replace, action.id)
        recent = recent.filter((id) => id !== action.replace)
      } else if (!action.sideBySide) {
        // Clique comum: o agente entra no lugar do painel em foco (com um painel
        // só, é a troca de sempre), no mesmo pedaço do mosaico.
        tree = replaceMosaicPane(state.tree, state.focused, action.id)
        recent = recent.filter((id) => id !== state.focused)
      } else if (state.panes.length < MAX_DRAWER_PANES) {
        const beside = action.beside && state.panes.includes(action.beside) ? action.beside : state.focused
        tree = insertMosaicPane(state.tree, action.id, { target: beside, area: action.area })
      } else {
        // No teto, sai um painel vazio; sem nenhum, o sem foco usado há mais tempo (o novo fica no lugar).
        const victim =
          state.panes.find(isEmptyPane) ?? state.recent.find((id) => id !== state.focused && state.panes.includes(id))
        const replaced = victim ?? state.panes.find((id) => id !== state.focused)!
        tree = replaceMosaicPane(state.tree, replaced, action.id)
        recent = recent.filter((id) => id !== replaced)
      }
      return { ...withTree(state, tree), focused: action.id, recent: touch(recent, action.id) }
    }
    case 'close-pane': {
      if (!state || !state.panes.includes(action.id)) return state
      const tree = removeMosaicPane(state.tree, action.id)
      if (!tree) return null
      const recent = state.recent.filter((id) => id !== action.id)
      const focused = state.focused === action.id ? recent[recent.length - 1] : state.focused
      const next = withTree(state, tree)
      return { ...next, recent, focused, zoomed: next.panes.length > 1 && state.zoomed }
    }
    case 'empty': {
      if (!state || !state.panes.includes(action.id)) return state
      const swap = (id: string) => (id === action.id ? action.emptyId : id)
      return {
        ...withTree(state, replaceMosaicPane(state.tree, action.id, action.emptyId)),
        focused: swap(state.focused),
        recent: state.recent.map(swap),
      }
    }
    case 'focus':
      if (!state || !state.panes.includes(action.id) || state.focused === action.id) return state
      return { ...state, focused: action.id, recent: touch(state.recent, action.id) }
    case 'set-layout': {
      if (!state) return state
      // Repetir o mesmo arranjo também refaz (desfaz o que foi arrastado), exceto o auto sem nada a refazer.
      if (state.layout === action.layout && action.layout === 'auto') return state
      const tree = presetMosaic(state.panes, action.layout, action.area)
      return tree ? { ...withTree(state, tree), layout: action.layout } : state
    }
    case 'toggle-zoom':
      return state && state.panes.length > 1 ? { ...state, zoomed: !state.zoomed } : state
    case 'resize': {
      if (!state) return state
      const tree = setMosaicRatio(state.tree, action.path, action.ratio)
      return tree === state.tree ? state : { ...state, tree }
    }
    case 'restore':
      return state ?? action.state
    case 'swap': {
      if (!state) return state
      const tree = swapMosaicPanes(state.tree, action.a, action.b)
      return tree === state.tree ? state : withTree(state, tree)
    }
    case 'move': {
      if (!state) return state
      const tree = moveMosaicPane(state.tree, action.id, action.target, action.side, action.area)
      // Quem foi arrastado fica em foco, como a janela movida num gerenciador de janelas.
      return tree === state.tree ? state : { ...withTree(state, tree), focused: action.id, recent: touch(state.recent, action.id) }
    }
  }
}

/** Direção de navegação entre painéis; o vizinho sai da geometria do mosaico (`neighborMosaicPane`). */
export type PaneDirection = 'left' | 'right' | 'up' | 'down'

/** Atalhos do painel (os de fábrica não conflitam com o Alt+↑/↓ do diff do Claude Code). */
export type DrawerPaneShortcut =
  | { type: 'move'; direction: PaneDirection }
  | { type: 'zoom' }

/** Na ordem de `focusCombos`. */
const PANE_DIRECTIONS: PaneDirection[] = ['left', 'right', 'up', 'down']

export function drawerPaneShortcut(
  event: Parameters<typeof physicalShortcutFromEvent>[0],
  shortcuts: AgentShortcuts = DEFAULT_AGENT_SHORTCUTS,
  platform: ShortcutPlatform = 'linux',
): DrawerPaneShortcut | null {
  const pressed = physicalShortcutFromEvent(event, platform)
  if (!pressed) return null
  const index = focusCombos(shortcuts['drawer-focus']).indexOf(pressed)
  if (index >= 0) return { type: 'move', direction: PANE_DIRECTIONS[index] }
  return pressed === shortcuts['drawer-zoom'] ? { type: 'zoom' } : null
}
