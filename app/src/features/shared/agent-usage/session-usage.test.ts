import { describe, expect, it } from 'vitest'
import type { AgentUsageAccount, AgentUsageMetric, AgentUsageSessionReading } from './agent-usage'
import {
  AGENT_USAGE_STALE_MS,
  createWindowEstimator,
  describeAccountPart,
  describeSessionPart,
  formatTokens,
  pickAccountWindow,
} from './session-usage'

const agora = Date.parse('2026-12-01T12:00:00.000Z')
const iso = (minutosAtras: number) => new Date(agora - minutosAtras * 60_000).toISOString()

const janela = (key: string, label: string, used: number, scope?: 'model'): AgentUsageMetric => ({
  key,
  label,
  used,
  limit: 100,
  remaining: 100 - used,
  unit: '%',
  precision: 'percentage',
  resetAt: null,
  ...(scope ? { scope } : {}),
})

const leitura = (id: string, extra: Partial<AgentUsageSessionReading> = {}, tokens: number | null = 1000): AgentUsageSessionReading => ({
  ptySessionId: id,
  providerId: 'codex',
  accountId: 'c1',
  agentSessionId: 'x',
  source: 'codex-rollout',
  measuredAt: iso(0),
  session: {
    tokens: tokens === null ? null : { input: tokens, output: 0, cacheRead: 999_999, cacheWrite: null, reasoning: null, total: tokens },
    contextUsedPercent: null,
    contextWindowTokens: null,
    costUsdEquivalent: null,
    model: null,
    effort: null,
    fastMode: false,
  },
  accountWindows: [],
  ...extra,
})

const conta = (id: string, providerId: string, ownLogin: boolean, metrics: AgentUsageMetric[], measuredAt: string) =>
  ({ id, providerId, ownLogin, logins: [{ id, ownLogin }], latestSample: { metrics, collectedAt: measuredAt, metadata: {} } }) as unknown as AgentUsageAccount

describe('janela da conta do terminal', () => {
  it('usa a medição mais nova entre o painel e os agentes da mesma conta, a mais apertada primeiro e sem a reserva de um modelo', () => {
    const contas = [conta('c1', 'codex', true, [janela('primary', 'Últimas 5 h', 10)], iso(30))]
    const nova = leitura('outro-terminal', {
      measuredAt: iso(1),
      accountWindows: [janela('primary', 'Últimas 5 h', 42), janela('secondary', 'Últimos 7 dias', 71), janela('m', 'Reserva', 99, 'model')],
    })
    const escolhida = pickAccountWindow('codex', 'c1', contas, [nova, leitura('de-outra', { accountId: 'c2', accountWindows: [janela('primary', 'Últimas 5 h', 90)] })])
    expect(escolhida?.measuredAt).toBe(iso(1))
    expect(describeAccountPart(escolhida, agora).text).toBe('sem 71% · 5h 42%')
  })

  it('no login do sistema vale a conta sem pasta própria, só quando há uma', () => {
    const metrics = [janela('primary', 'Últimas 5 h', 20)]
    const contas = [conta('maquina', 'codex', false, metrics, iso(2)), conta('c1', 'codex', true, [], iso(1))]
    expect(pickAccountWindow('codex', null, contas, [])?.metrics).toEqual(metrics)
    // Linha antiga sem login neste computador nunca responde pelo terminal do login do sistema.
    const semLogin = { ...conta('manual', 'codex', false, [], iso(1)), logins: [] }
    expect(pickAccountWindow('codex', null, [semLogin, ...contas], [])?.metrics).toBe(metrics)
    expect(pickAccountWindow('codex', null, [semLogin], [])).toBeNull()
  })

  it('"não sei" nunca vira 0%: sem fonte é traço com motivo, velha é dita com a idade', () => {
    expect(describeAccountPart(null, agora, 'gemini')).toEqual({ text: 'cota indisponível', title: 'A Gemini CLI não publica a cota fora da sessão.', state: 'indisponivel', percent: null })
    expect(describeAccountPart(null, agora, 'codex')).toMatchObject({ text: '—', state: 'pendente' })
    const velha = describeAccountPart({ metrics: [janela('primary', 'Janela de 5 horas', 96)], measuredAt: new Date(agora - AGENT_USAGE_STALE_MS - 60_000).toISOString() }, agora)
    expect(velha).toMatchObject({ text: '5h 96% · há 11 min', state: 'antigo', percent: 96 })
    const saldo = describeAccountPart({ metrics: [{ ...janela('credits', 'Saldo', 0), used: null, limit: null, remaining: 4.5, unit: 'USD' }], measuredAt: iso(0) }, agora)
    expect(saldo.text).toBe('saldo US$ 4,50')
  })
})

describe('consumo da sessão', () => {
  it('formata tokens, contexto e custo equivalente', () => {
    expect([formatTokens(950), formatTokens(182_400), formatTokens(1_240_000)]).toEqual(['950 tok', '182 mil tok', '1,2 mi tok'])
    const claude = leitura('a', { providerId: 'claude' })
    claude.session = { ...claude.session, contextUsedPercent: 31.4, costUsdEquivalent: 4.12 }
    expect(describeSessionPart(claude, 'claude', agora)).toMatchObject({ context: 'ctx 31%', value: 'US$ 4,12 eq.', state: 'atual' })
    expect(describeSessionPart(leitura('b', {}, 182_400), 'codex', agora)).toMatchObject({ context: null, value: '182 mil tok' })
    expect(describeSessionPart(null, 'codex', agora)).toMatchObject({ value: '—', state: 'pendente' })
    expect(describeSessionPart(null, 'antigravity', agora)).toMatchObject({ value: '—', state: 'indisponivel' })
    expect(describeSessionPart(leitura('c', { measuredAt: iso(25) }), 'codex', agora)).toMatchObject({ state: 'antigo', age: 'há 25 min' })
  })
})

describe('estimativa da fatia da janela', () => {
  const comJanela = (id: string, used: number, tokens: number) => leitura(id, { accountWindows: [janela('primary', 'Últimas 5 h', used)] }, tokens)

  it('divide a alta da janela pelos tokens que cada agente gastou desde a alta anterior', () => {
    const estimar = createWindowEstimator()
    expect(estimar.observe('c1', 10, [comJanela('a', 10, 1000), comJanela('b', 10, 500)]).size).toBe(0)
    // Tokens crescem sem a janela mudar: nada a dividir ainda.
    expect(estimar.observe('c1', 10, [comJanela('a', 10, 4000), comJanela('b', 10, 1500)]).size).toBe(0)
    const fatias = estimar.observe('c1', 14, [comJanela('a', 14, 4000), comJanela('b', 14, 1500)])
    expect([fatias.get('a'), fatias.get('b')]).toEqual([3, 1])
    const depois = estimar.observe('c1', 16, [comJanela('a', 16, 4000), comJanela('b', 16, 2500)])
    expect([depois.get('a'), depois.get('b')]).toEqual([3, 3])
  })

  it('agente que chegou depois não leva a alta anterior; a virada da janela zera', () => {
    const estimar = createWindowEstimator()
    estimar.observe('c1', 10, [comJanela('a', 10, 100)])
    const comNovo = estimar.observe('c1', 12, [comJanela('a', 12, 200), comJanela('retomado', 12, 900_000)])
    expect([comNovo.get('a'), comNovo.get('retomado')]).toEqual([2, undefined])
    expect(estimar.observe('c1', 1, [comJanela('a', 1, 300)]).size).toBe(0)
  })

  it('com custo publicado divide pelo custo, e o contador que voltou a zero (/clear) conta o que já gastou de novo', () => {
    const comCusto = (id: string, costUsdEquivalent: number) => {
      const base = leitura(id, {}, null)
      return { ...base, session: { ...base.session, costUsdEquivalent } }
    }
    const estimar = createWindowEstimator()
    estimar.observe('c1', 10, [comCusto('a', 4), comCusto('b', 1)])
    const depois = estimar.observe('c1', 14, [comCusto('a', 7), comCusto('b', 2)])
    expect([depois.get('a'), depois.get('b')]).toEqual([3, 1])
    const limpo = estimar.observe('c1', 18, [comCusto('a', 1), comCusto('b', 5)])
    expect([limpo.get('a'), limpo.get('b')]).toEqual([4, 4])
  })

  it('alta sem token novo de agente do app não é atribuída a ninguém', () => {
    const estimar = createWindowEstimator()
    estimar.observe('c1', 10, [comJanela('a', 10, 100)])
    expect(estimar.observe('c1', 20, [comJanela('a', 20, 100)]).size).toBe(0)
    expect(estimar.observe('c1', 22, [comJanela('a', 22, 300)]).get('a')).toBe(2)
  })
})
