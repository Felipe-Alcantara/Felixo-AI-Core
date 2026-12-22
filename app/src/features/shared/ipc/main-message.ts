/**
 * Texto que nasce no processo principal: chega em português junto de `{ code, params }`. Em pt-BR vale o texto
 * recebido; nos outros idiomas, a chave `principal.<code>` do catálogo, e sem ela o português fica de reserva.
 */
import { getLocale, translate } from '../../i18n/i18n-store'
import { PT_BR, type MessageKey } from '../../i18n/messages.pt-BR'

export type MessageParams = Readonly<Record<string, string | number>>
export type MainCode = { code?: string; params?: MessageParams }
export type MainPart = MainCode & { text: string }

export function translateMain(text: string, coded?: MainCode): string {
  const key = `principal.${coded?.code}`
  if (getLocale() === 'pt-BR' || !coded?.code || !Object.hasOwn(PT_BR, key)) return text
  return translate(key as MessageKey, coded.params)
}

/** Mensagem montada de várias frases. */
export function translateMainParts(text: string, parts?: readonly MainPart[]): string {
  if (getLocale() === 'pt-BR' || !parts?.length) return text
  return parts.map((part) => translateMain(part.text, part)).join(' ')
}

/** Resposta `{ ok, message }` de uma IPC, com a mensagem já no idioma do app. */
export function translateResult<T extends { message?: string } & MainCode>(result: T | undefined): T | undefined {
  return result?.message ? { ...result, message: translateMain(result.message, result) } : result
}

/** Só o `{ code, params }` bem formado: o valor atravessa processos. */
export function mainCode(raw: { code?: unknown; params?: unknown }): MainCode {
  if (typeof raw.code !== 'string') return {}
  return typeof raw.params === 'object' && raw.params !== null
    ? { code: raw.code, params: raw.params as MessageParams }
    : { code: raw.code }
}

type ClaudeOptionText = {
  key: string
  label: string
  options: readonly { value: unknown; label: string }[]
  warning?: string
  note?: string
}

/** Opção do catálogo de configuração do Claude (`claude-config-catalog.cjs`): a chave da opção é o código. */
export function translateClaudeOption<T extends ClaudeOptionText>(option: T): T {
  return {
    ...option,
    label: translateMain(option.label, { code: `claude.opcao.${option.key}` }),
    // Nome de produto (Vim, Kitty, Terminal) não tem chave e fica como veio.
    options: option.options.map((item) => ({ ...item, label: translateMain(item.label, { code: `claude.valor.${item.label}` }) })),
    ...(option.warning ? { warning: translateMain(option.warning, { code: `claude.aviso.${option.key}` }) } : {}),
    ...(option.note ? { note: translateMain(option.note, { code: 'claude.somenteLeitura' }) } : {}),
  }
}
