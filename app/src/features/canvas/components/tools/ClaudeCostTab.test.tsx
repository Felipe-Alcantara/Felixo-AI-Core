// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ClaudeCostTab } from './ClaudeCostTab'

const row = { day: '2026-03-02', project: 'loja', messages: 1, input: 10, output: 5, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('ClaudeCostTab', () => {
  it('mostra Claude e Codex por projeto e por modelo, com a origem de cada linha', async () => {
    const rows = [
      { ...row, origin: 'claude', model: 'claude-x', costUsd: 2 },
      { ...row, origin: 'codex', model: 'gpt-x', costUsd: 1 },
    ]
    ;(window as unknown as { felixo: unknown }).felixo = {
      agentUsage: { claudeCostHistory: vi.fn(async () => ({ ok: true, rows, unpricedModels: [], pricing: null, filesRead: 2, truncated: false })) },
    }
    render(<ClaudeCostTab />)

    expect(await screen.findByRole('rowheader', { name: 'loja · Claude' })).toBeTruthy()
    expect(screen.getByRole('rowheader', { name: 'loja · Codex' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Por modelo' }))
    expect(screen.getByRole('rowheader', { name: 'gpt-x · Codex' })).toBeTruthy()
    expect(screen.getByRole('rowheader', { name: 'claude-x · Claude' })).toBeTruthy()
  })
})
