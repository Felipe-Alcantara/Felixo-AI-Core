import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import type { ClaudeConfigOption } from '../../shared/types/claude-terminal-defaults'
import {
  CHOICE_CLAUDE_DEFAULT,
  CHOICE_INHERIT,
  changeForChoice,
  currentChoice,
  describeOrigin,
  formatClaudeDefault,
  groupClaudeOptions,
  groupOfClaudeOption,
  inheritLabel,
  optionOrigin,
  valueChoice,
} from './claude-terminal-defaults-view'

const theme: ClaudeConfigOption = {
  key: 'theme',
  label: 'Tema',
  source: 'settings',
  type: 'enum',
  options: [
    { value: 'dark', label: 'Escuro' },
    { value: 'light', label: 'Claro' },
  ],
  claudeDefault: 'dark',
  editable: true,
}
const verbose: ClaudeConfigOption = {
  key: 'verbose',
  label: 'Saída detalhada',
  source: 'settings',
  type: 'boolean',
  options: [
    { value: true, label: 'Ligado' },
    { value: false, label: 'Desligado' },
  ],
  claudeDefault: false,
  editable: true,
}

const state = {
  global: { theme: 'light' },
  accounts: { 'conta-b': { theme: 'dark', verbose: null } },
}

describe('padrão dos terminais do Claude (visão)', () => {
  it('mostra a escolha atual no escopo global e no da conta', () => {
    expect(currentChoice(state, { accountId: null }, theme)).toBe(valueChoice('light'))
    expect(currentChoice(state, { accountId: null }, verbose)).toBe(CHOICE_INHERIT)
    expect(currentChoice(state, { accountId: 'conta-b' }, theme)).toBe(valueChoice('dark'))
    expect(currentChoice(state, { accountId: 'conta-b' }, verbose)).toBe(CHOICE_CLAUDE_DEFAULT)
    expect(currentChoice(state, { accountId: 'conta-c' }, theme)).toBe(CHOICE_INHERIT)
  })

  it('diz de onde vem o valor', () => {
    expect(optionOrigin(state, { accountId: 'conta-b' }, theme)).toBe('account')
    expect(optionOrigin(state, { accountId: 'conta-b' }, verbose)).toBe('claude')
    expect(optionOrigin(state, { accountId: 'conta-c' }, theme)).toBe('app')
    expect(optionOrigin(state, { accountId: null }, verbose)).toBe('claude')
  })

  it('opção com padrão do app: a origem e o rótulo valem para cada combinação', () => {
    const chrome: ClaudeConfigOption = { ...verbose, key: 'chrome', label: 'Claude in Chrome', claudeDefault: null, appDefault: true }
    const app = { accountId: null }
    const conta = { accountId: 'conta-b' }
    const vazio = { global: {}, accounts: {} }
    const desligado = { global: { chrome: false }, accounts: {} }
    const excecao = { global: {}, accounts: { 'conta-b': { chrome: true } } }
    const doClaude = { global: {}, accounts: { 'conta-b': { chrome: null } } }

    expect(optionOrigin(vazio, app, chrome)).toBe('app-default')
    expect(optionOrigin(vazio, conta, chrome)).toBe('app-default')
    expect(optionOrigin(desligado, app, chrome)).toBe('app')
    expect(optionOrigin(desligado, conta, chrome)).toBe('app')
    expect(optionOrigin(excecao, conta, chrome)).toBe('account')
    expect(optionOrigin(doClaude, conta, chrome)).toBe('claude')
    // Sem appDefault, a opção sem escolha segue o Claude.
    expect(optionOrigin(vazio, app, { ...chrome, appDefault: undefined })).toBe('claude')

    expect(describeOrigin('app-default')).toBe('Padrão do app')
    expect(describeOrigin('app')).toBe('Escolha para o app todo')
    expect(inheritLabel(chrome, app)).toBe('Ligado (padrão do app)')
    expect(inheritLabel(chrome, conta)).toBe('Seguir o padrão do app')
    expect(inheritLabel(verbose, app)).toBe('Padrão do Claude')
    // "Desligado" é uma escolha gravável no global.
    expect(changeForChoice(chrome, app, valueChoice(false))).toEqual({ key: 'chrome', value: false })
    expect(currentChoice(vazio, app, chrome)).toBe(CHOICE_INHERIT)
    expect(currentChoice(desligado, app, chrome)).toBe(valueChoice(false))
  })

  it('o padrão do Claude sai em português mesmo quando o app não oferece esse valor', () => {
    // "Instalar a extensão do IDE": o app só sabe desligar, então a lista chega sem "Ligado".
    const soDesliga: ClaudeConfigOption = { ...verbose, claudeDefault: true, options: [{ value: false, label: 'Desligado' }] }
    expect(formatClaudeDefault(soDesliga)).toBe('Ligado')
  })

  it('converte a escolha na mudança gravada', () => {
    expect(changeForChoice(theme, { accountId: null }, valueChoice('dark'))).toEqual({ key: 'theme', value: 'dark' })
    expect(changeForChoice(verbose, { accountId: null }, valueChoice(false))).toEqual({ key: 'verbose', value: false })
    expect(changeForChoice(theme, { accountId: null }, CHOICE_INHERIT)).toEqual({ key: 'theme', clear: true })
    expect(changeForChoice(theme, { accountId: 'conta-b' }, CHOICE_CLAUDE_DEFAULT)).toEqual({
      key: 'theme',
      accountId: 'conta-b',
      value: null,
    })
    // "Padrão do Claude" no global é o mesmo que limpar; um valor fora da lista não vira mudança.
    expect(changeForChoice(theme, { accountId: null }, CHOICE_CLAUDE_DEFAULT)).toBeNull()
    expect(changeForChoice(theme, { accountId: null }, valueChoice('roxo'))).toBeNull()
  })

  it('rotula o padrão do próprio Claude', () => {
    expect(formatClaudeDefault(theme)).toBe('Escuro')
    expect(formatClaudeDefault({ ...verbose, claudeDefault: null })).toBe('sem padrão fixo')
  })
})

describe('padrões do Claude agrupados e com busca', () => {
  // O catálogo do processo principal (CommonJS): o que a tela recebe de `claude-terminal-defaults:get`.
  const { describeOptions } = createRequire(import.meta.url)('../../../../electron/services/claude-config-catalog.cjs') as {
    describeOptions: () => ClaudeConfigOption[]
  }
  const editable = describeOptions().filter((option) => option.editable)
  const keysOf = (groups: ReturnType<typeof groupClaudeOptions>) => groups.flatMap((entry) => entry.options.map((option) => option.key))

  it('põe toda opção editável do catálogo num dos quatro grupos, na ordem da tela', () => {
    const groups = groupClaudeOptions(editable)
    expect(groups.map((entry) => entry.group)).toEqual(['Aparência', 'Conversa', 'Notificações', 'IDE'])
    expect(keysOf(groups).sort()).toEqual(editable.map((option) => option.key).sort())
    expect(groupOfClaudeOption('theme')).toBe('Aparência')
    expect(groupOfClaudeOption('preferredNotifChannel')).toBe('Notificações')
    expect(groupOfClaudeOption('autoConnectIde')).toBe('IDE')
    expect(groupOfClaudeOption('autoCompactEnabled')).toBe('Conversa')
  })

  it('o tema se chama "Tema do Claude" e as opções sem efeito no app não aparecem para escolha', () => {
    expect(editable.find((option) => option.key === 'theme')?.label).toBe('Tema do Claude')
    // As 8 do .claude.json sem flag nem variável na CLI continuam no catálogo, mas a tela só lista as editáveis.
    const readOnly = describeOptions().filter((option) => !option.editable)
    expect(readOnly.length).toBeGreaterThan(0)
    expect(keysOf(groupClaudeOptions(editable))).not.toContain('permissionExplainerEnabled')
  })

  it('Modo fast e Remote Control ficam no padrão global: sair dele apagaria a escolha de quem já os ligou', () => {
    const keys = describeOptions().map((option) => option.key)
    expect(keys).toContain('fastMode')
    expect(keys).toContain('remoteControlAtStartup')
  })

  it('a busca acha pelo rótulo ou pelo grupo, sem acento nem caixa, e esconde os grupos sem resultado', () => {
    expect(keysOf(groupClaudeOptions(editable, 'TEMA'))).toEqual(['theme'])
    expect(groupClaudeOptions(editable, 'notificacoes').map((entry) => entry.group)).toEqual(['Notificações'])
    expect(keysOf(groupClaudeOptions(editable, 'push notificacoes'))).toEqual(expect.arrayContaining(['agentPushNotifEnabled']))
    expect(groupClaudeOptions(editable, 'zzzxyz')).toEqual([])
    expect(keysOf(groupClaudeOptions(editable, '   '))).toHaveLength(editable.length)
  })
})
