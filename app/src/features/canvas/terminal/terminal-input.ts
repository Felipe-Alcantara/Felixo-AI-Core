/**
 * Converts a complete prompt into bytes that submit it in an interactive PTY.
 * Internal LF characters remain available for multi-line instructions; only
 * trailing line endings are normalized to CR, which agent CLIs treat as Enter.
 */
export function toSubmittedTerminalText(text: string): string {
  return `${text.replace(/(?:\r\n|\r|\n)+$/, '')}\r`
}

/**
 * Verdadeiro quando o prompt traz o próprio Enter — ou seja, foi montado para
 * ser executado, não só digitado.
 *
 * A quebra final é a forma como um prompt carrega essa intenção por todo o
 * caminho até o PTY: contexto que só prepara o agente termina sem ela e fica
 * esperando na linha de entrada; uma tarefa de verdade (`/resume`, uma
 * passagem de responsabilidade) termina com ela e roda sozinha.
 */
export function isSubmittedTerminalText(text: string): boolean {
  return /(?:\r\n|\r|\n)$/.test(text)
}

/**
 * O texto que vai ao PTY para uma inserção: com Enter só quando ela pede
 * (`autoSubmit`). Os painéis de prompts e de skills só digitam — a pessoa
 * revisa e envia —; `/resume` e a passagem de responsabilidade vão sozinhos.
 */
export function terminalTextForInsertion(insertion: { content: string; autoSubmit: boolean }): string {
  return insertion.autoSubmit ? toSubmittedTerminalText(insertion.content) : insertion.content
}

/** Devolve o prompt sem o Enter final: o texto deixa de pedir execução. */
export function stripTerminalSubmission(text?: string): string | undefined {
  return text?.replace(/(?:\r\n|\r|\n)+$/, '')
}

/**
 * Splits a prompt into the text and the Enter key sent to the PTY.
 * Some full-screen CLIs need a render turn between receiving pasted text and
 * receiving Enter, otherwise the key can be handled as a plain line break.
 *
 * `submit` vem nulo quando o prompt não pede execução: aí o texto é só
 * escrito na entrada da CLI e quem decide enviar é o usuário.
 */
export function splitTerminalSubmission(text: string): { text: string; submit: '\r' | null } {
  return {
    text: text.replace(/(?:\r\n|\r|\n)+$/, ''),
    submit: isSubmittedTerminalText(text) ? '\r' : null,
  }
}

/**
 * Escreve o texto e, se ele pede envio, o Enter sozinho depois de uma pausa. Na mesma escrita, o Claude e o Codex
 * leem o conjunto como colagem, e o Enter vira quebra de linha. Pelo mesmo motivo, as quebras de dentro vão como LF:
 * um CR no meio partiria o pedido em dois. `last` marca a escrita que fecha a entrega.
 */
export async function writeWithSeparateEnter<R extends { ok?: boolean; delivered?: boolean }>(
  text: string,
  delayMs: number,
  isDisposed: () => boolean,
  write: (data: string, last: boolean) => Promise<R | undefined>,
): Promise<R | undefined> {
  const { text: body, submit } = splitTerminalSubmission(text)
  if (!submit || !body) return write(text, true)
  const typed = await write(body.replace(/\r\n?/g, '\n'), false)
  if (!typed?.ok || typed.delivered === false) return typed
  await new Promise((resolve) => setTimeout(resolve, delayMs))
  return isDisposed() ? { ...typed, delivered: false } : write(submit, true)
}
