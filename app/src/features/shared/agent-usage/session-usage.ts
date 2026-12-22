/**
 * O que o cabeçalho de um agente diz sobre limite e consumo. Duas grandezas
 * medidas, nunca somadas: a janela é da conta (dividida por todos os agentes
 * dela) e o consumo é da sessão. A "fatia" é a única conta aproximada e vai
 * sempre rotulada como estimativa.
 */
import { agentUsagePercent, formatAgentUsageAge, getDisplayedAgentUsageSample, type AgentUsageAccount, type AgentUsageMetric, type AgentUsageSessionReading } from './agent-usage'

/** Medição mais velha que isto aparece como antiga, com a idade. */
export const AGENT_USAGE_STALE_MS = 10 * 60_000

export type AccountWindow = { metrics: AgentUsageMetric[]; measuredAt: string }
export type UsageState = 'pendente' | 'atual' | 'antigo' | 'indisponivel'

/** Provedores que publicam consumo por conversa em arquivo. */
const WITH_SESSION_USAGE = new Set(['claude', 'codex', 'gemini'])
const WITHOUT_WINDOW: Record<string, string> = {
  gemini: 'A Gemini CLI não publica a cota fora da sessão.',
  antigravity: 'A Antigravity CLI não publica cota nem consumo por comando.',
  opencode: 'O Felixo ainda não lê a cota do OpenCode.',
  hermes: 'O Felixo ainda não lê a cota do Hermes.',
}

export const accountKey = (providerId: string, accountId: string | null | undefined) => accountId || `sistema:${providerId}`

/** A conta real do login em que o terminal nasceu; sem conta, o login do sistema. */
export function findUsageAccount(accounts: AgentUsageAccount[], providerId: string, accountId: string | null | undefined): AgentUsageAccount | null {
  return (
    accounts.find(
      (account) =>
        account.providerId === providerId &&
        account.logins.some((login) => (accountId ? login.id === accountId : !login.ownLogin)),
    ) ?? null
  )
}

/** A medição mais nova da conta: a do painel ou a que um agente dela acabou de ler. */
export function pickAccountWindow(
  providerId: string,
  accountId: string | null | undefined,
  accounts: AgentUsageAccount[],
  readings: AgentUsageSessionReading[],
): AccountWindow | null {
  const account = findUsageAccount(accounts, providerId, accountId)
  // Outro login da mesma conta gasta a mesma janela: a medição dele vale igual.
  const sameAccount = (reading: AgentUsageSessionReading) =>
    account
      ? findUsageAccount(accounts, providerId, reading.accountId) === account
      : accountKey(providerId, reading.accountId) === accountKey(providerId, accountId)
  const candidates: AccountWindow[] = readings
    .filter((reading) => reading.providerId === providerId && sameAccount(reading))
    .map((reading) => ({ metrics: reading.accountWindows, measuredAt: reading.measuredAt }))
  const sample = account ? getDisplayedAgentUsageSample(account) : null
  if (sample) candidates.push({ metrics: sample.metrics, measuredAt: sample.collectedAt })
  return (
    candidates
      .filter((candidate) => candidate.metrics.some((metric) => metric.scope !== 'model' && (agentUsagePercent(metric) !== null || metric.remaining !== null)))
      .sort((a, b) => Date.parse(b.measuredAt) - Date.parse(a.measuredAt))[0] ?? null
  )
}

function shortLabel(label: string): string {
  const hours = label.match(/(\d+)\s*(h\b|horas?)/)
  if (hours) return `${hours[1]}h`
  const days = label.match(/(\d+)\s*dias?/)
  if (days) return days[1] === '7' ? 'sem' : `${days[1]}d`
  return label
}

const money = (value: number) => `US$ ${value.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

/** As janelas da conta inteira, a mais apertada primeiro (a mesma regra da cadeia de contas). */
export function tightestWindows(metrics: AgentUsageMetric[]) {
  return metrics
    .filter((metric) => metric.scope !== 'model')
    .flatMap((metric) => {
      const percent = agentUsagePercent(metric)
      return percent === null ? [] : [{ metric, percent }]
    })
    .sort((a, b) => b.percent - a.percent)
}

export function describeAccountPart(window: AccountWindow | null, now: number, providerId = '') {
  if (!window) {
    const reason = WITHOUT_WINDOW[providerId]
    return reason
      ? { text: 'cota indisponível', title: reason, state: 'indisponivel' as UsageState, percent: null }
      : { text: '—', title: 'Ainda sem medição desta conta; abra Limites e uso para consultar.', state: 'pendente' as UsageState, percent: null }
  }
  const windows = tightestWindows(window.metrics)
  const balance = window.metrics.find((metric) => metric.scope !== 'model' && metric.remaining !== null && metric.limit === null)
  const parts = windows.slice(0, 2).map(({ metric, percent }) => `${shortLabel(metric.label)} ${Math.round(percent)}%`)
  if (parts.length === 0 && balance?.remaining !== null && balance?.remaining !== undefined) parts.push(`saldo ${money(balance.remaining)}`)
  const stale = now - Date.parse(window.measuredAt) > AGENT_USAGE_STALE_MS
  const age = formatAgentUsageAge(window.measuredAt, now)
  const resets = windows
    .filter(({ metric }) => metric.resetAt)
    .map(({ metric }) => `${metric.label}: renova em ${new Date(metric.resetAt as string).toLocaleString('pt-BR')}`)
  return {
    text: `${parts.join(' · ') || '—'}${stale ? ` · ${age}` : ''}`,
    title: [`Janela da conta, medida ${age}.`, ...resets].join(' '),
    state: (stale ? 'antigo' : 'atual') as UsageState,
    percent: windows[0] ? windows[0].percent : null,
  }
}

export function formatTokens(value: number): string {
  if (value >= 1_000_000) return `${(value / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi tok`
  if (value >= 1000) return `${Math.round(value / 1000)} mil tok`
  return `${Math.round(value)} tok`
}

/** Contador do Zapier. Cada ação gasta 1 tarefa do plano a partir do fim da gratuidade anunciada. */
export function describeZapierActions(reading: AgentUsageSessionReading | null) {
  const total = reading?.session.zapierAcoes ?? 0
  if (total < 1) return null
  const text = `Zapier: ${total} ${total === 1 ? 'ação' : 'ações'}`
  return {
    text,
    title: `${text} neste terminal. A partir de 05/01/2027, cada ação gasta 1 tarefa do seu plano do Zapier.`,
  }
}

export function describeSessionPart(reading: AgentUsageSessionReading | null, providerId: string, now: number) {
  if (!reading) {
    const supported = WITH_SESSION_USAGE.has(providerId)
    return {
      context: null,
      value: '—',
      age: null,
      state: (supported ? 'pendente' : 'indisponivel') as UsageState,
      title: supported ? 'O consumo aparece depois da primeira resposta desta sessão.' : 'Esta CLI não grava o consumo de cada sessão.',
    }
  }
  const { session } = reading
  const stale = now - Date.parse(reading.measuredAt) > AGENT_USAGE_STALE_MS
  const tokens = session.tokens?.total ?? null
  return {
    context: session.contextUsedPercent === null ? null : `ctx ${Math.round(session.contextUsedPercent)}%`,
    value: session.costUsdEquivalent !== null ? `${money(session.costUsdEquivalent)} eq.` : tokens !== null ? formatTokens(tokens) : '—',
    age: stale ? formatAgentUsageAge(reading.measuredAt, now) : null,
    state: (stale ? 'antigo' : 'atual') as UsageState,
    title: `Consumo só desta sessão, medido ${formatAgentUsageAge(reading.measuredAt, now)}.${session.costUsdEquivalent !== null ? ' O custo é estimativa da CLI a preço de tabela, não a fatura.' : ''}`,
  }
}

/**
 * Quanto a sessão já gastou, para comparar agentes da mesma conta: o custo quando a CLI o publica
 * (Claude); senão os tokens processados de novo (leitura de cache fica de fora).
 */
export function sessionSpend({ session: { costUsdEquivalent, tokens } }: AgentUsageSessionReading): number {
  if (costUsdEquivalent !== null) return costUsdEquivalent
  return tokens ? (tokens.input ?? 0) + (tokens.output ?? 0) + (tokens.cacheWrite ?? 0) : 0
}

/**
 * Estimativa da fatia da janela de cada agente: cada alta do percentual da
 * conta, desde que o app abriu, é dividida pelo que cada agente do app gastou
 * desde a alta anterior. Uso fora do app entra na mesma alta.
 */
export function createWindowEstimator() {
  type Account = { percent: number; baseline: Map<string, number>; shares: Map<string, number> }
  const accounts = new Map<string, Account>()

  return {
    observe(key: string, percent: number, readings: AgentUsageSessionReading[]): Map<string, number> {
      const spent = new Map(readings.map((reading) => [reading.ptySessionId, sessionSpend(reading)]))
      let account = accounts.get(key)
      // Primeira medição, ou janela renovada: recomeça sem atribuir nada.
      if (!account || percent < account.percent) {
        account = { percent, baseline: spent, shares: new Map() }
        accounts.set(key, account)
        return new Map()
      }
      for (const [id, value] of spent) {
        const before = account.baseline.get(id)
        // O contador que caiu recomeçou do zero (`/clear`): o que ele marca é gasto novo.
        if (before === undefined || value < before) account.baseline.set(id, before === undefined ? value : 0)
      }
      const rise = percent - account.percent
      if (rise > 0) {
        const deltas = [...spent].map(([id, value]) => [id, Math.max(0, value - (account.baseline.get(id) ?? value))] as const)
        const total = deltas.reduce((sum, [, delta]) => sum + delta, 0)
        if (total > 0) {
          for (const [id, delta] of deltas) if (delta > 0) account.shares.set(id, (account.shares.get(id) ?? 0) + (rise * delta) / total)
          account.baseline = spent
        }
        account.percent = percent
      }
      return new Map(account.shares)
    },
  }
}
