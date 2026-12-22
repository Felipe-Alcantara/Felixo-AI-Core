/** Aviso do bloco cujo agente tentou ler o contexto e não conseguiu. */
const CONTEXT_READ_FAILURE_WARNING =
  'O agente não conseguiu ler o contexto que o app entregou. Veja o motivo na conversa e peça para ele ler de novo.'

type ContextReader = {
  ptySessionId: string
  /** Artefatos que o agente ainda não conseguiu ler. */
  contextReadFailures: Set<string>
  snapshot: { contextWarning?: string }
}

/**
 * Um ouvinte só, para o store todo, do que o `felixo context read` conta: a falha põe o aviso no
 * bloco, e a leitura que dá certo depois o tira. Devolve se ligou (sem a ponte, tenta de novo depois).
 */
// shortcut: com o canvas desmontado (aba Chat) não há sessão e o sinal se perde, como os
// outros avisos do bloco; guardar por `ptySessionId` no store se isso aparecer no uso.
export function watchContextReads<Session extends ContextReader>(
  sessions: ReadonlyMap<string, Session>,
  update: (session: Session, patch: { contextWarning: string | undefined }) => void,
): boolean {
  const contextFiles = window.felixo?.contextFiles
  if (!contextFiles?.onReadStatus) return false
  contextFiles.onReadStatus(({ sessionId, name, failed }) => {
    for (const session of sessions.values()) {
      if (session.ptySessionId !== sessionId) continue
      if (failed) {
        session.contextReadFailures.add(name)
        update(session, { contextWarning: CONTEXT_READ_FAILURE_WARNING })
      } else if (
        session.contextReadFailures.delete(name) &&
        session.contextReadFailures.size === 0 &&
        session.snapshot.contextWarning === CONTEXT_READ_FAILURE_WARNING
      ) {
        update(session, { contextWarning: undefined })
      }
    }
  })
  return true
}
