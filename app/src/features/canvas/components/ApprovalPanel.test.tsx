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

const abrir = async () => fireEvent.click(await screen.findByRole('button', { name: /aprovaç(ão|ões) pendentes?/ }))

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

  it('o pedido respondido leva o botão junto: o foco volta ao cabeçalho, não ao body', async () => {
    montar()
    await abrir()

    const rodar = screen.getByRole('button', { name: 'Rodar' })
    rodar.focus()
    await act(async () => void fireEvent.click(rodar))

    expect(document.activeElement).toBe(screen.getByRole('button', { name: /1 aprovação pendente/ }))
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

describe('ApprovalPanel: motivo da recusa', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { felixo?: unknown }).felixo
  })

  it('o que foi escrito no campo Motivo vai junto com a recusa', async () => {
    const request = {
      decisionId: 'd1',
      kind: 'permission',
      agentId: 'conversa',
      fromCliType: 'codex-app-server',
      toCliType: 'codex-app-server',
      rule: 'cli-permission',
      reason: 'Rodar comando',
      requestedAt: '2026-11-18T14:00:00.000Z',
      expiresAt: '2026-11-18T14:10:00.000Z',
    }
    const respondProviderSwitch = vi.fn(async () => ({ ok: true }))
    ;(window as unknown as { felixo: unknown }).felixo = {
      cli: { listProviderSwitches: async () => ({ ok: true, requests: [request] }), respondProviderSwitch },
    }
    render(
      <TerminalSessionContext.Provider
        value={{ subscribeAll: () => () => {}, getSnapshots: () => ({}) } as unknown as TerminalSessionStoreApi}
      >
        <ApprovalPanel />
      </TerminalSessionContext.Provider>,
    )
    await abrir()

    fireEvent.change(screen.getByRole('textbox', { name: /Motivo/ }), { target: { value: 'não mexa no build' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Negar' }))
    })

    expect(respondProviderSwitch).toHaveBeenCalledWith({ decisionId: 'd1', accept: false, reason: 'não mexa no build' })
  })
})
