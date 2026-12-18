import { describe, expect, it } from 'vitest'
import { AGENTS } from '../../canvas/services/agent-launch-options'
import { applyDiscoveredCatalog } from '../../canvas/services/agent-model-overlay'
import { chatProviderModelOptions } from './chat-provider-models'

describe('chatProviderModelOptions', () => {
  const agents = applyDiscoveredCatalog(AGENTS, {
    claude: { models: ['opus', 'fable'], labels: { opus: 'Opus 5.5', fable: 'Fable 5.2' }, resolved: { opus: 'claude-opus-5-5' }, defaultLabel: 'Opus 5.5' },
    codex: { models: ['gpt-6.3-astra'], labels: { 'gpt-6.3-astra': 'GPT-6.3-Astra' } },
  })

  it('o chat usa a mesma lista e os mesmos rótulos do menu de agentes', () => {
    expect(chatProviderModelOptions('claude', agents).map((o) => o.label)).toEqual(['Padrão · Opus 5.5', 'opus · Opus 5.5', 'fable · Fable 5.2'])
    expect(chatProviderModelOptions('codex-app-server', agents).map((o) => o.value)).toEqual(['', 'gpt-6.3-astra'])
  })

  it('não inventa versão: nenhum rótulo antigo fixo sobra para o Claude', () => {
    const rotulos = chatProviderModelOptions('claude', AGENTS).map((o) => o.label).join(' ')
    expect(rotulos).not.toMatch(/4\.[56]/)
  })

  it('mantém o valor salvo visível mesmo fora da lista; o Gemini segue com a lista do chat', () => {
    expect(chatProviderModelOptions('claude', agents, 'sonnet').at(-1)).toEqual({ value: 'sonnet', label: 'sonnet', description: 'Fora da lista desta conta' })
    expect(chatProviderModelOptions('gemini', agents).map((o) => o.value)).toContain('gemini-2.5-flash')
  })
})
