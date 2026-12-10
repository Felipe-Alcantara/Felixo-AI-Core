// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeUsageCollectionSection } from './ClaudeUsageCollectionSection'

const livre = { installed: false, settingsReadable: true, conflictingStatusLine: false }

function stubBridge(estado: Record<string, unknown> = livre) {
  const agentUsage = {
    claudeStatuslineStatus: vi.fn(async () => estado),
    enableClaudeStatusline: vi.fn(async () => ({ ...livre, installed: true })),
    disableClaudeStatusline: vi.fn(async () => livre),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { agentUsage }
  return agentUsage
}

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('Coletar também de terminais fora do app', () => {
  it('liga e desliga a coleta', async () => {
    const bridge = stubBridge()
    render(<ClaudeUsageCollectionSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ligar coleta' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Desligar coleta' }))
    expect(await screen.findByRole('button', { name: 'Ligar coleta' })).toBeTruthy()
    expect(bridge.enableClaudeStatusline).toHaveBeenCalledOnce()
    expect(bridge.disableClaudeStatusline).toHaveBeenCalledOnce()
  })

  it('falha ao ligar mostra o motivo e mantém o botão', async () => {
    const bridge = stubBridge()
    bridge.enableClaudeStatusline.mockResolvedValueOnce({ ok: false, message: 'Arquivo em uso.' } as never)
    render(<ClaudeUsageCollectionSection />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ligar coleta' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Arquivo em uso.')
    expect(screen.getByRole('button', { name: 'Ligar coleta' })).toBeTruthy()
  })

  it('não sobrescreve a status line que a pessoa já tem', async () => {
    stubBridge({ ...livre, conflictingStatusLine: true })
    render(<ClaudeUsageCollectionSection />)
    expect(await screen.findByText(/já tem uma status line/)).toBeTruthy()
    expect(screen.queryByRole('button')).toBeNull()
  })
})
