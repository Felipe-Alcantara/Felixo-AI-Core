// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Node } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { removeAgentSchedule, type AgentScheduleNotice as Notice } from '../services/agent-schedule'
import type { TerminalSessionStoreApi } from '../terminal/terminal-session-api'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import type { CanvasNodeData } from '../types'
import { AgentScheduleNotice } from './AgentScheduleNotice'

const AVISO: Notice = { id: 'a1:1', nodeId: 'a1', prompt: 'Resuma o dia', slotAt: 1, missed: true }
const AGENTE = { id: 'a1', type: 'terminal', position: { x: 0, y: 0 }, data: { label: 'Analytics', command: 'claude' } } as unknown as Node<CanvasNodeData>

function montar({ pendentes = [AVISO], activity = 'idle', delivered = true, nodes = [AGENTE] } = {}) {
  let due: (notice: Notice) => void = () => {}
  let fila = pendentes
  const agentSchedule = {
    pending: vi.fn(async () => ({ ok: true, notices: fila })),
    onDue: vi.fn((callback: (notice: Notice) => void) => {
      due = callback
      return () => {}
    }),
    // Confirmar e dispensar consomem o aviso no main: a releitura seguinte não o traz mais.
    confirm: vi.fn(async () => {
      fila = []
      return { ok: true, run: { nodeId: 'a1', prompt: 'Resuma o dia' } }
    }),
    dismiss: vi.fn(async () => {
      fila = []
      return { ok: true, dismissed: true }
    }),
    remove: vi.fn(async () => {
      fila = []
      return { ok: true, removed: true }
    }),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { agentSchedule }
  const estado = { activity, delivered }
  const sendText = vi.fn(async () => (estado.delivered ? { delivered: true } : { delivered: false, reason: 'error' }))
  const store = { getSnapshot: () => ({ activity: estado.activity, previewLines: [] }), sendText }
  const onOpenTerminal = vi.fn()
  render(
    <TerminalSessionContext.Provider value={store as unknown as TerminalSessionStoreApi}>
      <AgentScheduleNotice ready nodes={nodes} onOpenTerminal={onOpenTerminal} />
    </TerminalSessionContext.Provider>,
  )
  return { agentSchedule, sendText, onOpenTerminal, estado, avisar: (notice: Notice) => due(notice) }
}

const esperar = () => act(async () => {})
const clicar = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await esperar()
}

describe('AgentScheduleNotice', () => {
  afterEach(() => cleanup())

  it('mostra o horário perdido ao abrir e não envia nada sem clique', async () => {
    const { agentSchedule, sendText } = montar()
    await esperar()

    expect(screen.getByRole('status').textContent).toMatch(/passou com o app fechado.*Resuma o dia/)
    expect(agentSchedule.confirm).not.toHaveBeenCalled()
    expect(sendText).not.toHaveBeenCalled()
  })

  it('mostra o aviso que chega com o canvas aberto; Rodar abre o terminal e envia o pedido confirmado', async () => {
    const { sendText, onOpenTerminal, avisar } = montar({ pendentes: [] })
    await esperar()
    expect(screen.queryByRole('status')).toBeNull()

    act(() => avisar({ ...AVISO, missed: false }))
    await clicar('Rodar')

    expect(onOpenTerminal).toHaveBeenCalledWith('a1')
    expect(sendText).toHaveBeenCalledWith('a1', 'Resuma o dia\r', { kind: 'manual-prompt' })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it.each(['waiting_approval', 'starting', 'exited'])('não consome o aviso com o agente em %s', async (activity) => {
    const { agentSchedule, sendText } = montar({ activity })
    await esperar()
    await clicar('Rodar')

    expect(agentSchedule.confirm).not.toHaveBeenCalled()
    expect(sendText).not.toHaveBeenCalled()
    expect(screen.getByRole('status').textContent).toMatch(/Rodar de novo/)
  })

  it('se o terminal recusa, o pedido continua e o novo clique só reenvia', async () => {
    const { agentSchedule, sendText, estado } = montar({ delivered: false })
    await esperar()
    await clicar('Rodar')
    expect(screen.getByRole('status').textContent).toMatch(/não recebeu o pedido/)

    estado.delivered = true
    await clicar('Rodar')

    expect(agentSchedule.confirm).toHaveBeenCalledTimes(1)
    expect(sendText).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('Dispensar avisa o main e some', async () => {
    const { agentSchedule, sendText } = montar()
    await esperar()
    await clicar('Dispensar')

    expect(agentSchedule.dismiss).toHaveBeenCalledWith('a1:1')
    expect(sendText).not.toHaveBeenCalled()
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('bloco que sumiu do canvas só oferece remover o agendamento', async () => {
    const { agentSchedule } = montar({ nodes: [] })
    await esperar()
    expect(screen.queryByRole('button', { name: 'Rodar' })).toBeNull()

    await clicar('Remover agendamento')
    expect(agentSchedule.remove).toHaveBeenCalledWith('a1')
  })

  it('remover o agendamento em outro lugar tira o aviso da tela', async () => {
    montar()
    await esperar()
    await act(() => removeAgentSchedule('a1'))
    await esperar()

    expect(screen.queryByRole('status')).toBeNull()
  })
})
