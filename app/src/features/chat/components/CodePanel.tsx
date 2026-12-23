import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  CheckCircle2,
  FileText,
  GitBranch,
  GitCommit,
  RefreshCw,
  Undo2,
  X,
} from 'lucide-react'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { GitProjectSummary, Project } from '../types'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'

type CodePanelProps = {
  isOpen: boolean
  projects: Project[]
  activeProjectIds: Set<string>
  onClose: () => void
}

export function CodePanel({
  isOpen,
  projects,
  activeProjectIds,
  onClose,
}: CodePanelProps) {
  const { t } = useI18n()
  const dialog = useResizableDialog('code-panel')
  const projectOptions = useMemo(() => {
    const activeProjects = projects.filter((project) =>
      activeProjectIds.has(project.id),
    )

    return activeProjects.length > 0 ? activeProjects : projects
  }, [activeProjectIds, projects])
  const [selectedProjectPath, setSelectedProjectPath] = useState('')
  const [summary, setSummary] = useState<GitProjectSummary | null>(null)
  const [isLoading, setIsLoading] = useState(false)
  const [isMutating, setIsMutating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [commitMessage, setCommitMessage] = useState('')

  const selectedProject =
    projectOptions.find((project) => project.path === selectedProjectPath) ??
    projectOptions[0] ??
    null

  const refreshSummary = useCallback(async (projectPath: string) => {
    if (!projectPath) {
      setSummary(null)
      setError(translate('git.semProjeto'))
      return
    }

    setIsLoading(true)
    setError(null)

    const result = await window.felixo?.git?.getSummary({ projectPath })

    if (result?.ok && result.summary) {
      setSummary(result.summary)
      setError(null)
      setStatusMessage(null)
    } else {
      setSummary(null)
      setError(result?.message ?? translate('git.falhaConsulta'))
    }

    setIsLoading(false)
  }, [])

  async function executeGitMutation({
    action,
    confirmMessage,
    successMessage,
    onSuccess,
  }: {
    action: () => Promise<
      | {
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }
      | undefined
    >
    confirmMessage: string
    successMessage: string
    onSuccess?: () => void
  }) {
    if (!selectedProject) {
      setError(t('git.selecione'))
      return
    }

    if (!window.confirm(confirmMessage)) {
      return
    }

    setIsMutating(true)
    setError(null)
    setStatusMessage(null)

    try {
      const result = await action()

      if (!result?.ok) {
        setError(result?.message ?? t('git.falhaOperacao'))
        return
      }

      if (result.summary) {
        setSummary(result.summary)
      } else {
        await refreshSummary(selectedProject.path)
      }

      onSuccess?.()
      setStatusMessage(result.output || successMessage)
    } catch (mutationError) {
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : t('git.falhaOperacao'),
      )
    } finally {
      setIsMutating(false)
    }
  }

  function stageAll() {
    void executeGitMutation({
      confirmMessage: t('git.prepararTudo'),
      successMessage: t('git.preparadas'),
      action: async () =>
        window.felixo?.git?.stageAll({
          projectPath: selectedProject?.path ?? '',
        }) ?? createMissingGitBridgeResult(),
    })
  }

  function unstageAll() {
    void executeGitMutation({
      confirmMessage: t('git.removerStage'),
      successMessage: t('git.stageLimpo'),
      action: async () =>
        window.felixo?.git?.unstageAll({
          projectPath: selectedProject?.path ?? '',
        }) ?? createMissingGitBridgeResult(),
    })
  }

  function commitStagedChanges() {
    const message = commitMessage.trim()

    if (!message) {
      setError(t('git.informeMensagem'))
      return
    }

    void executeGitMutation({
      confirmMessage: t('git.confirmarCommit', { mensagem: message }),
      successMessage: t('git.commitCriado'),
      action: async () =>
        window.felixo?.git?.commit({
          projectPath: selectedProject?.path ?? '',
          message,
        }) ?? createMissingGitBridgeResult(),
      onSuccess: () => setCommitMessage(''),
    })
  }

  useEffect(() => {
    if (!isOpen || !selectedProject) {
      return
    }

    queueMicrotask(() => {
      refreshSummary(selectedProject.path)
    })
  }, [isOpen, refreshSummary, selectedProject])

  useEffect(() => {
    if (!isOpen) return
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  if (!isOpen) {
    return null
  }

  const displayedSummary = selectedProject ? summary : null

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
      onClick={onClose}
    >
      <section
        {...dialog.frameProps}
        className="@container relative flex max-h-[86vh] w-full max-w-[820px] flex-col rounded-3xl border border-white/10 bg-(--f-chat-dialog) shadow-shell"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-zinc-100">Code</h2>
            <p className="mt-1 text-xs text-zinc-500">
              {t('git.ajuda')}
            </p>
          </div>

          <button
            type="button"
            title={t('comum.fechar')}
            onClick={onClose}
            className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
          >
            <X size={16} aria-hidden="true" />
            <span className="sr-only">{t('comum.fechar')}</span>
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <FelixoSelect
              value={selectedProject?.path ?? ''}
              options={projectOptions.map((project) => ({ value: project.path, label: project.name }))}
              onChange={setSelectedProjectPath}
              disabled={projectOptions.length === 0}
              placeholder={projectOptions.length === 0 ? t('chat.git.nenhumProjeto') : t('git.escolha')}
              aria-label={t('git.projeto')}
              className="min-w-0 flex-1"
            />

            <button
              type="button"
              title={t('chat.git.atualizar')}
              onClick={() => refreshSummary(selectedProject?.path ?? '')}
              disabled={!selectedProject || isLoading}
              className="felixo-btn-icon flex h-10 w-10 items-center justify-center rounded-2xl border border-white/8 text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={isLoading ? 'animate-spin' : ''}
              />
              <span className="sr-only">{t('chat.git.atualizar')}</span>
            </button>
          </div>

          <div className="mb-4 grid gap-2 rounded-2xl border border-white/8 bg-black/10 p-3 @3xl:grid-cols-[auto_auto_minmax(0,1fr)_auto]">
            <button
              type="button"
              onClick={stageAll}
              disabled={!selectedProject || isLoading || isMutating || summary?.isClean}
              className="felixo-btn flex h-10 items-center justify-center gap-2 rounded-2xl border border-white/8 px-3 text-xs font-medium text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
            >
              <CheckCircle2 size={14} aria-hidden="true" />
              {t('git.stageTudo')}
            </button>

            <button
              type="button"
              onClick={unstageAll}
              disabled={!selectedProject || isLoading || isMutating || summary?.isClean}
              className="felixo-btn flex h-10 items-center justify-center gap-2 rounded-2xl border border-white/8 px-3 text-xs font-medium text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
            >
              <Undo2 size={14} aria-hidden="true" />
              Unstage
            </button>

            <input
              value={commitMessage}
              onChange={(event) => setCommitMessage(event.target.value)}
              placeholder={t('git.mensagem')}
              className="h-10 min-w-0 rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
            />

            <button
              type="button"
              onClick={commitStagedChanges}
              disabled={
                !selectedProject ||
                isLoading ||
                isMutating ||
                !commitMessage.trim()
              }
              className="felixo-btn flex h-10 items-center justify-center gap-2 rounded-2xl bg-zinc-100 px-4 text-xs font-medium text-zinc-950 hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-500"
            >
              <GitCommit size={14} aria-hidden="true" />
              Commit
            </button>
          </div>

          {error ? (
            <p className="rounded-2xl border border-theme-error/20 bg-theme-error/10 px-3 py-2 text-sm text-theme-error">
              {error}
            </p>
          ) : statusMessage ? (
            <p className="mb-4 rounded-2xl border border-theme-success/20 bg-theme-success/10 px-3 py-2 text-sm text-theme-success">
              {statusMessage}
            </p>
          ) : (
            <GitSummary summary={displayedSummary} isLoading={isLoading} />
          )}

          {!error && statusMessage && (
            <GitSummary summary={displayedSummary} isLoading={isLoading || isMutating} />
          )}
        </div>
        <DialogResizeHandles dialog={dialog} />
      </section>
    </div>
  )
}

function GitSummary({
  summary,
  isLoading,
}: {
  summary: GitProjectSummary | null
  isLoading: boolean
}) {
  const { t } = useI18n()
  if (isLoading && !summary) {
    return <p className="text-sm text-zinc-500">{t('git.consultando')}</p>
  }

  if (!summary) {
    return <p className="text-sm text-zinc-500">{t('git.selecione')}</p>
  }

  return (
    <div className="grid gap-3 @3xl:grid-cols-2">
      <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300">
          <GitBranch size={14} aria-hidden="true" />
          Status
        </div>
        <p className="font-mono text-xs text-zinc-500">
          Branch: {summary.branch ?? t('git.desconhecida')}
        </p>
        {summary.isClean ? (
          <p className="mt-3 text-sm text-theme-success">{t('git.treeLimpo')}</p>
        ) : (
          <pre className="mt-3 max-h-52 overflow-auto whitespace-pre-wrap rounded-xl bg-black/20 p-2 font-mono text-[11px] leading-relaxed text-zinc-300">
            {summary.statusLines.join('\n')}
          </pre>
        )}
      </section>

      <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300">
          <FileText size={14} aria-hidden="true" />
          Diff stat
        </div>
        <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-xl bg-black/20 p-2 font-mono text-[11px] leading-relaxed text-zinc-300">
          {summary.diffStat || t('git.semDiff')}
        </pre>
      </section>

      <section className="rounded-2xl border border-white/8 bg-black/10 p-3 @3xl:col-span-2">
        <div className="mb-2 flex items-center gap-2 text-xs font-medium text-zinc-300">
          <GitCommit size={14} aria-hidden="true" />
          {t('git.commitsRecentes')}
        </div>
        <pre className="max-h-52 overflow-auto whitespace-pre-wrap rounded-xl bg-black/20 p-2 font-mono text-[11px] leading-relaxed text-zinc-300">
          {summary.recentCommits.join('\n') || t('git.semCommits')}
        </pre>
      </section>
    </div>
  )
}

function createMissingGitBridgeResult() {
  return {
    ok: false,
    message: translate('git.semBridge'),
  }
}
