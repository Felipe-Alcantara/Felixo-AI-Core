/**
 * A gaveta de terminais como estava (divisões, foco e arranjo), para voltar
 * igual na próxima execução. Fechar a gaveta apaga a lembrança.
 */
import { MAX_DRAWER_PANES, type DrawerLayoutChoice, type DrawerPanes } from './terminal-drawer-panes'
import { isEmptyPane, mosaicPaneIds, removeMosaicPane, type MosaicNode } from './terminal-mosaic'

const CHAVE = 'felixo.canvas.mosaico'
const ARRANJOS: DrawerLayoutChoice[] = ['auto', 'colunas', 'linhas', 'grade']

export function saveDrawerPanes(state: DrawerPanes | null): void {
  try {
    if (state) localStorage.setItem(CHAVE, JSON.stringify(state))
    else localStorage.removeItem(CHAVE)
  } catch {
    // Sem armazenamento a gaveta só não volta sozinha.
  }
}

/** Árvore lida do disco: qualquer nó fora do formato invalida o todo. */
function readTree(value: unknown, depth = 0): MosaicNode | null {
  const node = value as Record<string, unknown> | null
  if (!node || depth > MAX_DRAWER_PANES) return null
  if (node.kind === 'pane') return typeof node.id === 'string' && node.id ? { kind: 'pane', id: node.id } : null
  if (node.kind !== 'split' || (node.direction !== 'row' && node.direction !== 'column')) return null
  if (typeof node.ratio !== 'number' || !(node.ratio > 0 && node.ratio < 1)) return null
  const first = readTree(node.first, depth + 1)
  const second = readTree(node.second, depth + 1)
  return first && second ? { kind: 'split', direction: node.direction, ratio: node.ratio, first, second } : null
}

/** `existing`: os blocos que ainda estão no canvas. Painel vazio volta vazio. */
export function restoreDrawerPanes(existing: ReadonlySet<string>): DrawerPanes | null {
  let saved: Partial<DrawerPanes> | null
  try {
    saved = JSON.parse(localStorage.getItem(CHAVE) ?? 'null') as Partial<DrawerPanes> | null
  } catch {
    return null
  }
  let tree = readTree(saved?.tree)
  if (!saved || !tree) return null
  const ids = mosaicPaneIds(tree)
  if (new Set(ids).size !== ids.length || ids.length > MAX_DRAWER_PANES) return null
  for (const id of ids) {
    if (!existing.has(id) && !isEmptyPane(id) && tree) tree = removeMosaicPane(tree, id)
  }
  // Só vazios não é um arranjo que valha reabrir a gaveta sozinha.
  if (!tree || mosaicPaneIds(tree).every(isEmptyPane)) return null
  const panes = mosaicPaneIds(tree)
  const focused = typeof saved.focused === 'string' && panes.includes(saved.focused) ? saved.focused : panes[0]
  const recent = Array.isArray(saved.recent) ? saved.recent.filter((id) => panes.includes(id)) : []
  return {
    panes,
    tree,
    focused,
    recent: [...recent.filter((id) => id !== focused), focused],
    layout: ARRANJOS.includes(saved.layout as DrawerLayoutChoice) ? (saved.layout as DrawerLayoutChoice) : 'auto',
    zoomed: panes.length > 1 && saved.zoomed === true,
  }
}
