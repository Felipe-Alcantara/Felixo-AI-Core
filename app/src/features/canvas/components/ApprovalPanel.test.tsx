// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ApprovalPanel } from './ApprovalPanel'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import type { SessionSnapshot, TerminalSessionStoreApi } from '../terminal/terminal-session-api'

const nodes = [
  { id: 'n1', type: 'terminal', position: { x: 0, y: 0 }, data: { label: 'Revisor' } },
  { id: 'n2', type: 'terminal', position: { x: 0, y: 0 }, data: { label: 'Diário' } },
]

function montar() {
  const snapshots: Record<string, SessionSnapshot> = {
    n1: { activity: 'waiting_approval', blockKind: 'permission', blockedAt: 1, previewLines: [] },
    n2: { activity: 'idle', previewLines: [] },
  }
  const sendText = vi.fn(async () => ({ delivered: true }))
  const store = {
    subscribeAll: () => () => {},
    getSnapshots: () => snapshots,
    getSnapshot: (id: string) => snapshots[id],
    sendText,
  } as unknown as TerminalSessionStoreApi
  let avisos = [{ id: 'n2:1', nodeId: 'n2', prompt: 'Resuma o dia', slotAt: 2, missed: false }]
  const agentSchedule = {
    pending: vi.fn(async () => ({ ok: true, notices: avisos })),
    confirm: vi.fn(async () => {
      avisos = []
      return { ok: true, run: { nodeId: 'n2', prompt: 'Resuma o dia' } }
    }),
    dismiss: vi.fn(async () => ({ ok: true, dismissed: true })),
    onDue: vi.fn(() => () => {}),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { agentSchedule }
  const onOpenTerminal = vi.fn()
  render(
    <TerminalSessionContext.Provider value={store}>
      <ApprovalPanel nodes={nodes} onOpenTerminal={onOpenTerminal} />
    </TerminalSessionContext.Provider>,
  )
  return { agentSchedule, sendText, onOpenTerminal }
}

const abrir = async () => fireEvent.click(await screen.findByRole('button', { name: /aprovações pendentes/ }))

describe('ApprovalPanel: terminal parado em permissão e aviso do agendador', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { felixo?: unknown }).felixo
  })

  it('mostra os dois; "Ir ao terminal" leva ao bloco certo e recolhe a lista', async () => {
    const { onOpenTerminal } = montar()
    await abrir()

    expect(screen.getByText('Agente Revisor')).toBeTruthy()
    expect(screen.getByText('Agendamento do agente Diário')).toBeTruthy()

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Ir ao terminal' })))

    expect(onOpenTerminal).toHaveBeenCalledWith('n1')
    expect(screen.queryByRole('button', { name: 'Ir ao terminal' })).toBeNull()
  })

  it('Rodar confirma o aviso, envia o texto com Enter e tira o item da fila', async () => {
    const { agentSchedule, sendText } = montar()
    await abrir()

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Rodar' })))

    expect(agentSchedule.confirm).toHaveBeenCalledWith('n2:1')
    expect(sendText).toHaveBeenCalledWith('n2', 'Resuma o dia\r', { kind: 'manual-prompt' })
    expect(screen.queryByText('Agendamento do agente Diário')).toBeNull()
    expect(screen.getByRole('button', { name: /1 aprovação pendente/ })).toBeTruthy()
  })
})
