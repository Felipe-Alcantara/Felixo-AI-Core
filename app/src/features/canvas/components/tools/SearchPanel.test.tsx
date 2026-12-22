// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PanelOpenRequestContext } from '../../hooks/panel-open-request-context'
import { SearchPanel } from './SearchPanel'

const painel = (pedido: number) => (
  <PanelOpenRequestContext.Provider value={pedido}>
    <SearchPanel nodes={[]} onFocusNode={() => {}} onClose={() => {}} />
  </PanelOpenRequestContext.Provider>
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
})
