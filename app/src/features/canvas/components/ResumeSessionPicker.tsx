import { useEffect, useState } from 'react'
import {
  describeListedSession,
  loadAgentSessionList,
  type AgentSessionList,
  type ListedAgentSession,
} from '../services/agent-session-list'
import type { TerminalResumeChooser } from '../services/terminal-resume-banner'
import { useI18n } from '../../i18n/useI18n'

const VISIBLE_PER_GROUP = 8

type Props = {
  lookup: TerminalResumeChooser
  /** Tamanho do texto: o cartão é compacto, a gaveta não. */
  compact?: boolean
  onChoose: (session: ListedAgentSession) => void
  onClose: () => void
}

/**
 * Lista das conversas da pasta do bloco e das outras pastas da mesma conta,
 * para retomar uma delas sem sair do app. Cada linha tem data, pasta e um nome
 * curto; o ID nunca aparece. Uma conversa de outra pasta muda a pasta do bloco,
 * então pede confirmação antes.
 */
export function ResumeSessionPicker({ lookup, compact = false, onChoose, onClose }: Props) {
  const { t } = useI18n()
  const [list, setList] = useState<AgentSessionList | null | undefined>(undefined)
  // Quem abriu a lista: sem devolver o foco, "Fechar lista" o larga na página.
  const [opener] = useState(() => document.activeElement as HTMLElement | null)

  const { command, cwd, accountId, providerId } = lookup
  useEffect(() => {
    let active = true
    void loadAgentSessionList({ command, cwd, accountId, providerId }).then((loaded) => {
      if (active) setList(loaded)
    })
    return () => {
      active = false
    }
  }, [command, cwd, accountId, providerId])

  const choose = (session: ListedAgentSession) => {
    if (
      session.cwd !== lookup.cwd &&
      !window.confirm(t('agentes.conversas.outraPasta', { pasta: session.cwd ?? '' }))
    ) {
      return
    }
    onChoose(session)
  }

  const size = compact ? 'text-[10px]' : 'text-[11px]'
  const group = (title: string, sessions: ListedAgentSession[], showFolder: boolean) =>
    sessions.length > 0 && (
      <div>
        <p className="font-semibold text-zinc-300">{title}</p>
        <ul className="mt-0.5 flex flex-col gap-0.5">
          {sessions.slice(0, VISIBLE_PER_GROUP).map((session) => (
            <li key={session.sessionId}>
              <button
                type="button"
                onClick={() => choose(session)}
                title={[session.title, showFolder ? session.cwd : undefined].filter(Boolean).join('\n') || undefined}
                className="felixo-btn w-full truncate rounded-sm bg-black/25 px-1.5 py-0.5 text-left text-zinc-100 hover:bg-black/40"
              >
                {describeListedSession(session, showFolder)}
              </button>
            </li>
          ))}
        </ul>
      </div>
    )

  return (
    <div data-terminal-resume-picker className={`mt-1 flex flex-col gap-1 ${size} text-zinc-200`}>
      {list === undefined && <p>{t('agentes.conversas.procurando')}</p>}
      {list === null && <p>{t('agentes.conversas.falha')}</p>}
      {list && list.folder.length === 0 && list.account.length === 0 && (
        <p>{t('agentes.conversas.nenhuma')}</p>
      )}
      {list && group(t('agentes.conversas.nesta'), list.folder, false)}
      {list && group(t('agentes.conversas.outras'), list.account, true)}
      <div>
        <button
          type="button"
          onClick={() => {
            opener?.focus({ preventScroll: true })
            onClose()
          }}
          className="felixo-btn rounded-sm bg-black/25 px-1.5 py-0.5 text-zinc-100 hover:bg-black/40"
        >
          {t('agentes.conversas.fechar')}
        </button>
      </div>
    </div>
  )
}
