// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { blocosForaDaMesa, painelDeBloco, useMesaDeTrabalho } from './useMesaDeTrabalho'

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

  it('bloco excluído esvazia o painel, e a Página Web na mesa segura os blocos montados', () => {
    const commit = vi.fn()
    const nodes = [bloco('n', 'note'), bloco('p', 'webpage')]
    const { result, rerender } = renderHook(({ paneIds, atuais }) => useMesaDeTrabalho(paneIds, atuais, commit), {
      initialProps: { paneIds: ['n', 'vazio:1'], atuais: nodes },
    })
    expect(result.current.paginaPassouPelaMesa).toBe(false)
    rerender({ paneIds: ['n', 'p'], atuais: nodes })
    expect(result.current.paginaPassouPelaMesa).toBe(true)
    expect(commit).not.toHaveBeenCalled()
    rerender({ paneIds: ['n', 'p'], atuais: [nodes[1]] })
    expect(commit).toHaveBeenCalledWith({ type: 'empty', id: 'n', emptyId: expect.stringMatching(/^vazio:/) })
    expect(commit).toHaveBeenCalledTimes(1)
  })
})
