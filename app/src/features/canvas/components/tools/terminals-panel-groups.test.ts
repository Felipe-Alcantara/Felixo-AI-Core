import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import {
  canMoveDockRow,
  dockGroupRange,
  dockOrderAfterDrop,
  groupDockElements,
} from './terminals-panel-groups'

function node(id: string, cwd?: string): Node {
  return {
    id,
    type: 'terminal',
    position: { x: 0, y: 0 },
    data: cwd === undefined ? {} : { cwd },
  }
}

describe('groupDockElements', () => {
  it('não cria cabeçalho implícito e preserva índices quando há uma pasta só', () => {
    const groups = groupDockElements([
      node('a1', '/projetos/alpha'),
      node('a2', '/projetos/alpha'),
    ])

    expect(groups).toHaveLength(1)
    expect(groups[0].nodes.map(({ node: entry, index }) => [entry.id, index])).toEqual([
      ['a1', 0],
      ['a2', 1],
    ])
  })

  it('segue as mesmas faixas do canvas, sem deixar a pasta sem nome no meio', () => {
    const groups = groupDockElements([
      node('a1', '/projetos/alpha'),
      node('sem-pasta'),
      node('b1', '/projetos/beta'),
      node('a2', '/projetos/alpha'),
    ])

    expect(groups.map((group) => [group.label, group.nodes.map(({ node: entry }) => entry.id)])).toEqual([
      ['alpha', ['a1', 'a2']],
      ['beta', ['b1']],
      ['', ['sem-pasta']],
    ])
  })

  it('mantém o índice plano mesmo quando a renderização agrupa membros intercalados', () => {
    const groups = groupDockElements([
      node('a1', '/projetos/alpha'),
      node('b1', '/projetos/beta'),
      node('a2', '/projetos/alpha'),
    ])

    expect(groups[0].nodes.map(({ index }) => index)).toEqual([0, 2])
    expect(groups[1].nodes.map(({ index }) => index)).toEqual([1])
  })
})

describe('limites de reordenação do dock', () => {
  const rows = [
    { groupKey: 'alpha' },
    { groupKey: 'alpha' },
    { groupKey: 'beta' },
    { groupKey: '' },
  ]

  it('fornece a faixa visual usada para prender o preview ao grupo de origem', () => {
    expect(dockGroupRange(rows, 1)).toEqual({ start: 0, end: 1 })
    expect(dockGroupRange(rows, 2)).toEqual({ start: 2, end: 2 })
    expect(dockGroupRange(rows, 99)).toBeNull()
  })
})

describe('ordem dos blocos ao soltar uma linha', () => {
  // A nota no meio da lista plana aparece por último na tela, na seção sem pasta.
  const elements = [node('a1', '/p/alpha'), node('b1', '/p/beta'), node('nota'), node('a2', '/p/alpha'), node('c1', '/p/gama')]
  const groups = groupDockElements(elements)

  it('dentro da pasta, só a linha muda de lugar na lista plana', () => {
    expect(dockOrderAfterDrop(elements, groups, { groupIndex: 0, toGroupIndex: 0, from: 1, to: 0 })).toEqual(['a2', 'a1', 'b1', 'nota', 'c1'])
  })

  it('para além da pasta, a pasta inteira anda e os números seguem a tela', () => {
    expect(dockOrderAfterDrop(elements, groups, { groupIndex: 2, toGroupIndex: 0, from: 0, to: 0 })).toEqual(['c1', 'a1', 'a2', 'b1', 'nota'])
    expect(dockOrderAfterDrop(elements, groups, { groupIndex: 0, toGroupIndex: 1, from: 0, to: 1 })).toEqual(['b1', 'a2', 'a1', 'c1', 'nota'])
  })

  it('a alça só existe quando há para onde levar a linha', () => {
    expect(groups.map((_, index) => canMoveDockRow(groups, index))).toEqual([true, true, true, false])
    expect(canMoveDockRow(groupDockElements([node('a1', '/p/alpha'), node('nota')]), 0)).toBe(false)
    expect(canMoveDockRow(groupDockElements([node('n1'), node('n2')]), 0)).toBe(true)
  })
})
