/**
 * Remote Control do Claude Code, lido do que a própria CLI escreve na tela.
 *
 * A frase de "ativo" é a que ela grava no registro da conversa (`bridge_status`,
 * conferida nas versões 2.1.332 a 2.1.355); a de queda também está lá, e as de
 * recusa vêm da documentação. Todas só valem no começo da linha: citadas em
 * código ou conversa, vêm depois de aspas, número de linha ou outro texto.
 */
import { continuesIntoNext, type TerminalRowReader } from './terminal-spanning-url-links'

// Antes da frase cabe um só marcador da TUI (⎿, ●…); aspas, "+", "-", "|" e ">" são de código, diff ou citação.
const EVENT =
  /^[ \t]*(?:[^\p{L}\p{N}\s"'`/+\-|>][ \t]*)?(?:(?:New )?\/remote-control (?:session )?is active\b[\s\S]{0,160}?(https:\/\/claude\.ai\/code\/session_[A-Za-z0-9]+)|Remote Control (?:disconnected|failed|requires|is disabled|is not)\b)/gmu

/**
 * O link da sessão ativa; `null` quando a tela diz que caiu ou foi recusada;
 * `undefined` quando ela não diz nada (vale o que se sabia antes).
 */
export function readRemoteControlState(reader: TerminalRowReader, rows: number): string | null | undefined {
  let screen = ''
  for (let index = Math.max(0, reader.length - rows); index < reader.length; index += 1) {
    const text = reader.row(index)?.text ?? ''
    // Só emenda para completar um endereço cortado na margem: um link pela metade abriria outra página.
    const cutUrl = /https:\/\/\S*$/.test(screen) && continuesIntoNext(reader, index - 1)
    screen += cutUrl ? text.trimStart() : `\n${text}`
  }
  const last = [...screen.matchAll(EVENT)].at(-1)
  return last ? (last[1] ?? null) : undefined
}
