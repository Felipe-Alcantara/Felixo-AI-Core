import type { MessageKey } from '../../i18n/messages.pt-BR'

/**
 * O que deu errado, sem o texto: os leitores rodam no worker, e traduzir lá levava os dois catálogos inteiros para
 * dentro dele. Quem mostra é que monta a frase (`dizer.ts`), no idioma da hora. Uma lista é uma frase em partes.
 */
export type Mensagem = string | number | Frase | Mensagem[]
export type Frase = { chave: MessageKey; params?: Record<string, Mensagem> }

export const frase = (chave: MessageKey, params?: Record<string, Mensagem>): Frase => (params ? { chave, params } : { chave })
