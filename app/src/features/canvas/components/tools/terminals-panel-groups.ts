// A forma visual do dock "Elementos": os blocos ficam em faixas por pasta de
// trabalho, mas cada linha conserva o índice da lista plana original. Assim os
// cabeçalhos são só uma camada visual: não ocupam posição na numeração nem no
// contrato de reordenação por id.
import type { Node } from '@xyflow/react'
import { groupByRepository, NO_REPOSITORY_KEY } from '../../services/repository-grouping'
import { moveById, moveItem } from './terminals-panel-reorder'

export type DockGroup<TNode extends Node> = {
  key: string
  label: string
  nodes: Array<{
    node: TNode
    /** Índice do bloco na lista plana que veio do canvas. */
    index: number
  }>
}

type GroupedDockRow = { groupKey: string }

/** Retorna o intervalo visual contíguo da pasta de uma linha do dock. */
export function dockGroupRange(
  rows: readonly GroupedDockRow[],
  rowIndex: number,
): { start: number; end: number } | null {
  const row = rows[rowIndex]
  if (!row) {
    return null
  }

  let start = rowIndex
  while (start > 0 && rows[start - 1]?.groupKey === row.groupKey) {
    start -= 1
  }

  let end = rowIndex
  while (end + 1 < rows.length && rows[end + 1]?.groupKey === row.groupKey) {
    end += 1
  }

  return { start, end }
}

/** Quantas faixas do começo mudam de lugar entre si: a seção sem pasta fica sempre por último. */
export function movableFolderCount(groups: readonly { key: string }[]): number {
  return groups.filter((group) => group.key !== NO_REPOSITORY_KEY).length
}

/** Há para onde levar a linha: outra na mesma faixa, ou outra pasta por onde a dela possa passar. */
export function canMoveDockRow(groups: readonly { key: string; nodes: readonly unknown[] }[], groupIndex: number): boolean {
  const group = groups[groupIndex]
  if (!group) return false
  return group.nodes.length > 1 || (group.key !== NO_REPOSITORY_KEY && movableFolderCount(groups) > 1)
}

export type DockDrop = {
  /** Faixa da linha solta e onde essa faixa foi parar. */
  groupIndex: number
  toGroupIndex: number
  /** Posição da linha dentro da faixa, antes e depois. */
  from: number
  to: number
}

/**
 * A ordem dos blocos depois de soltar uma linha. Ela não sai da própria pasta,
 * que é o `cwd` do bloco: dentro dela, só a linha anda na lista plana; puxada
 * para além dela, vai a pasta inteira, e a lista passa a seguir a tela de cima
 * para baixo, senão a pasta mudaria de lugar e os números, não.
 */
export function dockOrderAfterDrop<TNode extends Node>(
  elements: readonly TNode[],
  groups: readonly DockGroup<TNode>[],
  { groupIndex, toGroupIndex, from, to }: DockDrop,
): string[] {
  const own = groups[groupIndex].nodes
  if (toGroupIndex === groupIndex) {
    return moveById(elements, own[from].node.id, own[to].node.id, to > from ? 'after' : 'before').map((node) => node.id)
  }
  const reordered = groups.map((group, index) => (index === groupIndex ? moveItem(group.nodes, from, to) : group.nodes))
  return moveItem(reordered, groupIndex, toGroupIndex).flatMap((nodes) => nodes.map(({ node }) => node.id))
}

/**
 * Agrupa o que o dock exibe pela mesma chave usada pelo canvas.
 *
 * A ordem dos grupos e dos seus membros vem de `groupByRepository`; o índice,
 * porém, vem da entrada plana. Essa separação é deliberada: organizar a tela
 * por pasta não deve fingir que a lista persistida mudou, nem fazer um
 * cabeçalho ocupar uma posição que pertenceria a um bloco.
 */
export function groupDockElements<TNode extends Node>(
  nodes: readonly TNode[],
): DockGroup<TNode>[] {
  const indexById = new Map(nodes.map((node, index) => [node.id, index]))

  return groupByRepository([...nodes]).map((group) => ({
    key: group.key,
    label: group.label,
    nodes: group.nodes.flatMap((node) => {
      const index = indexById.get(node.id)
      return index === undefined ? [] : [{ node, index }]
    }),
  }))
}
