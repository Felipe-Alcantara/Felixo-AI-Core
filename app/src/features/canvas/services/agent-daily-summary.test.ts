import { describe, expect, it } from 'vitest'
import {
  exportFileName,
  formatActiveTime,
  localDateString,
  localPeriodBounds,
  periodLabel,
  personAlerts,
} from './agent-daily-summary'

describe('resumo diário dos agentes', () => {
  it('converte o dia local em limites ISO de 24 h e recusa data inválida', () => {
    const bounds = localPeriodBounds('2026-11-17')
    expect(bounds).not.toBeNull()
    expect(new Date(bounds!.from).getDate()).toBe(17)
    expect(new Date(bounds!.to).getDate()).toBe(18)
    expect(localPeriodBounds('2026-02-31')).toBeNull()
    expect(localPeriodBounds('hoje')).toBeNull()
    expect(localDateString(new Date(2026, 10, 5))).toBe('2026-11-05')
  })

  it('fecha semana (segunda a domingo), mês e ano do calendário local', () => {
    const dias = (period: 'week' | 'month' | 'year', day: string) => {
      const { from, to } = localPeriodBounds(day, period)!
      return [localDateString(new Date(from)), localDateString(new Date(to))]
    }
    // 27/12/2026 é domingo: ainda é a semana que começou na segunda, 21.
    expect(dias('week', '2026-12-27')).toEqual(['2026-12-21', '2026-12-28'])
    expect(dias('week', '2027-01-01')).toEqual(['2026-12-28', '2027-01-04'])
    expect(dias('month', '2026-12-15')).toEqual(['2026-12-01', '2027-01-01'])
    expect(dias('year', '2026-06-15')).toEqual(['2026-01-01', '2027-01-01'])

    const semana = localPeriodBounds('2026-12-23', 'week')!
    expect(periodLabel(semana.from, semana.to)).toBe('21/12/2026 a 27/12/2026')
    expect(exportFileName(semana.from, semana.to, 'csv')).toBe('registro-de-sessoes-2026-12-21-a-2026-12-27.csv')
    const dia = localPeriodBounds('2026-12-23')!
    expect(periodLabel(dia.from, dia.to)).toBe('23/12/2026')
    expect(exportFileName(dia.from, dia.to, 'json')).toBe('registro-de-sessoes-2026-12-23.json')
  })

  it('fecha o intervalo De/até com os dois dias inteiros e recusa Até antes de De', () => {
    const { from, to } = localPeriodBounds('2026-12-31', 'range', '2027-01-02')!
    expect([localDateString(new Date(from)), localDateString(new Date(to))]).toEqual(['2026-12-31', '2027-01-03'])
    expect(periodLabel(from, to)).toBe('31/12/2026 a 02/01/2027')
    expect(exportFileName(from, to, 'md', 'relatorio-da-sessao')).toBe('relatorio-da-sessao-2026-12-31-a-2027-01-02.md')
    expect(localPeriodBounds('2026-12-23', 'range', '2026-12-22')).toBeNull()
    expect(localPeriodBounds('2026-12-23', 'range', '2026-12-32')).toBeNull()
    expect(localPeriodBounds('2026-12-23', 'range', '')).toBeNull()
  })

  it('formata o tempo ativo', () => {
    expect(formatActiveTime(30_000)).toBe('menos de 1 min')
    expect(formatActiveTime(12 * 60_000)).toBe('12 min')
    expect(formatActiveTime(65 * 60_000)).toBe('1 h 05 min')
  })

  it('lista só o que chama atenção', () => {
    const base = { responsible: 'Ana', sessions: 2, interactions: 4, active_ms: 0, wall_ms: 0, open: 0, interrupted: 0, idle: 0, agents: [] }
    expect(personAlerts(base)).toEqual([])
    expect(personAlerts({ ...base, open: 1, interrupted: 2, idle: 1 })).toHaveLength(3)
  })
})
