// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { comMesa } from './BlocoNaMesa'
import { marcarNaMesa } from './bloco-na-mesa'
import { MesaPane } from './MesaPane'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'

instalarShimsDeLayout()

function Rascunho({ id }: NodeProps) {
  const [texto, setTexto] = useState('')
  return (
    <div>
      {id === 'pagina' && <span data-pagina />}
      <textarea aria-label={id} value={texto} onChange={(event) => setTexto(event.target.value)} />
    </div>
  )
}
const Bloco = comMesa(Rascunho)

const acoes = () => ({ onFocus: vi.fn(), onShortcut: vi.fn(), onEscape: vi.fn(), onClosePane: vi.fn(), onToggleZoom: vi.fn(), onDragPane: vi.fn() })

function Tela({ id, type, painel, props }: { id: string; type: string; painel: boolean; props: ReturnType<typeof acoes> }) {
  return (
    <ReactFlowProvider>
      <div data-cartao>
        <Bloco {...({ id, type, data: {} } as unknown as NodeProps)} />
      </div>
      {painel && (
        <MesaPane
          id={id}
          title="Bloco"
          empty={false}
          solo={false}
          focused={false}
          collapsed={false}
          zoomed={false}
          dragging={false}
          full={false}
          soloHeading={{ id: 't', expand: null, size: null, windowItems: null, viewItems: null, close: null }}
          {...props}
        />
      )}
    </ReactFlowProvider>
  )
}

const campo = () => document.querySelector('textarea')!
const noPainel = () => Boolean(campo().closest('[data-felixo-mesa-slot]'))
const noCartao = () => Boolean(campo().closest('[data-cartao]'))

afterEach(() => {
  cleanup()
  act(() => marcarNaMesa([]))
})

describe('bloco na mesa', () => {
  it('vai para o painel e volta sem remontar; o cartão diz "Na mesa"', () => {
    const props = acoes()
    const { rerender, container } = render(<Tela id="nota" type="note" painel={false} props={props} />)
    const original = campo()
    fireEvent.change(original, { target: { value: 'rascunho' } })

    act(() => marcarNaMesa(['nota']))
    rerender(<Tela id="nota" type="note" painel props={props} />)
    expect(noPainel()).toBe(true)
    expect(campo()).toBe(original)
    expect(campo().value).toBe('rascunho')
    expect(container.querySelector('[data-cartao] [data-felixo-na-mesa]')?.textContent).toBe('Na mesa')

    // Atalhos e foco saem de dentro do conteúdo; o Esc num campo fica no campo.
    fireEvent.focusIn(original)
    expect(props.onFocus).toHaveBeenCalled()
    fireEvent.keyDown(original, { key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true })
    expect(props.onShortcut).toHaveBeenCalled()
    fireEvent.keyDown(original, { key: 'Escape' })
    expect(props.onEscape).not.toHaveBeenCalled()

    rerender(<Tela id="nota" type="note" painel={false} props={props} />)
    act(() => marcarNaMesa([]))
    expect(noCartao()).toBe(true)
    expect(campo()).toBe(original)
    expect(campo().value).toBe('rascunho')
    expect(container.querySelector('[data-felixo-na-mesa]')).toBeNull()
  })

  it('a Página Web não muda de lugar no DOM: sobe para a camada do topo, ancorada no painel', () => {
    const props = acoes()
    const { rerender } = render(<Tela id="pagina" type="webpage" painel={false} props={props} />)
    const caixa = campo().closest('[data-cartao] > div > div') as HTMLElement

    act(() => marcarNaMesa(['pagina']))
    rerender(<Tela id="pagina" type="webpage" painel props={props} />)
    expect(noCartao()).toBe(true)
    expect(caixa.getAttribute('popover')).toBe('manual')
    expect(document.querySelector('[data-felixo-mesa-slot="pagina"]')?.getAttribute('aria-owns')).toBe(caixa.id)

    rerender(<Tela id="pagina" type="webpage" painel={false} props={props} />)
    // Na mesa e sem painel à vista (zoom em outro): espera escondida.
    expect(caixa.hasAttribute('popover')).toBe(false)
    expect(caixa.style.display).toBe('none')
    act(() => marcarNaMesa([]))
    expect(caixa.style.display).toBe('contents')
  })
})
