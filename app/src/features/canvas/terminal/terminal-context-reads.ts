import { isDirectOpeniaLaunch, isKnownAgentCommand } from '../services/agent-launch-options'

/** Aviso do bloco cujo agente tentou ler o contexto e não conseguiu. */
const CONTEXT_READ_FAILURE_WARNING =
  'O agente não conseguiu ler o contexto que o app entregou. Veja o motivo na conversa e peça para ele ler de novo.'
/** Aviso do bloco cuja sessão acabou com contexto entregue e nenhuma leitura registrada. */
const CONTEXT_UNREAD_WARNING =
  'A sessão terminou e não há registro de que o agente leu o contexto que o app entregou.'

type ContextReader = {
  ptySessionId: string
  /** Artefatos que o agente ainda não conseguiu ler. */
  contextReadFailures: Set<string>
  /** Artefatos gravados para a sessão que o agente ainda não leu. */
  contextUnread: Set<string>
  snapshot: { contextWarning?: string }
}

/**
 * O que o fim da sessão acrescenta ao bloco: o aviso, se um terminal de agente saiu sem ler o que
 * recebeu. Um aviso já posto é mais específico e fica.
 */
export function unreadContextPatch(
  session: ContextReader & { command?: string; args?: readonly string[] },
): { contextWarning?: string } {
  const agent = isKnownAgentCommand(session.command) || isDirectOpeniaLaunch(session.command, session.args)
  return agent && session.contextUnread.size > 0 && !session.snapshot.contextWarning
    ? { contextWarning: CONTEXT_UNREAD_WARNING }
    : {}
}

/**
 * Um ouvinte só, para o store todo, do que o `felixo context read` conta: a falha põe o aviso no
 * bloco, e a leitura que dá certo depois o tira (e também o de sessão encerrada sem leitura).
 * Devolve se ligou (sem a ponte, tenta de novo depois).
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
        continue
      }
      const recovered = session.contextReadFailures.delete(name) && session.contextReadFailures.size === 0
      // O sinal pode chegar depois do fim do processo: o aviso de "não leu" também sai.
      const caughtUp = session.contextUnread.delete(name) && session.contextUnread.size === 0
      if (
        (recovered && session.snapshot.contextWarning === CONTEXT_READ_FAILURE_WARNING) ||
        (caughtUp && session.snapshot.contextWarning === CONTEXT_UNREAD_WARNING)
      ) {
        update(session, { contextWarning: undefined })
      }
    }
  })
  return true
}
