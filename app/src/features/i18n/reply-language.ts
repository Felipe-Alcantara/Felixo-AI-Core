import { getLocale } from './i18n-store'

/**
 * Prompts, skills e contexto que o app manda ao agente são escritos em português.
 * Com a interface em inglês, este aviso acompanha o que o app manda, para o agente
 * responder no idioma escolhido sem manter uma segunda cópia de cada texto.
 */
export const ENGLISH_REPLY_NOTE =
  'Language: I use this app in English. Reply to me in English (questions, summaries and reports included), even though the instructions from the app are written in Portuguese.'

export function replyLanguageNote(): string | undefined {
  return getLocale() === 'en' ? ENGLISH_REPLY_NOTE : undefined
}

/**
 * Põe o aviso na frente do texto, uma vez só: o fim de vários prompts é o campo
 * que a pessoa completa. Texto vazio continua vazio.
 */
export function withReplyLanguage<T extends string | undefined>(text: T): T | string {
  const note = replyLanguageNote()
  return note && text?.trim() && !text.includes(note) ? `${note}\n\n${text}` : text
}
