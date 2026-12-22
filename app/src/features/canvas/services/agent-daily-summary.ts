import { getLocale, translate } from '../../i18n/i18n-store'
/** Resumo por pessoa do registro de sessões (electron/services/storage/agent-session-log-repository.cjs). */
export type AgentDailySummaryData = {
  generatedAt: string
  from: string | null
  to: string | null
  sessions: number
  people: Array<{
    responsible: string
    sessions: number
    interactions: number
    active_ms: number
    wall_ms: number
    /** Ainda abertas. */
    open: number
    /** Terminadas porque o app fechou ou caiu com a sessão aberta. */
    interrupted: number
    /** Sem nenhuma interação. */
    idle: number
    /** Por agente e modelo que a CLI usou; `changed` conta as sessões com troca no meio. */
    agents: Array<{
      agent: string | null
      model: string | null
      sessions: number
      changed: number
      interactions: number
      active_ms: number
      /** Assuntos de commit entregues, sem repetir, do mais antigo ao mais novo. */
      results: string[]
      /** Sessões sem commit na pasta (ou ainda abertas). */
      no_result: number
    }>
  }>
}

/** Hoje no relógio local, como `AAAA-MM-DD` (o valor de um `<input type="date">`). */
export function localDateString(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export type SummaryPeriod = 'day' | 'week' | 'month' | 'year' | 'range'

/** A meia-noite local de `AAAA-MM-DD`, ou null quando o texto não é um dia que existe. */
function parseLocalDay(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return null
  const [year, month, date] = [Number(match[1]), Number(match[2]) - 1, Number(match[3])]
  const day = new Date(year, month, date)
  // Dia que não existe (31/02) o Date rola para o mês seguinte; recusar evita resumo do dia errado.
  return day.getMonth() === month && day.getDate() === date ? day : null
}

/**
 * Início e fim (ISO, UTC) do dia, da semana (segunda a domingo), do mês ou do ano locais que contêm
 * `AAAA-MM-DD`, ou do intervalo desse dia até `until` (os dois inteiros): o registro guarda UTC, a
 * pessoa pensa no calendário dela.
 */
export function localPeriodBounds(
  value: string,
  period: SummaryPeriod = 'day',
  until: string = value,
): { from: string; to: string } | null {
  const day = parseLocalDay(value)
  const last = period === 'range' ? parseLocalDay(until) : day
  if (!day || !last || last < day) return null
  const [year, month, date] = [day.getFullYear(), day.getMonth(), day.getDate()]
  const monday = date - ((day.getDay() + 6) % 7)
  const [from, to] = {
    day: [day, new Date(year, month, date + 1)],
    week: [new Date(year, month, monday), new Date(year, month, monday + 7)],
    month: [new Date(year, month, 1), new Date(year, month + 1, 1)],
    year: [new Date(year, 0, 1), new Date(year + 1, 0, 1)],
    range: [day, new Date(last.getFullYear(), last.getMonth(), last.getDate() + 1)],
  }[period]
  return { from: from.toISOString(), to: to.toISOString() }
}

/** Primeiro e último dia local cobertos por [from, to); um só quando o período é um dia. */
function coveredDays(from: string, to: string): Date[] {
  const first = new Date(from)
  const last = new Date(Date.parse(to) - 1)
  return localDateString(first) === localDateString(last) ? [first] : [first, last]
}

/** `22/12/2026` ou `21/12/2026 a 27/12/2026`. */
export function periodLabel(from: string, to: string): string {
  return coveredDays(from, to).map((day) => day.toLocaleDateString(getLocale())).join(` ${translate('agentes.resumo.ate')} `)
}

/** Nome sugerido ao salvar: `registro-de-sessoes-2026-12-21-a-2026-12-27.csv`. */
export function exportFileName(
  from: string,
  to: string,
  format: 'csv' | 'json' | 'md',
  base = 'registro-de-sessoes',
): string {
  return `${base}-${coveredDays(from, to).map((day) => localDateString(day)).join('-a-')}.${format}`
}

/** `1 h 05 min`, `12 min` ou `menos de 1 min`. */
export function formatActiveTime(ms: number): string {
  const minutes = Math.floor(Math.max(0, ms) / 60_000)
  if (minutes < 1) return translate('agentes.resumo.menosMinuto')
  if (minutes < 60) return `${minutes} min`
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`
}

type Person = AgentDailySummaryData['people'][number]

/** O que merece um olhar do responsável, em frases curtas; vazio quando nada chama atenção. */
export function personAlerts(person: Person): string[] {
  const alerts: string[] = []
  if (person.open > 0) alerts.push(translate('agentes.resumo.abertas', { open: person.open }))
  if (person.interrupted > 0) alerts.push(translate('agentes.resumo.interrompidas', { interrupted: person.interrupted }))
  if (person.idle > 0) alerts.push(translate('agentes.resumo.ociosas', { idle: person.idle }))
  return alerts
}
