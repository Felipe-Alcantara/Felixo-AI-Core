import { describe, expect, it } from 'vitest'
import {
  AGENT_USAGE_OPEN_REUSE_MS,
  agentUsagePercent,
  formatAgentUsageAge,
  formatAgentUsageNumber,
  formatAgentUsageResetCreditStatus,
  formatAgentUsageResetCreditType,
  getAgentUsageLoginTerminal,
  getAgentUsageMeasuredAt,
  getAgentUsagePlan,
  getAgentUsageResetCredits,
  replaceAgentUsageAccount,
  shouldRefreshAgentUsageOnOpen,
  type AgentUsageAccount,
  type AgentUsageDashboard,
  type AgentUsageMetric,
  type AgentUsageSample,
} from './agent-usage'

function sample(
  status: AgentUsageSample['status'],
  metrics: AgentUsageSample['metrics'] = [],
): AgentUsageSample {
  return {
    id: `sample-${status}`,
    accountId: 'account-1',
    status,
    sourceKind: 'assisted-event',
    sourceLabel: 'Fonte oficial de teste',
    sourceCommand: null,
    sourceUrl: 'https://example.com/docs',
    collectedAt: '2026-08-28T12:00:00.000Z',
    metrics,
    observedIdentityKey: null,
    observedIdentityDisplay: null,
    errorMessage: null,
    metadata: {},
  }
}

function account(
  id: string,
  status: AgentUsageSample['status'] | null,
): AgentUsageAccount {
  const currentSample = status ? sample(status) : null
  return {
    id,
    providerId: 'codex',
    label: id,
    identityKey: null,
    identityDisplay: null,
    identitySource: null,
    createdAt: '2026-08-28T12:00:00.000Z',
    updatedAt: '2026-08-28T12:00:00.000Z',
    ownLogin: false,
    logins: [{ id, label: id, ownLogin: false, loggedOut: false }],
    availability: { state: 'available', message: null },
    latestSample: currentSample,
    lastKnownSample: currentSample?.metrics.length ? currentSample : null,
  }
}

describe('números', () => {
  it('keeps zero distinct from an unknown number', () => {
    expect(formatAgentUsageNumber(0, '%')).toBe('0 %')
    expect(formatAgentUsageNumber(null, '%')).toBe('—')
  })
})

describe('agentUsagePercent', () => {
  it('mede a barra pela escala publicada pela fonte', () => {
    expect(agentUsagePercent(metric({ used: 27, limit: 100 }))).toBe(27)
    expect(agentUsagePercent(metric({ used: 0, limit: 100 }))).toBe(0)
  })

  it('não desenha barra quando não existe limite conhecido', () => {
    expect(agentUsagePercent(metric({ used: 12, limit: null }))).toBeNull()
    expect(agentUsagePercent(metric({ used: null, limit: 100 }))).toBeNull()
    expect(agentUsagePercent(metric({ used: 5, limit: 0 }))).toBeNull()
  })

  it('não deixa a barra passar do fim quando a fonte reporta acima do limite', () => {
    expect(agentUsagePercent(metric({ used: 140, limit: 100 }))).toBe(100)
  })
})

describe('metadados da amostra', () => {
  it('separa o horário da medição do horário da leitura', () => {
    const measured = sample('stale', [])
    measured.metadata = { measuredAt: '2026-08-28T09:30:00.000Z' }

    expect(getAgentUsageMeasuredAt(measured)).toBe('2026-08-28T09:30:00.000Z')
    expect(getAgentUsageMeasuredAt(sample('current', []))).toBeNull()
  })

  it('lê o plano só quando a CLI informou', () => {
    const withPlan = sample('current', [])
    withPlan.metadata = { plan: 'plus' }

    expect(getAgentUsagePlan(withPlan)).toBe('plus')
    expect(getAgentUsagePlan(sample('current', []))).toBeNull()
    expect(getAgentUsagePlan(null)).toBeNull()
  })

  it('separa a contagem de resets dos detalhes individuais por conta', () => {
    const withCredits = sample('unavailable')
    withCredits.metadata = {
      statusDetails: {
        usageCredits: {
          availableCount: 3,
          credits: [
            {
              id: 'credit-1',
              resetType: 'codexRateLimits',
              title: 'Full reset',
              description: 'Crédito de teste',
              status: 'available',
              grantedAt: '2026-09-11T10:00:00.000Z',
              expiresAt: '2026-10-11T10:00:00.000Z',
            },
          ],
        },
      },
    }

    expect(getAgentUsageResetCredits(withCredits)).toEqual({
      availableCount: 3,
      credits: [
        {
          id: 'credit-1',
          resetType: 'codexRateLimits',
          title: 'Full reset',
          description: 'Crédito de teste',
          status: 'available',
          grantedAt: '2026-09-11T10:00:00.000Z',
          expiresAt: '2026-10-11T10:00:00.000Z',
        },
      ],
    })
    expect(formatAgentUsageResetCreditStatus('available')).toBe('Disponível')
    expect(formatAgentUsageResetCreditType('codexRateLimits')).toBe('Limites do Codex')
    expect(getAgentUsageResetCredits(sample('current'))).toBeNull()
  })

  describe('shouldRefreshAgentUsageOnOpen', () => {
    const now = Date.parse('2026-10-15T14:00:00.000Z')

    it('reaproveita uma coleta completa de menos de 5 min: o painel abre sem reconsultar', () => {
      expect(AGENT_USAGE_OPEN_REUSE_MS).toBe(5 * 60_000)
      expect(shouldRefreshAgentUsageOnOpen('2026-10-15T13:59:00.000Z', now)).toBe(false)
      expect(shouldRefreshAgentUsageOnOpen('2026-10-15T13:55:00.001Z', now)).toBe(false)
    })

    it('reconsulta a partir de 5 min', () => {
      expect(shouldRefreshAgentUsageOnOpen('2026-10-15T13:55:00.000Z', now)).toBe(true)
      expect(shouldRefreshAgentUsageOnOpen('2026-10-15T12:00:00.000Z', now)).toBe(true)
    })

    it('reconsulta sem coleta nesta execução do app ou com data ilegível', () => {
      expect(shouldRefreshAgentUsageOnOpen(null, now)).toBe(true)
      expect(shouldRefreshAgentUsageOnOpen(undefined, now)).toBe(true)
      expect(shouldRefreshAgentUsageOnOpen('ontem', now)).toBe(true)
    })

    it('reconsulta quando a coleta parece vir do futuro (relógio do sistema voltou)', () => {
      expect(shouldRefreshAgentUsageOnOpen('2026-10-15T14:01:00.000Z', now)).toBe(true)
    })
  })
})

function metric(
  values: Partial<AgentUsageMetric>,
): AgentUsageMetric {
  return {
    key: 'primary',
    label: 'Últimas 5 h',
    used: null,
    limit: null,
    remaining: null,
    unit: '%',
    precision: 'reported',
    resetAt: null,
    ...values,
  }
}

describe('formatAgentUsageAge', () => {
  const AGORA = Date.parse('2026-10-26T12:00:00.000Z')
  const atras = (ms: number) => new Date(AGORA - ms).toISOString()

  it.each([
    [30_000, 'agora há pouco'],
    [60_000, 'há 1 min'],
    [59 * 60_000, 'há 59 min'],
    [60 * 60_000, 'há 1 h'],
    [23 * 3_600_000 + 59 * 60_000, 'há 23 h'],
    [24 * 3_600_000, 'há 1 d'],
    [3 * 24 * 3_600_000, 'há 3 d'],
    [-5 * 60_000, 'agora há pouco'], // relógio do futuro: nunca "há -5 min"
  ])('%i ms atrás vira "%s"', (ms, esperado) => {
    expect(formatAgentUsageAge(atras(ms), AGORA)).toBe(esperado)
  })

  it('data ausente ou ilegível não vira idade inventada', () => {
    expect(formatAgentUsageAge(null, AGORA)).toBeNull()
    expect(formatAgentUsageAge(undefined, AGORA)).toBeNull()
    expect(formatAgentUsageAge('ontem à tarde', AGORA)).toBeNull()
  })
})

describe('getAgentUsageLoginTerminal', () => {
  const semSessao = (overrides: Partial<AgentUsageAccount>): AgentUsageAccount => ({
    ...account('conta-a', null),
    availability: { state: 'auth-required', message: 'Esta conta não está logada.' },
    logins: [{ id: 'conta-a', label: 'Conta A', ownLogin: overrides.ownLogin ?? false, loggedOut: true }],
    ...overrides,
  })

  it('Claude com pasta de login própria: abre `claude auth login` na conta, sem contexto do canvas', () => {
    expect(
      getAgentUsageLoginTerminal(semSessao({ providerId: 'claude', ownLogin: true, identityDisplay: 'ana@example.com' })),
    ).toEqual({
      command: 'claude',
      args: ['auth', 'login'],
      accountId: 'conta-a',
      providerId: 'claude',
      label: 'Entrar · Conta A',
      // `launcher` é o modo opaco: o `initialText` do canvas não é digitado dentro do fluxo de login.
      launchMode: 'launcher',
    })
  })

  it('Codex usa `codex login`', () => {
    expect(getAgentUsageLoginTerminal(semSessao({ providerId: 'codex', ownLogin: true }))?.args).toEqual(['login'])
  })

  it('a conta do login do sistema abre sem accountId (o main só aceita contas do cofre de perfis)', () => {
    const terminal = getAgentUsageLoginTerminal(semSessao({ providerId: 'claude', ownLogin: false }))

    expect(terminal).not.toBeNull()
    expect(terminal).not.toHaveProperty('accountId')
  })

  it('em conta com mais de um login, entra no que saiu, não no principal', () => {
    const doisLogins = semSessao({
      providerId: 'codex',
      ownLogin: true,
      logins: [
        { id: 'conta-a', label: 'Pessoal', ownLogin: true, loggedOut: false },
        { id: 'conta-b', label: 'Pessoal 2', ownLogin: true, loggedOut: true },
      ],
    })
    expect(getAgentUsageLoginTerminal(doisLogins, doisLogins.logins[1])).toMatchObject({ accountId: 'conta-b', label: 'Entrar · Pessoal 2' })
  })

  it('provedor sem comando de login conhecido não ganha botão (nem por nome herdado do Object)', () => {
    for (const providerId of ['gemini', 'openia', 'constructor', '__proto__', 'toString']) {
      expect(getAgentUsageLoginTerminal(semSessao({ providerId })), providerId).toBeNull()
    }
  })
})

describe('replaceAgentUsageAccount', () => {
  const conta = (id: string, used: number, logins = [id]) =>
    ({ id, providerId: 'claude', label: id, logins: logins.map((login) => ({ id: login })), latestSample: { metrics: [{ used }] } }) as unknown as AgentUsageAccount
  const usos = (dashboard: AgentUsageDashboard) => dashboard.accounts?.map((item) => item.latestSample?.metrics[0].used)

  it('troca só a conta avisada e mantém o resto do painel (o aviso chega por conta, não o painel inteiro)', () => {
    const other = conta('codex', 10)
    const dashboard: AgentUsageDashboard = { ok: true, providers: [], accounts: [conta('claude', 40), other], refreshedAt: 'r' }
    const next = replaceAgentUsageAccount(dashboard, conta('claude', 41))

    expect(usos(next)).toEqual([41, 10])
    expect(next.accounts?.[1]).toBe(other)
    expect(next.refreshedAt).toBe('r')
  })

  it('reconhece a conta por qualquer login dela, e uma conta nova entra no fim', () => {
    const dashboard: AgentUsageDashboard = { ok: true, accounts: [conta('a', 40, ['a', 'b'])] }

    expect(usos(replaceAgentUsageAccount(dashboard, conta('b', 41, ['b', 'a'])))).toEqual([41])
    expect(usos(replaceAgentUsageAccount(dashboard, conta('nova', 1)))).toEqual([40, 1])
  })

  it('dois logins que a rodada descobriu serem a mesma conta viram uma entrada só', () => {
    const dashboard: AgentUsageDashboard = { ok: true, accounts: [conta('a', 40), conta('outra', 5), conta('b', 41)] }

    expect(usos(replaceAgentUsageAccount(dashboard, conta('a', 42, ['a', 'b'])))).toEqual([42, 5])
  })
})
