import { useState, type ReactNode } from 'react'
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CloudDownload,
  CloudUpload,
  FolderOpen,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
} from 'lucide-react'
import type { GitProjectSummary } from '../../../chat/types'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { useI18n } from '../../../i18n/useI18n'
import { CloneRepositoryButton } from '../CloneRepository'

export type GitSync = 'fetch' | 'pull' | 'push'

type GitRepoBarProps = {
  repos: FelixoSelectOption[]
  repoPath: string
  summary: GitProjectSummary | null
  branches: string[]
  busy: boolean
  explorerOpen: boolean
  onSelectRepo: (path: string) => void
  onOpenFolder: () => void
  onSwitchBranch: (branch: string) => void
  /** Devolve se a branch foi criada: recusada, o nome digitado continua no campo. */
  onCreateBranch: (name: string) => Promise<boolean>
  onSync: (kind: GitSync) => void
  onRefresh: () => void
  onToggleExplorer: () => void
}

/**
 * O cabeçalho do Source Control, na ordem do GitHub Desktop: em que repositório
 * estou, em que branch, e o que falta trocar com o remoto.
 *
 * O botão principal muda com o estado, como lá: publicar (branch sem remoto),
 * puxar (há commit no remoto), enviar (há commit só aqui) ou buscar. Puxar vem
 * antes de enviar porque o git recusa o envio de quem está atrás.
 */
export function GitRepoBar({
  repos,
  repoPath,
  summary,
  branches,
  busy,
  explorerOpen,
  onSelectRepo,
  onOpenFolder,
  onSwitchBranch,
  onCreateBranch,
  onSync,
  onRefresh,
  onToggleExplorer,
}: GitRepoBarProps) {
  const { t } = useI18n()
  /** Branch nova sendo digitada, e em qual repositório: trocar de repositório fecha o formulário. */
  const [draft, setDraft] = useState<{ repo: string; name: string } | null>(null)
  const newBranch = draft?.repo === repoPath ? draft.name : null
  const setNewBranch = (name: string | null) => setDraft(name === null ? null : { repo: repoPath, name })

  const ahead = summary?.ahead ?? 0
  const behind = summary?.behind ?? 0
  const branchOptions = [...new Set([...branches, ...(summary?.branch ? [summary.branch] : [])])]
    .sort()
    .map((name) => ({ value: name, label: name }))

  const sync: { kind: GitSync; label: string; title: string; icon: ReactNode; disabled: boolean } = !summary?.upstream
    ? {
        kind: 'push',
        label: t('git.publicar'),
        title: summary?.hasOrigin ? t('git.publicarDica') : t('git.semOrigin'),
        icon: <CloudUpload size={14} aria-hidden />,
        disabled: !summary?.hasOrigin || !summary.branch,
      }
    : behind > 0
      ? { kind: 'pull', label: t('git.puxar'), title: t('git.puxarDica'), icon: <ArrowDownToLine size={14} aria-hidden />, disabled: false }
      : ahead > 0
        ? { kind: 'push', label: t('git.enviar'), title: t('git.enviarDica'), icon: <ArrowUpFromLine size={14} aria-hidden />, disabled: false }
        : { kind: 'fetch', label: t('git.buscar'), title: t('git.buscarDica'), icon: <CloudDownload size={14} aria-hidden />, disabled: false }

  const create = async () => {
    const name = newBranch?.trim()
    if (name && (await onCreateBranch(name))) setNewBranch(null)
  }

  return (
    <>
      <header className="felixo-scm-head">
        {summary && (
          <button
            type="button"
            onClick={onToggleExplorer}
            className="felixo-btn-icon felixo-scm-head-icon"
            title={explorerOpen ? t('git.esconderExplorador') : t('git.mostrarExplorador')}
            aria-label={explorerOpen ? t('git.esconderExplorador') : t('git.mostrarExplorador')}
            aria-pressed={explorerOpen}
          >
            {explorerOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
        )}
        <div className="felixo-scm-head-field is-repo">
          <span className="felixo-scm-head-caption">{t('git.repositorioAtual')}</span>
          <div className="felixo-scm-head-control">
            <FelixoSelect
              value={repoPath}
              options={repos}
              onChange={onSelectRepo}
              placeholder={t('git.escolhaRepo')}
              searchable={repos.length > 8}
              aria-label={t('git.repositorio')}
              className="felixo-scm-project"
            />
            <button
              type="button"
              onClick={onOpenFolder}
              className="felixo-btn felixo-scm-head-action"
              title={t('git.abrirPastaDica')}
              aria-label={t('git.abrirPasta')}
            >
              <FolderOpen size={13} aria-hidden />
              <span className="felixo-scm-head-label">{t('git.abrirPasta')}</span>
            </button>
            <CloneRepositoryButton className="felixo-btn felixo-scm-head-action" labelClassName="felixo-scm-head-label" />
          </div>
        </div>
        {summary && (
          <div className="felixo-scm-head-field">
            <span className="felixo-scm-head-caption">{t('git.branchRotulo')}</span>
            <div className="felixo-scm-head-control" title={t('git.branchAtual')}>
              <FelixoSelect
                value={summary.branch ?? ''}
                options={branchOptions}
                onChange={onSwitchBranch}
                disabled={busy}
                searchable={branchOptions.length > 8}
                placeholder={t('git.semBranch')}
                aria-label="Branch"
                className="felixo-scm-branch"
              />
              <button
                type="button"
                onClick={() => setNewBranch(newBranch === null ? '' : null)}
                disabled={busy}
                className="felixo-btn-icon felixo-scm-head-icon"
                title={t('git.novaBranch')}
                aria-label={t('git.novaBranch')}
                aria-expanded={newBranch !== null}
              >
                <Plus size={14} aria-hidden />
              </button>
            </div>
          </div>
        )}
        {summary && (
          <div className="felixo-scm-head-field is-sync">
            <span
              className="felixo-scm-head-caption"
              title={summary.upstream ? t('git.aheadBehind', { upstream: summary.upstream, ahead, behind }) : t('git.semUpstream')}
            >
              {summary.upstream ?? t('git.semRemoto')}
            </span>
            <div className="felixo-scm-head-control">
              <button
                type="button"
                onClick={() => onSync(sync.kind)}
                disabled={busy || sync.disabled}
                className="felixo-btn felixo-scm-head-action felixo-scm-sync-main"
                title={sync.title}
                aria-label={`${sync.label}${ahead > 0 ? ` ↑${ahead}` : ''}${behind > 0 ? ` ↓${behind}` : ''}`}
              >
                {sync.icon}
                <span>{sync.label}</span>
                {ahead > 0 && <span className="felixo-scm-head-count">↑{ahead}</span>}
                {behind > 0 && <span className="felixo-scm-head-count">↓{behind}</span>}
              </button>
              {/* Envio recusado porque o remoto andou só se resolve buscando: o "Buscar" nunca pode sumir. */}
              {sync.kind !== 'fetch' && (summary.hasOrigin || summary.upstream) && (
                <button
                  type="button"
                  onClick={() => onSync('fetch')}
                  disabled={busy}
                  className="felixo-btn-icon felixo-scm-head-icon"
                  title={t('git.buscarDica')}
                  aria-label={t('git.buscar')}
                >
                  <CloudDownload size={14} aria-hidden />
                </button>
              )}
              <button
                type="button"
                onClick={onRefresh}
                disabled={busy}
                className="felixo-btn-icon felixo-scm-head-icon"
                title={t('git.atualizar')}
                aria-label={t('git.atualizar')}
              >
                <RefreshCw size={14} className={busy ? 'felixo-spin' : undefined} />
              </button>
            </div>
          </div>
        )}
      </header>

      {summary && newBranch !== null && (
        <form
          className="felixo-scm-new-branch"
          onSubmit={(event) => {
            event.preventDefault()
            void create()
          }}
        >
          <input
            value={newBranch}
            onChange={(event) => setNewBranch(event.target.value)}
            placeholder={t('git.nomeDaBranch')}
            aria-label={t('git.nomeDaBranch')}
            spellCheck={false}
            autoFocus
          />
          <button type="submit" disabled={busy || !newBranch.trim()} className="felixo-btn felixo-scm-commit">
            {t('git.criarBranch')}
          </button>
          <button type="button" onClick={() => setNewBranch(null)} className="felixo-btn felixo-scm-head-action">
            {t('git.cancelar')}
          </button>
        </form>
      )}
    </>
  )
}
