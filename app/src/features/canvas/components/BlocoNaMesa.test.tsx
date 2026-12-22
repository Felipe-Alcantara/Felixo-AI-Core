// @vitest-environment jsdom
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { ReactFlow, ReactFlowProvider, type Node, type NodeProps } from '@xyflow/react'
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
      {/* Como o seletor do Notion: trata o Esc e marca que tratou. */}
      <button type="button" onKeyDown={(event) => event.key === 'Escape' && event.preventDefault()}>Botão do bloco</button>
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
          telaCheia={false}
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

  it('o teclado do conteúdo na mesa não chega ao canvas: Delete não apaga o bloco e as setas não o movem', async () => {
    const onBeforeDelete = vi.fn(async () => true)
    const onNodesChange = vi.fn()
    const nodes: Node[] = [{ id: 'nota', type: 'note', position: { x: 0, y: 0 }, data: {}, selected: true }]
    const tipos = { note: Bloco }
    const tela = (painel: boolean) => (
      <div style={{ width: 800, height: 600 }}>
        <ReactFlow nodes={nodes} nodeTypes={tipos} onNodesChange={onNodesChange} onBeforeDelete={onBeforeDelete} deleteKeyCode={['Delete', 'Backspace']} />
        {painel && (
          <MesaPane id="nota" title="Nota" empty={false} telaCheia={false} solo={false} focused={false} collapsed={false} zoomed={false} dragging={false} full={false}
            soloHeading={{ id: 't', expand: null, size: null, windowItems: null, viewItems: null, close: null }} {...acoes()} />
        )}
      </div>
    )
    const { rerender } = render(tela(false))
    act(() => marcarNaMesa(['nota']))
    rerender(tela(true))
    const painel = document.querySelector<HTMLElement>('[data-felixo-mesa-pane="nota"]')!
    const botao = [...painel.querySelectorAll('button')].find((item) => item.textContent === 'Botão do bloco')!
    onNodesChange.mockClear()

    // O evento sobe na árvore do React até o nó, e o Delete é ouvido no documento.
    for (const key of ['ArrowRight', 'Delete', 'Backspace']) {
      await act(async () => {
        fireEvent.keyDown(botao, { key, code: key })
        fireEvent.keyUp(botao, { key, code: key })
      })
    }
    expect(onBeforeDelete).not.toHaveBeenCalled()
    expect(onNodesChange.mock.calls.flatMap(([mudancas]) => mudancas).filter((mudanca) => mudanca.type === 'position')).toEqual([])
  })

  it('na mesa leva o tipo e a cor da moldura, que o tema não acha mais pela classe do nó', () => {
    const data = { frameColor: 'sky' }
    const tela = (painel: boolean) => (
      <ReactFlowProvider>
        <Bloco {...({ id: 'nota', type: 'note', data } as unknown as NodeProps)} />
        {painel && (
          <MesaPane id="nota" title="Nota" empty={false} telaCheia={false} solo={false} focused={false} collapsed={false} zoomed={false} dragging={false} full={false}
            soloHeading={{ id: 't', expand: null, size: null, windowItems: null, viewItems: null, close: null }} {...acoes()} />
        )}
      </ReactFlowProvider>
    )
    const { rerender } = render(tela(false))
    const caixa = campo().parentElement!.parentElement!
    act(() => marcarNaMesa(['nota']))
    rerender(tela(true))
    expect([caixa.dataset.tipo, caixa.dataset.moldura]).toEqual(['note', 'sky'])
    rerender(tela(false))
    act(() => marcarNaMesa([]))
    expect([caixa.dataset.tipo, caixa.dataset.moldura]).toEqual([undefined, undefined])
  })

  it('o Esc que o bloco já tratou não chega à gaveta; o outro chega', () => {
    const props = acoes()
    const { rerender } = render(<Tela id="nota" type="note" painel={false} props={props} />)
    act(() => marcarNaMesa(['nota']))
    rerender(<Tela id="nota" type="note" painel props={props} />)
    const botao = [...document.querySelectorAll('button')].find((item) => item.textContent === 'Botão do bloco')!

    fireEvent.keyDown(botao, { key: 'Escape' })
    expect(props.onEscape).not.toHaveBeenCalled()
    fireEvent.keyDown(campo().parentElement!, { key: 'Escape' })
    expect(props.onEscape).toHaveBeenCalledTimes(1)
  })

  it('o embrulho não liga ouvintes por bloco (um portal ligava mais de cem em cada um)', () => {
    const { rerender } = render(<ReactFlowProvider><div /></ReactFlowProvider>)
    const ligar = vi.spyOn(HTMLDivElement.prototype, 'addEventListener')
    rerender(
      <ReactFlowProvider>
        <div>
          <Bloco {...({ id: 'nota', type: 'note', data: {} } as unknown as NodeProps)} />
        </div>
      </ReactFlowProvider>,
    )
    expect(campo()).toBeTruthy()
    expect(ligar.mock.calls.length).toBeLessThan(10)
    ligar.mockRestore()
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
