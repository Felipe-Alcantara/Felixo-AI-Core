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

async function open(nodes: Node[], continueNow = false) {
  Object.assign(window, { felixo: { agentsAfterUpdate: { get: async () => ({ ok: true, enabled: true, continueNow }) } } })
  const nodesRef = { current: nodes }
  const updateNodeData = vi.fn()
  const onFocusNode = vi.fn()
  const onWakeAgents = vi.fn()
  render(
    <WorkflowRecoveryNotice
      ready
      holdable={new Set(nodes.map((node) => node.id))}
      nodesRef={nodesRef}
      edges={[]}
      updateNodeData={updateNodeData}
      onFocusNode={onFocusNode}
      onWakeAgents={onWakeAgents}
    />,
  )
  // A resposta do processo principal sobre a atualização chega depois da primeira renderização.
  await act(async () => {})
  const emit = () => act(() => sessions.listeners.forEach((listener) => listener()))
  return { nodesRef, updateNodeData, onFocusNode, onWakeAgents, emit }
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
  sessions.store.sendText.mockClear()
})

describe('WorkflowRecoveryNotice', () => {
  it('segue as ligações mesmo quando elas são a última coisa a carregar', async () => {
    const nodes = [agent('a', 'Ana', conversation), agent('b', 'Caio', conversation)]
    const props = { holdable: new Set(['a', 'b']), nodesRef: { current: nodes }, updateNodeData: vi.fn(), onFocusNode: vi.fn(), onWakeAgents: vi.fn() }
    const ligacoes: Edge[] = [{ id: 'e', source: 'b', target: 'a' }]
    const tela = render(<WorkflowRecoveryNotice {...props} ready={false} edges={[]} />)
    tela.rerender(<WorkflowRecoveryNotice {...props} ready edges={ligacoes} />)
    await act(async () => {})
    expect(screen.getByText(/quando o app fechou: Caio, Ana\./)).toBeTruthy()
  })

  it('lista à parte quem não tem conversa, leva até o bloco e não o envolve em Retomar', async () => {
    const view = await open([agent('a', 'Revisor', conversation), agent('b', 'Escritor')])
    expect(screen.getByText(/Sem conversa associada, fora da retomada/)).toBeTruthy()

    click('Ir até Escritor')
    expect(view.onFocusNode).toHaveBeenCalledWith('b')

    // O idle do respawn não apaga o ponto de quem ainda não foi decidido.
    view.emit()
    expect(view.updateNodeData).not.toHaveBeenCalled()

    await act(async () => click('Retomar workflow'))
    expect(sessions.store.sendText.mock.calls.map(([id]) => id)).toEqual(['a'])
  })

  it('só com agente sem conversa: avisa sem o botão de retomar e Dispensar apaga o ponto', async () => {
    const view = await open([agent('b', 'Escritor')])
    expect(screen.getByText(/sem conversa associada/)).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Retomar workflow' })).toBeNull()

    click('Dispensar')
    expect(view.updateNodeData).toHaveBeenCalledWith('b', { workMark: undefined })
    expect(screen.queryByText('Workflow interrompido')).toBeNull()
  })

  it('quando o bloco ganha uma conversa, o ponto volta ao rastreio e o aviso não o apaga de novo', async () => {
    const view = await open([agent('b', 'Escritor')])
    view.nodesRef.current = [agent('b', 'Escritor', conversation)]

    view.emit()
    expect(view.updateNodeData).toHaveBeenCalledWith('b', { workMark: undefined })

    view.updateNodeData.mockClear()
    click('Dispensar')
    expect(view.updateNodeData).not.toHaveBeenCalled()
  })

  it('depois de atualizar, quem trabalhava há pouco continua sem nenhum clique; o parado há dias espera a pessoa', async () => {
    const recente = (id: string, label: string): Node => {
      const node = agent(id, label, conversation)
      return { ...node, data: { ...node.data, workMark: { state: 'working', at: Date.now() - 60_000 } } }
    }
    await open([recente('a', 'Revisor'), agent('b', 'Antigo', conversation)], true)

    expect(sessions.store.sendText.mock.calls.map(([id]) => id)).toEqual(['a'])
    expect(sessions.store.sendText.mock.calls[0][1]).toMatch(/foi atualizado e reabriu[\s\S]*continue de onde parou[\s\S]*\r$/)
    expect(screen.getByText('App atualizado: continuando os agentes')).toBeTruthy()
    expect(screen.getByText(/1 de 1 agente já receberam o pedido para continuar \(Revisor\)/)).toBeTruthy()
  })

  it('fora de uma atualização, ou com a opção desligada, nada sai sem o clique', async () => {
    const node = agent('a', 'Revisor', conversation)
    await open([{ ...node, data: { ...node.data, workMark: { state: 'working', at: Date.now() } } }], false)
    expect(sessions.store.sendText).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Retomar workflow' })).toBeTruthy()
  })

  it('depois de atualizar, sobe os agentes fora da tela e só então dá a continuação por feita', async () => {
    vi.useFakeTimers()
    const done = vi.fn()
    const view = await open([agent('a', 'Revisor', conversation)], true)
    Object.assign(window.felixo!.agentsAfterUpdate!, { done })
    expect(view.onWakeAgents).toHaveBeenLastCalledWith(true)
    // Envia, vê trabalhar e terminar; depois passam as janelas de espera.
    for (let turno = 0; turno < 4; turno += 1) await act(async () => void (await vi.advanceTimersByTimeAsync(120_000)))
    expect(view.onWakeAgents).toHaveBeenLastCalledWith(false)
    expect(done).toHaveBeenCalled()
    vi.useRealTimers()
  })

  it('numa abertura comum, só sobe os agentes fora da tela quando a pessoa manda retomar', async () => {
    const view = await open([agent('a', 'Revisor', conversation)])
    expect(view.onWakeAgents).not.toHaveBeenCalled()
    click('Retomar workflow')
    expect(view.onWakeAgents).toHaveBeenLastCalledWith(true)
  })
})
