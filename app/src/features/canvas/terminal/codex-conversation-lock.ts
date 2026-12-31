import { isCodexConversationLocked } from './terminal-screen-state'

/** De quanto em quanto o app tenta de novo, e por quanto tempo antes de deixar com a pessoa. */
const RETRY_MS = 5_000
const WAIT_MS = 90_000

/**
 * O que fazer com um Codex de tela parada: `open` = seguir como sempre; `wait` = a conversa está presa em outro
 * processo dele; `retry` = presa, e já é hora de apertar `r`.
 *
 * Quem segura é o servidor que o Codex divide entre terminais (o de uma versão antiga do app, ou de um Codex aberto
 * fora dele): ele solta a conversa um minuto depois de o último terminal sair (medido na 0.180 e na 0.181). Um texto
 * enviado nessa tela bifurca a conversa (`f`), então o bloco não pode parecer pronto enquanto ela durar.
 */
export function codexLockStep(
  session: { command?: string; inputTouched: boolean; spawnedAt: number },
  viewport: string,
  quietFor: number,
): 'open' | 'wait' | 'retry' {
  if (
    session.command !== 'codex' ||
    session.inputTouched ||
    Date.now() - session.spawnedAt >= WAIT_MS ||
    !isCodexConversationLocked(viewport)
  ) {
    return 'open'
  }
  return quietFor >= RETRY_MS ? 'retry' : 'wait'
}
