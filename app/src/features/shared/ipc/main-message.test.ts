import { afterEach, describe, expect, it } from 'vitest'
import { setLocale } from '../../i18n/i18n-store'
import { createRequire } from 'node:module'
import { PT_BR } from '../../i18n/messages.pt-BR'
import { translateClaudeOption, translateMain, translateMainParts } from './main-message'

afterEach(() => setLocale('pt-BR'))

describe('mensagens do processo principal', () => {
  it('em pt-BR vale o texto recebido; em inglês, o código; código desconhecido fica no português', () => {
    const coded = { code: 'updater.downloading', params: { percent: 40 } }
    expect(translateMain('Baixando atualização (40%).', coded)).toBe('Baixando atualização (40%).')
    setLocale('en')
    expect(translateMain('Baixando atualização (40%).', coded)).toBe('Downloading update (40%).')
    expect(translateMain('Frase nova.', { code: 'nao.existe' })).toBe('Frase nova.')
    expect(translateMain('Erro do sistema.')).toBe('Erro do sistema.')
    expect(translateMainParts('a b', [{ text: 'Verificando atualizações.', code: 'updater.checking' }, { text: 'b' }]))
      .toBe('Checking for updates. b')
  })

  it('toda opção do Claude tem chave, com o mesmo português do processo principal', () => {
    const catalog = createRequire(import.meta.url)('../../../../electron/services/claude-config-catalog.cjs')
    const texts = PT_BR as Record<string, string>
    for (const option of catalog.describeOptions()) {
      expect(texts[`principal.claude.opcao.${option.key}`], option.key).toBe(option.label)
    }
    setLocale('en')
    const [theme] = catalog.describeOptions()
    expect(translateClaudeOption(theme).label).toBe('Claude theme')
  })
})
