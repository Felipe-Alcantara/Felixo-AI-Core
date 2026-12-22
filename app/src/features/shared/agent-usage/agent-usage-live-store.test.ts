import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsageAccount, AgentUsageDashboard, AgentUsageProgress, AgentUsageSessionBatch, AgentUsageSessionReading } from './agent-usage'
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
    expect([...store.board().sessions.keys()]).toEqual(['canvas:a'])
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

describe('a store da tela de limites', () => {
  const conta = (id: string, used: number, logins = [id]) =>
    ({
      id,
      providerId: 'codex',
      label: id,
      logins: logins.map((login) => ({ id: login, ownLogin: true })),
      latestSample: {
        metrics: [{ key: 'p', label: 'Janela de 5 horas', used, limit: 100, remaining: 100 - used, unit: '%' }],
        collectedAt: new Date().toISOString(),
        metadata: {},
      },
    }) as unknown as AgentUsageAccount
  const painel = (extra: Partial<AgentUsageDashboard> = {}): AgentUsageDashboard => ({ ok: true, providers: [], accounts: [conta('a', 10)], ...extra })
  const uso = (store: ReturnType<typeof createAgentUsageLiveStore>) => store.board().dashboard.accounts?.map((item) => item.latestSample?.metrics[0].used)

  function criar(extra: Record<string, unknown> = {}) {
    let andamento: (progress: AgentUsageProgress) => void = () => {}
    const api = {
      ...ponte().api,
      list: vi.fn(async () => painel()),
      refresh: vi.fn(async () => painel({ accounts: [conta('a', 20)], refreshedAt: new Date().toISOString() })),
      onProgress: (callback: typeof andamento) => {
        andamento = callback
        return () => {}
      },
      ...extra,
    }
    const store = createAgentUsageLiveStore(() => api as never)
    store.subscribe(() => {})
    return { api, store, avisarAndamento: (progress: AgentUsageProgress) => andamento(progress) }
  }

  it('abre com o que já está salvo e só consulta se a última rodada completa ficou velha', async () => {
    let soltar: (dashboard: AgentUsageDashboard) => void = () => {}
    const refresh = vi.fn(
      () =>
        new Promise<AgentUsageDashboard>((resolve) => {
          soltar = resolve
        }),
    )
    const { api, store } = criar({ refresh })
    const abrindo = store.open()
    await vi.waitFor(() => expect(store.board().refreshing).toBe(true))
    expect(uso(store)).toEqual([10])
    expect(store.board().loaded).toBe(true)
    soltar(painel({ accounts: [conta('a', 20)], refreshedAt: new Date().toISOString() }))
    await abrindo
    expect(uso(store)).toEqual([20])
    expect(store.board().refreshing).toBe(false)

    api.list.mockResolvedValue(painel({ refreshedAt: new Date().toISOString() }))
    await store.open()
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  it('o andamento chega na hora, mesmo no Modo Performance', async () => {
    const { store, avisarAndamento } = criar()
    await store.open()
    store.setPerformanceMode(true)
    avisarAndamento({ done: 1, total: 3, pending: ['b', 'c'] })
    expect(store.board().progress).toEqual({ done: 1, total: 3, pending: ['b', 'c'] })
  })

  it('uma falha vira mensagem e não apaga o que já estava na tela', async () => {
    const { store } = criar({
      refresh: async () => ({ ok: false, message: 'sem rede' }),
      refreshAccount: async () => {
        throw new Error('ipc')
      },
    })
    await store.open()
    expect(uso(store)).toEqual([10])
    expect(store.board().message).toBe('sem rede')
    await store.refreshAccount('a')
    expect(uso(store)).toEqual([10])
    expect(store.board().message).toMatch(/processo principal/)
  })

  it('terminal em qualquer login da conta lê a janela da conta real', async () => {
    const { store } = criar({
      list: async () => painel({ accounts: [conta('a', 35, ['a', 'b'])], refreshedAt: new Date().toISOString() }),
      listSessions: async () => [],
    })
    await store.open()
    expect(store.accountWindow('codex', 'b')?.metrics[0].used).toBe(35)
    expect(store.accountWindow('codex', 'outra')).toBeNull()
  })

  it('sem a ponte do app, diz que só funciona no app instalado', async () => {
    const store = createAgentUsageLiveStore(() => undefined)
    await store.open()
    expect(store.board()).toMatchObject({ loaded: true, message: 'Esta tela só funciona no app instalado.' })
  })
})
