/**
 * O que a tela de Limites diz sobre cada conta, em linguagem comum. Só contas e texto: nenhum acesso à ponte
 * nem ao React, para o canvas e o Chat mostrarem o mesmo e dar para testar sem tela.
 */
import { getLocale, translate as t } from '../../i18n/i18n-store'
import {
  agentUsagePercent,
  formatAgentUsageNumber,
  getAgentUsageBlockingWarning,
  getAgentUsageMeasuredAt,
  getAgentUsagePlan,
  getDisplayedAgentUsageSample,
  type AgentUsageAccount,
  type AgentUsageDashboard,
  type AgentUsageMetric,
  type AgentUsageProvider,
} from './agent-usage'

/** Número mais velho que isto não serve para escolher conta: a idade dele aparece no lugar da situação. */
export const OLD_AFTER_MS = 60 * 60_000
/** Abaixo disto a conta está perto do limite. */
const NEAR_LIMIT_PERCENT = 20
/** Rótulo que o processo principal dá ao login do sistema (`SYSTEM_LOGIN_LABEL`). */
const SYSTEM_LOGIN_LABEL = 'Conta desta máquina'

const PROVIDER_NAMES: Record<string, string> = { codex: 'Codex', claude: 'Claude', gemini: 'Gemini', antigravity: 'Antigravity', openia: 'Openia' }

export type UsageTone = 'ok' | 'warn' | 'spent' | 'unknown'

export type UsageMeter = {
  key: string
  name: string
  /** Quanto ainda dá para usar, em %. `null`: a janela renovou depois da medição, e o número não vale mais. */
  left: number | null
  text: string
  when: string | null
  /** Quando a janela renova, se ainda não renovou. */
  resetAt: number | null
  tone: UsageTone
}

/**
 * `free` e `near` dá para usar; `spent` acabou; `old` tem número, mas velho; `unread` não tem número; `login`
 * precisa de alguém; `orphan` não está em login nenhum deste computador.
 */
export type UsageSituation = 'free' | 'near' | 'spent' | 'old' | 'unread' | 'login' | 'orphan'

export type UsageAccountView = {
  account: AgentUsageAccount
  toolName: string
  command: string
  name: string
  /** Com a ferramenta na frente, quando o nome da conta não a diz. */
  fullName: string
  detail: string | null
  plan: string | null
  situation: UsageSituation
  label: string
  tone: UsageTone
  meters: UsageMeter[]
  /** Limites que não dizem se a conta inteira acabou: de um modelo só, créditos avulsos. */
  otherMeters: UsageMeter[]
  /** A janela mais apertada. */
  left: number | null
  measuredAt: number | null
  age: string | null
  /** Por que a última tentativa não trouxe número; não é o estado da conta. */
  problem: string | null
  /** Quando a conta que acabou volta. */
  backAt: number | null
}

export type UsageTool = { id: string; name: string; command: string; accounts: UsageAccountView[] }

export type UsageBoardView = {
  best: UsageAccountView | null
  /** A melhor de cada outra ferramenta. */
  others: UsageAccountView[]
  /** Sem `best`: falta medir alguma (`unmeasured`), ou as medidas acabaram todas (`spent`). */
  why: 'unmeasured' | 'spent' | null
  /** Com todas acabadas, a primeira que volta. */
  firstBack: UsageAccountView | null
  needsYou: UsageAccountView[]
  tools: UsageTool[]
  /** Ferramentas que não informam limite: dito uma vez, sem cor de erro. */
  notes: string[]
  total: number
}

export function describeUsageBoard(dashboard: AgentUsageDashboard, now: number, query = ''): UsageBoardView {
  const providers = new Map((dashboard.providers ?? []).map((provider) => [provider.id, provider]))
  const accounts = dashboard.accounts ?? []
  const views = accounts
    .filter((account) => providers.get(account.providerId)?.usageSource.capability === 'available')
    .map((account) => describeUsageAccount(account, providers.get(account.providerId), now))
  // Assinatura primeiro: o saldo por uso custa dinheiro, então só é a melhor conta quando não há outra.
  const usable = views.filter(isUsable).sort((a, b) => Number(paysPerUse(a)) - Number(paysPerUse(b)) || byMostLeft(a, b))
  const best = usable[0] ?? null
  const why = best
    ? null
    : views.some((view) => view.situation === 'old' || view.situation === 'unread')
      ? 'unmeasured'
      : views.some((view) => view.situation === 'spent')
        ? 'spent'
        : null
  const shown = views.filter((view) => matchesQuery(view, query))

  return {
    best,
    others: usable.filter(
      (view) => view !== best && usable.find((item) => item.command === view.command) === view && view.command !== best?.command,
    ),
    why,
    firstBack: why === 'spent' ? (views.filter((view) => view.backAt !== null).sort((a, b) => a.backAt! - b.backAt!)[0] ?? null) : null,
    needsYou: shown.filter((view) => view.situation === 'login'),
    tools: [...providers.values()]
      .map((provider) => ({
        id: provider.id,
        name: toolName(provider.id, provider),
        command: provider.command,
        accounts: shown
          .filter((view) => view.account.providerId === provider.id && view.situation !== 'login')
          .sort((a, b) => SITUATION_ORDER.indexOf(a.situation) - SITUATION_ORDER.indexOf(b.situation) || (a.backAt ?? 0) - (b.backAt ?? 0) || byMostLeft(a, b)),
      }))
      .filter((tool) => tool.accounts.length > 0),
    notes: [...providers.values()]
      .filter((provider) => provider.usageSource.capability !== 'available' && accounts.some((account) => account.providerId === provider.id))
      .map(describeToolWithoutLimit),
    total: views.length,
  }
}

const SITUATION_ORDER: UsageSituation[] = ['free', 'near', 'old', 'unread', 'spent', 'login', 'orphan']

/** Dá para começar um trabalho nela agora, pelo que se mediu há pouco. */
function isUsable(view: UsageAccountView): boolean {
  return view.situation === 'free' || view.situation === 'near'
}

function paysPerUse(view: UsageAccountView): boolean {
  return view.account.providerId === 'openia'
}

function byMostLeft(a: UsageAccountView, b: UsageAccountView): number {
  const sum = (view: UsageAccountView) => view.meters.reduce((total, meter) => total + (meter.left ?? 100), 0)
  return (b.left ?? 100) - (a.left ?? 100) || sum(b) - sum(a) || a.name.localeCompare(b.name)
}

export function describeUsageAccount(account: AgentUsageAccount, provider: AgentUsageProvider | undefined, now: number): UsageAccountView {
  const sample = getDisplayedAgentUsageSample(account)
  const latest = account.latestSample
  const measuredAt = toTime(getAgentUsageMeasuredAt(sample) ?? (sample?.metrics.length ? sample.collectedAt : null))
  const isMain = (metric: AgentUsageMetric) => metric.scope !== 'model' && agentUsagePercent(metric) !== null
  const metrics = sample?.metrics ?? []
  const meters = metrics.filter(isMain).map((metric) => describeMeter(metric, now))
  const known = meters.filter((meter) => meter.left !== null)
  const left = known.length > 0 ? Math.min(...known.map((meter) => meter.left!)) : null
  const isOld = measuredAt !== null && now - measuredAt > OLD_AFTER_MS
  const age = measuredAt === null ? null : describeAge(measuredAt, now)
  // Uma janela que acabou e ainda não renovou continua acabada, por mais velho que seja o número.
  const spent = meters.filter((meter) => meter.left === 0)
  const blockingWarning = isOld ? null : getAgentUsageBlockingWarning(latest)

  const situation: UsageSituation =
    account.logins.length === 0
      ? 'orphan'
      : account.availability.state === 'auth-required'
        ? 'login'
        : meters.length === 0
          ? 'unread'
          : spent.length > 0 || blockingWarning
            ? 'spent'
            : isOld
              ? 'old'
              : left !== null && left < NEAR_LIMIT_PERCENT
                ? 'near'
                : 'free'
  const backAt = situation === 'spent' && spent.length > 0 && spent.every((meter) => meter.resetAt !== null) ? Math.max(...spent.map((meter) => meter.resetAt!)) : null
  const tool = toolName(account.providerId, provider)
  const systemOnly = account.label === SYSTEM_LOGIN_LABEL
  const name = systemOnly ? (account.identityDisplay ?? capitalize(t('limites.loginSistema'))) : account.label

  return {
    account,
    toolName: tool,
    command: provider?.command ?? account.providerId,
    name,
    fullName: name.toLowerCase().includes(tool.toLowerCase()) ? name : `${tool} · ${name}`,
    detail: systemOnly ? (account.identityDisplay ? t('limites.loginSistema') : null) : account.identityDisplay,
    plan: getAgentUsagePlan(sample),
    situation,
    ...describeSituation(situation, { age, backAt, now, hasKey: account.providerId === 'openia' }),
    meters,
    otherMeters: metrics.filter((metric) => !isMain(metric)).map((metric) => describeMeter(metric, now)),
    left,
    measuredAt,
    age,
    problem: blockingWarning ?? describeProblem(account, now, situation),
    backAt,
  }
}

function describeSituation(
  situation: UsageSituation,
  { age, backAt, now, hasKey }: { age: string | null; backAt: number | null; now: number; hasKey: boolean },
): { label: string; tone: UsageTone } {
  switch (situation) {
    case 'free':
      return { label: t('limites.livre'), tone: 'ok' }
    case 'near':
      return { label: t('limites.perto'), tone: 'warn' }
    case 'spent':
      return {
        label: [t('limites.acabou'), backAt === null ? null : t('limites.volta', { quando: describeWhen(backAt, now) })].filter(Boolean).join(' · '),
        tone: 'spent',
      }
    case 'old':
      return { label: t('limites.medido', { idade: age ?? '' }), tone: 'unknown' }
    case 'login':
      return { label: t(hasKey ? 'limites.semChave' : 'limites.semLogin'), tone: 'warn' }
    case 'orphan':
      return { label: t('limites.semLoginAqui'), tone: 'unknown' }
    default:
      return { label: t('limites.semNumero'), tone: 'unknown' }
  }
}

function describeProblem(account: AgentUsageAccount, now: number, situation: UsageSituation): string | null {
  const latest = account.latestSample
  if (!latest || latest.metrics.length > 0 || situation === 'login' || situation === 'orphan') return null
  const { state, message } = account.availability
  // `query-failed` é o genérico: a mensagem da própria consulta diz mais que a frase pronta.
  const reason = state === 'query-failed' ? (latest.errorMessage ?? message) : (message ?? latest.errorMessage)
  if (!reason) return null
  return latest.status === 'error' ? t('limites.falhou', { idade: describeAge(toTime(latest.collectedAt) ?? now, now), motivo: reason }) : reason
}

/**
 * Quanto sobra numa janela. A que renovou depois da medição perde o número: os 0% de ontem não dizem nada
 * sobre hoje.
 */
export function describeMeter(metric: AgentUsageMetric, now: number): UsageMeter {
  const used = agentUsagePercent(metric)
  const resetAt = toTime(metric.resetAt)
  const renewed = used !== null && resetAt !== null && resetAt <= now
  const isMoney = metric.unit === 'US$'
  const left =
    used === null || renewed
      ? null
      : metric.unit === '%' && metric.remaining !== null
        ? clamp(metric.remaining)
        : clamp(100 - used)
  const quando = resetAt === null ? null : describeWhen(resetAt, now)

  return {
    key: metric.key,
    name: isMoney ? t('limites.saldo') : windowName(metric.label),
    left,
    text: renewed ? t('limites.jaRenovou') : isMoney ? describeMoney(metric) : metric.unit === '%' && left !== null ? t('limites.sobra', { n: roundLeft(left) }) : describeAmount(metric),
    when: quando === null ? null : t(renewed ? 'limites.renovou' : left === 0 ? 'limites.volta' : 'limites.renova', { quando }),
    resetAt: renewed ? null : resetAt,
    tone: left === null ? 'unknown' : left === 0 ? 'spent' : left < NEAR_LIMIT_PERCENT ? 'warn' : 'ok',
  }
}

/** "Janela de 5 horas" vira "5 horas"; a semanal, com qualquer dos nomes que as CLIs dão, "Semana". */
export function windowName(label: string): string {
  const [head, ...rest] = label.split(' · ')
  const hours = head.match(/(\d+)\s*(?:h\b|horas?)/i)
  const days = head.match(/(\d+)\s*dias?/i)
  const name = hours
    ? t('limites.horas', { n: hours[1] })
    : /semana/i.test(head) || days?.[1] === '7'
      ? t('limites.semana')
      : days
        ? t('limites.dias', { n: days[1] })
        : head
  return [name, ...rest].join(' · ')
}

function describeMoney({ remaining, limit }: AgentUsageMetric): string {
  if (remaining !== null && remaining < 0) return t('limites.devendo', { valor: money(-remaining) })
  return limit === null ? money(remaining ?? 0) : t('limites.saldoDe', { resta: money(remaining ?? 0), total: money(limit) })
}

function describeAmount({ remaining, limit, unit }: AgentUsageMetric): string {
  const resta = formatAgentUsageNumber(remaining)
  return limit === null ? t('limites.restam', { n: [resta, unit].filter(Boolean).join(' ') }) : t('limites.saldoDe', { resta, total: formatAgentUsageNumber(limit, unit) })
}

const money = (value: number) => `US$ ${value.toLocaleString(getLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function describeToolWithoutLimit(provider: AgentUsageProvider): string {
  if (provider.id === 'gemini') return t('limites.nota.gemini')
  if (provider.id === 'antigravity') return t('limites.nota.antigravity')
  return `${toolName(provider.id, provider)}: ${provider.usageSource.limitation}`
}

/** Um instante como se fala: "em 25 min", "às 18h20", "amanhã às 9h", "quinta às 14h", "em 3 de jan.". */
export function describeWhen(at: number, now: number): string {
  const minutes = Math.round((at - now) / 60_000)
  if (minutes >= 0 && minutes < 60) return t('limites.quando.minutos', { n: Math.max(1, minutes) })

  const date = new Date(at)
  const hora = clock(date)
  const days = calendarDays(new Date(now), date)
  if (days === 0) return article(t('limites.quando.hoje', { hora }))
  if (days === 1) return article(t('limites.quando.amanha', { hora }))
  if (days === -1) return article(t('limites.quando.ontem', { hora }))
  if (days > 1 && days < 7) {
    const dia = new Intl.DateTimeFormat(getLocale(), { weekday: 'long' }).format(date).replace('-feira', '')
    return article(t('limites.quando.dia', { dia, hora }))
  }
  return t('limites.quando.data', { data: new Intl.DateTimeFormat(getLocale(), { day: 'numeric', month: 'short' }).format(date) })
}

/** "à 1h", e não "às 1h". */
const article = (text: string) => text.replace(/às (?=1h)/, 'à ')

function clock(date: Date): string {
  if (getLocale() === 'en') return new Intl.DateTimeFormat('en', { hour: 'numeric', minute: '2-digit' }).format(date)
  const minutes = date.getMinutes()
  return `${date.getHours()}h${minutes === 0 ? '' : String(minutes).padStart(2, '0')}`
}

export function describeAge(at: number, now: number): string {
  const minutes = Math.floor((now - at) / 60_000)
  if (minutes < 1) return t('limites.idade.agora')
  if (minutes < 60) return t('limites.idade.minutos', { n: minutes })
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? t('limites.idade.hora') : t('limites.idade.horas', { n: hours })
  const days = Math.max(1, -calendarDays(new Date(now), new Date(at)))
  return days === 1 ? t('limites.idade.dia') : t('limites.idade.dias', { n: days })
}

function calendarDays(from: Date, to: Date): number {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())
  return Math.round((day(to) - day(from)) / 86_400_000)
}

function matchesQuery(view: UsageAccountView, query: string): boolean {
  const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  const haystack = plain([view.name, view.detail, view.plan, view.toolName, ...view.account.logins.map((login) => login.label)].filter(Boolean).join(' '))
  return plain(query).split(/\s+/).every((term) => haystack.includes(term))
}

/** 0,4% livre não é "0% livre": zero quer dizer que acabou. */
const roundLeft = (left: number) => (left > 0 && left < 1 ? 1 : Math.round(left))
const clamp = (value: number) => Math.min(100, Math.max(0, value))
const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
const toolName = (id: string, provider: AgentUsageProvider | undefined) => PROVIDER_NAMES[id] ?? provider?.name ?? id

function toTime(value: string | null | undefined): number | null {
  const time = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(time) ? time : null
}
