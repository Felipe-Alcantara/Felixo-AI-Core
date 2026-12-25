import type { CostOrigin } from './claude-cost'

/** [entrada, saída, cache lido, cache gravado, ms trabalhando] */
export type UsageStatsValues = [number, number, number, number, number]

/** Uma sessão do registro do app. `ms` do dia conta o relógio uma vez, mesmo com subagentes em paralelo. */
export type UsageStatsSession = {
  id: string
  origin: CostOrigin
  project: string
  start: number
  end: number
  /** Chave `AAAA-MM-DD` no fuso da máquina. */
  days: Record<string, { ms: number; models: Record<string, UsageStatsValues> }>
}

export type UsageStatsResult =
  | { ok: true; sessions: UsageStatsSession[]; truncated: boolean; warning: 'recovered' | 'notSaved' | null }
  | { ok: false; message: string }

export type StatsPeriod = 'all' | '30' | '7'

export type ModelStats = {
  origin: CostOrigin
  model: string
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  tokens: number
  ms: number
  sessions: number
  /** Fração dos tokens do período, de 0 a 1. */
  share: number
}

export type SessionStats = { id: string; origin: CostOrigin; project: string; end: number; models: string[]; tokens: number; ms: number }

export type CalendarDay = { day: string; tokens: number; ms: number; level: 0 | 1 | 2 | 3 | 4 }

export type UsageSummary = {
  tokens: number
  ms: number
  sessions: number
  activeDays: number
  currentStreak: number
  longestStreak: number
  longest: SessionStats | null
  favorite: ModelStats | null
  /** Do mais usado ao menos, por tokens. */
  models: ModelStats[]
  /** Da mais recente à mais antiga. */
  recent: SessionStats[]
  calendar: CalendarDay[]
}

const DAY_MS = 86_400_000
/** O mapa de "Tudo" vai até 53 semanas. */
const CALENDAR_MAX_DAYS = 371

const dayNumber = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS
const dayKey = (number: number) => new Date(number * DAY_MS).toISOString().slice(0, 10)

export function localDay(time: number): string {
  const date = new Date(time)
  return dayKey(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS)
}

export function formatDuration(ms: number): string {
  if (ms > 0 && ms < 60_000) return '<1 min'
  const minutes = Math.round(ms / 60_000)
  const hours = Math.floor(minutes / 60)
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`
}

/** Sequências de dias seguidos com uso. A atual segue valendo no dia seguinte, antes do primeiro uso. */
function streaks(days: number[], today: number) {
  let longest = 0
  let run = 0
  let previous = Number.NaN
  for (const day of days) {
    run = day === previous + 1 ? run + 1 : 1
    previous = day
    longest = Math.max(longest, run)
  }
  return { longestStreak: longest, currentStreak: today - previous <= 1 ? run : 0 }
}

export function summarizeUsage(sessions: readonly UsageStatsSession[], period: StatsPeriod, today: string): UsageSummary {
  const last = dayNumber(today)
  const first = period === 'all' ? Number.NEGATIVE_INFINITY : last - Number(period) + 1
  const models = new Map<string, ModelStats>()
  const byDay = new Map<number, { tokens: number; ms: number }>()
  const everyDay = new Set<number>()
  const recent: SessionStats[] = []

  for (const session of sessions) {
    const used = new Map<string, number>()
    let tokens = 0
    let ms = 0
    let inPeriod = false
    for (const [day, data] of Object.entries(session.days)) {
      const number = dayNumber(day)
      everyDay.add(number)
      if (number < first) continue
      inPeriod = true
      ms += data.ms
      const total = byDay.get(number) ?? { tokens: 0, ms: 0 }
      total.ms += data.ms
      byDay.set(number, total)
      for (const [model, [input, output, cacheRead, cacheWrite, modelMs]] of Object.entries(data.models)) {
        const sum = input + output + cacheRead + cacheWrite
        const key = `${session.origin} ${model}`
        const stats = models.get(key) ?? { origin: session.origin, model, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tokens: 0, ms: 0, sessions: 0, share: 0 }
        stats.input += input
        stats.output += output
        stats.cacheRead += cacheRead
        stats.cacheWrite += cacheWrite
        stats.tokens += sum
        stats.ms += modelMs
        if (!used.has(key)) stats.sessions += 1
        used.set(key, (used.get(key) ?? 0) + sum)
        models.set(key, stats)
        tokens += sum
        total.tokens += sum
      }
    }
    if (!inPeriod) continue
    // O modelo que mais gastou na sessão vem primeiro.
    const names = [...used].sort((a, b) => b[1] - a[1]).map(([key]) => key.slice(key.indexOf(' ') + 1))
    recent.push({ id: session.id, origin: session.origin, project: session.project, end: session.end, models: names, tokens, ms })
  }

  const tokens = recent.reduce((sum, item) => sum + item.tokens, 0)
  const ranked = [...models.values()]
    .map((model) => ({ ...model, share: tokens ? model.tokens / tokens : 0 }))
    .sort((a, b) => b.tokens - a.tokens || b.ms - a.ms)

  const active = [...byDay.values()].map((day) => day.tokens).sort((a, b) => a - b)
  const calendarFirst = period === 'all' ? Math.max(Math.min(...everyDay), last - CALENDAR_MAX_DAYS + 1) : first
  const calendar: CalendarDay[] = []
  for (let number = calendarFirst; sessions.length > 0 && number <= last; number += 1) {
    const total = byDay.get(number)
    // Nível por posição entre os dias ativos: um dia fora da curva não apaga os outros.
    const level = total ? Math.max(1, Math.ceil((4 * (active.lastIndexOf(total.tokens) + 1)) / active.length)) : 0
    calendar.push({ day: dayKey(number), tokens: total?.tokens ?? 0, ms: total?.ms ?? 0, level: level as CalendarDay['level'] })
  }

  return {
    tokens,
    ms: recent.reduce((sum, item) => sum + item.ms, 0),
    sessions: recent.length,
    activeDays: byDay.size,
    ...streaks([...everyDay].sort((a, b) => a - b), last),
    longest: recent.reduce<SessionStats | null>((best, item) => (!best || item.ms > best.ms ? item : best), null),
    favorite: ranked[0] ?? null,
    models: ranked,
    recent: recent.sort((a, b) => b.end - a.end),
    calendar,
  }
}
