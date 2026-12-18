import { describe, expect, it } from 'vitest'
import { applyAccountEntry, applyDiscoveredCatalog, describeAccountListStatus, describeModelListStatus, isModelAvailable, modelOption, modelSwitchOffer, modelUpgrade } from './agent-model-overlay'
import { getEffortLevels, type AgentDefinition } from './agent-launch-options'

const AGENTES: AgentDefinition[] = [
  {
    id: 'claude',
    command: 'claude',
    label: 'Claude',
    models: ['opus', 'sonnet', 'haiku'],
    effortLevels: ['low', 'medium', 'high', 'max'],
  },
  {
    id: 'codex',
    command: 'codex',
    label: 'Codex',
    models: ['gpt-5.6-sol'],
    effortLevels: { 'gpt-5.6-sol': ['low', 'high'] },
  },
  {
    id: 'gemini',
    command: 'gemini',
    label: 'Gemini',
    models: ['gemini-3-pro-preview'],
    effortLevels: null,
  },
]

describe('applyDiscoveredCatalog', () => {
  it('devolve a lista fixa quando não há nada descoberto', () => {
    // O menu nunca abre vazio: é a garantia que motivou a feature.
    expect(applyDiscoveredCatalog(AGENTES, null)).toEqual(AGENTES)
    expect(applyDiscoveredCatalog(AGENTES, {})).toEqual(AGENTES)
  })

  it('substitui os modelos do agente descoberto', () => {
    const agentes = applyDiscoveredCatalog(AGENTES, {
      claude: { models: ['opus', 'sonnet', 'haiku', 'fable', 'opusplan'] },
    })

    expect(agentes[0].models).toEqual(['opus', 'sonnet', 'haiku', 'fable', 'opusplan'])
  })

  it('mantém na lista fixa os agentes que não foram descobertos', () => {
    // Caso real: o Gemini falha por elegibilidade da conta enquanto os outros
    // respondem — ele não pode ficar sem opção nenhuma.
    const agentes = applyDiscoveredCatalog(AGENTES, { claude: { models: ['fable'] } })

    expect(agentes[2].models).toEqual(['gemini-3-pro-preview'])
  })

  it('ignora uma lista descoberta vazia', () => {
    // Vazio significa "não descobri", não "não há modelos".
    const agentes = applyDiscoveredCatalog(AGENTES, { claude: { models: [] } })

    expect(agentes[0].models).toEqual(['opus', 'sonnet', 'haiku'])
  })

  it('usa os níveis de esforço descobertos por modelo', () => {
    const agentes = applyDiscoveredCatalog(AGENTES, {
      codex: {
        models: ['gpt-5.6-sol', 'gpt-5.6-luna'],
        effortLevels: {
          'gpt-5.6-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
          'gpt-5.6-luna': ['low', 'medium', 'high', 'xhigh', 'max'],
        },
      },
    })

    expect(agentes[1].effortLevels).toEqual({
      'gpt-5.6-sol': ['low', 'medium', 'high', 'xhigh', 'max', 'ultra'],
      'gpt-5.6-luna': ['low', 'medium', 'high', 'xhigh', 'max'],
    })
  })

  it('mantém o esforço fixo quando a descoberta traz só os modelos', () => {
    const agentes = applyDiscoveredCatalog(AGENTES, { claude: { models: ['fable'] } })

    expect(agentes[0].effortLevels).toEqual(['low', 'medium', 'high', 'max'])
  })

  it('descarta níveis de esforço que o app não sabe transformar em flag', () => {
    const agentes = applyDiscoveredCatalog(AGENTES, {
      codex: {
        models: ['gpt-novo'],
        effortLevels: { 'gpt-novo': ['low', 'turbo-quantico', 'high'] },
      },
    })

    expect(agentes[1].effortLevels).toEqual({ 'gpt-novo': ['low', 'high'] })
  })

  it('não altera os objetos originais', () => {
    // O catálogo fixo é um módulo compartilhado: mutá-lo vazaria a descoberta
    // de uma sessão para todo o resto do app.
    const copia = structuredClone(AGENTES)
    applyDiscoveredCatalog(AGENTES, { claude: { models: ['fable'] } })

    expect(AGENTES).toEqual(copia)
  })

  it('ignora entradas para agentes que não existem', () => {
    const agentes = applyDiscoveredCatalog(AGENTES, {
      inexistente: { models: ['x'] },
    })

    expect(agentes.map((agente) => agente.id)).toEqual(['claude', 'codex', 'gemini'])
  })
})

describe('describeModelListStatus', () => {
  const AGORA = Date.parse('2026-11-17T12:00:00.000Z')

  it('não diz nada enquanto a primeira rodada não terminou', () => {
    expect(describeModelListStatus(undefined, AGORA)).toBeNull()
  })

  it('lista da CLI diz há quanto tempo foi atualizada', () => {
    expect(
      describeModelListStatus({ origem: 'descoberta', motivo: null, discoveredAt: '2026-11-17T10:00:00.000Z' }, AGORA),
    ).toBe('Lista da CLI, atualizada há 2 h.')
  })

  it('cache mostra a data da última consulta que deu certo e o motivo da falha', () => {
    expect(
      describeModelListStatus(
        { origem: 'cache', motivo: 'claude não encontrado no PATH.', discoveredAt: '2026-11-16T12:00:00.000Z' },
        AGORA,
      ),
    ).toBe('Lista guardada da última consulta há 1 d (claude não encontrado no PATH).')
  })

  it('lista fixa explica por que a CLI não a trocou', () => {
    expect(
      describeModelListStatus(
        { origem: 'fixa', motivo: 'a CLI do Gemini não lista modelos fora do modo interativo', discoveredAt: null },
        AGORA,
      ),
    ).toBe('Lista fixa do app (a CLI do Gemini não lista modelos fora do modo interativo).')
  })
})

describe('versão real, rótulos e sucessores', () => {
  const claude = {
    models: ['opus', 'fable'],
    labels: { opus: 'Opus 5.5', fable: 'Fable 5.2' },
    resolved: { opus: 'claude-opus-5-5', fable: 'claude-fable-5-2' },
    fastModels: ['opus'],
    defaultLabel: 'Opus 5.5',
  }
  const codex = {
    models: ['gpt-6.3-astra', 'gpt-5.6-sol'],
    labels: { 'gpt-6.3-astra': 'GPT-6.3-Astra', 'gpt-5.6-sol': 'GPT-5.6-Sol' },
    fastModels: ['gpt-6.3-astra'],
    upgrades: { 'gpt-5.6-sol': { model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' } },
    defaultLabel: 'GPT-6.3-Astra',
  }

  it('leva ao agente os rótulos, o padrão, o fast e os sucessores descobertos', () => {
    const [c, x] = applyDiscoveredCatalog(AGENTES, { claude, codex })
    expect(c.modelLabels).toEqual(claude.labels)
    expect(c.defaultModelLabel).toBe('Opus 5.5')
    expect(c.fastModels).toEqual(['opus'])
    expect(x.modelUpgrades).toEqual(codex.upgrades)
    expect(x.fastModels).toEqual(['gpt-6.3-astra'])
  })

  it('a lista da conta escolhida vence a global só para aquele agente', () => {
    const global = applyDiscoveredCatalog(AGENTES, { claude })
    const conta = applyAccountEntry(global, 'codex', { models: ['gpt-6-luna'], labels: { 'gpt-6-luna': 'GPT-6-Luna' } })
    expect(conta.find((a) => a.id === 'codex')?.models).toEqual(['gpt-6-luna'])
    expect(conta.find((a) => a.id === 'claude')?.models).toEqual(['opus', 'fable'])
    expect(applyAccountEntry(global, 'codex', null)).toBe(global)
  })

  it('o rótulo mostra o apelido com a versão; o Codex mostra o nome e o slug embaixo', () => {
    const [c, x] = applyDiscoveredCatalog(AGENTES, { claude, codex })
    expect(modelOption(c, '')).toEqual({ value: '', label: 'Padrão · Opus 5.5', description: 'O recomendado pela CLI; muda sozinho quando ela atualiza' })
    expect(modelOption(c, 'opus')).toEqual({ value: 'opus', label: 'opus · Opus 5.5', description: 'claude-opus-5-5' })
    expect(modelOption(x, 'gpt-6.3-astra')).toEqual({ value: 'gpt-6.3-astra', label: 'GPT-6.3-Astra', description: 'gpt-6.3-astra' })
    expect(modelOption(AGENTES[2], 'gemini-3-pro-preview')).toEqual({ value: 'gemini-3-pro-preview', label: 'gemini-3-pro-preview' })
  })

  it('diz se o modelo está na conta e qual é o sucessor de quem sai de linha', () => {
    const [, x] = applyDiscoveredCatalog(AGENTES, { codex })
    expect(isModelAvailable(x, '')).toBe(true)
    expect(isModelAvailable(x, 'gpt-6.3-astra')).toBe(true)
    expect(isModelAvailable(x, 'gpt-6.1-sol')).toBe(false)
    expect(modelUpgrade(x, 'gpt-5.6-sol')).toEqual({ model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' })
    expect(modelUpgrade(x, 'gpt-6.3-astra')).toBeNull()
  })
})

describe('modelSwitchOffer: o que perguntar antes de abrir', () => {
  const codex = {
    models: ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'],
    labels: { 'gpt-6.2-sol': 'GPT-6.2-Sol' },
    // Herdado da lista anterior: o gpt-5.6-sol já saiu, e o Codex tinha indicado o sucessor.
    upgrades: { 'gpt-5.6-sol': { model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' } },
  }

  it('não pergunta quando o modelo está na conta, é o Padrão ou a lista da conta é desconhecida', () => {
    expect(modelSwitchOffer(codex, 'gpt-6-luna')).toBeNull()
    expect(modelSwitchOffer(codex, '')).toBeNull()
    expect(modelSwitchOffer(null, 'gpt-5.6-sol')).toBeNull()
  })

  it('sugere o sucessor que a CLI indicou', () => {
    expect(modelSwitchOffer(codex, 'gpt-5.6-sol')).toEqual({ model: 'gpt-5.6-sol', suggestion: 'gpt-6.2-sol', suggestionLabel: 'GPT-6.2-Sol' })
  })

  it('sem sucessor indicado, sugere o da mesma família; sem família, o Padrão', () => {
    expect(modelSwitchOffer(codex, 'gpt-5.6-luna')?.suggestion).toBe('gpt-6-luna')
    expect(modelSwitchOffer({ models: ['opus', 'fable'], labels: { opus: 'Opus 5.5' } }, 'claude-opus-4-6')).toEqual({ model: 'claude-opus-4-6', suggestion: 'opus', suggestionLabel: 'opus · Opus 5.5' })
    expect(modelSwitchOffer(codex, 'gpt-5.6-terra')).toEqual({ model: 'gpt-5.6-terra', suggestion: '', suggestionLabel: 'Padrão' })
  })
})

describe('describeAccountListStatus', () => {
  it('diz que a lista é desta conta e quando foi lida', () => {
    const agora = Date.parse('2026-12-18T10:00:00.000Z')
    expect(describeAccountListStatus('2026-12-18T10:00:00.000Z', agora)).toBe('Lista desta conta, atualizada agora.')
    expect(describeAccountListStatus('2026-12-18T07:00:00.000Z', agora)).toMatch(/^Lista desta conta, atualizada há .+\.$/)
    expect(describeAccountListStatus(undefined, agora)).toBe('Lista desta conta.')
  })
})

describe('esforço do Padrão com a lista descoberta', () => {
  it('lista guardada sem o esforço do Padrão: ele volta à lista fixa do agente', () => {
    const [claude] = applyDiscoveredCatalog(AGENTES, { claude: { models: ['opus'], effortLevels: { opus: ['low', 'high'] } } })
    expect(getEffortLevels(claude, '')).toEqual(['low', 'medium', 'high', 'max'])
    expect(getEffortLevels(claude, 'opus')).toEqual(['low', 'high'])
  })

  it('com o esforço do Padrão descoberto, vale o descoberto', () => {
    const [claude] = applyDiscoveredCatalog(AGENTES, { claude: { models: ['opus'], effortLevels: { '': ['low', 'max'], opus: ['low'] } } })
    expect(getEffortLevels(claude, '')).toEqual(['low', 'max'])
  })
})
