import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Check, FolderOpen, GitBranch, Loader2, Plus, Settings, Trash2, X } from 'lucide-react'
import type { Project } from '../types'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type Tab = 'repo' | 'workspace'

type ProjectsModalProps = {
  isOpen: boolean
  projects: Project[]
  onClose: () => void
  onAddProjects: (projects: Project[]) => void
  onRemoveProject: (project: Project) => void
  onUpdateProject: (project: Project) => void
}

export function ProjectsModal({
  isOpen,
  projects,
  onClose,
  onAddProjects,
  onRemoveProject,
  onUpdateProject,
}: ProjectsModalProps) {
  const { t } = useI18n()
  const dialog = useResizableDialog<HTMLDivElement>('projects')
  const [tab, setTab] = useState<Tab>('repo')
  const [loading, setLoading] = useState(false)
  const [detected, setDetected] = useState<{ name: string; path: string }[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)

  const resetWorkspaceSelection = useCallback(() => {
    setDetected([])
    setSelected(new Set())
  }, [])

  const closeModal = useCallback(() => {
    resetWorkspaceSelection()
    setEditingProjectId(null)
    onClose()
  }, [onClose, resetWorkspaceSelection])

  useEffect(() => {
    if (isOpen) {
      dialogRef.current?.showModal()
    } else {
      dialogRef.current?.close()
    }
  }, [isOpen])

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') closeModal()
    }
    if (isOpen) document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [closeModal, isOpen])

  async function pickRepo() {
    if (!window.felixo?.projects) return
    setLoading(true)
    try {
      const folderPath = await window.felixo.projects.pickFolder()
      if (!folderPath) return
      // `pickFolder()` devolve o caminho nativo do SO — no Windows ele usa
      // `\`, então dividir só por `/` não separava nada e o nome do projeto
      // aparecia como o caminho absoluto inteiro. Mesma normalização de
      // `model-storage.ts#getExecutableName`.
      const name = folderPath.replaceAll('\\', '/').split('/').filter(Boolean).at(-1) ?? folderPath
      const alreadyAdded = projects.some((p) => p.path === folderPath)
      if (!alreadyAdded) {
        onAddProjects([{ id: crypto.randomUUID(), name, path: folderPath }])
      }
    } finally {
      setLoading(false)
    }
  }

  async function pickWorkspace() {
    if (!window.felixo?.projects) return
    setLoading(true)
    try {
      const folderPath = await window.felixo.projects.pickFolder()
      if (!folderPath) {
        setLoading(false)
        return
      }
      const repos = await window.felixo.projects.detectRepos(folderPath)
      const existingPaths = new Set(projects.map((p) => p.path))
      const fresh = repos.filter((r) => !existingPaths.has(r.path))
      setDetected(fresh)
      setSelected(new Set(fresh.map((r) => r.path)))
    } catch (err) {
      console.error('[projects] pickWorkspace error:', err)
    } finally {
      setLoading(false)
    }
  }

  function toggleSelected(path: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(path)) {
        next.delete(path)
      } else {
        next.add(path)
      }
      return next
    })
  }

  function confirmWorkspace() {
    const toAdd = detected
      .filter((r) => selected.has(r.path))
      .map((r) => ({ id: crypto.randomUUID(), name: r.name, path: r.path }))
    if (toAdd.length > 0) onAddProjects(toAdd)
    resetWorkspaceSelection()
  }

  if (!isOpen) return <ExitPresence>{null}</ExitPresence>

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs"
        onClick={closeModal}
      >
        <div
          {...dialog.frameProps}
          className="felixo-anim-dialog-in relative flex max-h-[86vh] w-full max-w-lg flex-col rounded-2xl border border-white/8 bg-(--f-chat-dialog-alt) shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <h2 className="text-[14px] font-semibold text-zinc-200">{t('chat.projetos')}</h2>
            <button
              type="button"
              onClick={closeModal}
              title={t('comum.fechar')}
              aria-label={t('comum.fechar')}
              className="felixo-btn-icon rounded-sm p-1 text-zinc-500 hover:text-zinc-300"
            >
              <X size={14} />
            </button>
          </div>

          {/* Tabs */}
          <div className="flex gap-1 border-b border-white/8 px-5 pt-3">
            {(['repo', 'workspace'] as Tab[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => { setTab(t); setDetected([]); setSelected(new Set()) }}
                className={[
                  'felixo-btn -mb-px border-b-2 px-3 pb-2.5 text-[12px]',
                  tab === t
                    ? 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-zinc-200'
                    : 'border-transparent text-zinc-500 hover:text-zinc-300',
                ].join(' ')}
              >
                {t === 'repo' ? translate('chat.git.repositorio') : 'Workspace'}
              </button>
            ))}
          </div>

          <div className="min-h-0 overflow-y-auto">
            <div className="flex flex-col gap-4 px-5 py-5">
              {tab === 'repo' && (
                <>
                  <p className="text-[12px] text-zinc-500">
                    {t('chat.proj.selecioneRepo')}
                  </p>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={pickRepo}
                    className="felixo-btn flex h-9 items-center gap-2 rounded-lg border border-white/8 bg-white/4 px-3 text-[12px] text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {loading ? <Loader2 size={13} className="animate-spin" /> : <FolderOpen size={13} />}
                    {t('chat.proj.selecionarPasta')}
                  </button>
                </>
              )}

              {tab === 'workspace' && (
                <>
                  <p className="text-[12px] text-zinc-500">
                    {t('chat.proj.workspace.antes')} <code className="rounded-sm bg-white/6 px-1 text-zinc-400">.git</code> {t('chat.proj.workspace.depois')}
                  </p>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={pickWorkspace}
                    className="felixo-btn flex h-9 items-center gap-2 rounded-lg border border-white/8 bg-white/4 px-3 text-[12px] text-zinc-300 hover:bg-white/8 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {loading ? <Loader2 size={13} className="animate-spin" /> : <FolderOpen size={13} />}
                    {t('chat.proj.selecionarWorkspace')}
                  </button>

                  {detected.length > 0 && (
                    <>
                      <div className="max-h-48 overflow-y-auto rounded-lg border border-white/8">
                        {detected.map((repo) => (
                          <label
                            key={repo.path}
                            className="flex cursor-pointer items-center gap-3 px-3 py-2.5 transition hover:bg-white/4"
                          >
                            <input
                              type="checkbox"
                              checked={selected.has(repo.path)}
                              onChange={() => toggleSelected(repo.path)}
                              className="accent-amber-400"
                            />
                            <GitBranch size={12} className="shrink-0 text-zinc-500" />
                            <span className="min-w-0">
                              <span className="block truncate text-[12px] text-zinc-300">{repo.name}</span>
                              <span className="block truncate text-[10px] text-zinc-600">{repo.path}</span>
                            </span>
                          </label>
                        ))}
                      </div>
                      <button
                        type="button"
                        disabled={selected.size === 0}
                        onClick={confirmWorkspace}
                        className="felixo-btn flex h-9 items-center gap-2 self-end rounded-lg bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-4 text-[12px] text-(--color-warning) hover:bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Plus size={13} />
                        {t(selected.size === 1 ? 'chat.proj.adicionar.um' : 'chat.proj.adicionar.varios', { total: selected.size })}
                      </button>
                    </>
                  )}

                  {detected.length === 0 && !loading && (
                    <p className="text-center text-[11px] text-zinc-700">
                      {t('chat.proj.nenhum')}
                    </p>
                  )}
                </>
              )}
            </div>

            {/* Project list */}
            {projects.length > 0 && (
              <div className="border-t border-white/8 px-5 py-4">
                <p className="mb-2 text-[11px] text-zinc-600">{t('chat.proj.adicionados')}</p>
                <div className="max-h-64 space-y-1 overflow-y-auto">
                  {projects.map((project) => (
                    <div key={project.id}>
                      <div className="flex items-center gap-2 rounded-lg px-2 py-1.5">
                        <GitBranch size={12} className="shrink-0 text-zinc-600" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] text-zinc-300">{project.name}</span>
                          <span className="block truncate text-[10px] text-zinc-600">{project.path}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProjectId(
                              editingProjectId === project.id ? null : project.id,
                            )
                          }
                          className={[
                            'felixo-btn-icon shrink-0 rounded-sm p-1',
                            editingProjectId === project.id
                              ? 'text-(--color-warning)'
                              : 'text-zinc-600 hover:text-zinc-300',
                          ].join(' ')}
                          title={t('chat.proj.configurar')}
                        >
                          <Settings size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveProject(project)}
                          title={t('projetos.removerDos', { name: project.name })}
                          aria-label={t('projetos.removerDos', { name: project.name })}
                          className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-600 hover:text-theme-error"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>

                      {editingProjectId === project.id && (
                        <ProjectInstructionsEditor
                          project={project}
                          onSave={(updated) => {
                            onUpdateProject(updated)
                            setEditingProjectId(null)
                          }}
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <DialogResizeHandles dialog={dialog} />
        </div>
      </div>
    </ExitPresence>
  )
}

function ProjectInstructionsEditor({
  project,
  onSave,
}: {
  project: Project
  onSave: (project: Project) => void
}) {
  const { t } = useI18n()
  const [instructions, setInstructions] = useState(project.instructions ?? '')
  const [docsDirectory, setDocsDirectory] = useState(project.docsDirectory ?? '')

  return (
    <div className="mx-2 mb-2 flex flex-col gap-3 rounded-lg border border-white/6 bg-white/2 px-3 py-3">
      <div className="flex flex-col gap-1">
        <label className="text-[11px] font-medium text-zinc-500">
          {t('chat.proj.instrucoes')}
        </label>
        <textarea
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          maxLength={4000}
          rows={4}
          placeholder={t('chat.proj.instrucoesExemplo')}
          className="resize-y rounded-md border border-white/8 bg-white/4 px-2.5 py-2 text-[12px] text-zinc-300 placeholder:text-zinc-700 focus:border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] focus:outline-hidden"
        />
        <span className="text-right text-[10px] text-zinc-700">
          {instructions.length}/4000
        </span>
      </div>

      <div className="flex flex-col gap-1">
        <label className="text-[11px] font-medium text-zinc-500">
          {t('chat.proj.docs')}
        </label>
        <input
          type="text"
          value={docsDirectory}
          onChange={(e) => setDocsDirectory(e.target.value)}
          placeholder="docs"
          className="h-8 rounded-md border border-white/8 bg-white/4 px-2.5 text-[12px] text-zinc-300 placeholder:text-zinc-700 focus:border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] focus:outline-hidden"
        />
        <p className="text-[10px] text-zinc-700">
          {t('chat.proj.docsAjuda')}
        </p>
      </div>

      <button
        type="button"
        onClick={() =>
          onSave({
            ...project,
            instructions: instructions.trim() || undefined,
            docsDirectory: docsDirectory.trim() || undefined,
          })
        }
        className="felixo-btn flex h-8 items-center gap-1.5 self-end rounded-lg bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 text-[11px] text-(--color-warning) hover:bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)]"
      >
        <Check size={12} />
        {t('config.salvar')}
      </button>
    </div>
  )
}
