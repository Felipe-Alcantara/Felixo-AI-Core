import { Undo2 } from 'lucide-react'
import { isConflict, splitPath, statusDescriptor, type GitStatusEntry } from './git-status'
import { useI18n } from '../../../i18n/useI18n'

export type SelectedFile = {
  path: string
  untracked: boolean
  /** Nome anterior, quando o git detectou renomeação: o diff precisa dos dois. */
  originalPath?: string | null
  /** Aberto pelo explorador sem ter alteração nenhuma pendente. */
  clean?: boolean
}

type GitChangesListProps = {
  entries: GitStatusEntry[]
  /** Caminhos desmarcados. Guarda o que sai, e não o que entra: arquivo que aparece depois já nasce marcado. */
  excluded: ReadonlySet<string>
  selectedPath: string | null
  disabled: boolean
  /** Merge em andamento: o commit leva o stage inteiro, então não há o que desmarcar. */
  locked: boolean
  onToggle: (path: string) => void
  onToggleAll: () => void
  onOpen: (entry: GitStatusEntry) => void
  onDiscard: (entry: GitStatusEntry) => void
}

/**
 * Os arquivos alterados, cada um com a caixa que diz se entra no commit, como na
 * aba "Changes" do GitHub Desktop. A pessoa não vê o stage: marcar é o stage.
 */
export function GitChangesList({
  entries,
  excluded,
  selectedPath,
  disabled,
  locked,
  onToggle,
  onToggleAll,
  onOpen,
  onDiscard,
}: GitChangesListProps) {
  const { t } = useI18n()
  const marked = entries.filter((entry) => !excluded.has(entry.path)).length

  return (
    <section className="felixo-scm-group">
      <header className="felixo-scm-group-head">
        <input
          type="checkbox"
          className="felixo-scm-check"
          checked={marked === entries.length}
          ref={(element) => {
            if (element) element.indeterminate = marked > 0 && marked < entries.length
          }}
          disabled={disabled || locked}
          onChange={onToggleAll}
          aria-label={t('git.marcarTodos')}
          title={t('git.marcarTodos')}
        />
        <span className="felixo-scm-group-title">{t('git.arquivosAlterados', { total: entries.length })}</span>
      </header>
      <ul className="felixo-scm-list">
        {entries.map((entry) => {
          const { dir, name } = splitPath(entry.path)
          const badge = statusDescriptor(entry)
          const conflict = isConflict(entry)
          return (
            <li key={entry.path}>
              <div className={`felixo-scm-row ${selectedPath === entry.path ? 'is-active' : ''}`}>
                <input
                  type="checkbox"
                  className="felixo-scm-check"
                  checked={!conflict && (locked || !excluded.has(entry.path))}
                  disabled={disabled || locked || conflict}
                  onChange={() => onToggle(entry.path)}
                  aria-label={t('git.incluir', { path: entry.path })}
                />
                <button
                  type="button"
                  onClick={() => onOpen(entry)}
                  className="felixo-scm-open"
                  title={entry.originalPath ? `${entry.originalPath} → ${entry.path}` : entry.path}
                >
                  <span className="felixo-scm-name">{name}</span>
                  {dir && <span className="felixo-scm-dir">{dir}</span>}
                </button>
                <button
                  type="button"
                  onClick={() => onDiscard(entry)}
                  disabled={disabled}
                  className="felixo-btn-icon felixo-scm-row-action is-danger"
                  title={t('git.descartarCaminho', { path: entry.path })}
                  aria-label={t('git.descartarCaminho', { path: entry.path })}
                >
                  <Undo2 size={13} aria-hidden />
                </button>
                <span className={`felixo-scm-badge is-${badge.tone}`} title={badge.label} aria-label={badge.label}>
                  {badge.letter}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
