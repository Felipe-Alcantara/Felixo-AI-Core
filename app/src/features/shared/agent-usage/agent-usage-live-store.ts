/**
 * Consumo ao vivo no renderer, assinado uma vez para o canvas inteiro: cada
 * cabeçalho lê só a parte do próprio terminal e da própria conta, sem o painel
 * aberto e sem o painel inteiro trafegar por IPC.
 */
import { agentUsagePercent, type AgentUsageAccount, type AgentUsageDashboard, type AgentUsageSessionBatch, type AgentUsageSessionReading } from './agent-usage'
import { accountKey, createWindowEstimator, pickAccountWindow, type AccountWindow } from './session-usage'

/** No Modo Performance o selo continua na tela, mas muda no máximo neste intervalo. */
export const PERFORMANCE_INTERVAL_MS = 10_000
/** Passo do relógio das idades ("há 12 min"). */
const CLOCK_MS = 30_000

type Api = {
  list: () => Promise<AgentUsageDashboard>
  listSessions: () => Promise<AgentUsageSessionReading[]>
  onSessionsChanged: (callback: (batch: AgentUsageSessionBatch) => void) => () => void
  onAccountChanged?: (callback: (account: AgentUsageAccount) => void) => () => void
  onChanged: (callback: (dashboard: AgentUsageDashboard) => void) => () => void
}

type Snapshot = {
  sessions: ReadonlyMap<string, AgentUsageSessionReading>
  accounts: AgentUsageAccount[]
  shares: ReadonlyMap<string, number>
  now: number
}

export function createAgentUsageLiveStore(getApi: () => Api | undefined) {
  const sessions = new Map<string, AgentUsageSessionReading>()
  let accounts: AgentUsageAccount[] = []
  const shares = new Map<string, number>()
  const estimator = createWindowEstimator()
  const listeners = new Set<() => void>()
  let published: Snapshot = { sessions: new Map(), accounts: [], shares: new Map(), now: Date.now() }
  let windows = new Map<string, AccountWindow | null>()
  let started = false
  let interval = 0
  let lastPublish = 0
  let pending: ReturnType<typeof setTimeout> | null = null

  function publish() {
    if (pending) clearTimeout(pending)
    pending = null
    lastPublish = Date.now()
    published = { sessions: new Map(sessions), accounts, shares: new Map(shares), now: lastPublish }
    windows = new Map()
    listeners.forEach((listener) => listener())
  }

  function schedule() {
    const wait = interval - (Date.now() - lastPublish)
    if (wait <= 0) publish()
    else pending ??= setTimeout(publish, wait)
  }

  function estimate(keys: Set<string>) {
    for (const key of keys) {
      const readings = [...sessions.values()].filter((reading) => accountKey(reading.providerId, reading.accountId) === key)
      if (readings.length === 0) continue
      const { providerId, accountId } = readings[0]
      const window = pickAccountWindow(providerId, accountId, accounts, readings)
      // A primeira janela em percentual (a curta) é a que se acompanha; a "mais apertada" trocaria no meio.
      const metric = window?.metrics.find((item) => item.scope !== 'model' && agentUsagePercent(item) !== null)
      if (!metric) continue
      const result = estimator.observe(key, agentUsagePercent(metric) as number, readings)
      for (const reading of readings) {
        const share = result.get(reading.ptySessionId)
        if (share === undefined) shares.delete(reading.ptySessionId)
        else shares.set(reading.ptySessionId, share)
      }
    }
  }

  function apply({ changed, removed }: AgentUsageSessionBatch) {
    for (const reading of changed) sessions.set(reading.ptySessionId, reading)
    for (const id of removed) {
      sessions.delete(id)
      shares.delete(id)
    }
    estimate(new Set(changed.map((reading) => accountKey(reading.providerId, reading.accountId))))
    // Terminal que sumiu sai da tela já, mesmo no Modo Performance.
    if (removed.length > 0) publish()
    else schedule()
  }

  function setAccounts(next: AgentUsageAccount[] | undefined) {
    if (!next) return
    accounts = next
    schedule()
  }

  function start() {
    const api = getApi()
    if (started || !api) return
    started = true
    api.onSessionsChanged(apply)
    api.onAccountChanged?.((account) => {
      setAccounts([...accounts.filter((item) => item.id !== account.id), account])
    })
    api.onChanged((dashboard) => setAccounts(dashboard.accounts))
    // Falha na carga inicial deixa o selo "pendente"; os avisos seguintes preenchem.
    void api.list().then((dashboard) => setAccounts(dashboard.accounts), () => {})
    void api.listSessions().then((readings) => apply({ changed: readings ?? [], removed: [] }), () => {})
    setInterval(schedule, CLOCK_MS)
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      start()
      return () => {
        listeners.delete(listener)
      }
    },
    session: (ptySessionId: string) => published.sessions.get(ptySessionId) ?? null,
    share: (ptySessionId: string) => published.shares.get(ptySessionId) ?? null,
    now: () => published.now,
    accountWindow(providerId: string, accountId: string | null | undefined): AccountWindow | null {
      const key = `${providerId}|${accountId ?? ''}`
      if (!windows.has(key)) windows.set(key, pickAccountWindow(providerId, accountId, published.accounts, [...published.sessions.values()]))
      return windows.get(key) ?? null
    },
    accountSessions: (providerId: string, accountId: string | null | undefined) =>
      [...published.sessions.values()].filter(
        (reading) => reading.providerId === providerId && accountKey(providerId, reading.accountId) === accountKey(providerId, accountId),
      ),
    setPerformanceMode(enabled: boolean) {
      interval = enabled ? PERFORMANCE_INTERVAL_MS : 0
      if (!enabled && pending) publish()
    },
  }
}

export const agentUsageLiveStore = createAgentUsageLiveStore(() => (typeof window === 'undefined' ? undefined : window.felixo?.agentUsage))
