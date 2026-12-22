import { afterEach, describe, expect, it } from 'vitest'
import { DEFAULT_LOCALE, setLocale } from '../../i18n/i18n-store'
import type { AgentUsageAccount, AgentUsageDashboard, AgentUsageMetric, AgentUsageProvider, AgentUsageSample } from './agent-usage'
import { describeAge, describeMeter, describeUsageAccount, describeUsageBoard, describeWhen, windowName } from './usage-view'

// Hora local de propósito: a tela fala na hora de quem olha. Segunda, 21/12/2026, 16h.
const AGORA = new Date(2026, 11, 21, 16, 0).getTime()
const em = (dia: number, hora: number, minuto = 0) => new Date(2026, 11, dia, hora, minuto).getTime()
const iso = (at: number) => new Date(at).toISOString()

const janela = (label: string, livre: number, resetAt: number | null = em(21, 18, 20), extra: Partial<AgentUsageMetric> = {}): AgentUsageMetric => ({
  key: label,
  label,
  used: 100 - livre,
  limit: 100,
  remaining: livre,
  unit: '%',
  precision: 'reported',
  resetAt: resetAt === null ? null : iso(resetAt),
  ...extra,
})
const amostra = (metrics: AgentUsageMetric[], at = AGORA - 60_000, extra: Partial<AgentUsageSample> = {}): AgentUsageSample => ({
  id: `s-${at}`,
  accountId: 'x',
  status: metrics.length ? 'current' : 'error',
  sourceKind: 'live-query',
  sourceLabel: 'teste',
  sourceCommand: null,
  sourceUrl: null,
  collectedAt: iso(at),
  metrics,
  observedIdentityKey: null,
  observedIdentityDisplay: null,
  errorMessage: null,
  metadata: { plan: 'plus' },
  ...extra,
})
const conta = (id: string, latest: AgentUsageSample | null, extra: Partial<AgentUsageAccount> = {}): AgentUsageAccount => ({
  id,
  providerId: 'codex',
  label: id,
  identityKey: id,
  identityDisplay: `${id}@exemplo.com`,
  identitySource: 'cli',
  createdAt: iso(0),
  updatedAt: iso(0),
  ownLogin: true,
  logins: [{ id, label: id, ownLogin: true, loggedOut: false }],
  availability: { state: 'available', message: null },
  latestSample: latest,
  lastKnownSample: latest?.metrics.length ? latest : null,
  ...extra,
})
const ferramenta = (id: string, capability: AgentUsageProvider['usageSource']['capability'] = 'available'): AgentUsageProvider => ({
  id,
  name: `${id} CLI`,
  provider: id,
  command: id,
  detected: true,
  version: '1',
  usageSource: { kind: 'live-query', label: id, docsUrl: null, limitation: `limitação de ${id}`, capability },
})
const FERRAMENTAS = [ferramenta('codex'), ferramenta('claude'), ferramenta('gemini', 'interactive-only'), ferramenta('openia')]
const quadro = (accounts: AgentUsageAccount[], query = '') =>
  describeUsageBoard({ ok: true, providers: FERRAMENTAS, accounts } as AgentUsageDashboard, AGORA, query)
const ver = (account: AgentUsageAccount) => describeUsageAccount(account, ferramenta(account.providerId), AGORA)

afterEach(() => setLocale(DEFAULT_LOCALE, null))

describe('tempo em linguagem comum', () => {
  it('diz quando volta como se fala', () => {
    expect(describeWhen(AGORA + 25 * 60_000, AGORA)).toBe('em 25 min')
    expect(describeWhen(em(21, 18, 20), AGORA)).toBe('às 18h20')
    expect(describeWhen(em(22, 9), AGORA)).toBe('amanhã às 9h')
    expect(describeWhen(em(22, 1), AGORA)).toBe('amanhã à 1h')
    expect(describeWhen(em(24, 14, 5), AGORA)).toBe('quinta às 14h05')
    expect(describeWhen(em(20, 11), AGORA)).toBe('ontem às 11h')
    expect(describeWhen(em(30, 8), AGORA)).toMatch(/^em 30 de dez/)
  })

  it('diz a idade do número por extenso', () => {
    expect([10_000, 12 * 60_000, 60 * 60_000, 5 * 3_600_000].map((ms) => describeAge(AGORA - ms, AGORA))).toEqual([
      'agora há pouco',
      'há 12 min',
      'há 1 hora',
      'há 5 horas',
    ])
    expect(describeAge(em(1, 12), AGORA)).toBe('há 20 dias')
    expect(describeAge(AGORA + 60_000, AGORA), 'relógio que voltou não vira idade negativa').toBe('agora há pouco')
  })

  it('segue o idioma do app', () => {
    setLocale('en', null)
    expect(describeWhen(em(22, 9), AGORA)).toMatch(/^tomorrow at 9:00\sAM$/)
    expect(ver(conta('a', amostra([janela('Janela de 5 horas', 62)]))).meters[0]).toMatchObject({ name: '5 hours', text: '62% left' })
  })
})

describe('uma janela', () => {
  it('as CLIs dão nomes diferentes à mesma janela, e a tela usa um só', () => {
    const nomes = ['Janela de 5 horas', 'Últimas 5 h', 'Janela semanal', 'Janela de 7 dias', 'Últimos 7 dias', 'Janela de 3 dias', 'Janela semanal · gpt-reserve']
    expect(nomes.map(windowName)).toEqual(['5 horas', '5 horas', 'Semana', 'Semana', 'Semana', '3 dias', 'Semana · gpt-reserve'])
  })

  it('mostra quanto sobra e quando renova; a que acabou diz quando volta', () => {
    expect(describeMeter(janela('Janela de 5 horas', 62), AGORA)).toMatchObject({ left: 62, text: '62% livre', when: 'renova às 18h20', tone: 'ok' })
    expect(describeMeter(janela('Janela de 5 horas', 12), AGORA)).toMatchObject({ tone: 'warn' })
    expect(describeMeter(janela('Janela de 5 horas', 0), AGORA)).toMatchObject({ left: 0, when: 'volta às 18h20', tone: 'spent' })
    expect(describeMeter(janela('Janela de 5 horas', 0.4), AGORA).text, 'resto de menos de 1% ainda não acabou').toBe('1% livre')
  })

  it('a que renovou depois da medição perde o número: 0% de ontem não diz nada de hoje', () => {
    expect(describeMeter(janela('Janela de 5 horas', 0, em(20, 11)), AGORA)).toMatchObject({
      left: null,
      text: 'já renovou',
      when: 'renovou ontem às 11h',
      tone: 'unknown',
    })
  })

  it('saldo em dinheiro, inclusive devedor', () => {
    const saldo = (used: number, remaining: number) =>
      describeMeter({ ...janela('Créditos da conta', 0, null), used, limit: 5, remaining, unit: 'US$' }, AGORA)
    expect(saldo(1, 4)).toMatchObject({ name: 'Saldo', text: 'US$ 4,00 de US$ 5,00', left: 80, when: null })
    expect(saldo(5, 0)).toMatchObject({ text: 'US$ 0,00 de US$ 5,00', left: 0, tone: 'spent' })
    expect(saldo(5.52, -0.52)).toMatchObject({ text: 'devendo US$ 0,52', left: 0, tone: 'spent' })
  })
})

describe('a situação de uma conta', () => {
  it('vale a janela mais apertada', () => {
    expect(ver(conta('a', amostra([janela('Janela de 5 horas', 90), janela('Janela semanal', 15)])))).toMatchObject({
      situation: 'near',
      left: 15,
      label: 'Perto do limite',
    })
    expect(ver(conta('a', amostra([janela('Janela de 5 horas', 90), janela('Janela semanal', 0, em(24, 14))])))).toMatchObject({
      situation: 'spent',
      label: 'Acabou · volta quinta às 14h',
    })
  })

  it('número velho não parece atual: a idade toma o lugar da situação', () => {
    const velha = ver(conta('a', amostra([janela('Janela de 5 horas', 88, em(1, 17)), janela('Janela semanal', 77, em(4, 9))], em(1, 12))))
    expect(velha).toMatchObject({ situation: 'old', label: 'Medido há 20 dias', left: null, tone: 'unknown' })
  })

  it('a semana que acabou continua acabada, por mais velho que seja o número, até a hora de renovar', () => {
    expect(ver(conta('a', amostra([janela('Janela semanal', 0, em(23, 9))], em(21, 6))))).toMatchObject({ situation: 'spent' })
    expect(ver(conta('a', amostra([janela('Janela semanal', 0, em(20, 9))], em(19, 6))))).toMatchObject({ situation: 'old' })
  })

  it('a falha de agora não apaga o último número bom, e explica com calma', () => {
    const boa = amostra([janela('Janela de 5 horas', 62)], AGORA - 20 * 60_000)
    const falha = amostra([], AGORA - 2 * 60_000, { id: 'f', errorMessage: 'stream disconnected' })
    const semRede = conta('a', falha, { lastKnownSample: boa, availability: { state: 'network-disabled', message: 'Sem rede.' } })
    expect(ver(semRede)).toMatchObject({ situation: 'free', left: 62, age: 'há 20 min', problem: 'Não deu para atualizar há 2 min: Sem rede.' })
    const generica = conta('b', falha, { availability: { state: 'query-failed', message: 'genérico' } })
    expect(ver(generica).problem).toMatch(/stream disconnected$/)
  })

  it('limite de um modelo só não decide a conta', () => {
    const view = ver(conta('a', amostra([janela('Janela de 5 horas', 80), janela('Janela semanal · reserva', 0, null, { scope: 'model' })])))
    expect(view).toMatchObject({ situation: 'free', left: 80 })
    expect(view.otherMeters.map((meter) => meter.name)).toEqual(['Semana · reserva'])
  })

  it('o login do sistema aparece pelo e-mail, não por "Conta desta máquina"', () => {
    const doSistema = (identityDisplay: string | null) => ver(conta('s', null, { label: 'Conta desta máquina', identityDisplay }))
    expect(doSistema('ana@exemplo.com')).toMatchObject({ name: 'ana@exemplo.com', detail: 'login deste computador' })
    expect(doSistema(null)).toMatchObject({ name: 'Login deste computador', detail: null })
  })

  it('não repete a ferramenta no nome de quem já a escreveu', () => {
    expect(ver(conta('Codex pessoal', null)).fullName).toBe('Codex pessoal')
    expect(ver(conta('trabalho', null)).fullName).toBe('Codex · trabalho')
  })
})

describe('a tela inteira', () => {
  const livre = (id: string, sobra: number, extra: Partial<AgentUsageAccount> = {}) =>
    conta(id, amostra([janela('Janela de 5 horas', sobra), janela('Janela semanal', 90, em(24, 14))]), extra)

  it('destaca a que tem mais sobra, medida há pouco, e a melhor de cada outra ferramenta', () => {
    const view = quadro([
      livre('pouca', 30),
      livre('muita', 85),
      conta('velha', amostra([janela('Janela de 5 horas', 100, null)], em(1, 12))),
      livre('claude-a', 40, { providerId: 'claude' }),
      livre('claude-b', 55, { providerId: 'claude' }),
    ])
    expect(view.best?.name).toBe('muita')
    expect(view.others.map((item) => item.name)).toEqual(['claude-b'])
  })

  it('o saldo pago por uso só é a melhor conta quando não sobra assinatura', () => {
    const creditos = { ...janela('Créditos', 99, null), unit: 'US$', used: 0.1, limit: 10, remaining: 9.9 }
    const saldo = conta('openia', amostra([creditos]), { providerId: 'openia' })
    expect(quadro([saldo, livre('codex', 25)]).best?.name).toBe('codex')
    expect(quadro([saldo]).best?.name).toBe('openia')
  })

  it('com todas acabadas, diz qual volta primeiro', () => {
    const acabou = (id: string, volta: number) => conta(id, amostra([janela('Janela de 5 horas', 0, volta)]))
    const view = quadro([acabou('tarde', em(21, 22)), acabou('cedo', em(21, 17))])
    expect(view.best).toBeNull()
    expect([view.why, view.firstBack?.name]).toEqual(['spent', 'cedo'])

    // Com uma ainda por medir, não dá para dizer que acabaram todas.
    const comVelha = quadro([acabou('cedo', em(21, 17)), conta('velha', amostra([janela('Janela de 5 horas', 70, null)], em(1, 12)))])
    expect([comVelha.why, comVelha.firstBack]).toEqual(['unmeasured', null])
  })

  it('separa o que precisa da pessoa e ordena o resto da mais livre para a que acabou', () => {
    const view = quadro([
      conta('acabou', amostra([janela('Janela de 5 horas', 0)])),
      conta('sair', amostra([], AGORA, { status: 'unavailable' }), { availability: { state: 'auth-required', message: 'x' } }),
      conta('velha', amostra([janela('Janela de 5 horas', 70, null)], em(1, 12))),
      livre('livre', 60),
    ])
    expect(view.needsYou.map((item) => item.name)).toEqual(['sair'])
    expect(view.tools.map((tool) => [tool.name, tool.accounts.map((item) => item.name)])).toEqual([['Codex', ['livre', 'velha', 'acabou']]])
  })

  it('o Gemini diz uma vez que não informa o limite, sem virar conta com problema', () => {
    const view = quadro([conta('g', null, { providerId: 'gemini' }), livre('a', 50)])
    expect(view.notes).toEqual(['O Gemini só mostra o limite dentro da própria conversa (/stats model).'])
    expect(view.total).toBe(1)
    expect(view.needsYou).toEqual([])
  })

  it('a busca acha por nome, e-mail, plano e login repetido, sem acento nem caixa', () => {
    const doisLogins = [
      { id: 'p', label: 'pessoal', ownLogin: true, loggedOut: false },
      { id: 'p2', label: 'reserva antiga', ownLogin: true, loggedOut: false },
    ]
    const contas = [livre('Estúdio', 50), livre('pessoal', 40, { logins: doisLogins })]
    const achadas = (query: string) => quadro(contas, query).tools.flatMap((tool) => tool.accounts.map((item) => item.name))
    expect(achadas('ESTUDIO')).toEqual(['Estúdio'])
    expect(achadas('reserva')).toEqual(['pessoal'])
    expect(achadas('codex plus')).toHaveLength(2)
    expect(achadas('nada')).toEqual([])
    expect(quadro(contas, 'nada').best?.name, 'a busca não muda a recomendação').toBe('Estúdio')
  })
})
