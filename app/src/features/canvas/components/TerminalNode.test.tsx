// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PerformanceModeProvider } from '../../shared/performance/PerformanceModeProvider'
import { MockTerminalSessionStore } from '../terminal/mock-terminal-session-store'
import { TerminalSessionContext } from '../terminal/terminal-session-context'
import { TerminalNode } from './TerminalNode'

const URL = 'https://claude.ai/code/session_012aaaBBBcccDDDeeeFFF000'

function montar(args: string[], remoteControlUrl?: string | null, extra: Record<string, unknown> = {}) {
  const store = new MockTerminalSessionStore()
  store.ensure('n1', { command: 'claude', args })
  // O fake não lê tela: o que o store real acharia nela entra direto no snapshot.
  store.getSnapshot('n1')!.remoteControlUrl = remoteControlUrl
  const props = { id: 'n1', data: { command: 'claude', args, label: 'Bloco', ...extra }, selected: false } as unknown as NodeProps
  return render(
    <PerformanceModeProvider>
      <ReactFlowProvider>
        <TerminalSessionContext.Provider value={store}>
          <TerminalNode {...props} />
        </TerminalSessionContext.Provider>
      </ReactFlowProvider>
    </PerformanceModeProvider>,
  )
}

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('TerminalNode: abrir ao lado', () => {
  it('o cartão tem o botão, sem precisar de Ctrl+clique', () => {
    const onExpand = vi.fn()
    montar([], undefined, { onExpand })
    fireEvent.click(screen.getByRole('button', { name: 'Abrir ao lado' }))
    expect(onExpand).toHaveBeenCalledWith('n1', { sideBySide: true })
  })
})

describe('TerminalNode: início da sessão', () => {
  it('grava a hora de início no bloco, e não regrava a que já está lá', () => {
    const onDataChange = vi.fn()
    montar([], undefined, { onDataChange })
    const inicio = onDataChange.mock.calls.find(([, patch]) => 'sessionStartedAt' in patch)
    expect(inicio).toEqual(['n1', { sessionStartedAt: expect.any(Number) }])
    cleanup()

    onDataChange.mockClear()
    vi.spyOn(Date, 'now').mockReturnValue(5_000)
    montar([], undefined, { onDataChange, sessionStartedAt: 5_000 })
    vi.restoreAllMocks()
    expect(onDataChange.mock.calls.filter(([, patch]) => 'sessionStartedAt' in patch)).toEqual([])
  })
})

describe('TerminalNode: Remote Control', () => {
  it('mostra o estado e só oferece abrir quando há link', () => {
    montar([])
    expect(screen.queryByText('Remote Control ligado')).toBeNull()
    cleanup()

    montar(['--remote-control', 'Bloco'])
    expect(screen.getByText('Remote Control ligado')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /Abrir no navegador/ })).toBeNull()
    cleanup()

    // A tela disse que caiu: nem a opção do bloco mantém a linha.
    montar(['--remote-control', 'Bloco'], null)
    expect(screen.queryByText('Remote Control ligado')).toBeNull()
  })

  it('abre o link pelo canal do Agente na nuvem e mostra a recusa', async () => {
    const open = vi.fn(async () => ({ ok: false, message: 'O endereço não é uma sessão do Claude.' }))
    ;(window as unknown as { felixo: unknown }).felixo = { cloudSession: { open } }
    // Sem --remote-control: a pessoa ligou por /remote-control dentro da CLI.
    montar([], URL)

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Abrir no navegador/ }))
    })

    expect(open).toHaveBeenCalledWith({ url: URL })
    expect(screen.getByRole('alert').textContent).toContain('não é uma sessão do Claude')
  })
})
