// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blocosForaDaMesa, painelDeBloco, useFluxoDaMesa, useMesaDeTrabalho } from './useMesaDeTrabalho'

const bloco = (id: string, type: string, data: Record<string, unknown> = {}, extra: Partial<Node> = {}): Node => ({
  id,
  type,
  data,
  position: { x: 0, y: 0 },
  ...extra,
})

afterEach(cleanup)

describe('mesa de trabalho no canvas', () => {
  it('descreve o painel: vazio sem bloco, nada para o terminal, nome e tipo para os demais', () => {
    expect(painelDeBloco('vazio:1', undefined)).toMatchObject({ tipo: 'vazio', title: 'Painel vazio' })
    expect(painelDeBloco('t', bloco('t', 'terminal'))).toBeNull()
    expect(painelDeBloco('n', bloco('n', 'note', { text: 'Ideias\nsoltas' }))).toMatchObject({ tipo: 'bloco', title: 'Ideias', kind: 'Nota', webPage: false })
    expect(painelDeBloco('p', bloco('p', 'webpage'))).toMatchObject({ title: 'Página Web', webPage: true })
  })

  it('o "+" não oferece grupo, escondido, quem já tem painel nem quem está em outra janela', () => {
    const nodes = [
      bloco('t', 'terminal', { label: 'Agente' }),
      bloco('g', 'group'),
      bloco('h', 'note', {}, { hidden: true }),
      bloco('na', 'note'),
      bloco('janela', 'file'),
      bloco('f', 'file', { fileName: 'a.md' }),
    ]
    expect(blocosForaDaMesa(nodes, ['na'], [{ id: 'node:janela' }])).toEqual([
      { id: 't', title: 'Agente' },
      { id: 'f', title: 'a.md', kind: 'Arquivo' },
    ])
  })

  it('bloco excluído esvazia o painel; só quem está na mesa (e a Página Web que passou) fica montado', () => {
    const commit = vi.fn()
    const nodes = [bloco('n', 'note'), bloco('p', 'webpage'), bloco('t', 'terminal')]
    const { result, rerender } = renderHook(({ paneIds, atuais }) => useMesaDeTrabalho(paneIds, atuais, commit), {
      initialProps: { paneIds: ['t', 'n', 'vazio:1'], atuais: nodes },
    })
    expect([...result.current.fixados]).toEqual(['n'])
    rerender({ paneIds: ['t', 'n', 'p'], atuais: nodes })
    expect([...result.current.fixados].sort()).toEqual(['n', 'p'])
    // Fora da mesa, só a página segue montada: desmontar a recarregaria.
    rerender({ paneIds: ['t'], atuais: nodes })
    expect([...result.current.fixados]).toEqual(['p'])
    expect(commit).not.toHaveBeenCalled()
    rerender({ paneIds: ['n', 'p'], atuais: nodes })
    rerender({ paneIds: ['n', 'p'], atuais: [nodes[1]] })
    expect(commit).toHaveBeenCalledWith({ type: 'empty', id: 'n', emptyId: expect.stringMatching(/^vazio:/) })
    expect(commit).toHaveBeenCalledTimes(1)
  })

  it('só o bloco fixado vai marcado ao React Flow, e é o mesmo objeto de um render para o outro', () => {
    const nodes = [bloco('n', 'note'), bloco('o', 'note')]
    const caixa = { onSelectionStart: vi.fn(), onSelectionEnd: vi.fn() }
    const { result, rerender } = renderHook(({ fixados }) => useFluxoDaMesa(nodes, fixados, caixa), {
      initialProps: { fixados: new Set(['n']) },
    })
    const [marcado, solto] = result.current.nodes
    expect(marcado.dragging).toBe(true)
    expect(solto).toBe(nodes[1])
    expect(result.current.onSelectionStart).toBe(caixa.onSelectionStart)
    rerender({ fixados: new Set(['n']) })
    expect(result.current.nodes[0]).toBe(marcado)
    rerender({ fixados: new Set() })
    expect(result.current.nodes).toBe(nodes)
  })

  it('o clique no conteúdo da mesa não mexe na seleção do canvas', () => {
    const { result } = renderHook(() => useMesaDeTrabalho(['n'], [bloco('n', 'note')], vi.fn()))
    const conteudo = document.body.appendChild(document.createElement('div'))
    conteudo.dataset.felixoMesaBloco = 'n'
    // O React Flow pede a seleção ainda dentro do clique, que sobe até o nó.
    let sobrou: unknown
    conteudo.addEventListener('click', () => {
      sobrou = result.current.semSelecaoDaMesa([{ type: 'select', id: 'n', selected: true }, { type: 'select', id: 'o', selected: false }])
    })
    conteudo.click()
    conteudo.remove()
    expect(sobrou).toEqual([])
  })

  it('a caixa de seleção do canvas não pega o bloco fixado; o clique no cartão pega', () => {
    const { result } = renderHook(() => useMesaDeTrabalho(['n'], [bloco('n', 'note'), bloco('o', 'note')], vi.fn()))
    const mudancas = [
      { type: 'select' as const, id: 'n', selected: true },
      { type: 'select' as const, id: 'o', selected: true },
    ]
    expect(result.current.semSelecaoDaMesa(mudancas)).toEqual(mudancas)
    result.current.caixaDeSelecao.onSelectionStart()
    expect(result.current.semSelecaoDaMesa(mudancas)).toEqual([mudancas[1]])
    result.current.caixaDeSelecao.onSelectionEnd()
    expect(result.current.semSelecaoDaMesa(mudancas)).toEqual(mudancas)
  })
})
