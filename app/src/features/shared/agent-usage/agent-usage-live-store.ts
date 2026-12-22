/**
 * Limites e consumo no renderer, numa store só: o painel do canvas, o do Chat e o cabeçalho de cada agente
 * leem daqui. Ela assina o processo principal uma vez, guarda o que já se sabe e o andamento do que foi
 * pedido, então abrir uma segunda tela não repete consulta nem mostra outro número.
 */
import { translate as t } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import {
  agentUsagePercent,
  replaceAgentUsageAccount,
  shouldRefreshAgentUsageOnOpen,
  type AgentUsageAccount,
  type AgentUsageDashboard,
  type AgentUsageMutationResult,
  type AgentUsageProgress,
  type AgentUsageSessionBatch,
  type AgentUsageSessionReading,
} from './agent-usage'
import { accountKey, createWindowEstimator, findUsageAccount, pickAccountWindow, type AccountWindow } from './session-usage'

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
  onProgress?: (callback: (progress: AgentUsageProgress) => void) => () => void
  refresh?: () => Promise<AgentUsageDashboard>
  reconnect?: () => Promise<AgentUsageDashboard>
  refreshAccount?: (accountId: string) => Promise<AgentUsageDashboard>
  removeAccount?: (accountId: string) => Promise<AgentUsageMutationResult>
  consumeResetCredit?: (params: { accountId: string; creditId: string }) => Promise<AgentUsageMutationResult>
}

export type AgentUsageBoard = {
  dashboard: AgentUsageDashboard
  /** A primeira lista já chegou (ou falhou): dá para dizer que não há conta. */
  loaded: boolean
  /** Rodada de todas as contas em andamento. */
  refreshing: boolean
  progress: AgentUsageProgress
  message: string | null
  sessions: ReadonlyMap<string, AgentUsageSessionReading>
  now: number
}

const IDLE: AgentUsageProgress = { done: 0, total: 0, pending: [] }

export function createAgentUsageLiveStore(getApi: () => Api | undefined) {
  const sessions = new Map<string, AgentUsageSessionReading>()
  let dashboard: AgentUsageDashboard = { ok: true }
  let progress = IDLE
  let message: string | null = null
  let loaded = false
  let refreshes = 0
  const shares = new Map<string, number>()
  const estimator = createWindowEstimator()
  const listeners = new Set<() => void>()
  const takeSnapshot = (now: number): AgentUsageBoard => ({ dashboard, loaded, refreshing: refreshes > 0, progress, message, sessions: new Map(sessions), now })
  let published = takeSnapshot(Date.now())
  let publishedShares: ReadonlyMap<string, number> = new Map()
  let windows = new Map<string, AccountWindow | null>()
  let started = false
  let interval = 0
  let lastPublish = 0
  let pending: ReturnType<typeof setTimeout> | null = null

  const accounts = () => dashboard.accounts ?? []

  function publish() {
    if (pending) clearTimeout(pending)
    pending = null
    lastPublish = Date.now()
    published = takeSnapshot(lastPublish)
    publishedShares = new Map(shares)
    windows = new Map()
    listeners.forEach((listener) => listener())
  }

  function schedule() {
    const wait = interval - (Date.now() - lastPublish)
    if (wait <= 0) publish()
    else pending ??= setTimeout(publish, wait)
  }

  const windowKey = (reading: AgentUsageSessionReading) =>
    findUsageAccount(accounts(), reading.providerId, reading.accountId)?.id ?? accountKey(reading.providerId, reading.accountId)

  function estimate(keys: Set<string>) {
    for (const key of keys) {
      const readings = [...sessions.values()].filter((reading) => windowKey(reading) === key)
      if (readings.length === 0) continue
      const { providerId, accountId } = readings[0]
      const window = pickAccountWindow(providerId, accountId, accounts(), readings)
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
    estimate(new Set(changed.map(windowKey)))
    // Terminal que sumiu sai da tela já, mesmo no Modo Performance.
    if (removed.length > 0) publish()
    else schedule()
  }

  /** A resposta sem contas é uma falha: o que já estava na tela continua. */
  function setDashboard(next: AgentUsageDashboard | undefined) {
    if (!next?.accounts) return
    dashboard = next
    loaded = true
    if (next.progress) progress = next.progress
  }

  function start() {
    const api = getApi()
    if (started || !api) return
    started = true
    api.onSessionsChanged(apply)
    api.onAccountChanged?.((account) => {
      dashboard = replaceAgentUsageAccount(dashboard, account)
      schedule()
    })
    api.onChanged((next) => {
      setDashboard(next)
      schedule()
    })
    // Alguém pediu e está olhando: o andamento aparece na hora, mesmo no Modo Performance.
    api.onProgress?.((next) => {
      progress = next
      publish()
    })
    // Falha na carga inicial deixa o selo "pendente"; os avisos seguintes preenchem.
    void api.list().then((next) => (setDashboard(next), schedule()), () => {})
    void api.listSessions().then((readings) => apply({ changed: readings ?? [], removed: [] }), () => {})
    setInterval(schedule, CLOCK_MS)
  }

  /** Um pedido da pessoa: a resposta vira o painel, e o que deu errado vira a mensagem da tela. */
  async function ask(request: (api: Api) => Promise<AgentUsageMutationResult> | undefined, failure: MessageKey): Promise<AgentUsageMutationResult> {
    const api = getApi()
    let result: AgentUsageMutationResult = { ok: false, message: t('limites.soDesktop') }
    if (api) {
      try {
        result = (await request(api)) ?? { ok: false }
      } catch {
        result = { ok: false, message: t('limites.semProcesso') }
      }
      setDashboard(result.dashboard ?? result)
    }
    loaded = true
    message = result.ok ? (result.refreshError ?? null) : (result.message ?? t(failure))
    publish()
    return result
  }

  async function runRefresh(request: (api: Api) => Promise<AgentUsageDashboard> | undefined) {
    refreshes += 1
    message = null
    publish()
    try {
      await ask(request, 'limites.falhaAtualizar')
    } finally {
      refreshes -= 1
      publish()
    }
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      start()
      return () => {
        listeners.delete(listener)
      }
    },
    /** Tudo que a tela de limites mostra; a mesma referência até a próxima publicação. */
    board: () => published,
    session: (ptySessionId: string) => published.sessions.get(ptySessionId) ?? null,
    share: (ptySessionId: string) => publishedShares.get(ptySessionId) ?? null,
    now: () => published.now,
    accountWindow(providerId: string, accountId: string | null | undefined): AccountWindow | null {
      const key = `${providerId}|${accountId ?? ''}`
      if (!windows.has(key)) windows.set(key, pickAccountWindow(providerId, accountId, published.dashboard.accounts ?? [], [...published.sessions.values()]))
      return windows.get(key) ?? null
    },
    setPerformanceMode(enabled: boolean) {
      interval = enabled ? PERFORMANCE_INTERVAL_MS : 0
      if (!enabled && pending) publish()
    },
    /** Ao abrir a tela: primeiro o que já está salvo e, se a última rodada completa tem 5 min ou mais, outra. */
    async open() {
      const saved = await ask((api) => api.list(), 'limites.falhaCarregar')
      if (saved.ok && refreshes === 0 && shouldRefreshAgentUsageOnOpen(saved.refreshedAt, Date.now())) {
        await runRefresh((api) => api.refresh?.())
      }
    },
    refreshAll: () => runRefresh((api) => api.refresh?.()),
    /** Encerra a rodada em andamento e começa outra. */
    restart: () => runRefresh((api) => api.reconnect?.()),
    refreshAccount: (accountId: string) => ask((api) => api.refreshAccount?.(accountId), 'limites.falhaConta'),
    removeAccount: (accountId: string) => ask((api) => api.removeAccount?.(accountId), 'limites.falhaTirar'),
    useResetCredit: (accountId: string, creditId: string) => ask((api) => api.consumeResetCredit?.({ accountId, creditId }), 'limites.falhaReset'),
  }
}

export const agentUsageLiveStore = createAgentUsageLiveStore(() => (typeof window === 'undefined' ? undefined : window.felixo?.agentUsage))
