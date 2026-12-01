import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsageSessionBatch, AgentUsageSessionReading } from './agent-usage'
import { createAgentUsageLiveStore } from './agent-usage-live-store'

const leitura = (id: string, used: number, tokens: number): AgentUsageSessionReading => ({
  ptySessionId: id,
  providerId: 'codex',
  accountId: 'c1',
  agentSessionId: 'x',
  source: 'codex-rollout',
  measuredAt: new Date().toISOString(),
  session: { tokens: { input: tokens, output: 0, cacheRead: 0, cacheWrite: null, reasoning: null, total: tokens }, contextUsedPercent: null, contextWindowTokens: null, costUsdEquivalent: null, model: null, effort: null, fastMode: false },
  accountWindows: [{ key: 'primary', label: 'Últimas 5 h', used, limit: 100, remaining: 100 - used, unit: '%', precision: 'percentage', resetAt: null }],
})

function ponte() {
  let avisar: (batch: AgentUsageSessionBatch) => void = () => {}
  const api = {
    list: vi.fn(async () => ({ ok: true, accounts: [] })),
    listSessions: vi.fn(async () => [leitura('canvas:a', 10, 100)]),
    onSessionsChanged: vi.fn((callback: typeof avisar) => {
      avisar = callback
      return () => {}
    }),
    onAccountChanged: vi.fn(() => () => {}),
    onChanged: vi.fn(() => () => {}),
  }
  return { api, mudar: (batch: AgentUsageSessionBatch) => avisar(batch) }
}

describe('consumo ao vivo no renderer', () => {
  afterEach(() => vi.useRealTimers())

  it('assina uma vez, entrega por terminal e conta, estima a fatia e esquece o terminal fechado', async () => {
    const { api, mudar } = ponte()
    const store = createAgentUsageLiveStore(() => api)
    const avisos = vi.fn()
    store.subscribe(avisos)
    store.subscribe(() => {})
    await new Promise((ok) => setTimeout(ok, 0))
    expect(api.onSessionsChanged).toHaveBeenCalledTimes(1)
    expect(store.session('canvas:a')?.session.tokens?.total).toBe(100)
    const janela = store.accountWindow('codex', 'c1')
    expect(janela?.metrics[0].used).toBe(10)
    expect(store.accountWindow('codex', 'c1')).toBe(janela)

    mudar({ changed: [leitura('canvas:a', 13, 400)], removed: [] })
    expect(store.share('canvas:a')).toBe(3)
    expect(store.accountSessions('codex', 'c1').map((r) => r.ptySessionId)).toEqual(['canvas:a'])
    mudar({ changed: [], removed: ['canvas:a'] })
    expect([store.session('canvas:a'), store.share('canvas:a')]).toEqual([null, null])
  })

  it('no Modo Performance publica no máximo a cada 10 s, sem perder o último valor', async () => {
    const { api, mudar } = ponte()
    const store = createAgentUsageLiveStore(() => api)
    const avisos = vi.fn()
    store.subscribe(avisos)
    await new Promise((ok) => setTimeout(ok, 0))
    vi.useFakeTimers()
    store.setPerformanceMode(true)
    mudar({ changed: [leitura('canvas:a', 11, 200)], removed: [] })
    avisos.mockClear()
    mudar({ changed: [leitura('canvas:a', 12, 300)], removed: [] })
    mudar({ changed: [leitura('canvas:a', 13, 400)], removed: [] })
    expect(avisos).not.toHaveBeenCalled()
    vi.advanceTimersByTime(10_000)
    expect(avisos).toHaveBeenCalledTimes(1)
    expect(store.session('canvas:a')?.session.tokens?.total).toBe(400)
  })

  it('sem a ponte do app não quebra', () => {
    const store = createAgentUsageLiveStore(() => undefined)
    store.subscribe(() => {})
    expect(store.session('canvas:a')).toBeNull()
    expect(store.accountWindow('codex', null)).toBeNull()
  })
})
