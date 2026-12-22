import type { TerminalResumeChooser } from './terminal-resume-banner'
import { getLocale } from '../../i18n/i18n-store'

/**
 * Uma conversa da CLI como a lista a mostra: ID, pasta, data e nome curto. O ID
 * é o que a retomada usa e nunca aparece em texto; do conteúdo só o nome (até 60
 * letras) sai do processo principal.
 */
export type ListedAgentSession = {
  sessionId: string
  cwd: string
  /** Última modificação do histórico, em ms. */
  modifiedAt: number
  /** Título da CLI ou começo da primeira mensagem; só aparece na tela, nunca é salvo. */
  title?: string
}

export type AgentSessionList = {
  /** Da pasta do bloco: a retomada exata aceita. */
  folder: ListedAgentSession[]
  /** De outras pastas da mesma conta: o bloco muda de pasta para retomá-las. */
  account: ListedAgentSession[]
}

const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,255}$/

function readSessions(value: unknown): ListedAgentSession[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item): ListedAgentSession[] => {
    const session = item as Partial<ListedAgentSession> | null
    return session &&
      typeof session.sessionId === 'string' &&
      SESSION_ID_PATTERN.test(session.sessionId) &&
      typeof session.cwd === 'string' &&
      session.cwd.trim().length > 0 &&
      typeof session.modifiedAt === 'number' &&
      Number.isFinite(session.modifiedAt)
      ? [{
          sessionId: session.sessionId,
          cwd: session.cwd,
          modifiedAt: session.modifiedAt,
          ...(typeof session.title === 'string' && session.title ? { title: session.title } : {}),
        }]
      : []
  })
}

/**
 * Pede ao processo principal as conversas da pasta e da conta do bloco.
 * `null` quando não dá para listar (sem ponte, erro): a faixa segue com as
 * outras saídas.
 */
export async function loadAgentSessionList(lookup: TerminalResumeChooser): Promise<AgentSessionList | null> {
  const read = window.felixo?.pty?.listSessions
  if (!read) return null
  try {
    const result = await read(lookup)
    if (!result?.ok) return null
    return { folder: readSessions(result.folder), account: readSessions(result.account) }
  } catch {
    return null
  }
}

/** "17/11 14:26 · Felixo-AI-Core · corrigir o botão": data, pasta e nome, nunca o ID. */
export function describeListedSession(session: ListedAgentSession, showFolder: boolean): string {
  const when = new Date(session.modifiedAt).toLocaleString(getLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
  const folder = showFolder
    ? (session.cwd.split(/[\\/]/).filter(Boolean).at(-1) ?? session.cwd)
    : undefined
  return [when, folder, session.title].filter(Boolean).join(' · ')
}
