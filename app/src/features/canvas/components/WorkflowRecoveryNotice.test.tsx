// @vitest-environment jsdom
import type { Edge, Node } from '@xyflow/react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WorkflowRecoveryNotice } from './WorkflowRecoveryNotice'

const sessions = vi.hoisted(() => {
  const listeners = new Set<() => void>()
  return {
    listeners,
    store: {
      getSnapshots: () => ({ a: { activity: 'idle' }, b: { activity: 'idle' } }),
      subscribeAll: (listener: () => void) => {
        listeners.add(listener)
        return () => listeners.delete(listener)
      },
      sendText: vi.fn<(id: string, text: string) => Promise<{ delivered: boolean }>>(async () => ({ delivered: true })),
    },
  }
})

vi.mock('../terminal/terminal-session-context', () => ({ useTerminalSessions: () => sessions.store }))

const mark = { state: 'working', at: 1 }
const conversation = { version: 1, provider: 'claude', sessionId: 'session-12345', cwd: '/repo', capturedAt: 1 }
const agent = (id: string, label: string, agentSession?: unknown): Node => ({
  id,
  type: 'terminal',
  position: { x: 0, y: 0 },
  data: { label, command: 'claude', workMark: mark, agentSession },
})

function open(nodes: Node[]) {
  const nodesRef = { current: nodes }
  const updateNodeData = vi.fn()
  const onFocusNode = vi.fn()
  render(
    <WorkflowRecoveryNotice
      ready
      holdable={new Set(nodes.map((node) => node.id))}
      nodesRef={nodesRef}
      edges={[]}
      updateNodeData={updateNodeData}
      onFocusNode={onFocusNode}
    />,
  )
  const emit = () => act(() => sessions.listeners.forEach((listener) => listener()))
  return { nodesRef, updateNodeData, onFocusNode, emit }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  sessions.store.sendText.mockClear()
})

describe('WorkflowRecoveryNotice', () => {
  it('segue as ligações mesmo quando elas são a última coisa a carregar', () => {
    const nodes = [agent('a', 'Ana', conversation), agent('b', 'Caio', conversation)]
    const props = { holdable: new Set(['a', 'b']), nodesRef: { current: nodes }, updateNodeData: vi.fn(), onFocusNode: vi.fn() }
    const ligacoes: Edge[] = [{ id: 'e', source: 'b', target: 'a' }]
    const tela = render(<WorkflowRecoveryNotice {...props} ready={false} edges={[]} />)
    tela.rerender(<WorkflowRecoveryNotice {...props} ready edges={ligacoes} />)
    expect(screen.getByText(/quando o app fechou: Caio, Ana\./)).toBeTruthy()
  })

  it('lista à parte quem não tem conversa, leva até o bloco e não o envolve em Retomar', async () => {
    const view = open([agent('a', 'Revisor', conversation), agent('b', 'Escritor')])
    expect(screen.getByText(/Sem conversa associada, fora da retomada/)).toBeTruthy()

    click('Ir até Escritor')
    expect(view.onFocusNode).toHaveBeenCalledWith('b')

    // O idle do respawn não apaga o ponto de quem ainda não foi decidido.
    view.emit()
    expect(view.updateNodeData).not.toHaveBeenCalled()

    await act(async () => click('Retomar workflow'))
    expect(sessions.store.sendText.mock.calls.map(([id]) => id)).toEqual(['a'])
  })

  it('só com agente sem conversa: avisa sem o botão de retomar e Dispensar apaga o ponto', () => {
    const view = open([agent('b', 'Escritor')])
    expect(screen.getByText(/sem conversa associada/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retomar workflow' })).toBeNull()

    click('Dispensar')
    expect(view.updateNodeData).toHaveBeenCalledWith('b', { workMark: undefined })
    expect(screen.queryByText('Workflow interrompido')).toBeNull()
  })

  it('quando o bloco ganha uma conversa, o ponto volta ao rastreio e o aviso não o apaga de novo', () => {
    const view = open([agent('b', 'Escritor')])
    view.nodesRef.current = [agent('b', 'Escritor', conversation)]

    view.emit()
    expect(view.updateNodeData).toHaveBeenCalledWith('b', { workMark: undefined })

    view.updateNodeData.mockClear()
    click('Dispensar')
    expect(view.updateNodeData).not.toHaveBeenCalled()
  })
})
