import { translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import type {
  ClaudeConfigOption,
  ClaudeConfigValue,
  ClaudeTerminalDefaultsChange,
  ClaudeTerminalDefaultsState,
} from '../../shared/types/claude-terminal-defaults'

/** Escolha de uma opção: segue o nível de cima, usa o padrão do Claude ou um valor. */
export const CHOICE_INHERIT = '__inherit'
export const CHOICE_CLAUDE_DEFAULT = '__claude'
const VALUE_PREFIX = 'v:'

export type DefaultsScope = { accountId: string | null }
export type OptionOrigin = 'account' | 'app' | 'app-default' | 'claude'

export function valueChoice(value: ClaudeConfigValue): string {
  return `${VALUE_PREFIX}${String(value)}`
}

/** O que o seletor mostra hoje para a opção, no escopo escolhido. */
export function currentChoice(
  state: ClaudeTerminalDefaultsState,
  scope: DefaultsScope,
  option: ClaudeConfigOption,
): string {
  if (scope.accountId === null) {
    const value = state.global[option.key]
    return value === undefined ? CHOICE_INHERIT : valueChoice(value)
  }
  const value = state.accounts[scope.accountId]?.[option.key]
  if (value === undefined) return CHOICE_INHERIT
  return value === null ? CHOICE_CLAUDE_DEFAULT : valueChoice(value)
}

/** De onde vem o valor que um terminal novo daquela conta recebe. */
export function optionOrigin(
  state: ClaudeTerminalDefaultsState,
  scope: DefaultsScope,
  option: ClaudeConfigOption,
): OptionOrigin {
  const exception = scope.accountId === null ? undefined : state.accounts[scope.accountId]?.[option.key]
  if (exception === null) return 'claude'
  if (exception !== undefined) return 'account'
  if (state.global[option.key] !== undefined) return 'app'
  return option.appDefault === undefined ? 'claude' : 'app-default'
}

export function describeOrigin(origin: OptionOrigin): string {
  if (origin === 'account') return translate('agentes.padroes.excecao')
  if (origin === 'app') return translate('agentes.padroes.appTodo')
  if (origin === 'app-default') return translate('agentes.padroes.doApp')
  return translate('agentes.padroes.doClaude')
}

/** Rótulo de "sem escolha": o valor que o app aplica sozinho (ex.: "Ligado (padrão do app)") ou o padrão do Claude. */
export function inheritLabel(option: ClaudeConfigOption, scope: DefaultsScope): string {
  if (scope.accountId !== null) return translate('agentes.padroes.seguirApp')
  if (option.appDefault === undefined) return translate('agentes.padroes.doClaude')
  const label = option.options.find((candidate) => candidate.value === option.appDefault)?.label ?? String(option.appDefault)
  return translate('agentes.padroes.comDoApp', { label })
}

/** Converte a escolha do seletor na mudança que o processo principal grava. */
export function changeForChoice(
  option: ClaudeConfigOption,
  scope: DefaultsScope,
  choice: string,
): ClaudeTerminalDefaultsChange | null {
  const base = { key: option.key, ...(scope.accountId === null ? {} : { accountId: scope.accountId }) }
  if (choice === CHOICE_INHERIT) return { ...base, clear: true }
  if (choice === CHOICE_CLAUDE_DEFAULT) return scope.accountId === null ? null : { ...base, value: null }
  if (!choice.startsWith(VALUE_PREFIX)) return null
  const match = option.options.find((candidate) => valueChoice(candidate.value) === choice)
  return match ? { ...base, value: match.value } : null
}

export function formatClaudeDefault(option: ClaudeConfigOption): string {
  if (option.claudeDefault === null) return translate('agentes.padroes.semFixo')
  const label = option.options.find((candidate) => candidate.value === option.claudeDefault)?.label
  // O catálogo tira da lista o valor que o app não sabe forçar, e o padrão do Claude pode ser ele.
  if (label) return label
  if (typeof option.claudeDefault === 'boolean') return option.claudeDefault ? translate('agentes.padroes.ligado') : translate('agentes.padroes.desligado')
  return option.claudeDefault
}

/** Grupos das opções editáveis, na ordem em que aparecem na tela. */
export const CLAUDE_OPTION_GROUPS = ['Aparência', 'Conversa', 'Notificações', 'IDE'] as const
export type ClaudeOptionGroup = (typeof CLAUDE_OPTION_GROUPS)[number]

const GROUP_OF_KEY: Record<string, ClaudeOptionGroup> = {
  theme: 'Aparência',
  editorMode: 'Aparência',
  verbose: 'Aparência',
  autoScrollEnabled: 'Aparência',
  prefersReducedMotion: 'Aparência',
  showTurnDuration: 'Aparência',
  spinnerTipsEnabled: 'Aparência',
  terminalProgressBarEnabled: 'Aparência',
  agentPushNotifEnabled: 'Notificações',
  inputNeededNotifEnabled: 'Notificações',
  preferredNotifChannel: 'Notificações',
  claudeInChromeDefaultEnabled: 'IDE',
  autoConnectIde: 'IDE',
  autoInstallIdeExtension: 'IDE',
}

/** Grupo da opção; o que não está na lista é da conversa (compactar, checkpoints, modo fast, tempos…). */
export function groupOfClaudeOption(key: string): ClaudeOptionGroup {
  return GROUP_OF_KEY[key] ?? 'Conversa'
}

function normalizeForFilter(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

/** Nome do grupo na tela; o grupo em si é o identificador. */
export const CLAUDE_GROUP_LABELS: Record<ClaudeOptionGroup, MessageKey> = {
  Aparência: 'claudeConfig.grupoAparencia',
  Conversa: 'claudeConfig.grupoConversa',
  Notificações: 'claudeConfig.grupoNotificacoes',
  IDE: 'claudeConfig.grupoIde',
}

/**
 * Opções por grupo, só os grupos que têm opção. Com `query`, ficam as opções cujo rótulo ou grupo contêm
 * todas as palavras digitadas (sem acento e sem caixa).
 */
export function groupClaudeOptions(
  options: readonly ClaudeConfigOption[],
  query = '',
): { group: ClaudeOptionGroup; options: ClaudeConfigOption[] }[] {
  const terms = normalizeForFilter(query).split(/\s+/).filter(Boolean)
  return CLAUDE_OPTION_GROUPS.map((group) => ({
    group,
    options: options.filter((option) => {
      if (groupOfClaudeOption(option.key) !== group) return false
      const haystack = normalizeForFilter(`${option.label} ${translate(CLAUDE_GROUP_LABELS[group])}`)
      return terms.every((term) => haystack.includes(term))
    }),
  })).filter((entry) => entry.options.length > 0)
}
