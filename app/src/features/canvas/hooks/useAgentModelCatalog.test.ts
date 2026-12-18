// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAgentModelCatalog } from './useAgentModelCatalog'

type Ponte = NonNullable<NonNullable<Window['felixo']>['agentModels']>

function instalarPonte() {
  let avisar: ((status: { updates?: Array<{ id: string; to: string }> }) => void) | null = null
  const ponte = {
    get: vi.fn().mockResolvedValue({ ok: true, catalog: { claude: { models: ['opus'], labels: { opus: 'Opus 5.5' } } } }),
    refresh: vi.fn().mockResolvedValue({ ok: true, catalog: { claude: { models: ['opus'], labels: { opus: 'Opus 5.5' } } }, agents: {} }),
    getAccount: vi.fn().mockResolvedValue({ ok: true, entry: null }),
    refreshAccount: vi.fn().mockResolvedValue({ ok: true, entry: { models: ['gpt-6-luna'], discoveredAt: '2026-12-18T05:00:00.000Z' } }),
  }
  ;(window as unknown as { felixo: unknown }).felixo = {
    agentModels: ponte as unknown as Ponte,
    cliSetup: {
      onStatus: (callback: typeof avisar) => {
        avisar = callback
        return () => {}
      },
    },
  }
  return { ponte, avisarAtualizacao: (updates: Array<{ id: string; to: string }>) => avisar?.({ updates }) }
}

describe('useAgentModelCatalog', () => {
  afterEach(() => {
    cleanup()
    delete (window as unknown as { felixo?: unknown }).felixo
  })

  it('a consulta às CLIs roda uma vez para todos os menus; a lista da conta vence a global', async () => {
    const { ponte, avisarAtualizacao } = instalarPonte()
    const menu = renderHook(() => useAgentModelCatalog({ providerId: 'codex', accountId: 'restrita' }))
    renderHook(() => useAgentModelCatalog(null))

    await waitFor(() => expect(menu.result.current.agents.find((a) => a.id === 'codex')?.models).toEqual(['gpt-6-luna']))
    expect(menu.result.current.agents.find((a) => a.id === 'claude')?.modelLabels).toEqual({ opus: 'Opus 5.5' })
    expect(menu.result.current.accountListAt).toBe('2026-12-18T05:00:00.000Z')
    expect(ponte.refresh).toHaveBeenCalledTimes(1)

    // O app atualizou uma CLI: uma rodada nova, compartilhada; o mesmo aviso repetido não roda outra.
    await act(async () => avisarAtualizacao([{ id: 'codex', to: '0.180.0' }]))
    await act(async () => avisarAtualizacao([{ id: 'codex', to: '0.180.0' }]))
    await waitFor(() => expect(ponte.refresh).toHaveBeenCalledTimes(2))
  })
})
