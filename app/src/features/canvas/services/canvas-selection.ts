// O que está selecionado no canvas, lido do próprio estado de blocos e
// conexões (campo `selected` que o React Flow mantém) — sem estado paralelo.
import { translate } from '../../i18n/i18n-store'
import type { Edge, Node } from '@xyflow/react'

export type CanvasSelection = {
  nodeIds: string[]
  edgeIds: string[]
  /**
   * Frase curta para a barra de status ("1 conexão selecionada", "2 blocos
   * selecionados", "3 itens selecionados"); `null` quando nada está selecionado.
   */
  label: string | null
}

/** Quem está selecionado e como a barra de status descreve isso. */
export function summarizeCanvasSelection(
  nodes: readonly Node[],
  edges: readonly Edge[],
): CanvasSelection {
  const nodeIds = nodes.filter((node) => node.selected).map((node) => node.id)
  const edgeIds = edges.filter((edge) => edge.selected).map((edge) => edge.id)

  let label: string | null = null
  if (nodeIds.length > 0 && edgeIds.length > 0) {
    // Blocos e conexões juntos: a soma não é de nenhum dos dois.
    label = translate('blocos.selecao.itens', { n: nodeIds.length + edgeIds.length })
  } else if (nodeIds.length > 0) {
    label = translate(nodeIds.length === 1 ? 'blocos.selecao.bloco.um' : 'blocos.selecao.bloco.varios', { n: nodeIds.length })
  } else if (edgeIds.length > 0) {
    label = translate(edgeIds.length === 1 ? 'blocos.selecao.conexao.um' : 'blocos.selecao.conexao.varios', { n: edgeIds.length })
  }

  return { nodeIds, edgeIds, label }
}
