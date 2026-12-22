// @vitest-environment jsdom
// A seleção é de cada janela: a principal e a tela extra, com o React Flow de verdade.
import { act, cleanup, render } from '@testing-library/react'
import { ReactFlow, useNodesState, type Node } from '@xyflow/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { CanvasScreens } from './CanvasScreens'
import { screenSurfaceId } from '../services/canvas-screens'
import { destacarSuperficie, recarregarSuperficiesParaTeste } from '../../shared/janelas/superficies'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'

const BLOCOS: Node[] = ['a', 'b', 'c'].map((id, indice) => ({ id, position: { x: indice * 120, y: 0 }, width: 100, height: 50, data: { label: id } }))

function Canvas({ onMoveSelection }: { onMoveSelection: (from: string, ids: ReadonlySet<string>) => void }) {
  const [nodes, , onNodesChange] = useNodesState(BLOCOS)
  const flowProps = { nodes, edges: [], onNodesChange }
  return (
    <>
      <div data-testid="principal">
        <ReactFlow {...flowProps} deleteKeyCode={['Delete', 'Backspace']} />
      </div>
      <CanvasScreens flowProps={flowProps} onMoveSelection={onMoveSelection} performanceMode reduceMotion />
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
  const tela = render(<Canvas onMoveSelection={onMoveSelection} />)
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
  return { documento, principal, onMoveSelection, selecionados, existentes, clicar, teclar }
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
