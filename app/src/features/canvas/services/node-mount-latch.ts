/**
 * Quando o canvas precisa manter TODOS os blocos montados, desligando a
 * virtualização do React Flow (`onlyRenderVisibleElements`).
 *
 * A virtualização desmonta os blocos fora da janela visível — é o que mantém
 * um canvas com centenas de blocos leve. Ela só sai do caminho quando algo em
 * volta da gaveta do terminal depende de um bloco montado:
 *
 * - um painel da gaveta ainda sem sessão (é o cartão que cria o PTY) ou um
 *   bloco de página web no canvas (`drawerNeedsEveryNode`);
 * - gaveta recém-fechada que precisa do cartão fora da janela para devolver o
 *   foco (acessibilidade, conferida pelo canvas-smoke), ou que fechou com tudo
 *   montado (`settling`). Soltar no mesmo lote do fechamento fazia o React Flow
 *   calcular os blocos visíveis com a largura antiga do container e
 *   desmontar/remontar os cartões da faixa que a gaveta ocupava;
 * - foco devolvido ainda num bloco fora da área visível (`holdingRestoredFocus`).
 *
 * A gaveta aberta, sozinha, não segura nada: montar 300 blocos fora da janela
 * custava um quadro a mais por todo o tempo em que ela ficava aberta.
 */
export type NodeMountLatchState = {
  drawerOpen: boolean
  /** A gaveta fechou e o layout/foco ainda não assentaram. */
  settling: boolean
  /** O foco voltou para um bloco e ainda está num bloco fora da área visível. */
  holdingRestoredFocus: boolean
  /** Fechamento a que os eventos seguintes se referem. */
  generation: number
}

export type NodeMountLatchEvent =
  | { type: 'drawer-opened' }
  /** `settle`: monta tudo até o layout assentar (o cartão do foco está desmontado, ou já estava tudo montado). */
  | { type: 'drawer-closed'; generation: number; settle: boolean }
  | { type: 'focus-restored-to-node'; generation: number }
  | { type: 'settled'; generation: number }
  | { type: 'restored-focus-left'; generation: number }

export const INITIAL_NODE_MOUNT_LATCH: NodeMountLatchState = {
  drawerOpen: false,
  settling: false,
  holdingRestoredFocus: false,
  generation: 0,
}

export function reduceNodeMountLatch(
  state: NodeMountLatchState,
  event: NodeMountLatchEvent,
): NodeMountLatchState {
  switch (event.type) {
    case 'drawer-opened':
      return { ...state, drawerOpen: true, settling: false, holdingRestoredFocus: false }
    case 'drawer-closed':
      return {
        drawerOpen: false,
        settling: event.settle,
        holdingRestoredFocus: false,
        generation: event.generation,
      }
    default:
      break
  }

  // Eventos de um fechamento antigo (uma gaveta foi aberta e fechada de novo
  // no meio) não podem soltar a trava do atual.
  if (event.generation !== state.generation || state.drawerOpen) {
    return state
  }

  switch (event.type) {
    case 'focus-restored-to-node':
      return { ...state, settling: false, holdingRestoredFocus: true }
    case 'settled':
      return { ...state, settling: false, holdingRestoredFocus: false }
    case 'restored-focus-left':
      return { ...state, holdingRestoredFocus: false }
  }
}

export function shouldKeepCanvasNodesMounted(state: NodeMountLatchState): boolean {
  return state.settling || state.holdingRestoredFocus
}

/** O que ainda exige todos os blocos montados com a gaveta aberta. */
export function drawerNeedsEveryNode(
  paneIds: readonly string[],
  sessions: Readonly<Record<string, unknown>>,
  nodes: ReadonlyArray<{ id?: string; type?: string }>,
): boolean {
  if (paneIds.length === 0) return false
  // O cartão é quem chama `store.ensure`: sem sessão, ele precisa montar mesmo fora da janela.
  // Bloco que não é terminal nunca tem sessão: a mesa o fixa sozinho (`useMesaDeTrabalho`).
  if (paneIds.some((id) => !sessions[id] && !nodes.some((node) => node.id === id && node.type !== 'terminal'))) return true
  // shortcut: desmontar recarrega o webview, e o React Flow não prende um bloco só; virar exceção por bloco se pesar.
  return nodes.some((node) => node.type === 'webpage')
}

export type LatchRect = { left: number; top: number; right: number; bottom: number }

/**
 * Se dois retângulos (de `getBoundingClientRect`) se sobrepõem com área. Um
 * bloco que não cruza o container do canvas está fora da janela visível e a
 * virtualização o desmontaria — com o foco dentro, o foco cairia no body.
 */
export function rectsIntersect(a: LatchRect, b: LatchRect): boolean {
  return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
}
