// @vitest-environment jsdom
// Sair do canvas logo depois de desenhar: a cena ainda no debounce tem de chegar ao disco.
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { useCallback, useEffect, type ComponentType } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useCanvasPersistence } from '../hooks/useCanvasPersistence'
import { ExcalidrawDrawingNode } from './ExcalidrawDrawingNode'

/** O `onSceneChange` que o bloco entregou ao editor; o editor real não monta aqui. */
const editor: Array<(scene: unknown) => void> = []

vi.mock('./ExcalidrawCanvas', () => ({
  default: function EditorFalso({ onSceneChange }: { onSceneChange: (scene: unknown) => void }) {
    // Só depois de montar: avisando no render, o teste podia fechar o app antes de o bloco ligar o ouvinte do `pagehide`.
    useEffect(() => void editor.push(onSceneChange), [onSceneChange])
    return null
  },
}))
vi.mock('./NodeHeader', () => ({ NodeHeader: () => null }))
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  NodeResizer: () => null,
  Position: { Left: 'left', Right: 'right' },
  useReactFlow: () => ({ deleteElements: vi.fn() }),
}))

const cena = { elements: [{ id: 'traco' }], appState: { viewBackgroundColor: '#ffffff' } }
const save = vi.fn().mockResolvedValue({ ok: true })
const Bloco = ExcalidrawDrawingNode as unknown as ComponentType<{ id: string; data: Record<string, unknown> }>

/** O que o CanvasView faz com o bloco: o estado dos nós e os dois caminhos de gravação. */
function Canvas() {
  const { nodes, setNodes, persistNode, removeNode, persistNodeDataOnLeave } = useCanvasPersistence()
  const updateNodeData = useCallback(
    (nodeId: string, patch: Record<string, unknown>) =>
      setNodes((current) =>
        current.map((node) => {
          if (node.id !== nodeId) return node
          const changed = { ...node, data: { ...node.data, ...patch } }
          persistNode(changed)
          return changed
        }),
      ),
    [setNodes, persistNode],
  )
  const fecharBloco = () => {
    removeNode('desenho')
    setNodes([])
  }
  return (
    <>
      <button type="button" onClick={fecharBloco}>Fechar bloco</button>
      {nodes.map((node) => (
        <Bloco
          key={node.id}
          id={node.id}
          data={{ ...node.data, onDataChange: updateNodeData, onLeaveDataChange: persistNodeDataOnLeave }}
        />
      ))}
    </>
  )
}

async function desenharSemEsperar() {
  const tela = render(<Canvas />)
  await waitFor(() => expect(editor.length).toBeGreaterThan(0))
  act(() => editor.at(-1)?.(cena))
  expect(save).not.toHaveBeenCalled()
  return tela
}

describe('cena do Excalidraw na saída do canvas', () => {
  beforeEach(() => {
    const node = { id: 'desenho', type: 'excalidrawDrawing', position: { x: 0, y: 0 }, data: { orderIndex: 0 } }
    Object.assign(window, {
      felixo: {
        canvas: {
          list: async () => ({ ok: true, nodes: [node] }),
          save,
          delete: async () => ({ ok: true }),
          onNodeUpdated: () => () => {},
        },
      },
    })
  })

  afterEach(() => {
    cleanup()
    editor.length = 0
    save.mockClear()
  })

  const cenaGravada = () => JSON.parse(save.mock.lastCall?.[0].data.scene ?? '{}')

  it('ir para o Chat (o canvas desmonta) grava na hora', async () => {
    const tela = await desenharSemEsperar()
    tela.unmount()
    expect(cenaGravada().elements).toEqual(cena.elements)
  })

  it('fechar o app (pagehide, nada desmonta) grava na hora', async () => {
    await desenharSemEsperar()
    act(() => void window.dispatchEvent(new Event('pagehide')))
    expect(cenaGravada().elements).toEqual(cena.elements)
  })

  it('fechar só o bloco não o grava de novo depois de excluído', async () => {
    const tela = await desenharSemEsperar()
    fireEvent.click(tela.getByText('Fechar bloco'))
    expect(save).not.toHaveBeenCalled()
  })
})
