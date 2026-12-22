// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PanelOpenRequestContext } from '../../hooks/panel-open-request-context'
import { subscribeTerminalSearchRequest } from '../../terminal/terminal-search'
import { TerminalSessionContext } from '../../terminal/terminal-session-context'
import type { TerminalSessionStoreApi } from '../../terminal/terminal-session-api'
import type { CanvasNodeData } from '../../types'
import { SearchPanel } from './SearchPanel'

const painel = (pedido: number) => (
  <TerminalSessionContext.Provider value={{} as TerminalSessionStoreApi}>
    <PanelOpenRequestContext.Provider value={pedido}>
      <SearchPanel nodes={[]} onFocusNode={() => {}} onOpenTerminal={() => {}} onClose={() => {}} />
    </PanelOpenRequestContext.Provider>
  </TerminalSessionContext.Provider>
)

describe('painel de busca', () => {
  afterEach(cleanup)

  it('pedir a busca de novo (Ctrl+K) expande o painel recolhido e volta ao campo', () => {
    const { rerender } = render(painel(1))
    const campo = screen.getByRole<HTMLInputElement>('textbox')
    expect(document.activeElement).toBe(campo)

    fireEvent.change(campo, { target: { value: 'nota' } })
    fireEvent.click(screen.getByRole('button', { name: 'Recolher painel Pesquisar' }))
    campo.blur()

    // O jsdom foca até o que está escondido: confere que já estava visível na hora.
    let escondidoAoFocar: boolean | null = null
    const focar = campo.focus.bind(campo)
    vi.spyOn(campo, 'focus').mockImplementation(() => {
      escondidoAoFocar = campo.closest('[hidden]') !== null
      focar()
    })
    rerender(painel(2))

    expect(escondidoAoFocar).toBe(false)
    expect(document.activeElement).toBe(campo)
    expect([campo.selectionStart, campo.selectionEnd]).toEqual([0, 4])
  })

  it('lista o que cada agente escreveu, com #N, e o clique abre o agente na ocorrência', async () => {
    const terminal = (id: string, label: string) =>
      ({ id, type: 'terminal', position: { x: 0, y: 0 }, data: { label, cwd: '/projetos/loja' } }) as unknown as Node<CanvasNodeData>
    const linhas = Array.from({ length: 5 }, (_, row) => ({ row, col: 0, length: 4, line: `falha no passo ${row}`, index: 0 }))
    const find = vi.fn(() => ({ matches: linhas, capped: false }))
    const getSearch = vi.fn((id: string) => (id === 'b' ? { find } : { find: () => ({ matches: [], capped: false }) }))
    const onOpenTerminal = vi.fn()
    render(
      <TerminalSessionContext.Provider value={{ getSearch } as unknown as TerminalSessionStoreApi}>
        <SearchPanel nodes={[terminal('a', 'Primeiro'), terminal('b', 'Segundo')]} onFocusNode={() => {}} onOpenTerminal={onOpenTerminal} onClose={() => {}} />
      </TerminalSessionContext.Provider>,
    )

    // Menos de 3 letras não varre os terminais.
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'fa' } })
    expect(screen.queryByRole('region', { name: 'Na saída dos terminais' })).toBeNull()

    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'falha' } })
    expect((await screen.findByText('#2 · Segundo · loja')).parentElement?.textContent).toContain('5 ocorrências')
    expect(screen.queryByText('#1 · Primeiro · loja')).toBeNull()
    // Os três trechos mais recentes, o último primeiro.
    const trechos = screen.getAllByRole('button', { name: /^Abrir #2/ })
    expect(trechos.map((trecho) => trecho.textContent)).toEqual(['falha no passo 4', 'falha no passo 3', 'falha no passo 2'])

    fireEvent.click(trechos[1])
    expect(onOpenTerminal).toHaveBeenCalledWith('b')
    const aberto = vi.fn()
    subscribeTerminalSearchRequest('b', aberto)()
    expect(aberto).toHaveBeenCalledWith({ query: 'falha', near: { row: 3, col: 0 } })
  })
})
