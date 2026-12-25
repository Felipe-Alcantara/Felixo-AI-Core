import { describe, expect, it } from 'vitest'
import { formatDuration, summarizeUsage, type UsageStatsSession } from './usage-stats'

const MIN = 60_000

function session(id: string, days: Array<[day: string, minutes: number, models: Record<string, number>]>, extra: Partial<UsageStatsSession> = {}): UsageStatsSession {
  return {
    id,
    origin: 'claude',
    project: `projeto-${id}`,
    start: Date.parse(`${days[0][0]}T12:00:00Z`),
    end: Date.parse(`${days[days.length - 1][0]}T12:00:00Z`),
    days: Object.fromEntries(
      days.map(([day, minutes, models]) => [
        day,
        {
          ms: minutes * MIN,
          // [entrada, saída, cache lido, cache gravado, ms]
          models: Object.fromEntries(Object.entries(models).map(([model, tokens]) => [model, [tokens, 1, 2, 3, minutes * MIN]])),
        },
      ]),
    ),
    ...extra,
  }
}

const sessions = [
  session('a', [['2026-03-01', 10, { velho: 100 }], ['2026-03-02', 5, { velho: 100 }], ['2026-03-03', 5, { velho: 100 }]]),
  session('b', [['2026-03-29', 30, { grande: 1000, velho: 10 }], ['2026-03-30', 20, { grande: 1000 }]]),
  session('c', [['2026-03-31', 90, { pequeno: 5 }]], { origin: 'codex' }),
]

describe('summarizeUsage', () => {
  it('soma tudo, ordena os modelos do mais usado ao menos e acha a maior sessão e o favorito', () => {
    const summary = summarizeUsage(sessions, 'all', '2026-04-01')

    expect(summary.tokens).toBe(106 * 3 + 1006 * 2 + 16 + 11)
    expect(summary.ms).toBe(160 * MIN)
    expect(summary.sessions).toBe(3)
    expect(summary.activeDays).toBe(6)
    expect(summary.models.map((model) => model.model)).toEqual(['grande', 'velho', 'pequeno'])
    expect(summary.favorite?.model).toBe('grande')
    expect(summary.models[0]).toMatchObject({ input: 2000, output: 2, cacheRead: 4, cacheWrite: 6, tokens: 2012, sessions: 1, ms: 50 * MIN })
    expect(summary.models.reduce((total, model) => total + model.share, 0)).toBeCloseTo(1)
    expect(summary.longest?.id).toBe('c')
    expect(summary.recent.map((item) => item.id)).toEqual(['c', 'b', 'a'])
    expect(summary.recent[1].models).toEqual(['grande', 'velho'])
  })

  it('o período corta dias, tokens e sessões; as sequências olham o histórico todo', () => {
    const week = summarizeUsage(sessions, '7', '2026-04-01')

    expect(week.sessions).toBe(2)
    expect(week.activeDays).toBe(3)
    expect(week.models.map((model) => model.model)).toEqual(['grande', 'velho', 'pequeno'])
    expect(week.calendar.map((day) => day.day)).toEqual(['2026-03-26', '2026-03-27', '2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01'])
    expect(week.calendar.map((day) => day.level)).toEqual([0, 0, 0, 4, 3, 2, 0])
    // 29, 30 e 31/03: a sequência continua valendo no dia seguinte, antes do primeiro uso.
    expect([week.currentStreak, week.longestStreak]).toEqual([3, 3])
    expect(summarizeUsage(sessions, 'all', '2026-04-02').currentStreak).toBe(0)
  })

  it('sem nada registrado, tudo zerado', () => {
    expect(summarizeUsage([], 'all', '2026-04-01')).toMatchObject({ tokens: 0, sessions: 0, favorite: null, longest: null, calendar: [], currentStreak: 0 })
  })

  it('escreve a duração em horas e minutos', () => {
    expect([formatDuration(0), formatDuration(20_000), formatDuration(45 * MIN), formatDuration(125 * MIN)]).toEqual(['0 min', '<1 min', '45 min', '2 h 5 min'])
  })
})
