import { useCallback, useEffect, useMemo, useState } from 'react'
import { reportActionFailure } from '../../services/canvas-persistence-status'
import { mensagemDeFalha, resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import {
  ChevronRight,
  File as FileIcon,
  Folder,
  FolderGit2,
  FolderPlus,
  Loader2,
  Pencil,
  Play,
  SquarePen,
  Trash2,
} from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { OpenInVsCodeButton } from '../OpenInVsCodeButton'
import { folderDisplayName, sortProjectsByName } from './projects-panel-order'
import { buildRunCommand, type RunFileOptions } from '../../services/run-file-command'
import {
  canRunProjectFile,
  resolveProjectFileClick,
} from '../../services/project-file-action'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type CanvasProject = { id: string; name: string; path: string }
type DirectoryEntry = { name: string; isDirectory: boolean; path: string }
type Browsing = { project: CanvasProject; relativePath: string }

type ProjectsPanelProps = {
  onClose: () => void
  /** Notifies the canvas so the terminal menu picks up new projects. */
  onProjectsChanged?: () => void
  /** Unregisters a folder from the shared list — nothing is deleted on disk. */
  onRemoveFolder: (projectId: string) => Promise<boolean>
  /** Spawns a terminal whose process IS the file running — no shell typed after. */
  onRunFile: (options: RunFileOptions) => void
  /** Abre o arquivo num bloco do canvas, para ler e editar em vez de rodar. */
  onOpenFileInCanvas: (filePath: string, fileName: string) => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

/**
 * Canvas-side projects tool — one place for the whole folder story: register a
 * project (folder picker + repo detection), drop one from the list, browse a
 * registered folder's files, and run one of them in a new terminal.
 *
 * Browsing replaces the list in the same panel frame rather than opening a
 * second popover, the same way PromptsPanel swaps in its detail view.
 */
export function ProjectsPanel({
  onClose,
  onProjectsChanged,
  onRemoveFolder,
  onRunFile,
  onOpenFileInCanvas,
  toolsMenuOpen,
}: ProjectsPanelProps) {
  const { t } = useI18n()
  const [projects, setProjects] = useState<CanvasProject[]>([])
  const [busy, setBusy] = useState(false)
  const [browsing, setBrowsing] = useState<Browsing | null>(null)
  const [entries, setEntries] = useState<DirectoryEntry[] | null>(null)
  // The backend's own resolved absolute path for the folder being browsed —
  // used as-is for cwd instead of re-joining path fragments ourselves, which
  // would risk mixing '/' (used for relativePath) with the OS's separator.
  const [currentDirPath, setCurrentDirPath] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Pasta esperando confirmação para sair da lista. Confirmar em dois toques
  // dentro do próprio painel evita o window.confirm nativo, que cortaria a
  // animação com um diálogo modal do sistema.
  const [pendingRemovalId, setPendingRemovalId] = useState<string | null>(null)

  // Ordena aqui, e não a cada `setProjects`, para a ordem ser uma consequência
  // da lista e não algo que cada ponto de carga precise lembrar de aplicar. O
  // memo evita reordenar em renders que não mexeram nos projetos — a lista é
  // pequena, mas o painel re-renderiza a cada passo da remoção em dois toques.
  const sortedProjects = useMemo(() => sortProjectsByName(projects), [projects])

  const reload = useCallback(async () => {
    const result = await window.felixo?.projects?.list()
    if (result?.ok && Array.isArray(result.projects)) {
      setProjects(result.projects as CanvasProject[])
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.felixo?.projects?.list().then((result) => {
      if (!cancelled && result?.ok && Array.isArray(result.projects)) {
        setProjects(result.projects as CanvasProject[])
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!browsing) {
      return
    }
    let cancelled = false
    void window.felixo?.projects
      ?.listDirectory({ rootPath: browsing.project.path, subPath: browsing.relativePath })
      .then((result) => {
        if (cancelled) return
        if (result?.ok && Array.isArray(result.entries)) {
          setEntries(result.entries)
          setCurrentDirPath(result.path ?? browsing.project.path)
        } else {
          setLoadError(result?.message ?? translate('projetos.falhaListar'))
        }
      })
      // Rejeição do IPC: sem isto o "Carregando…" ficava preso e a rejeição escapava.
      .catch((error) => {
        if (!cancelled) setLoadError(mensagemDeFalha(error, translate('projetos.falhaListar')))
      })
    return () => {
      cancelled = true
    }
  }, [browsing])

  const addProject = useCallback(async () => {
    const bridge = window.felixo?.projects
    if (!bridge) {
      return
    }

    setBusy(true)
    try {
      const folder = await bridge.pickFolder()
      if (!folder) {
        return
      }

      const repos = await bridge.detectRepos(folder)
      const picked =
        repos.length > 0
          ? repos
          : [{ name: folderDisplayName(folder), path: folder }]

      // Skip repos already registered (same path) so re-adding a parent folder
      // doesn't create duplicates.
      const existingPaths = new Set(projects.map((project) => project.path))
      for (const repo of picked) {
        if (existingPaths.has(repo.path)) {
          continue
        }
        const saved = await resultadoDeIpc(
          () =>
            bridge.save({
              id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
              name: repo.name,
              path: repo.path,
            }),
          translate('projetos.falhaSalvar', { name: repo.name }),
        )
        if (!saved.ok) reportActionFailure('adicionar-projeto', saved.message)
      }

      await reload()
      onProjectsChanged?.()
    } catch (error) {
      reportActionFailure('adicionar-projeto', mensagemDeFalha(error, translate('projetos.falhaAdicionar')))
    } finally {
      setBusy(false)
    }
  }, [reload, onProjectsChanged, projects])

  // Passa pelo hook do canvas (não IPC direto) para o menu de terminais e esta
  // lista saírem da mesma fonte e reagirem juntos à remoção.
  const removeProject = useCallback(
    async (projectId: string) => {
      setPendingRemovalId(null)
      try {
        await onRemoveFolder(projectId)
      } catch (error) {
        reportActionFailure('remover-projeto', mensagemDeFalha(error, translate('projetos.falhaRemover')))
      }
      await reload()
      onProjectsChanged?.()
    },
    [onRemoveFolder, reload, onProjectsChanged],
  )

  // Reset the previous folder's listing synchronously, in the event handler
  // that changes `browsing` — not in the fetch effect — so that effect only
  // ever writes the RESULT of a request, never a synchronous reset.
  const openProject = (project: CanvasProject) => {
    setEntries(null)
    setLoadError(null)
    setPendingRemovalId(null)
    setBrowsing({ project, relativePath: '' })
  }

  const openSubfolder = (entry: DirectoryEntry) => {
    if (!browsing) return
    const nextRelative = browsing.relativePath
      ? `${browsing.relativePath}/${entry.name}`
      : entry.name
    setEntries(null)
    setLoadError(null)
    setBrowsing({ project: browsing.project, relativePath: nextRelative })
  }

  const goUp = () => {
    if (!browsing) return
    // O erro de abrir arquivo/editor era da pasta anterior: não fica sobre a listagem que carregou bem.
    setLoadError(null)
    if (!browsing.relativePath) {
      setBrowsing(null)
      setEntries(null)
      setCurrentDirPath(null)
      return
    }
    const parts = browsing.relativePath.split('/')
    parts.pop()
    setBrowsing({ project: browsing.project, relativePath: parts.join('/') })
  }

  /**
   * Pede ao processo principal que autorize o arquivo — estar dentro de um
   * projeto registrado é o que basta — e abre um bloco apontando para ele.
   */
  const openFileInCanvas = async (entry: DirectoryEntry) => {
    const result = await window.felixo?.textFiles?.openInProject({ path: entry.path })
    if (result?.ok && result.path) {
      onOpenFileInCanvas(result.path, result.name ?? entry.name)
      onClose()
    } else {
      setLoadError(result?.message ?? translate('projetos.falhaAbrirArquivo'))
    }
  }

  /**
   * Abre o arquivo num editor de terminal. Reaproveita o mesmo caminho de
   * "rodar num terminal": para o canvas, editar e rodar são a mesma coisa —
   * um bloco de terminal com um comando e um diretório.
   */
  const editFileInTerminal = async (entry: DirectoryEntry) => {
    if (!browsing || !currentDirPath) return

    const result = await window.felixo?.textFiles?.resolveEditor()
    if (!result?.ok || !result.editor) {
      setLoadError(result?.message ?? translate('projetos.semEditor'))
      return
    }

    onRunFile({
      command: result.editor.command,
      args: [...result.editor.args, entry.name],
      cwd: currentDirPath,
      label: `${entry.name} · ${browsing.project.name}`,
    })
    onClose()
  }

  const runFile = (entry: DirectoryEntry) => {
    if (!browsing || !currentDirPath) return
    const { command, args, fallbackCommand } = buildRunCommand(entry.name)
    onRunFile({
      command,
      args,
      cwd: currentDirPath,
      label: `${entry.name} · ${browsing.project.name}`,
      ...(fallbackCommand ? { fallbackCommand } : {}),
    })
    onClose()
  }

  const openEntry = (entry: DirectoryEntry) => {
    if (entry.isDirectory) {
      openSubfolder(entry)
    } else if (resolveProjectFileClick(entry.name) === 'run') {
      runFile(entry)
    } else {
      void editFileInTerminal(entry)
    }
  }

  const entryClickTitle = (entry: DirectoryEntry) => {
    if (entry.isDirectory) return undefined
    return resolveProjectFileClick(entry.name) === 'run'
      ? translate('projetos.rodarNum', { name: entry.name })
      : translate('projetos.abrirEditor', { name: entry.name })
  }

  const breadcrumb = browsing
    ? [browsing.project.name, ...browsing.relativePath.split('/').filter(Boolean)].join(' / ')
    : ''

  if (browsing) {
    return (
      <CanvasPanel
        title={browsing.project.name}
        panelId="project-browser"
        size="md"
        icon={<FolderGit2 size={15} />}
        onClose={onClose}
        toolsMenuOpen={toolsMenuOpen}
      >
        <div className="mb-2 flex items-center gap-1">
          <button
            type="button"
            onClick={goUp}
            className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/5 hover:text-zinc-200"
            title={t('projetos.voltar')}
            aria-label={t('projetos.voltarAnterior')}
          >
            <ChevronRight size={14} className="rotate-180" />
          </button>
          <span className="min-w-0 flex-1 truncate text-xs text-zinc-400" title={breadcrumb}>
            {breadcrumb}
          </span>
        </div>

        {entries === null && !loadError && (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-zinc-500">
            <Loader2 size={12} className="animate-spin" />
            {t('projetos.carregando')}
          </div>
        )}
        {loadError && <div className="px-2 py-2 text-xs text-theme-error">{loadError}</div>}
        {entries && entries.length === 0 && (
          <div className="px-2 py-2 text-xs text-zinc-500">{t('projetos.pastaVazia')}</div>
        )}
        <ul className="felixo-anim-stagger-list flex flex-col gap-0.5">
          {entries?.map((entry) => (
            <li key={entry.path} className="group flex items-center gap-1">
              <button
                type="button"
                onClick={() => openEntry(entry)}
                className="felixo-btn flex min-w-0 flex-1 items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-zinc-100 hover:bg-white/5"
                title={entryClickTitle(entry)}
              >
                {entry.isDirectory ? (
                  <Folder size={14} className="shrink-0 text-zinc-400" />
                ) : (
                  <FileIcon size={14} className="shrink-0 text-zinc-500" />
                )}
                <span className="min-w-0 flex-1 truncate">{entry.name}</span>
                {entry.isDirectory ? (
                  <ChevronRight size={14} className="shrink-0 text-zinc-500" />
                ) : (
                  <Pencil size={12} className="shrink-0 text-zinc-500" />
                )}
              </button>
              {/* Ações extras aparecem no hover. Sempre no DOM, só
                  transparentes, para a linha não mudar de largura. */}
              {!entry.isDirectory && canRunProjectFile(entry.name) && (
                <button
                  type="button"
                  onClick={() => runFile(entry)}
                  className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 opacity-0 transition-opacity duration-200 hover:bg-white/10 hover:text-(--f-core-white-soft) focus-visible:opacity-100 group-hover:opacity-100"
                  title={t('projetos.rodarNum', { name: entry.name })}
                  aria-label={t('projetos.rodar', { name: entry.name })}
                >
                  <Play size={14} />
                </button>
              )}
              {!entry.isDirectory && (
                <button
                  type="button"
                  onClick={() => void openFileInCanvas(entry)}
                  className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 opacity-0 transition-opacity duration-200 hover:bg-white/10 hover:text-(--f-core-white-soft) focus-visible:opacity-100 group-hover:opacity-100"
                  title={t('projetos.abrirBloco', { name: entry.name })}
                  aria-label={t('projetos.abrirCanvas', { name: entry.name })}
                >
                  <SquarePen size={14} />
                </button>
              )}
              <OpenInVsCodeButton
                path={entry.path}
                label={t('projetos.abrirVscode', { name: entry.name })}
                size={14}
                className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 opacity-0 transition-opacity duration-200 hover:bg-white/10 hover:text-(--f-core-white-soft) focus-visible:opacity-100 group-hover:opacity-100"
              />
            </li>
          ))}
        </ul>
      </CanvasPanel>
    )
  }

  return (
    <CanvasPanel
      title={t('projetos.titulo')}
      icon={<FolderGit2 size={15} />}
      onClose={onClose}
      panelId="projects"
      size="md"
      toolsMenuOpen={toolsMenuOpen}
    >
      <button
        type="button"
        onClick={() => void addProject()}
        disabled={busy}
        className="felixo-btn mb-3 flex w-full items-center justify-center gap-2 rounded-sm felixo-primary-action px-3 py-1.5 text-sm font-medium text-white hover:bg-white/16 disabled:opacity-50"
      >
        <FolderPlus size={15} />
        {busy ? t('projetos.adicionando') : t('projetos.adicionar')}
      </button>

      {sortedProjects.length === 0 ? (
        <p className="text-sm text-zinc-500">{t('projetos.nenhum')}</p>
      ) : (
        <ul className="felixo-anim-stagger-list flex flex-col gap-1">
          {sortedProjects.map((project) =>
            pendingRemovalId === project.id ? (
              <li
                key={project.id}
                className="flex items-center gap-1 rounded-sm bg-[color-mix(in_srgb,var(--color-error)_18%,transparent)] px-2 py-1.5 ring-1 ring-[color-mix(in_srgb,var(--color-error)_38%,transparent)]"
              >
                <span className="min-w-0 flex-1 truncate text-xs text-zinc-300">
                  {t('projetos.tirar')}<span className="text-zinc-100">{project.name}</span>{t('projetos.daLista')}
                </span>
                <button
                  type="button"
                  onClick={() => void removeProject(project.id)}
                  className="felixo-btn shrink-0 rounded-sm bg-theme-error px-2 py-1 text-xs font-medium text-(--f-core-black-deep) hover:bg-[color-mix(in_srgb,var(--color-error)_82%,white)]"
                >
                  {t('projetos.remover')}
                </button>
                <button
                  type="button"
                  onClick={() => setPendingRemovalId(null)}
                  className="felixo-btn shrink-0 rounded-sm px-2 py-1 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
                >
                  {t('projetos.cancelar')}
                </button>
              </li>
            ) : (
              <li
                key={project.id}
                className="group flex items-center gap-1 rounded-sm bg-zinc-800/60 px-2 py-1.5"
              >
                <button
                  type="button"
                  onClick={() => openProject(project)}
                  className="felixo-btn flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left"
                  title={t('projetos.abrirPastaRodar')}
                >
                  <Folder size={14} className="shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-100">{project.name}</span>
                    <span className="block truncate text-xs text-zinc-500" title={project.path}>
                      {project.path}
                    </span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-zinc-500" />
                </button>
                <OpenInVsCodeButton
                  path={project.path}
                  label={t('projetos.abrirVscode', { name: project.name })}
                  size={14}
                  className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 opacity-0 transition-opacity duration-200 hover:bg-white/10 hover:text-(--f-core-white-soft) focus-visible:opacity-100 group-hover:opacity-100"
                />
                <button
                  type="button"
                  onClick={() => setPendingRemovalId(project.id)}
                  // Sempre no DOM (só transparente) para a linha não mudar de
                  // largura no hover e empurrar o nome da pasta.
                  className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 opacity-0 transition-opacity duration-200 hover:bg-white/10 hover:text-theme-error focus-visible:opacity-100 group-hover:opacity-100"
                  title={t('projetos.tirarDaLista', { name: project.name })}
                  aria-label={t('projetos.removerDos', { name: project.name })}
                >
                  <Trash2 size={14} />
                </button>
              </li>
            ),
          )}
        </ul>
      )}
    </CanvasPanel>
  )
}
