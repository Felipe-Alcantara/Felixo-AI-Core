import { History } from 'lucide-react'
import type { GitCommit } from '../../../chat/types'
import { formatRelativeTime } from '../notification-time'
import { useI18n } from '../../../i18n/useI18n'

type GitHistoryProps = {
  commits: GitCommit[]
  loading: boolean
  /** Quantos commits a branch tem à frente do upstream — eles ganham marca. */
  ahead: number
  /** Instante em que a lista foi lida; o "há X" é relativo a ele. */
  now: number
  selectedHash: string | null
  onSelect: (commit: GitCommit) => void
}

/**
 * Histórico recente da branch.
 *
 * Uma linha por commit: assunto, autor e há quanto tempo; clicar mostra os
 * arquivos e o diff dele ao lado. Os que ainda não
 * subiram para o remoto vêm marcados — é a pergunta que se faz antes de dar
 * push ("o que vai junto?"), e a lista responde sem abrir terminal.
 */
export function GitHistory({ commits, loading, ahead, now, selectedHash, onSelect }: GitHistoryProps) {
  const { t } = useI18n()
  if (loading && commits.length === 0) {
    return <p className="felixo-scm-note">{t('historico.lendo')}</p>
  }

  if (commits.length === 0) {
    return (
      <p className="felixo-scm-note">
        <History size={13} aria-hidden />
        {t('historico.nenhum')}
      </p>
    )
  }

  return (
    <ol className="felixo-scm-log">
      {commits.map((commit, index) => {
        const local = index < ahead
        const when = Date.parse(commit.date)
        return (
          <li key={commit.hash} className={`felixo-scm-log-item ${local ? 'is-local' : ''}`}>
            <button
              type="button"
              onClick={() => onSelect(commit)}
              className={`felixo-scm-log-button ${selectedHash === commit.hash ? 'is-active' : ''}`}
              aria-pressed={selectedHash === commit.hash}
            >
              <span className="felixo-scm-log-subject" title={commit.subject}>
                {commit.subject}
              </span>
              <span className="felixo-scm-log-meta">
                <code>{commit.shortHash}</code>
                <span>{commit.author}</span>
                {Number.isFinite(when) && <span>{formatRelativeTime(when, now)}</span>}
                {local && <span className="felixo-scm-log-local">{t('historico.naoEnviado')}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
