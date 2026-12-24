import { useCallback, useEffect, useMemo, useState } from 'react'
import { reportActionFailure } from '../../services/canvas-persistence-status'
import { mensagemDeFalha, resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import {
  ChevronRight,
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  Trash2,
} from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { FolderBrowser } from './FolderBrowser'
import { OpenInVsCodeButton } from '../OpenInVsCodeButton'
import { CloneRepositoryButton } from '../CloneRepository'
import { onRepositoryCloned } from '../../services/repository-opening'
import { folderDisplayName, sortProjectsByName } from './projects-panel-order'
import type { RunFileOptions } from '../../services/run-file-command'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type CanvasProject = { id: string; name: string; path: string }
type BrowsedRoot = { name: string; path: string }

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
 * project (folder picker + repo detection), drop one from the list, or open any
 * folder just to browse it (`FolderBrowser`).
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
  const [browsing, setBrowsing] = useState<BrowsedRoot | null>(null)
  // Pastas abertas só para navegar; quem guarda (e autoriza) é o processo principal.
  const [openedFolders, setOpenedFolders] = useState<string[]>([])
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
      setOpenedFolders(result.openedFolders ?? [])
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void window.felixo?.projects?.list().then((result) => {
      if (!cancelled && result?.ok && Array.isArray(result.projects)) {
        setProjects(result.projects as CanvasProject[])
        setOpenedFolders(result.openedFolders ?? [])
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  // Painel em janela própria continua aberto depois do clone.
  useEffect(() => onRepositoryCloned(() => void reload()), [reload])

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

  const browse = (folderPath: string, name = folderDisplayName(folderPath)) => {
    setPendingRemovalId(null)
    setBrowsing({ name, path: folderPath })
  }

  const openFolder = async () => {
    const result = await resultadoDeIpc(
      () => window.felixo?.projects?.pickBrowseFolder(),
      translate('pastas.falhaAbrir'),
    )
    if (!result.ok) reportActionFailure('abrir-pasta', result.message)
    else if (result.value.path) browse(result.value.path)
  }

  if (browsing) {
    return (
      <CanvasPanel
        title={browsing.name}
        panelId="project-browser"
        size="lg"
        icon={<FolderGit2 size={15} />}
        onClose={onClose}
        toolsMenuOpen={toolsMenuOpen}
      >
        <FolderBrowser
          key={browsing.path}
          root={browsing}
          onExit={() => {
            setBrowsing(null)
            void reload()
          }}
          onClose={onClose}
          onRunFile={onRunFile}
          onOpenFileInCanvas={onOpenFileInCanvas}
        />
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
      <button
        type="button"
        onClick={() => void openFolder()}
        className="felixo-btn mb-3 flex w-full items-center justify-center gap-2 rounded-sm border border-white/12 px-3 py-1.5 text-sm text-zinc-200 hover:bg-white/10"
        title={t('pastas.abrirPastaDica')}
      >
        <FolderOpen size={15} />
        {t('pastas.abrirPasta')}
      </button>
      <CloneRepositoryButton className="felixo-btn mb-3 flex w-full items-center justify-center gap-2 rounded-sm border border-white/12 px-3 py-1.5 text-sm text-zinc-200 hover:bg-white/10" />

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
                  onClick={() => browse(project.path, project.name)}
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

      {openedFolders.length > 0 && (
        <>
          <h3 className="mb-1 mt-3 text-xs text-zinc-500">{t('pastas.abertas')}</h3>
          <ul className="flex flex-col gap-1">
            {openedFolders.map((folder) => (
              <li key={folder} className="flex items-center gap-1 rounded-sm bg-zinc-800/60 px-2 py-1.5">
                <button
                  type="button"
                  onClick={() => browse(folder)}
                  className="felixo-btn flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left"
                  title={folder}
                >
                  <FolderOpen size={14} className="shrink-0 text-zinc-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-zinc-100">{folderDisplayName(folder)}</span>
                    <span className="block truncate text-xs text-zinc-500">{folder}</span>
                  </span>
                  <ChevronRight size={14} className="shrink-0 text-zinc-500" />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </CanvasPanel>
  )
}
