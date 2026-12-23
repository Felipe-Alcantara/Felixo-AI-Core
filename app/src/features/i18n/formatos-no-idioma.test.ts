import { afterEach, describe, expect, it } from 'vitest'
import { formatUsd as formatCloudUsd } from '../canvas/services/claude-api-conversation'
import { formatProviderSwitchDeadline, formatProviderSwitchDetails } from '../chat/services/provider-switch'
import { formatAgentUsageDate, formatAgentUsageNumber } from '../shared/agent-usage/agent-usage'
import { formatBrl, formatCny, formatUsd } from '../shared/agent-usage/ai-pricing'
import { setLocale, type AppLocale } from './i18n-store'

afterEach(() => setLocale('pt-BR', null))

// 22/12/2026 às 21:05 no fuso de quem roda o teste.
const quando = new Date(2026, 11, 22, 21, 5).toISOString()
const custo = { kind: 'cost', spentUsd: 1234.5, capUsd: 0.004 } as unknown as Parameters<typeof formatProviderSwitchDetails>[0]

/** O texto exato: em português é o de antes destes formatos seguirem o idioma, com os mesmos espaços. */
const ESPERADO: Record<AppLocale, string[]> = {
  'pt-BR': ['US$ 0,04', 'US$ 1.234,50', 'R$ 5,50', '¥ 6,00', '1.234,5 min', '22/12/2026, 21:05', 'US$ 0,00', 'US$ 0,0021', 'US$ 1234,50', '21:05', 'US$ 1234,50', 'US$ 0,0040'],
  en: ['US$ 0.04', 'US$ 1,234.50', 'R$ 5.50', '¥ 6.00', '1,234.5 min', '12/22/26, 9:05 PM', 'US$ 0.00', 'US$ 0.0021', 'US$ 1234.50', '09:05 PM', 'US$ 1234.50', 'US$ 0.0040'],
}

describe('números, dinheiro e datas na tela', () => {
  it.each(['pt-BR', 'en'] as const)('em %s', (locale) => {
    setLocale(locale, null)
    const [usd, milhar, brl, cny, numero, data, zero, fracao, semMilhar, hora, gasto, teto] = ESPERADO[locale]
    expect([formatUsd(0.04), formatUsd(1234.5), formatBrl(1, { brlPerUsd: 5.5 }), formatCny(6)]).toEqual([usd, milhar, brl, cny])
    expect(formatAgentUsageNumber(1234.5, 'min')).toBe(numero)
    expect(formatAgentUsageDate(quando)).toBe(data)
    expect([formatCloudUsd(0), formatCloudUsd(0.0021), formatCloudUsd(1234.5)]).toEqual([zero, fracao, semMilhar])
    expect(formatProviderSwitchDeadline(quando, Date.parse(quando))).toContain(hora)
    expect(formatProviderSwitchDetails(custo).join(' ')).toContain(gasto)
    expect(formatProviderSwitchDetails(custo).join(' ')).toContain(teto)
  })
})
