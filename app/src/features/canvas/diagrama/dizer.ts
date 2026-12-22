import { getLocale, translate, type AppLocale } from '../../i18n/i18n-store'
import type { Mensagem } from './mensagem'

/** Um erro já escrito, pronto para a tela. */
export type ErroNaTela = { linha: number; mensagem: string }

/** Monta a frase no idioma pedido. Só na tela: aqui entra o catálogo, que o worker não carrega. */
export function dizer(mensagem: Mensagem, locale: AppLocale = getLocale()): string {
  if (typeof mensagem === 'string') return mensagem
  if (typeof mensagem === 'number') return mensagem.toLocaleString(locale)
  if (Array.isArray(mensagem)) return mensagem.map((parte) => dizer(parte, locale)).join('')
  const params = Object.entries(mensagem.params ?? {}).map(([nome, valor]) => [nome, dizer(valor, locale)] as const)
  return translate(mensagem.chave, Object.fromEntries(params), locale)
}
