// @vitest-environment jsdom
// A seleção e o menu do bloco são de cada janela: a principal e a tela extra, com o React Flow de verdade.
import { act, cleanup, render } from '@testing-library/react'
import { ReactFlow, useNodesState, type Node } from '@xyflow/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CanvasScreens } from './CanvasScreens'
import { NodeColorMenu } from './NodeColorMenu'
import { MAIN_VIEW_ID, screenSurfaceId } from '../services/canvas-screens'
import { registerContinuousWindow } from '../services/canvas-continuous'
import { auxIdDaSuperficie, destacarSuperficie, recarregarSuperficiesParaTeste } from '../../shared/janelas/superficies'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'

const BLOCOS: Node[] = ['a', 'b', 'c'].map((id, indice) => ({ id, position: { x: indice * 120, y: 0 }, width: 100, height: 50, data: { label: id } }))

function Canvas({ onMoveSelection, onNodeMenu }: { onMoveSelection: (from: string, ids: ReadonlySet<string>) => void; onNodeMenu: (nodeId: string, from: string) => void }) {
  const [nodes, , onNodesChange] = useNodesState(BLOCOS)
  const flowProps = { nodes, edges: [], onNodesChange }
  return (
    <>
      <div data-testid="principal">
        <ReactFlow {...flowProps} deleteKeyCode={['Delete', 'Backspace']} />
      </div>
      <CanvasScreens
        flowProps={flowProps}
        onMoveSelection={onMoveSelection}
        renderNodeMenu={(menu, from, close) => (
          <NodeColorMenu x={menu.x} y={menu.y} current={undefined} onSelect={() => onNodeMenu(menu.nodeId, from)} onClose={close} />
        )}
        performanceMode
        reduceMotion
      />
    </>
  )
}

const passar = () => act(async () => void (await vi.advanceTimersByTimeAsync(20)))

async function montar() {
  const documento = document.implementation.createHTMLDocument('tela')
  const janela = { document: documento, focus: vi.fn(), close: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() }
  vi.spyOn(window, 'open').mockReturnValue(janela as unknown as Window)
  localStorage.setItem('felixo.canvas.telas', JSON.stringify({ 2: { view: { x: 0, y: 0, zoom: 1 } } }))
  destacarSuperficie(screenSurfaceId(2))
  const onMoveSelection = vi.fn()
  const onNodeMenu = vi.fn()
  const tela = render(<Canvas onMoveSelection={onMoveSelection} onNodeMenu={onNodeMenu} />)
  await passar()

  const principal = tela.getByTestId('principal')
  const bloco = (raiz: ParentNode, id: string) => raiz.querySelector<HTMLElement>(`.react-flow__node[data-id="${id}"]`)
  const selecionados = (raiz: ParentNode) => [...raiz.querySelectorAll('.react-flow__node.selected')].map((no) => no.getAttribute('data-id'))
  const existentes = () => [...principal.querySelectorAll('.react-flow__node')].map((no) => no.getAttribute('data-id'))
  const clicar = async (raiz: ParentNode, id: string) => {
    act(() => void bloco(raiz, id)!.click())
    await passar()
  }
  // Em dois `act`: o React Flow da principal só vê a tecla se o estado "apertada" chegar a ser desenhado.
  const teclar = async (alvo: EventTarget, init: KeyboardEventInit) => {
    for (const tipo of ['keydown', 'keyup']) {
      act(() => void alvo.dispatchEvent(new KeyboardEvent(tipo, { bubbles: true, ...init })))
      await passar()
    }
  }
  return { documento, principal, onMoveSelection, onNodeMenu, bloco, selecionados, existentes, clicar, teclar }
}

beforeEach(() => {
  vi.useFakeTimers()
  instalarLocalStorageEmMemoria()
  recarregarSuperficiesParaTeste()
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

const APAGAR = { key: 'Delete', code: 'Delete' }

it('selecionar numa janela não destaca na outra, e Delete só apaga o que está selecionado nela', async () => {
  const { documento, principal, selecionados, existentes, clicar, teclar } = await montar()

  await clicar(principal, 'a')
  expect(selecionados(principal)).toEqual(['a'])
  expect(selecionados(documento)).toEqual([])

  await clicar(documento, 'b')
  expect(selecionados(documento)).toEqual(['b'])
  expect(selecionados(principal)).toEqual(['a'])

  await teclar(documento.body, APAGAR)
  expect(existentes()).toEqual(['a', 'c'])

  await clicar(documento, 'c')
  await teclar(document.body, APAGAR)
  expect(existentes()).toEqual(['c'])
})

it('o clique direito numa tela abre o menu do bloco nela, no ponto do clique, e fecha com um clique fora', async () => {
  const { documento, bloco, onNodeMenu } = await montar()
  const clicarCom = async (alvo: Element, tipo: string, init: MouseEventInit = {}) => {
    act(() => void alvo.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, ...init })))
    await passar()
  }
  const menu = () => documento.querySelector<HTMLElement>('[role="menu"]')

  await clicarCom(bloco(documento, 'b')!, 'contextmenu', { clientX: 40, clientY: 30 })
  expect(menu()?.style.left).toBe('40px')
  expect(menu()?.style.top).toBe('30px')
  expect(document.querySelector('[role="menu"]')).toBeNull()

  // A escolha sai com o bloco e a janela do clique, que é de onde ele muda de tela.
  await clicarCom(menu()!.querySelector('button')!, 'click')
  expect(onNodeMenu).toHaveBeenLastCalledWith('b', screenSurfaceId(2))

  await clicarCom(documento.body, 'pointerdown')
  expect(menu()).toBeNull()
})

it('o botão da tela entra e sai da tela cheia só daquela janela', async () => {
  let cheia = false
  const fullScreen = vi.fn(async (_id: string, valor?: boolean) => (cheia = valor ?? cheia))
  vi.stubGlobal('felixo', { platform: 'linux', auxWindows: { fullScreen, capabilities: async () => ({ onTop: true, motivo: '' }), setOnTop: async () => true } })
  const { documento } = await montar()
  const auxId = auxIdDaSuperficie(screenSurfaceId(2))
  const botao = (nome: string) => [...documento.querySelectorAll('button')].find((item) => item.textContent?.trim() === nome)

  await act(async () => void botao('Tela cheia')!.click())
  expect(fullScreen).toHaveBeenLastCalledWith(auxId, true)
  await act(async () => void botao('Sair da tela cheia')!.click())
  expect(fullScreen).toHaveBeenLastCalledWith(auxId, false)
  expect(botao('Tela cheia')).toBeDefined()
})

it('no modo contínuo a tela olha o pedaço do canvas ao lado do que a principal mostra', async () => {
  localStorage.setItem('felixo.canvas.telas.continuo', '1')
  const auxId = auxIdDaSuperficie(screenSurfaceId(2))
  const layout = { available: true, windows: { principal: { x: 0, y: 0, width: 1024, height: 768 }, [auxId]: { x: 1024, y: 0, width: 1024, height: 768 } }, monitors: [] }
  vi.stubGlobal('felixo', { auxWindows: { screenLayout: async () => layout, onScreenLayout: () => () => {}, capabilities: async () => ({ onTop: true, motivo: '' }), fullScreen: async () => false, setOnTop: async () => true } })
  const sair = registerContinuousWindow(MAIN_VIEW_ID, { layoutKey: 'principal', container: () => document.body, view: () => ({ x: 5, y: 7, zoom: 1 }), setView: vi.fn() })
  const { documento } = await montar()
  // O onInit do React Flow sai num timer marcado depois do primeiro quadro.
  await passar()

  expect(documento.querySelector<HTMLElement>('.react-flow__viewport')!.style.transform).toBe('translate(-1019px,7px) scale(1)')
  sair()
})

it('Delete numa tela sem nada selecionado, ou com o foco num campo, não apaga nada', async () => {
  const { documento, principal, existentes, clicar, teclar } = await montar()

  await clicar(principal, 'a')
  await teclar(documento.body, APAGAR)
  expect(existentes()).toEqual(['a', 'b', 'c'])

  await clicar(documento, 'b')
  const campo = documento.body.appendChild(documento.createElement('textarea'))
  await teclar(campo, APAGAR)
  await teclar(documento.body, { ...APAGAR, ctrlKey: true })
  expect(existentes()).toEqual(['a', 'b', 'c'])
})

it('"Mover seleção" e Ctrl+Alt+M numa tela levam a seleção dela, não a da principal', async () => {
  const { documento, principal, onMoveSelection, clicar, teclar } = await montar()

  await clicar(principal, 'a')
  await clicar(documento, 'b')
  await teclar(documento.body, { key: 'm', code: 'KeyM', ctrlKey: true, altKey: true })
  expect(onMoveSelection).toHaveBeenLastCalledWith(screenSurfaceId(2), new Set(['b']))

  act(() => void documento.querySelector<HTMLElement>('[title="Levar a seleção para a próxima tela (Ctrl+Alt+M)"]')!.click())
  expect(onMoveSelection).toHaveBeenCalledTimes(2)
  expect(onMoveSelection).toHaveBeenLastCalledWith(screenSurfaceId(2), new Set(['b']))
})
