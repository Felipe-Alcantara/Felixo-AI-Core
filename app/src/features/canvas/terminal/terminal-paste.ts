import { containsControlChars } from '../services/dictation'
import type { SendTextResult } from './terminal-session-api'

/** O que a colagem precisa da sessão: o xterm e o PTY ficam com quem é dono deles. */
export type PasteTarget = {
  /** A CLI pediu as marcas de colagem (`?2004h`). */
  bracketedPaste: () => boolean
  isDisposed: () => boolean
  /** `submits` marca a escrita que leva o Enter. */
  write: (data: string, submits: boolean) => Promise<{ ok?: boolean; delivered?: boolean; message?: string } | undefined>
  onPasted: () => void
  onSubmitted: () => void
}

/**
 * Cola um texto literal (sem arquivo de contexto), entre as marcas de colagem quando a CLI as pede, e no
 * máximo um Enter, numa escrita separada da colagem.
 */
export async function pasteIntoTerminal(
  text: string,
  { submit, submitDelayMs }: { submit: boolean; submitDelayMs: number },
  target: PasteTarget,
): Promise<SendTextResult> {
  // Só a quebra de linha passa: um Esc fecharia a colagem e o resto viraria tecla.
  if (containsControlChars(text.replace(/\n/g, ''))) {
    return { delivered: false, reason: 'rejected', message: 'O texto tem caracteres de controle e não foi digitado.' }
  }
  if (target.isDisposed()) return { delivered: false, reason: 'no-session' }
  const bracketed = target.bracketedPaste()
  if (!bracketed && text.includes('\n')) {
    return {
      delivered: false,
      reason: 'rejected',
      message: 'O terminal de destino não aceita colagem: cada linha viraria um Enter. Mande uma linha só.',
    }
  }
  // Como o xterm cola: a quebra vira CR, que entre as marcas é texto e não Enter.
  const escape = String.fromCharCode(27)
  const body = bracketed ? `${escape}[200~${text.replace(/\n/g, '\r')}${escape}[201~` : text
  const pasted = await target.write(body, false)
  if (!pasted?.ok || pasted.delivered === false) return { delivered: false, reason: 'rejected', message: pasted?.message }
  target.onPasted()
  if (submit) {
    await new Promise((resolve) => setTimeout(resolve, submitDelayMs))
    if (target.isDisposed()) return { delivered: false, reason: 'error' }
    const entered = await target.write('\r', true)
    if (!entered?.ok || entered.delivered === false) return { delivered: false, reason: 'rejected', message: entered?.message }
    target.onSubmitted()
  }
  return { delivered: true }
}
