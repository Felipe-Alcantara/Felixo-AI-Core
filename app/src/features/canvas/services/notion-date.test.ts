import { afterAll, describe, expect, it } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { formatShortDate } from './notion-date'

const fusoOriginal = process.env.TZ

afterAll(() => {
  if (fusoOriginal === undefined) delete process.env.TZ
  else process.env.TZ = fusoOriginal
  setLocale('pt-BR')
})

describe.each(['America/Sao_Paulo', 'UTC'])('prazo do Notion no fuso %s', (fuso) => {
  it('data só com dia não muda de dia', () => {
    process.env.TZ = fuso
    setLocale('pt-BR')
    expect(formatShortDate('2026-01-15')).toBe('15/01/2026')
    setLocale('en')
    expect(formatShortDate('2026-01-15')).toBe('Jan 15, 2026')
  })

  it('data com hora continua sendo um instante', () => {
    process.env.TZ = fuso
    setLocale('pt-BR')
    expect(formatShortDate('2026-01-15T01:00:00.000Z')).toBe(fuso === 'UTC' ? '15/01/2026' : '14/01/2026')
  })
})

it('texto que não é data volta como veio', () => {
  expect(formatShortDate('sem data')).toBe('sem data')
})
