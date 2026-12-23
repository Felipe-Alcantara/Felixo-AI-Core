import type { ProgramBlockKind } from './program-status'
import type { SessionActivity } from './terminal-session-store'
import type { AgentSessionReference } from '../services/agent-session'
import type { PromptInsertion, PromptInsertionMetadata } from '../../shared/types/prompt-insertion'
import { getLocale, translate } from '../../i18n/i18n-store'

export type SessionMetadata = {
  elementId: string
  ptySessionId: string
  activity: SessionActivity
  startedAt?: number
  cwd?: string
  command?: string
  args: string[]
  label?: string
  /** Agent-owned resume/session id, when a CLI exposes one explicitly. */
  agentSessionId?: string
  agentSession?: AgentSessionReference
  /** Full runtime record; never forwarded as PTY options. */
  lastPromptInsertion?: PromptInsertion
  /** Body-free form suitable for persistence/telemetry consumers. */
  lastPromptInsertionMetadata?: PromptInsertionMetadata
}

export const SESSION_ACTIVITY_LABEL: Record<SessionActivity, string> = {
  get starting() {
    return translate('agentes.sessao.iniciando')
  },
  get working() {
    return translate('agentes.sessao.trabalhando')
  },
  get idle() {
    return translate('agentes.sessao.ocioso')
  },
  get waiting_approval() {
    return translate('agentes.sessao.aguardando')
  },
  get exited() {
    return translate('agentes.sessao.encerrado')
  },
  get error() {
    return translate('agentes.sessao.erro')
  },
}

/** Formats the PTY lifetime without pretending to know time before spawn. */
export function formatSessionAge(startedAt: number | undefined, now = Date.now()): string {
  if (startedAt == null || !Number.isFinite(startedAt)) {
    return translate('agentes.sessao.tempoIndisponivel')
  }

  const elapsed = Math.max(0, now - startedAt)
  const totalSeconds = Math.floor(elapsed / 1000)
  const days = Math.floor(totalSeconds / 86_400)
  const hours = Math.floor((totalSeconds % 86_400) / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)
  const seconds = totalSeconds % 60

  if (days > 0) return `${days}d ${hours}h ${minutes}min`
  if (hours > 0) return `${hours}h ${minutes}min`
  if (minutes > 0) return `${minutes}min ${seconds}s`
  return `${seconds}s`
}

export function formatSessionStart(startedAt: number | undefined): string {
  if (startedAt == null || !Number.isFinite(startedAt)) {
    return translate('agentes.sessao.inicioIndisponivel')
  }
  return new Date(startedAt).toLocaleString(getLocale())
}

/** O selo de quem parou esperando a pessoa. Sem `blockKind` (estado lido da tela) vale a aprovação. */
export function waitingLabel(blockKind: ProgramBlockKind | undefined): string {
  if (blockKind === 'question') return translate('agentes.sessao.aguardandoResposta')
  if (blockKind === 'auth') return translate('agentes.sessao.precisaLogin')
  return translate('agentes.estado.aguardandoAprovacao')
}

export function activityLabel(activity: SessionActivity): string {
  return SESSION_ACTIVITY_LABEL[activity]
}
