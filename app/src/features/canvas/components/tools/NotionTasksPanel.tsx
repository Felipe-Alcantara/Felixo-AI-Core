import { Fragment, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Bot,
  Check,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  CalendarDays,
  ChevronDown,
  ChevronRight,
  Clock,
  Columns3,
  Copy,
  Database,
  Download,
  ExternalLink,
  KeyRound,
  Layers,
  LayoutGrid,
  ListTodo,
  NotebookPen,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings2,
  Trash2,
  X,
} from 'lucide-react'
import { getLocale, translate } from '../../../i18n/i18n-store'
import { formatShortDate } from '../../services/notion-date'
import { proximoItemDoMenu } from '../../services/menu-keyboard'
import { buildExportTable, exportFileName, statusText, toCsv, toMarkdown } from '../../services/notion-table-export'
import { changedTaskFields } from '../../services/notion-task-changes'
import { useI18n } from '../../../i18n/useI18n'
import { DeferredMarkdownContent } from '../../../shared/components/DeferredMarkdownContent'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { useDismissOnOutside } from '../../../shared/focus/useDismissOnOutside'
import { CHAIN_ACCOUNT_VALUE, readAgentLaunchPreferences } from '../../services/agent-launch-preferences'
import { buildNotionTaskAgentOptions, buildTaskContext } from '../../services/notion-task-agent'
import { MAX_BATCH_TASKS } from '../../services/orchestration-batch'
import type { NewTerminalOptions } from '../../services/new-terminal-options'
import type { CanvasAgentLaunchTask } from '../../types'
import type {
  NotionConnection,
  NotionDatabase,
  NotionSchemaProperty,
  NotionTask,
} from '../../../shared/types/notion'
import { hasVisibleColumnsPreference, readVisibleColumns, saveVisibleColumns } from '../../services/notion-table-columns'
import { nextSortState, readSortState, saveSortState, sortTasks, type SortState } from '../../services/notion-task-sort'
import { ROW_PAGE_SIZE, defaultVisibleColumns, formatPropertyValue, hasTaskRoles, nextRowLimit } from '../../services/notion-table-view'
import {
  effectiveRepoFilter,
  filterBySearch,
  filterByStage,
  migrateHiddenCompleted,
  readTaskScope,
  repoChoices,
  saveTaskScope,
  stageChoices,
  stageColor,
  type NotionTaskScope,
} from '../../services/notion-task-scope'
import {
  BUILT_IN_VIEWS,
  NO_VALUE_FILTER,
  createViewId,
  countByStatus,
  describeFilterValues,
  filterTasksByView,
  filterValueChoices,
  isBuiltInView,
  listFilterableProperties,
  planRepoViews,
  readCustomViews,
  repoViewsLabel,
  saveCustomViews,
  type NotionStatusScope,
  type NotionTaskView,
} from '../../services/notion-task-views'
import {
  decideSyncStatusAfterNetwork,
  hasUsableCachedSnapshot,
  type PanelSyncStatus,
} from '../../services/notion-sync-status'
import { createRefreshCoordinator, targetChanged } from '../../services/notion-refresh-coordinator'
import { AUTO_SYNC_BASE_INTERVAL_MS, TABLE_LOAD_ROW_LIMIT, nextAutoSyncDelayMs, shouldDeferAutoSync } from '../../services/notion-sync-backoff'
import type { PanelMemory } from '../../services/panel-memory'
import { useKept } from '../../hooks/useKept'
import {
  REPO_BOARD_VIEW,
  buildRepoCards,
  localFolderForTask,
  markLocalFolders,
  type LocalProject,
  filterRepoCards,
  filterTasksByGroup,
  listGroupableProperties,
  listRelationProperties,
  listTagCandidates,
  openingViewId,
  readRepoBoardSettings,
  relationTarget,
  resolveDetailsVia,
  resolveGroupBy,
  resolveTagProperties,
  saveRepoBoardSettings,
  type RepoBoardSettings,
  type RepoCard,
} from '../../services/notion-repo-board'
import {
  keepIfListed,
  selectionPatch,
  type NotionTasksSelection,
  type NotionTasksSelectionPatch,
} from '../../services/notion-tasks-selection'
import { useNotionDetailsSource } from '../../hooks/useNotionDetailsSource'
import { NotionRepoBoard } from './NotionRepoBoard'
import { areaDeTransferencia } from '../../../shared/janelas/multijanela'
import { ExitPresence } from '../../../shared/components/ExitPresence'

type TaskDraft = {
  title: string
  completed: boolean
  status: string
  dueDate: string
  priority: string
  text: string
}

type TaskContentState = {
  status: 'loading' | 'loaded' | 'error'
  content: string
  message?: string
}


const inputClass =
  'w-full rounded-sm border border-white/10 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100 outline-hidden focus:border-white/10'
const STATUS_SCOPE_OPTIONS: FelixoSelectOption[] = [
  { value: 'open', get label() { return translate('notion.escopo.abertas') } },
  { value: 'done', get label() { return translate('notion.escopo.concluidas') } },
  { value: 'all', get label() { return translate('notion.escopo.todas') } },
]

/** O que cada aba junta, em palavras: as etapas do Notion são mais finas do que as três abas. */
const STATUS_TAB_HINTS: Record<NotionStatusScope, string> = {
  get open() { return translate('notion.aba.abertas') },
  get done() { return translate('notion.aba.concluidas') },
  get all() { return translate('notion.aba.todas') },
}
/** Ponto com a cor que a etapa tem no Notion. */
const STAGE_DOT: Record<string, string> = {
  default: 'bg-zinc-500',
  gray: 'bg-zinc-400',
  brown: 'bg-amber-800',
  orange: 'bg-orange-500',
  yellow: 'bg-yellow-400',
  green: 'bg-emerald-500',
  blue: 'bg-sky-500',
  purple: 'bg-violet-500',
  pink: 'bg-pink-500',
  red: 'bg-red-500',
}
const iconButtonClass = 'felixo-btn-icon rounded-md border border-white/10 p-1.5 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-50'
const buttonClass =
  'felixo-btn flex items-center justify-center gap-1.5 rounded-sm bg-zinc-700 px-2 py-1.5 text-xs text-zinc-100 hover:bg-zinc-600 disabled:cursor-not-allowed disabled:opacity-50'

type SortableHeaderProps = {
  column: string
  label: string
  sort: SortState | null
  onSort: (column: string) => void
}

/**
 * Cabeçalho de coluna clicável: alterna crescente → decrescente → nenhuma
 * ordenação a cada clique (ver `nextSortState`). O ícone mostra a seta certa
 * só na coluna ativa; nas demais fica um `ArrowUpDown` neutro, sempre visível
 * (não só no hover), pra ficar claro que a coluna é ordenável antes de clicar.
 */
function SortableHeader({ column, label, sort, onSort }: SortableHeaderProps) {
  const active = sort?.column === column
  const Icon = active ? (sort.direction === 'asc' ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-1 truncate text-left font-medium ${active ? 'text-zinc-200' : 'text-zinc-500 hover:text-zinc-300'}`}
      onClick={() => onSort(column)}
      title={active ? translate(sort.direction === 'asc' ? 'notion.ordem.crescente' : 'notion.ordem.decrescente', { coluna: label }) : translate('notion.ordem.ordenar', { coluna: label })}
    >
      <span className="truncate">{label}</span>
      <Icon size={11} className="shrink-0" aria-hidden="true" />
    </button>
  )
}

const EXPORT_FORMATS = [
  { value: 'csv', label: 'CSV (.csv)' },
  { value: 'md', label: 'Markdown (.md)' },
  { value: 'xlsx', label: 'Excel (.xlsx)' },
] as const
type ExportFormat = (typeof EXPORT_FORMATS)[number]['value']
// Por espalhamento, como nos outros menus: com o atributo escrito no JSX o inventário contaria o item duas vezes.
const MENU_ITEM = { role: 'menuitem' } as const

/** Botão "Exportar" da barra da tabela: mesmo popover do seletor de colunas, com o teclado de menu. */
function ExportMenu({ disabled, onExport }: { disabled: boolean; onExport: (format: ExportFormat) => void }) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  useDismissOnOutside(open, containerRef, () => {
    // Esc com o foco no menu devolve o foco ao botão, senão ele cai no corpo da página.
    if (containerRef.current?.contains(containerRef.current.ownerDocument.activeElement)) buttonRef.current?.focus()
    setOpen(false)
  })
  useEffect(() => {
    if (open) containerRef.current?.querySelector<HTMLElement>('[role^=menuitem]')?.focus()
  }, [open])

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        className={iconButtonClass}
        onClick={() => setOpen((value) => !value)}
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t('notion.exportar.botao')}
        title={t('notion.exportar.dica')}
      >
        <Download size={14} />
      </button>
      <ExitPresence>
        {open && !disabled && (
          <div
            role="menu"
            aria-label={t('notion.exportar.botao')}
            className="felixo-anim-menu-in absolute right-0 top-[calc(100%+0.375rem)] z-20 w-44 rounded-lg border border-white/10 bg-zinc-900 p-1 shadow-xl"
            onKeyDown={(event) => {
              // Delete, setas e letras são teclas do canvas: não saem do menu.
              event.stopPropagation()
              if (event.key === 'Tab') {
                setOpen(false)
                return
              }
              const items = [...event.currentTarget.querySelectorAll<HTMLElement>('[role^=menuitem]')]
              const next = proximoItemDoMenu(event.key, items.indexOf(event.currentTarget.ownerDocument.activeElement as HTMLElement), items.length)
              if (next === null) return
              event.preventDefault()
              items[next]?.focus()
            }}
          >
            {EXPORT_FORMATS.map((format) => (
              <button
                key={format.value}
                type="button"
                {...MENU_ITEM}
                className="felixo-btn block w-full rounded-sm px-2 py-1.5 text-left text-[11px] text-zinc-300 hover:bg-white/5 focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
                onClick={() => {
                  setOpen(false)
                  buttonRef.current?.focus()
                  onExport(format.value)
                }}
              >
                {format.label}
              </button>
            ))}
          </div>
        )}
      </ExitPresence>
    </div>
  )
}

/**
 * Conteúdo do bloco "Tarefas Notion" do canvas (`NotionTasksNode`). Cabeçalho,
 * mover, redimensionar e fechar pertencem ao bloco — aqui fica só a lista.
 * A conexão e a database escolhidas voltam do `data` do bloco (`savedSelection`)
 * e cada troca sobe por `onSelectionChange`, para o bloco reabrir onde estava.
 * A sincronização automática segue o mesmo caminho (`savedAutoSync`).
 */
/** A última carga que está em `tasks`: de qual database, quantas linhas e quando a rede respondeu (0 = só o snapshot local). */
type LoadedTasks = { key: string; rows: number; at: number }

/** O que estava em andamento quando o bloco saiu da vista não volta como se ainda estivesse. */
function resumeMemory(memory: PanelMemory): PanelMemory {
  if (memory.get('syncStatus') === 'syncing') memory.set('syncStatus', 'idle')
  const contents = Object.entries((memory.get('taskContentById') ?? {}) as Record<string, TaskContentState>)
  const loaded = Object.fromEntries(contents.filter(([, content]) => content.status !== 'loading'))
  memory.set('taskContentById', loaded)
  if (!loaded[String(memory.get('expandedTaskId'))]) memory.set('expandedTaskId', null)
  return memory
}

export function NotionTasksPanel({
  savedSelection,
  onSelectionChange,
  savedAutoSync = true,
  onAutoSyncChange,
  onSendToAgent,
  onWriteTasks,
  onOpenBatch,
  canvasProjects,
  memory: blockMemory,
}: {
  savedSelection?: NotionTasksSelection
  onSelectionChange?: (patch: NotionTasksSelectionPatch) => void
  savedAutoSync?: boolean
  onAutoSyncChange?: (enabled: boolean) => void
  /** Abre um agente com a task (vem do bloco no canvas); ausente = sem o botão. */
  onSendToAgent?: (options: NewTerminalOptions) => void
  /** Abre o formulário do Agente com o Escritor de tasks neste database; ausente = sem o botão. */
  onWriteTasks?: (selection: NotionTasksSelection) => void
  /** Abre as linhas marcadas como um lote do Orquestrador; sem ele as caixas não aparecem. */
  onOpenBatch?: (tasks: CanvasAgentLaunchTask[]) => Promise<{ ok: boolean; message: string }>
  /** Lista de projetos do canvas: cada recarga dela (pasta cadastrada ou removida) faz o Painel reler. */
  canvasProjects?: readonly unknown[]
  /** O que o bloco mostrava antes de sair da vista (`panel-memory.ts`); ausente = começa do zero. */
  memory?: PanelMemory
} = {}) {
  const { t, locale } = useI18n()
  const api = window.felixo?.notion
  const [memory] = useState<PanelMemory>(() => resumeMemory(blockMemory ?? new Map()))
  const [connections, setConnections] = useKept<NotionConnection[]>(memory, 'connections', [])
  const [secureStorage, setSecureStorage] = useState<{ ok: boolean; reason: string | null } | null>(null)
  const [connectionId, setConnectionId] = useState(savedSelection?.connectionId ?? '')
  const [connectionLabel, setConnectionLabel] = useState(() => translate('notion.conexao.nomePadrao'))
  const [profileId, setProfileId] = useState('default')
  const [token, setToken] = useState('')
  const [showConnectionForm, setShowConnectionForm] = useState(false)
  // Vazio = o formulário cria uma conexão; com id, atualiza aquela.
  const [editingConnectionId, setEditingConnectionId] = useState('')
  const [showWorkspaceSettings, setShowWorkspaceSettings] = useState(false)
  const settingsToggleRef = useRef<HTMLButtonElement>(null)
  const settingsSectionRef = useRef<HTMLElement>(null)
  const [databaseQuery, setDatabaseQuery] = useKept(memory, 'databaseQuery', '')
  // De qual conexão e busca é a lista de databases: de volta à vista, não a pede de novo.
  const [databasesKey, setDatabasesKey] = useKept(memory, 'databasesKey', '')
  const [databases, setDatabases] = useKept<NotionDatabase[]>(memory, 'databases', [])
  const [dataSourceId, setDataSourceId] = useState(savedSelection?.dataSourceId ?? '')
  const [schema, setSchema] = useKept<Record<string, NotionSchemaProperty>>(memory, 'schema', {})
  const [tasks, setTasks] = useKept<NotionTask[]>(memory, 'tasks', [])
  // Database cujas tarefas estão inteiras em `tasks`: o placar do Painel só vale
  // depois disso, nunca sobre um pedaço nem sobre a database anterior.
  const [, setLoaded] = useKept<LoadedTasks | null>(memory, 'loaded', null)
  const [completeKey, setCompleteKey] = useKept(memory, 'completeKey', '')
  const [search, setSearch] = useKept(memory, 'search', '')
  const [viewsVersion, setViewsVersion] = useState(0)
  const [columnsVersion, setColumnsVersion] = useState(0)
  const [sortVersion, setSortVersion] = useState(0)
  const [showColumnPicker, setShowColumnPicker] = useState(false)
  const columnPickerRef = useRef<HTMLDivElement>(null)
  useDismissOnOutside(showColumnPicker, columnPickerRef, () => setShowColumnPicker(false))
  // A configuração recolhe ao clicar fora ou com Esc — mas não com o formulário
  // de conexão aberto nem ao trocar de janela, para não perder o token que a
  // pessoa foi copiar.
  useDismissOnOutside(
    showWorkspaceSettings && !showConnectionForm,
    [settingsToggleRef, settingsSectionRef],
    () => setShowWorkspaceSettings(false),
    { fecharAoSairDaJanela: false },
  )
  // O bloco já nasce com a conexão e a database gravadas: a aba inicial segue a
  // mesma regra da troca de database (Painel, se era a aba aberta).
  const [activeViewId, setActiveViewId] = useKept<string>(memory, 'activeViewId', () => openingViewId(connectionId, dataSourceId, BUILT_IN_VIEWS[0].id))
  const [showViewBuilder, setShowViewBuilder] = useState(false)
  const [editingViewId, setEditingViewId] = useState<string | null>(null)
  const [viewDraft, setViewDraft] = useState(() => emptyViewDraft())
  const [syncStatus, setSyncStatus] = useKept<PanelSyncStatus>(memory, 'syncStatus', 'idle')
  const stale = syncStatus === 'stale'
  const syncing = syncStatus === 'syncing'
  const [fetchedAt, setFetchedAt] = useKept<string | null>(memory, 'fetchedAt', null)
  // A carga completa para em MAX_COMPLETE_QUERY_PAGES × MAX_PAGE_SIZE
  // (20.000 linhas) e diz isso em `hasMore` — sem exibir, ordenar/filtrar
  // parecia "certo" enquanto só mostrava parte da tabela, sem aviso nenhum.
  const [hasMoreTasks, setHasMoreTasks] = useKept(memory, 'hasMoreTasks', false)
  const [autoSyncEnabled, setAutoSyncEnabled] = useState(savedAutoSync)
  const [busy, setBusy] = useState(false)
  const [busyTaskId, setBusyTaskId] = useState<string | null>(null)
  const [editingId, setEditingId] = useKept<string | null>(memory, 'editingId', null)
  // updatedAt da tarefa no momento em que a edição começou — enviado como
  // expectedUpdatedAt pro serviço recusar a escrita se a versão remota
  // mudou nesse meio tempo, em vez de sobrescrever silenciosamente.
  const [editingUpdatedAt, setEditingUpdatedAt] = useKept<string | null>(memory, 'editingUpdatedAt', null)
  /** Os campos como estavam ao abrir a edição, para gravar só o que mudou. */
  const [editingOriginal, setEditingOriginal] = useKept<TaskDraft | null>(memory, 'editingOriginal', null)
  const [showTaskComposer, setShowTaskComposer] = useKept(memory, 'showTaskComposer', false)
  const [expandedTaskId, setExpandedTaskId] = useKept<string | null>(memory, 'expandedTaskId', null)
  const [taskContentById, setTaskContentById] = useKept<Record<string, TaskContentState>>(memory, 'taskContentById', {})
  const [copiedTaskId, setCopiedTaskId] = useState<string | null>(null)
  const [draft, setDraft] = useKept<TaskDraft>(memory, 'draft', emptyDraft)
  const [message, setMessage] = useState<string | null>(null)
  // Aviso de sucesso some sozinho: ele fica no rodapé e não empurra a tabela.
  useEffect(() => {
    if (!message) return undefined
    const timer = window.setTimeout(() => setMessage(null), 6_000)
    return () => window.clearTimeout(timer)
  }, [message])
  // O texto do último aviso de "snapshot salvo, rede indisponível": uma sincronização que dá certo o apaga (o aviso nunca era limpo).
  const staleNoticeRef = useRef<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [installingCli, setInstallingCli] = useState(false)

  const selectedDatabase = databases.find((database) => database.id === dataSourceId) || null

  // Linhas montadas no DOM: uma página por vez (2.000 linhas × N colunas pesam); reinicia ao trocar de database.
  const [rowLimitState, setRowLimitState] = useKept<{ key: string; limit: number }>(memory, 'rowLimit', { key: '', limit: ROW_PAGE_SIZE })
  const rowLimit = rowLimitState.key === dataSourceId ? rowLimitState.limit : ROW_PAGE_SIZE
  // Linhas marcadas para o lote, na ordem em que foram marcadas; trocar de database zera.
  const [batchState, setBatchState] = useKept<{ key: string; ids: string[] }>(memory, 'batch', { key: '', ids: [] })
  const [batchBusy, setBatchBusy] = useState(false)
  const batchTasks = useMemo(() => {
    if (batchState.key !== dataSourceId) return []
    const byId = new Map(tasks.map((task) => [task.id, task]))
    return batchState.ids.flatMap((id) => byId.get(id) ?? [])
  }, [batchState, dataSourceId, tasks])
  const batchIds = new Set(batchTasks.map((task) => task.id))
  const toggleBatchTask = (taskId: string) =>
    setBatchState({
      key: dataSourceId,
      ids: batchIds.has(taskId) ? [...batchIds].filter((id) => id !== taskId) : [...batchIds, taskId],
    })

  const statusOptions = useMemo(() => {
    const values = new Set<string>()
    for (const property of Object.values(schema)) {
      if (property.type !== 'status' && property.type !== 'select') continue
      const options = property[property.type]
      if (!options || typeof options !== 'object') continue
      const items = (options as { options?: unknown[] }).options
      if (!Array.isArray(items)) continue
      for (const item of items) {
        if (item && typeof item === 'object' && typeof (item as { name?: unknown }).name === 'string') {
          values.add((item as { name: string }).name)
        }
      }
    }
    return [...values]
  }, [schema])

  const filterableProperties = useMemo(() => listFilterableProperties(schema), [schema])
  const draftFilterChoices = useMemo(() => {
    const property = filterableProperties.find((item) => item.name === viewDraft.property)
    return property ? filterValueChoices(property) : []
  }, [filterableProperties, viewDraft.property])

  // Propriedades que podem virar coluna extra na tabela: qualquer uma da
  // database, menos o título (que já é a coluna t('notion.coluna.tarefa')).
  const columnableProperties = useMemo(
    () => Object.values(schema).filter((property) => property.type !== 'title').map((property) => property.name),
    [schema],
  )

  // eslint-disable-next-line react-hooks/exhaustive-deps -- columnsVersion força reler o localStorage após persistVisibleColumns
  const visibleColumns = useMemo(() => (hasVisibleColumnsPreference(connectionId, dataSourceId) ? readVisibleColumns(connectionId, dataSourceId) : defaultVisibleColumns(schema)).filter((name) => columnableProperties.includes(name)), [connectionId, dataSourceId, columnableProperties, columnsVersion, schema])
  // Sem estado/prazo/caixa de marcar a tabela é genérica: só título + todas as colunas (sem Estado/Prioridade/Prazo vazios).
  const taskMode = useMemo(() => hasTaskRoles(schema), [schema])
  const fixedColumnCount = taskMode ? 6 : 2

  function persistVisibleColumns(next: string[]) {
    saveVisibleColumns(connectionId, dataSourceId, next)
    setColumnsVersion((value) => value + 1)
  }

  function toggleColumn(name: string) {
    persistVisibleColumns(
      visibleColumns.includes(name)
        ? visibleColumns.filter((current) => current !== name)
        : [...visibleColumns, name],
    )
  }

  // eslint-disable-next-line react-hooks/exhaustive-deps -- sortVersion força reler o localStorage após toggleSort
  const sortState = useMemo(() => readSortState(connectionId, dataSourceId), [connectionId, dataSourceId, sortVersion])

  function toggleSort(column: string) {
    saveSortState(connectionId, dataSourceId, nextSortState(sortState, column))
    setSortVersion((value) => value + 1)
  }

  const customViews = useMemo(() => {
    migrateHiddenCompleted(connectionId, dataSourceId)
    return readCustomViews(connectionId, dataSourceId)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- viewsVersion força reler o localStorage após persistCustomViews
  }, [connectionId, dataSourceId, viewsVersion])
  // Repositório e etapa escolhidos: valem para todas as abas da tabela.
  const [taskScopeVersion, setTaskScopeVersion] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- taskScopeVersion força reler o localStorage após persistTaskScope
  const taskScope = useMemo(() => readTaskScope(connectionId, dataSourceId), [connectionId, dataSourceId, taskScopeVersion])
  const views = useMemo<NotionTaskView[]>(() => [...BUILT_IN_VIEWS, ...customViews], [customViews])
  const isBoard = activeViewId === REPO_BOARD_VIEW.id
  const activeCustomView = isBoard ? undefined : customViews.find((view) => view.id === activeViewId)
  /** Andamento e tamanho da última carga, para a recarga automática. */
  const lastLoadRef = useRef({ loading: false, rows: 0, finishedAt: 0 })
  // Lido uma vez, ao montar: ligar ou desligar depois não refaz a carga.
  const [autoSyncAtMount] = useState(savedAutoSync)
  // Aba escolhida dentro de uma visão salva: troca o estado sem sair dela, e só vale enquanto ela está aberta.
  const [statusTab, setStatusTab] = useKept<{ viewId: string; status: NotionStatusScope } | null>(memory, 'statusTab', null)
  const activeStatus = statusTab?.viewId === activeViewId ? statusTab.status : null
  const activeView = useMemo<NotionTaskView>(() => {
    if (isBoard) return REPO_BOARD_VIEW
    // A aba gravada pode ter sido excluída em outro bloco: cai em "Para fazer".
    const view = views.find((item) => item.id === activeViewId) || BUILT_IN_VIEWS[0]
    return activeStatus ? { ...view, statusFilter: activeStatus } : view
  }, [isBoard, views, activeViewId, activeStatus])
  const [boardSettingsVersion, setBoardSettingsVersion] = useState(0)
  // eslint-disable-next-line react-hooks/exhaustive-deps -- boardSettingsVersion força reler o localStorage após persistBoardSettings
  const boardSettings = useMemo(() => readRepoBoardSettings(connectionId, dataSourceId), [connectionId, dataSourceId, boardSettingsVersion])
  // Coluna que vira cartão no Painel e opção do seletor de repositório da tabela.
  const boardGroupBy = useMemo(() => resolveGroupBy(schema, boardSettings), [schema, boardSettings])
  const groupFilter = effectiveRepoFilter(taskScope, boardGroupBy)

  // Reseta a visualização ativa ao trocar de conexão/database, sem depender de um efeito (ver
  // https://react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes).
  // O Painel reabre se era a aba aberta da última vez nesta database.
  const dataScopeKey = `${connectionId}::${dataSourceId}`
  useEffect(() => {
    memory.set('scope', dataScopeKey)
  }, [memory, dataScopeKey])
  const [lastDataScopeKey, setLastDataScopeKey] = useState(dataScopeKey)
  if (dataScopeKey !== lastDataScopeKey) {
    setLastDataScopeKey(dataScopeKey)
    setActiveViewId(openingViewId(connectionId, dataSourceId, BUILT_IN_VIEWS[0].id))
  }

  function persistCustomViews(next: NotionTaskView[]) {
    saveCustomViews(connectionId, dataSourceId, next)
    setViewsVersion((value) => value + 1)
  }

  function persistBoardSettings(patch: Partial<RepoBoardSettings>) {
    saveRepoBoardSettings(connectionId, dataSourceId, { ...readRepoBoardSettings(connectionId, dataSourceId), ...patch })
    setBoardSettingsVersion((value) => value + 1)
  }

  function persistTaskScope(patch: Partial<NotionTaskScope>) {
    saveTaskScope(connectionId, dataSourceId, { ...readTaskScope(connectionId, dataSourceId), ...patch })
    setTaskScopeVersion((value) => value + 1)
  }

  function selectView(viewId: string) {
    const openBoard = viewId === REPO_BOARD_VIEW.id
    setActiveViewId(viewId)
    if (openBoard !== boardSettings.open) persistBoardSettings({ open: openBoard })
  }

  const loadConnections = useCallback(async () => {
    if (!api) {
      setError(translate('notion.erro.ponte'))
      return
    }
    const result = await api.listConnections()
    if (!result.ok) {
      setError(result.message || translate('notion.erro.conexoes'))
      return
    }
    setConnections(result.connections || [])
    setSecureStorage(result.secureStorage || null)
    // A gravada no bloco pode ter sido removida em outra sessão: só vale se
    // ainda estiver na lista.
    setConnectionId((current) => keepIfListed(current, result.connections || []))
  }, [api, setConnections])

  useEffect(() => {
    const timer = window.setTimeout(() => void loadConnections(), 0)
    return () => window.clearTimeout(timer)
  }, [loadConnections])

  // Sempre reflete a conexão/tabela SELECIONADA agora, pra uma resposta que
  // chega depois de uma troca de tabela poder se reconhecer como obsoleta.
  const activeTargetRef = useRef({ connectionId, dataSourceId })
  useEffect(() => {
    activeTargetRef.current = { connectionId, dataSourceId }
  }, [connectionId, dataSourceId])

  // O que veio de uma conexão sai da tela junto com a troca: se a nova falhar (token recusado,
  // sem rede), nada da outra conta pode continuar à vista nem receber uma escrita.
  const [shownConnectionId, setShownConnectionId] = useState(connectionId)
  if (connectionId !== shownConnectionId) {
    setShownConnectionId(connectionId)
    setDatabases([])
    setDatabasesKey('')
    setTasks([])
    setCompleteKey('')
    setSchema({})
    setFetchedAt(null)
    setHasMoreTasks(false)
    setSyncStatus('idle')
    setTaskContentById({})
    setExpandedTaskId(null)
    setEditingId(null)
    setShowTaskComposer(false)
    setError(null)
  }

  const loadDatabases = useCallback(async () => {
    if (!api || !connectionId) {
      setDatabases([])
      setDataSourceId('')
      return
    }
    setBusy(true)
    setError(null)
    const result = await api.listDatabases({ connectionId, query: databaseQuery })
    if (activeTargetRef.current.connectionId !== connectionId) return
    setBusy(false)
    if (!result.ok) {
      setError(result.message || translate('notion.erro.tabelas'))
      return
    }
    const nextDatabases = result.databases || []
    setDatabases(nextDatabases)
    setDatabasesKey(`${connectionId}::${databaseQuery}`)
    setDataSourceId((current) => keepIfListed(current, nextDatabases))
    if (result.stale && result.message) setMessage(result.message)
  }, [api, connectionId, databaseQuery, setDatabases, setDatabasesKey, setMessage])

  useEffect(() => {
    if (!connectionId || databasesKey === `${connectionId}::${databaseQuery}`) return undefined
    const timer = window.setTimeout(() => void loadDatabases(), 0)
    return () => window.clearTimeout(timer)
  }, [connectionId, databaseQuery, databasesKey, loadDatabases])

  // Sobe a escolha para o `data` do bloco. A ref guarda o último par gravado
  // (não regrava o mesmo) e o callback, que muda a cada gravação do bloco.
  const savedSelectionRef = useRef<NotionTasksSelection>({
    connectionId: savedSelection?.connectionId ?? '',
    dataSourceId: savedSelection?.dataSourceId ?? '',
  })
  const onSelectionChangeRef = useRef(onSelectionChange)
  useEffect(() => {
    onSelectionChangeRef.current = onSelectionChange
  }, [onSelectionChange])
  useEffect(() => {
    const current = { connectionId, dataSourceId }
    const patch = selectionPatch(savedSelectionRef.current, current)
    if (!patch) return
    savedSelectionRef.current = current
    onSelectionChangeRef.current?.(patch)
  }, [connectionId, dataSourceId])

  // Nunca deixa dois loadTasks() rodarem em paralelo (manual, timer, busca,
  // troca de filtro disputando ao mesmo tempo) — ver notion-refresh-coordinator.ts.
  // O tipo devolvido (PanelSyncStatus) é o que o auto-sync usa pra decidir
  // o backoff — undefined quando a resposta foi descartada por obsoleta.
  const refreshCoordinatorRef = useRef(createRefreshCoordinator<PanelSyncStatus | undefined>())
  /**
   * `silent` é usado pela sincronização automática em segundo plano: mantém o
   * detalhe expandido e o conteúdo já carregado de uma tarefa (não reseta a
   * leitura em andamento) e não liga o spinner de "carregando" — só atualiza
   * a lista por baixo. Uma sincronização manual (botão, busca, troca de
   * database) continua limpando os dois, como sempre.
   */
  const loadTasks = useCallback((options: { silent?: boolean } = {}) => {
    const { silent = false } = options
    const targetConnectionId = connectionId
    const targetDataSourceId = dataSourceId
    // Uma carga só, da database inteira: aba, repositório e busca filtram na tela.
    const key = `${targetConnectionId}::${targetDataSourceId}`

    return refreshCoordinatorRef.current.trigger(async (): Promise<PanelSyncStatus | undefined> => {
      if (!api || !targetConnectionId || !targetDataSourceId) {
        setTasks([])
        setCompleteKey('')
        setSyncStatus('idle')
        return 'idle'
      }
      // Uma resposta cujo alvo já não é mais a tabela selecionada é
      // descartada silenciosamente — nunca sobrescreve o que já apareceu
      // de uma tabela nova selecionada nesse meio tempo.
      const isStale = () => targetChanged(
        { connectionId: targetConnectionId, dataSourceId: targetDataSourceId },
        activeTargetRef.current,
      )

      if (!silent) {
        setTaskContentById({})
        setExpandedTaskId(null)
      }
      setError(null)

      lastLoadRef.current = { ...lastLoadRef.current, loading: true }
      const finishLoad = (rows: number) => {
        lastLoadRef.current = { loading: false, rows, finishedAt: Date.now() }
      }

      // Fase 1 (stale-while-revalidate, lado "stale"): mostra o snapshot local
      // na hora, sem esperar a rede. Um refresh silencioso (auto-sync) pula
      // isto — a lista já exibida É o snapshot mais recente que se tem.
      let hasLocalSnapshot = false
      if (!silent) {
        const cachedResult = await api.getCachedTasks({
          connectionId: targetConnectionId,
          dataSourceId: targetDataSourceId,
        })
        if (isStale()) return undefined
        hasLocalSnapshot = hasUsableCachedSnapshot(cachedResult)
        if (hasLocalSnapshot) {
          setTasks(cachedResult.tasks || [])
          setLoaded({ key, rows: cachedResult.tasks?.length ?? 0, at: 0 })
          // Um snapshot do tamanho exato do teto veio cortado: o placar espera a carga completa.
          if (cachedResult.tasks?.length !== TABLE_LOAD_ROW_LIMIT) setCompleteKey(key)
          setSchema(cachedResult.schema || {})
          setFetchedAt(cachedResult.fetchedAt || null)
        }
      }
      // Só bloqueia a UI (spinner de carregamento cheio) quando não há nada
      // local pra mostrar enquanto se espera a rede — o caso raro de primeira
      // visita a uma tabela nunca sincronizada antes.
      setBusy(!silent && !hasLocalSnapshot)
      setSyncStatus('syncing')

      // Fase 2: revalida com a rede de verdade, em segundo plano quando já
      // havia um snapshot local exibido.
      const result = await api.listTasks({
        connectionId: targetConnectionId,
        dataSourceId: targetDataSourceId,
        complete: true,
      })
      if (isStale()) return undefined
      finishLoad(result.ok ? result.tasks?.length ?? 0 : lastLoadRef.current.rows)
      setBusy(false)
      const finalStatus = decideSyncStatusAfterNetwork(result, hasLocalSnapshot)
      setSyncStatus(finalStatus)
      if (!result.ok) {
        if (!silent) {
          setError(result.message || translate('notion.erro.tarefas'))
        }
        return finalStatus
      }
      setTasks(result.tasks || [])
      setLoaded({ key, rows: result.tasks?.length ?? 0, at: Date.now() })
      if (!(result.stale && result.tasks?.length === TABLE_LOAD_ROW_LIMIT)) setCompleteKey(key)
      setSchema(result.schema || {})
      setFetchedAt(result.fetchedAt || null)
      setHasMoreTasks(Boolean(result.hasMore))
      if (result.stale && !silent) {
        const notice = result.message || translate('notion.aviso.snapshot')
        staleNoticeRef.current = notice
        setMessage(notice)
      } else if (!result.stale && staleNoticeRef.current) {
        const antigo = staleNoticeRef.current
        staleNoticeRef.current = null
        // Só apaga o aviso de rede; um "Tarefa criada…" posterior fica.
        setMessage((current) => (current === antigo ? null : current))
      }
      return finalStatus
    })
  }, [api, connectionId, dataSourceId, setMessage, setCompleteKey, setExpandedTaskId, setFetchedAt, setHasMoreTasks, setLoaded, setSchema, setSyncStatus, setTaskContentById, setTasks])

  // A lista agora é a database inteira: filtrar a cada letra não pode travar a digitação.
  const deferredSearch = useDeferredValue(search)
  const inRepo = useMemo(() => filterTasksByGroup(tasks, schema, groupFilter), [tasks, schema, groupFilter])
  const filteredTasks = useMemo(
    () => filterBySearch(filterByStage(filterTasksByView(inRepo, activeView), taskScope.stage), deferredSearch),
    [inRepo, activeView, taskScope.stage, deferredSearch],
  )
  // O número de cada aba fixa é o que se vê ao clicar nela, com o mesmo repositório, etapa e busca.
  const tabCounts = useMemo(
    () => countByStatus(filterBySearch(filterByStage(inRepo, taskScope.stage), deferredSearch), activeView),
    [inRepo, taskScope.stage, deferredSearch, activeView],
  )
  /** De onde vêm as tarefas da lista, para o resumo dizer a que os números se referem. */
  const scopeLabel = [activeCustomView?.name, groupFilter?.label, taskScope.stage, deferredSearch.trim() && `“${deferredSearch.trim()}”`]
    .filter(Boolean)
    .join(' · ') || translate('notion.visao.todasTarefas')
  // Arredonda para baixo: 100% só quando não falta nenhuma.
  const donePercent = tabCounts.all > 0 ? Math.floor((tabCounts.done / tabCounts.all) * 100) : 0
  const stageOptions = useMemo(
    () => (void locale, stageChoices(filterBySearch(filterTasksByView(inRepo, activeView), deferredSearch), schema, taskScope.stage)),
    [inRepo, activeView, deferredSearch, schema, taskScope.stage, locale],
  )
  const hasFilter = Boolean(groupFilter || taskScope.stage || search.trim())
  const visibleTasks = useMemo(() => sortTasks(filteredTasks, sortState, formatPropertyValue, schema), [filteredTasks, sortState, schema])

  // Painel: coluna de agrupamento, ligação de detalhes e etiquetas resolvidas
  // contra o schema atual (preferência que aponta coluna sumida volta ao automático).
  const boardDetailsVia = useMemo(() => resolveDetailsVia(schema, boardSettings, boardGroupBy), [schema, boardSettings, boardGroupBy])
  const boardGroupIsRelation = schema[boardGroupBy]?.type === 'relation'
  const detailsTarget = useMemo(() => (boardDetailsVia ? relationTarget(schema, boardDetailsVia) : null), [schema, boardDetailsVia])
  const [detailsRefreshKey, setDetailsRefreshKey] = useState(0)
  const detailsSource = useNotionDetailsSource({ api, connectionId, target: detailsTarget, enabled: isBoard, refreshKey: detailsRefreshKey, memory })
  const detailsSchema = detailsSource.details?.schema
  const tagCandidates = useMemo(() => (detailsSchema ? listTagCandidates(detailsSchema) : []), [detailsSchema])
  const tagProperties = useMemo(() => (detailsSchema ? resolveTagProperties(detailsSchema, boardSettings) : []), [detailsSchema, boardSettings])
  const boardReady = completeKey === dataScopeKey
  const allBoardCards = useMemo(
    () =>
      (void locale, isBoard && boardReady)
        ? buildRepoCards({
            tasks,
            schema,
            groupBy: boardGroupBy,
            detailsVia: boardDetailsVia,
            details: detailsSource.details,
            tagProperties,
            showEmpty: boardSettings.showEmpty,
            search: '',
          })
        : [],
    [isBoard, boardReady, tasks, schema, boardGroupBy, boardDetailsVia, detailsSource.details, tagProperties, boardSettings.showEmpty, locale],
  )
  // Lista de projetos que o app já mantém (mesmo IPC do painel Projetos); nada é varrido no disco.
  const [localProjects, setLocalProjects] = useKept<LocalProject[] | null>(memory, 'localProjects', null)
  useEffect(() => {
    if (!isBoard) return undefined
    let cancelled = false
    void window.felixo?.projects?.list().then((result) => {
      if (!cancelled && result?.ok && Array.isArray(result.projects)) setLocalProjects(result.projects as LocalProject[])
    })
    return () => {
      cancelled = true
    }
  }, [isBoard, canvasProjects, setLocalProjects])
  const boardCards = useMemo(
    () => filterRepoCards(markLocalFolders(allBoardCards, localProjects), deferredSearch),
    [allBoardCards, localProjects, deferredSearch],
  )
  const boardGroupOptions = useMemo(
    () => listGroupableProperties(schema).map((name) => ({ value: name, label: name, meta: schema[name]?.type === 'relation' ? t('notion.ligacao') : undefined })),
    [schema, t],
  )
  const boardDetailsOptions = useMemo(
    () => [
      { value: '', label: t('notion.nenhuma') },
      ...listRelationProperties(schema).map((name) => {
        const target = relationTarget(schema, name)
        const targetName = databases.find((database) => database.id === target?.dataSourceId || (target?.databaseId && database.databaseId === target.databaseId))?.name
        return { value: name, label: name, meta: targetName ? `→ ${targetName}` : undefined }
      }),
    ],
    [schema, databases, t],
  )

  // Um cartão (sem detalhes nem etiquetas) por repositório das tarefas dadas, na ordem do Painel.
  const repoCardsOf = useCallback(
    (list: NotionTask[]) => buildRepoCards({ tasks: list, schema, groupBy: boardGroupBy, detailsVia: '', details: detailsSource.details, tagProperties: [], showEmpty: false, search: '' }),
    [schema, boardGroupBy, detailsSource.details],
  )
  // Seletor de repositório da tabela: a contagem segue a aba, a etapa e a busca, como os números das abas.
  const repoOptions = useMemo(
    () => (void locale, boardGroupBy ? repoChoices(repoCardsOf(filterBySearch(filterByStage(filterTasksByView(tasks, activeView), taskScope.stage), deferredSearch)), boardGroupBy, groupFilter, activeView.statusFilter) : []),
    [boardGroupBy, repoCardsOf, tasks, activeView, taskScope.stage, deferredSearch, groupFilter, locale],
  )
  // "Uma por repositório" vale para todos os repositórios com tarefas (abertas, ou todas a partir de
  // "Todas"), sem os filtros da tela: uma etapa escolhida não pode deixar repositório sem a sua aba.
  const repoViewStatus: NotionStatusScope = activeView.statusFilter === 'all' ? 'all' : 'open'
  const repoViewCandidates = useMemo(
    () => (boardGroupBy ? repoChoices(repoCardsOf(repoViewStatus === 'all' ? tasks : tasks.filter((task) => !task.completed)), boardGroupBy, null, repoViewStatus) : []),
    [boardGroupBy, repoCardsOf, tasks, repoViewStatus],
  )

  // "Uma por repositório": só dá para filtrar por coluna de escolha (select, multi-select, status);
  // agrupando por uma ligação entre databases o Painel funciona, mas a visualização não teria o que filtrar.
  const canCreateRepoViews = filterableProperties.some((property) => property.name === boardGroupBy)
    && repoViewCandidates.some((option) => option.value !== '')

  function createRepoViews() {
    const what = repoViewsLabel(boardGroupBy)
    const plan = planRepoViews({
      property: boardGroupBy,
      repos: repoViewCandidates,
      // As abas fixas também contam, para não repetir nome com elas.
      existing: [...BUILT_IN_VIEWS, ...customViews],
      statusFilter: repoViewStatus,
    })
    setError(null)
    if (plan.create.length === 0) {
      setMessage(translate('notion.porRepo.jaExiste', { nome: what }))
      return
    }
    const count = plan.create.length
    const created = translate(count === 1 ? 'notion.porRepo.visoes.um' : 'notion.porRepo.visoes.varios', { total: count })
    // O item "Sem Repositório" da lista também vira aba: a das tarefas com a coluna vazia.
    const withEmpty = plan.create.some((view) => view.propertyFilters[0]?.values.includes(NO_VALUE_FILTER))
    const scope = withEmpty && count === 1
      ? translate('notion.porRepo.soSem', { nome: what })
      : translate('notion.porRepo.cadaUm', { nome: what }) + (withEmpty ? translate('notion.porRepo.eSem', { nome: what }) : '')
    const kept = plan.existing > 0 ? translate('notion.porRepo.mantidas', { total: plan.existing }) : ''
    if (!window.confirm(translate('notion.porRepo.confirmar', { criadas: created, escopo: scope, mantidas: kept }))) return
    persistCustomViews([...customViews, ...plan.create])
    setMessage(`${translate(count === 1 ? 'notion.porRepo.criada.um' : 'notion.porRepo.criada.varios', { total: count })}, ${scope}.${kept}`)
  }

  /** Exporta a visão ativa inteira (todas as linhas filtradas, não só as montadas), com as colunas da tela. */
  async function exportTable(format: ExportFormat) {
    const files = window.felixo?.files
    const table = buildExportTable(visibleTasks, schema, visibleColumns, taskMode)
    // Database acima do teto, ou snapshot cortado que a carga completa ainda não substituiu.
    const truncated = hasMoreTasks || completeKey !== dataScopeKey
    const name = activeCustomView?.name || selectedDatabase?.name || ''
    const target = { defaultPath: exportFileName(name, format) }
    setError(null)
    setMessage(null)
    if (!files) return setError(translate('notion.exportar.erro'))
    try {
      const saved = format === 'xlsx'
        ? await files.saveXlsxFile({ ...target, sheetName: name, ...table })
        : await files.saveTextFile({
            ...target,
            content: format === 'csv' ? toCsv(table) : toMarkdown(table),
            filters: [format === 'csv' ? { name: 'CSV', extensions: ['csv'] } : { name: 'Markdown', extensions: ['md'] }],
          })
      if (saved.canceled) return
      if (!saved.ok) {
        setError(saved.message || translate('notion.exportar.erro'))
        return
      }
      const total = table.rows.length
      const cut = 'truncatedCells' in saved ? Number(saved.truncatedCells) || 0 : 0
      setMessage(
        translate(total === 1 ? 'notion.exportar.feito.um' : 'notion.exportar.feito.varios', { total: total.toLocaleString(locale) }) +
          (truncated ? translate('notion.exportar.cortada') : '') +
          (cut ? translate(cut === 1 ? 'notion.exportar.celulas.um' : 'notion.exportar.celulas.varios', { total: cut }) : ''),
      )
    } catch {
      setError(translate('notion.exportar.erro'))
    }
  }

  function clearFilters() {
    persistTaskScope({ repo: null, stage: '' })
    setSearch('')
  }

  function selectRepo(key: string) {
    const label = repoOptions.find((option) => option.value === key)?.label || key
    persistTaskScope({ repo: key ? { property: boardGroupBy, key, label } : null })
  }

  // Cartão do Painel: abre a tabela já com o repositório escolhido no seletor. Sem etapa nem busca
  // (que ali era de cartões): o total da tabela tem que ser o do cartão.
  function openRepoCard(card: RepoCard) {
    persistTaskScope({ repo: { property: boardGroupBy, key: card.key, label: card.label }, stage: '' })
    setSearch('')
    selectView(BUILT_IN_VIEWS[0].id)
  }

  // Cartão do Painel: a pasta local no gerenciador de arquivos do sistema.
  async function openRepoFolder(folderPath: string) {
    setError(null)
    const result = await window.felixo?.projects?.openFolder(folderPath)
    if (!result?.ok) setError(result?.message || translate('notion.erro.pasta'))
  }

  function syncNow() {
    void loadTasks()
    setDetailsRefreshKey((value) => value + 1)
  }

  const firstLoadRef = useRef(true)
  useEffect(() => {
    if (!connectionId || !dataSourceId) return undefined
    // De volta à vista, a lista já está na tela: só atualiza por baixo, e se já passou o intervalo.
    const kept = firstLoadRef.current ? (memory.get('loaded') as LoadedTasks | null) : null
    firstLoadRef.current = false
    const silent = kept?.key === `${connectionId}::${dataSourceId}`
    if (silent && kept.at > 0) {
      lastLoadRef.current = { loading: false, rows: kept.rows, finishedAt: kept.at }
      const sinceLastLoadMs = Date.now() - kept.at
      const recent = sinceLastLoadMs < AUTO_SYNC_BASE_INTERVAL_MS || shouldDeferAutoSync({ loading: false, rows: kept.rows, sinceLastLoadMs })
      if (recent || !autoSyncAtMount) return undefined
    }
    const timer = window.setTimeout(() => void loadTasks({ silent }), 0)
    return () => window.clearTimeout(timer)
  }, [autoSyncAtMount, connectionId, dataSourceId, loadTasks, memory])

  // Sincronização automática: revalida a lista com o Notion em segundo
  // plano, sem interromper o que a pessoa está fazendo (detalhe aberto,
  // busca digitada). O coordinator (dentro de loadTasks) já garante que
  // isto nunca roda em paralelo com um load manual ou outro tick — só entra
  // na fila. Backoff exponencial: cada falha consecutiva dobra o intervalo
  // até o teto (ver notion-sync-backoff.ts), pra não bater na rede no mesmo
  // ritmo enquanto ela está indisponível; reseta no primeiro sucesso.
  useEffect(() => {
    if (!autoSyncEnabled || !connectionId || !dataSourceId) return undefined
    let cancelled = false
    let consecutiveFailures = 0
    let timerId: number | undefined

    const scheduleNext = () => {
      if (cancelled) return
      timerId = window.setTimeout(tick, nextAutoSyncDelayMs(consecutiveFailures))
    }
    const tick = () => {
      if (cancelled) return
      const { loading, rows, finishedAt } = lastLoadRef.current
      if (shouldDeferAutoSync({ loading, rows, sinceLastLoadMs: Date.now() - finishedAt })) {
        scheduleNext()
        return
      }
      void loadTasks({ silent: true }).then((status) => {
        if (cancelled) return
        consecutiveFailures = status === 'success' ? 0 : consecutiveFailures + 1
        scheduleNext()
      })
    }

    scheduleNext()
    return () => {
      cancelled = true
      if (timerId !== undefined) window.clearTimeout(timerId)
    }
  }, [autoSyncEnabled, connectionId, dataSourceId, loadTasks])

  // A escrita devolve a tarefa gravada: troca só a linha, sem reler a database inteira.
  function applyTask(saved: NotionTask | undefined) {
    // A escrita começou em outra conexão: a tarefa dela não entra na lista desta.
    if (activeTargetRef.current.connectionId !== connectionId) return
    if (!saved) {
      void loadTasks()
      return
    }
    setTasks((current) =>
      current.some((item) => item.id === saved.id)
        ? current.map((item) => (item.id === saved.id ? saved : item))
        : [saved, ...current],
    )
  }

  /** Abre o formulário vazio (conexão nova) ou com os dados da que se quer editar. */
  function openConnectionForm(connection?: NotionConnection) {
    setEditingConnectionId(connection?.id ?? '')
    setConnectionLabel(connection?.label ?? translate('notion.conexao.nomePadrao'))
    setProfileId(connection?.profileId ?? 'default')
    setToken('')
    setShowConnectionForm(true)
  }

  /** A escolha na lista leva embora o aviso e o formulário de edição, que eram da anterior. */
  function selectConnection(next: string) {
    if (editingConnectionId) setShowConnectionForm(false)
    setMessage(null)
    setConnectionId(next)
  }

  async function saveConnection() {
    if (!api) return
    setBusy(true)
    setError(null)
    const result = await api.saveConnection({
      id: editingConnectionId || undefined,
      label: connectionLabel,
      profileId,
      token: token || undefined,
    })
    setBusy(false)
    if (!result.ok || !result.connection) {
      setError(result.message || translate('notion.erro.guardarConexao'))
      return
    }
    setToken('')
    setShowConnectionForm(false)
    setMessage(translate('notion.conexao.guardada'))
    await loadConnections()
    setConnectionId(result.connection.id)
  }

  async function testConnection() {
    if (!api || !connectionId) return
    setBusy(true)
    setError(null)
    const result = await api.testConnection(connectionId)
    setBusy(false)
    if (activeTargetRef.current.connectionId !== connectionId) return
    if (!result.ok) {
      setError(result.message || translate('notion.erro.semResposta'))
      return
    }
    setMessage(result.identity ? translate('notion.conexao.validadaPara', { identidade: result.identity }) : translate('notion.conexao.validada'))
    await loadConnections()
  }

  async function removeConnection() {
    if (!api || !connectionId || !window.confirm(translate('notion.conexao.confirmarRemocao'))) return
    setBusy(true)
    const result = await api.removeConnection(connectionId)
    setBusy(false)
    if (!result.ok) {
      setError(result.message || translate('notion.erro.removerConexao'))
      return
    }
    setDatabases([])
    setDataSourceId('')
    setTasks([])
    if (editingConnectionId === connectionId) setShowConnectionForm(false)
    setMessage(translate('notion.conexao.removida'))
    setConnectionId('')
    await loadConnections()
  }

  async function submitTask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!api || !connectionId || !dataSourceId || !draft.title.trim()) return
    const wasEditing = Boolean(editingId)
    const changes = editingOriginal ? changedTaskFields(editingOriginal, draft) : draft
    if (wasEditing && !Object.keys(changes).length) {
      cancelTaskComposer()
      return
    }
    setBusy(true)
    setError(null)
    const result = editingId
      ? await api.updateTask({
          connectionId,
          dataSourceId,
          pageId: editingId,
          changes,
          expectedUpdatedAt: editingUpdatedAt,
        })
      : await api.createTask({
          connectionId,
          dataSourceId,
          task: draft,
        })
    setBusy(false)
    if (!result.ok) {
      setError(result.message || translate('notion.erro.salvarTarefa'))
      return
    }
    if (result.conflict) {
      // Rejeição segura: a versão remota mudou desde que a edição começou.
      // Nada foi escrito no Notion; a linha passa a mostrar a versão atual e a
      // pessoa decide se edita de novo, sem perder a mudança concorrente.
      applyTask(result.task)
      setError(result.message || translate('notion.erro.conflitoSalvar'))
      return
    }
    setEditingId(null)
    setEditingUpdatedAt(null)
    setShowTaskComposer(false)
    setDraft(emptyDraft())
    setMessage(translate(wasEditing ? 'notion.tarefa.atualizada' : 'notion.tarefa.criada'))
    applyTask(result.task)
  }

  async function toggleTask(task: NotionTask) {
    if (!api || !connectionId || !dataSourceId) return
    setBusyTaskId(task.id)
    setError(null)
    const result = await api.updateTask({
      connectionId,
      dataSourceId,
      pageId: task.id,
      changes: { completed: !task.completed },
      expectedUpdatedAt: task.updatedAt,
    })
    setBusyTaskId(null)
    if (!result.ok) {
      setError(result.message || translate('notion.erro.estado'))
      return
    }
    applyTask(result.task)
    if (result.conflict) setError(result.message || translate('notion.erro.conflitoTentar'))
  }

  async function archiveTask(task: NotionTask) {
    if (!api || !connectionId || !dataSourceId || !window.confirm(translate('notion.tarefa.confirmarLixeira', { titulo: task.title }))) return
    setBusyTaskId(task.id)
    const result = await api.archiveTask({
      connectionId,
      dataSourceId,
      pageId: task.id,
    })
    setBusyTaskId(null)
    if (!result.ok) {
      setError(result.message || translate('notion.erro.arquivar'))
      return
    }
    setExpandedTaskId((current) => (current === task.id ? null : current))
    setMessage(translate('notion.tarefa.naLixeira'))
    setTasks((current) => current.filter((item) => item.id !== task.id))
  }

  function editTask(task: NotionTask) {
    setEditingId(task.id)
    setEditingUpdatedAt(task.updatedAt)
    setShowTaskComposer(true)
    setExpandedTaskId(null)
    const original = {
      title: task.title,
      completed: task.completed,
      status: task.status,
      dueDate: task.dueDate,
      priority: task.priority,
      text: task.text,
    }
    setEditingOriginal(original)
    setDraft(original)
  }

  function startCreatingTask() {
    setEditingId(null)
    setEditingUpdatedAt(null)
    setDraft(emptyDraft())
    setShowTaskComposer(true)
  }

  function cancelTaskComposer() {
    setEditingId(null)
    setEditingUpdatedAt(null)
    setDraft(emptyDraft())
    setShowTaskComposer(false)
  }

  function startCreatingView() {
    setEditingViewId(null)
    setViewDraft(emptyViewDraft())
    setShowViewBuilder(true)
  }

  function startEditingView(view: NotionTaskView) {
    setEditingViewId(view.id)
    setViewDraft({
      name: view.name,
      statusFilter: view.statusFilter,
      property: view.propertyFilters[0]?.property || filterableProperties[0]?.name || '',
      values: view.propertyFilters[0]?.values || [],
    })
    setShowViewBuilder(true)
  }

  function cancelViewBuilder() {
    setEditingViewId(null)
    setViewDraft(emptyViewDraft())
    setShowViewBuilder(false)
  }

  function toggleViewDraftValue(value: string) {
    setViewDraft((current) => ({
      ...current,
      values: current.values.includes(value)
        ? current.values.filter((item) => item !== value)
        : [...current.values, value],
    }))
  }

  function submitViewBuilder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = viewDraft.name.trim()
    if (!name) return
    const propertyFilters = viewDraft.property && viewDraft.values.length > 0
      ? [{ property: viewDraft.property, values: viewDraft.values }]
      : []
    const view: NotionTaskView = {
      id: editingViewId && !isBuiltInView(editingViewId) ? editingViewId : createViewId(),
      name,
      statusFilter: viewDraft.statusFilter,
      propertyFilters,
    }
    const next = editingViewId
      ? customViews.map((current) => (current.id === editingViewId ? view : current))
      : [...customViews, view]
    persistCustomViews(next)
    setActiveViewId(view.id)
    // A visão salva abre no estado que ela acabou de receber.
    setStatusTab(null)
    cancelViewBuilder()
  }

  function deleteView(view: NotionTaskView) {
    if (!window.confirm(translate('notion.visao.confirmarExclusao', { nome: view.name }))) return
    persistCustomViews(customViews.filter((current) => current.id !== view.id))
    if (activeViewId === view.id) setActiveViewId(BUILT_IN_VIEWS[0].id)
  }

  const loadTaskContent = useCallback(async (task: NotionTask) => {
    const fallback = task.text.trim()
    if (!api || !connectionId) {
      setTaskContentById((current) => ({
        ...current,
        [task.id]: { status: 'loaded', content: fallback },
      }))
      return
    }

    setTaskContentById((current) => ({
      ...current,
      [task.id]: { status: 'loading', content: fallback },
    }))

    const result = await api.getTaskContent({ connectionId, pageId: task.id })
    if (!result.ok) {
      setTaskContentById((current) => ({
        ...current,
        [task.id]: {
          status: 'error',
          content: fallback,
          message: result.message || translate('notion.erro.conteudo'),
        },
      }))
      return
    }

    setTaskContentById((current) => ({
      ...current,
      [task.id]: {
        status: 'loaded',
        content: result.content?.trim() || fallback,
      },
    }))
  }, [api, connectionId, setTaskContentById])

  /** Confere a CLI antes de enviar; ausente ou antiga, instala pelo pipx com o sim da pessoa. `ready: false` já deixou o motivo na tela. */
  async function prepareNotionCli() {
    const status = await api?.cliStatus()
    const cli = status?.ok ? status.cli : undefined
    const problem = cli?.installed === false
      ? translate('notion.cli.ausente')
      : cli?.outdated ? translate('notion.cli.velha', { versao: String(cli.version), minima: String(cli.minVersion) }) : ''
    if (!cli || !problem) return { ready: true, cli }
    if (!window.confirm(translate('notion.cli.instalarAgora', { problema: problem }))) {
      setError(translate('notion.cli.instaleCom', { problema: problem, comando: String(cli.installHint) }))
      return { ready: false }
    }
    setInstallingCli(true)
    try {
      const result = await api?.installCli()
      if (result?.ok) return { ready: true, cli: result.cli }
      setError(result?.message || translate('notion.cli.erroInstalar'))
      return { ready: false }
    } finally {
      setInstallingCli(false)
    }
  }

  /**
   * Confere a CLI (sem token), lê o corpo atual e abre o agente do preset
   * "Tasks do Notion" com a conexão do app: o token nunca passa por aqui.
   */
  async function listLocalProjects(): Promise<LocalProject[]> {
    const result = await window.felixo?.projects?.list().catch(() => null)
    return result?.ok && Array.isArray(result.projects) ? (result.projects as LocalProject[]) : []
  }

  async function openSelectedBatch() {
    if (!api || !onOpenBatch || !connectionId || batchBusy) return
    setError(null)
    setBatchBusy(true)
    try {
      const { ready, cli } = await prepareNotionCli()
      if (!ready) return
      const batch: CanvasAgentLaunchTask[] = []
      const projects = await listLocalProjects()
      // Uma leitura por vez: o Notion limita os pedidos por segundo.
      for (const task of batchTasks) {
        const content = await api.getTaskContent({ connectionId, pageId: task.id })
        const pasta = localFolderForTask(task, schema, projects)?.path
        batch.push({
          titulo: task.title.trim() || translate('notion.semTitulo'),
          contexto: buildTaskContext(task, content.ok ? content.content : undefined),
          notionConnectionId: connectionId,
          ...(pasta ? { pasta } : {}),
        })
      }
      const result = await onOpenBatch(batch)
      if (!result.ok) {
        setError(result.message)
        return
      }
      setBatchState({ key: dataSourceId, ids: [] })
      setMessage(
        translate('notion.lote.acompanhe', { mensagem: result.message }) +
          (cli?.activeProfile ? translate('notion.cli.perfilVenceLote', { perfil: cli.activeProfile }) : ''),
      )
    } catch {
      setError(translate('notion.erro.lote'))
    } finally {
      setBatchBusy(false)
    }
  }

  async function sendTaskToAgent(task: NotionTask) {
    if (!api || !onSendToAgent || !connectionId) return
    setError(null)
    setBusyTaskId(task.id)
    try {
      const { ready, cli } = await prepareNotionCli()
      if (!ready) return
      const content = await api.getTaskContent({ connectionId, pageId: task.id })
      const folder = localFolderForTask(task, schema, await listLocalProjects())
      const preferences = readAgentLaunchPreferences()
      const options = buildNotionTaskAgentOptions({ task, body: content.ok ? content.content : undefined, connectionId, cwd: folder?.path ?? undefined, preferences })
      if (!options) {
        setError(translate('notion.agente.semPreset'))
        return
      }
      onSendToAgent(options)
      const chain = preferences.accountByProvider?.[options.providerId ?? '']?.accountId === CHAIN_ACCOUNT_VALUE
      setMessage(
        [
          cli?.activeProfile
            ? translate('notion.agente.abertoPerfil', { perfil: cli.activeProfile })
            : translate('notion.agente.aberto'),
          folder && !folder.path ? translate('notion.agente.semPasta', { repo: folder.repo }) : '',
          chain ? translate('notion.agente.cadeia') : '',
        ]
          .filter(Boolean)
          .join(' '),
      )
    } finally {
      setBusyTaskId(null)
    }
  }

  async function copyTaskLink(task: NotionTask) {
    if (!task.url) return
    try {
      await areaDeTransferencia()!.writeText(task.url)
    } catch {
      setError(translate('notion.erro.copiarLink', { url: String(task.url) }))
      return
    }
    setCopiedTaskId(task.id)
    window.setTimeout(() => setCopiedTaskId((current) => (current === task.id ? null : current)), 1500)
  }

  function toggleTaskDetails(task: NotionTask) {
    const isExpanded = expandedTaskId === task.id
    setExpandedTaskId(isExpanded ? null : task.id)
    if (isExpanded) return

    const existing = taskContentById[task.id]
    if (existing?.status === 'loading' || existing?.status === 'loaded') return
    void loadTaskContent(task)
  }

  const selectedConnection = connections.find((connection) => connection.id === connectionId) || null

  return (
    <div className="min-h-full text-xs text-zinc-300">
        <header className="flex flex-wrap items-center gap-3 border-b border-white/10 pb-3">
          <div className="min-w-0 flex-1">
            <p className="mb-1 text-[10px] font-medium uppercase tracking-[0.16em] text-zinc-500">{t('notion.workspace')}</p>
            <div className="flex min-w-0 items-center gap-2">
              <Database size={16} className="shrink-0 text-(--f-core-white-soft)" />
              {databases.length > 0 ? (
                <FelixoSelect
                  className="min-w-0 max-w-136 flex-1"
                  value={dataSourceId}
                  options={databases.map((database) => ({ value: database.id, label: database.fetchedAt ? t('notion.database.sincronizada', { nome: database.name, data: formatDate(database.fetchedAt) }) : database.name }))}
                  onChange={setDataSourceId}
                  placeholder={t('notion.database.selecione')}
                  searchable={databases.length > 8}
                  aria-label={t('notion.database.rotulo')}
                />
              ) : (
                <span className="truncate text-sm font-medium text-zinc-100">{selectedDatabase?.name || t('notion.database.selecione')}</span>
              )}
            </div>
            <p className="mt-1 truncate text-[11px] text-zinc-500">
              {selectedConnection?.label || t('notion.conexao.nenhuma')}
              {selectedDatabase ? ` · ${syncing ? t('notion.sinc.revalidando') : stale ? t('notion.sinc.velho') : fetchedAt ? t('notion.sinc.feita', { data: formatDate(fetchedAt) }) : t('notion.sinc.nunca')}` : ''}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              ref={settingsToggleRef}
              type="button"
              className="felixo-btn flex items-center gap-1.5 rounded-md border border-white/10 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-white/5 hover:text-zinc-100"
              onClick={() => setShowWorkspaceSettings((value) => !value)}
              aria-expanded={showWorkspaceSettings}
            >
              <Settings2 size={14} /> {t('notion.configurar')}
              <ChevronDown size={13} className={showWorkspaceSettings ? 'rotate-180 transition-transform' : 'transition-transform'} />
            </button>
            {connectionId && dataSourceId && onWriteTasks && (
              <button
                type="button"
                className="felixo-btn flex items-center gap-1.5 rounded-md border border-white/10 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/5"
                onClick={() => onWriteTasks({ connectionId, dataSourceId })}
                title={t('notion.escrever.dica')}
              >
                <NotebookPen size={14} /> {t('notion.escrever.botao')}
              </button>
            )}
            {connectionId && dataSourceId && (
              <button
                type="button"
                className="felixo-btn flex items-center gap-1.5 rounded-md felixo-primary-action px-3 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50"
                onClick={startCreatingTask}
                disabled={busy}
              >
                <Plus size={14} /> {t('notion.tarefa.nova')}
              </button>
            )}
          </div>
        </header>

        <ExitPresence>
          {showWorkspaceSettings && (
            <section ref={settingsSectionRef} className="felixo-anim-menu-in mt-3 grid gap-3 rounded-lg border border-white/10 bg-zinc-950/45 p-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]" aria-label={t('notion.configuracao.rotulo')}>
              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <KeyRound size={14} className="text-(--f-core-white-soft)" />
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-zinc-100">{t('notion.conexao.titulo')}</p>
                    <p className="text-[11px] text-zinc-500">{t('notion.conexao.tokenCifrado')}</p>
                  </div>
                  <button type="button" className="felixo-btn flex items-center gap-1 rounded-md border border-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/5" onClick={() => (showConnectionForm ? setShowConnectionForm(false) : openConnectionForm())}>
                    {showConnectionForm ? <X size={12} /> : <Plus size={12} />}
                    {showConnectionForm ? t('notion.fechar') : t('notion.adicionar')}
                  </button>
                </div>
                {connections.length > 0 ? (
                  <div className="flex items-center gap-1.5">
                    <FelixoSelect
                      className="min-w-0 flex-1"
                      value={connectionId}
                      options={connections.map((connection) => ({
                        value: connection.id,
                        label: connection.label,
                        meta: connection.hasToken ? undefined : t('notion.conexao.semToken'),
                      }))}
                      onChange={selectConnection}
                      aria-label={t('notion.conexao.rotulo')}
                    />
                    <button type="button" className="felixo-btn-icon rounded-sm p-1.5 text-zinc-400 hover:bg-white/10 hover:text-(--f-core-white-soft) disabled:opacity-50" onClick={() => void testConnection()} disabled={busy || !selectedConnection?.hasToken} aria-label={t('notion.conexao.testar')} title={t('notion.conexao.testar')}><Check size={14} /></button>
                    <button type="button" className="felixo-btn-icon rounded-sm p-1.5 text-zinc-400 hover:bg-white/10 hover:text-(--f-core-white-soft) disabled:opacity-50" onClick={() => openConnectionForm(selectedConnection ?? undefined)} disabled={busy || !selectedConnection} aria-label={t('notion.conexao.editar')} title={t('notion.conexao.editarDica')}><Pencil size={14} /></button>
                    <button type="button" className="felixo-btn-icon rounded-sm p-1.5 text-zinc-400 hover:bg-white/10 hover:text-theme-error disabled:opacity-50" onClick={() => void removeConnection()} disabled={busy} aria-label={t('notion.conexao.remover')} title={t('notion.conexao.remover')}><Trash2 size={14} /></button>
                  </div>
                ) : <p className="rounded-sm border border-dashed border-white/10 px-2 py-2 text-[11px] text-zinc-500">{t('notion.conexao.vazia')}</p>}
              </div>

              <div className="min-w-0 space-y-2">
                <div className="flex items-center gap-2">
                  <Database size={14} className="text-(--f-core-white-soft)" />
                  <p className="font-medium text-zinc-100">{t('notion.database.compartilhada')}</p>
                </div>
                <div className="flex gap-1.5">
                  <input className={`${inputClass} h-8 min-w-0 flex-1`} value={databaseQuery} onChange={(event) => setDatabaseQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void loadDatabases() }} placeholder={t('notion.database.filtrar')} aria-label={t('notion.database.buscar')} />
                  <button type="button" className={`${buttonClass} h-8`} onClick={() => void loadDatabases()} disabled={busy}><RefreshCw size={13} /> {t('notion.buscar')}</button>
                </div>
                {selectedDatabase && <p className="truncate text-[11px] text-zinc-500">{t('notion.database.fonte')} {selectedDatabase.name} · {selectedDatabase.id}</p>}
              </div>

              <ExitPresence>
                {showConnectionForm && (
                  <div className="felixo-anim-menu-in space-y-2 border-t border-white/10 pt-3 lg:col-span-2">
                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                      <input className={`${inputClass} h-8`} value={connectionLabel} onChange={(event) => setConnectionLabel(event.target.value)} placeholder={t('notion.conexao.nome')} aria-label={t('notion.conexao.nomeRotulo')} />
                      <input className={`${inputClass} h-8`} value={profileId} onChange={(event) => setProfileId(event.target.value)} placeholder={t('notion.conexao.perfil')} aria-label={t('notion.conexao.perfilRotulo')} />
                      <input className={`${inputClass} h-8`} type="password" value={token} onChange={(event) => setToken(event.target.value)} placeholder={editingConnectionId && selectedConnection?.hasToken ? t('notion.conexao.tokenMantem') : t('notion.conexao.token')} autoComplete="new-password" aria-label={t('notion.conexao.token')} />
                    </div>
                    <div className="flex items-center gap-2">
                      {secureStorage && !secureStorage.ok && <p className="min-w-0 flex-1 rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1.5 text-[11px] text-(--color-warning)">{secureStorage.reason}</p>}
                      <button type="button" className="felixo-btn ml-auto flex items-center gap-1.5 rounded-md felixo-primary-action px-3 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50" onClick={() => void saveConnection()} disabled={busy || secureStorage?.ok === false}><Save size={13} /> {t('notion.conexao.guardar')}</button>
                    </div>
                  </div>
                )}
              </ExitPresence>
            </section>
          )}
        </ExitPresence>

        {secureStorage && !secureStorage.ok && !showWorkspaceSettings && (
          <p className="mt-3 rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2.5 py-2 text-[11px] text-(--color-warning)">{secureStorage.reason}</p>
        )}
        {(error || hasMoreTasks || installingCli) && (
          <div className="mt-3 space-y-1.5">
            {installingCli && <p className="rounded-sm bg-white/5 px-2.5 py-2 text-[11px] text-zinc-300" role="status">{t('notion.cli.instalando')}</p>}
            {error && <p className="rounded-sm bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-2.5 py-2 text-[11px] text-theme-error" role="alert">{error}</p>}
            {hasMoreTasks && (
              <p className="rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2.5 py-2 text-[11px] text-(--color-warning)" role="status">
                {t('notion.aviso.limite')}
              </p>
            )}
          </div>
        )}

        {!connectionId || !dataSourceId ? (
          <div className="flex min-h-76 flex-col items-center justify-center text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-(--f-core-white)/10 text-(--f-core-white-soft)"><ListTodo size={22} /></div>
            <h2 className="mt-3 text-sm font-medium text-zinc-100">{t('notion.vazio.titulo')}</h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-zinc-500">{t('notion.vazio.texto')}</p>
            <button type="button" className="felixo-btn mt-4 flex items-center gap-1.5 rounded-md border border-white/10 px-3 py-1.5 text-xs text-zinc-200 hover:bg-white/5" onClick={() => setShowWorkspaceSettings(true)}><Settings2 size={13} /> {t('notion.vazio.configurar')}</button>
          </div>
        ) : (
          <>
            <div className="mt-3 flex items-center gap-1.5 border-b border-white/10 pb-2">
              <div className="flex shrink-0 items-center gap-1" role="tablist" aria-label={t('notion.visao.abas')}>
                <button
                  type="button"
                  role="tab"
                  aria-selected={isBoard}
                  className={`${tabClass(isBoard)} flex shrink-0 items-center gap-1`}
                  onClick={() => selectView(REPO_BOARD_VIEW.id)}
                  title={t('notion.visao.painelDica')}
                >
                  <LayoutGrid size={11} aria-hidden="true" /> {REPO_BOARD_VIEW.name}
                </button>
                <span className="h-4 w-px shrink-0 bg-white/10" aria-hidden="true" />
                {BUILT_IN_VIEWS.map((view) => {
                  const isActive = !isBoard && view.statusFilter === activeView.statusFilter
                  return (
                    <button
                      key={view.id}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      className={`${tabClass(isActive)} shrink-0`}
                      title={STATUS_TAB_HINTS[view.statusFilter]}
                      onClick={() => (activeCustomView ? setStatusTab({ viewId: activeCustomView.id, status: view.statusFilter }) : selectView(view.id))}
                    >
                      {view.name}{' '}
                      <span className={`tabular-nums ${isActive ? 'font-semibold' : 'text-zinc-500'}`}>{completeKey === dataScopeKey ? tabCounts[view.statusFilter].toLocaleString(locale) : '…'}</span>
                    </button>
                  )
                })}
              </div>
              {customViews.length > 0 && (
                <div className="flex min-w-0 flex-1 items-center gap-1">
                  <span className="h-4 w-px shrink-0 bg-white/10" aria-hidden="true" />
                  {/* Dezenas de visões numa lista com busca: em abas elas ocupavam várias linhas. */}
                  <FelixoSelect
                    className="min-w-0 max-w-64 flex-1"
                    value={activeCustomView?.id ?? ''}
                    options={[
                      ...(activeCustomView ? [{ value: '', label: translate('notion.visao.todasTarefas') }] : []),
                      ...customViews.map((view) => ({ value: view.id, label: view.name })),
                    ]}
                    onChange={(viewId) => selectView(viewId || activeView.statusFilter)}
                    placeholder={t('notion.visao.salvasTotal', { total: customViews.length })}
                    searchable={customViews.length > 8}
                    aria-label={t('notion.visao.salvas')}
                  />
                  {activeCustomView && (
                    <>
                      <button type="button" className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 hover:bg-white/10 hover:text-(--f-core-white-soft)" onClick={() => startEditingView(activeCustomView)} aria-label={t('notion.visao.editarNome', { nome: activeCustomView.name })} title={activeCustomView.propertyFilters[0] ? t('notion.visao.editarFiltro', { propriedade: activeCustomView.propertyFilters[0].property, valores: describeFilterValues(activeCustomView.propertyFilters[0].property, activeCustomView.propertyFilters[0].values) }) : t('notion.visao.editar')}><Pencil size={11} /></button>
                      <button type="button" className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-500 hover:bg-white/10 hover:text-theme-error" onClick={() => deleteView(activeCustomView)} aria-label={t('notion.visao.excluirNome', { nome: activeCustomView.name })} title={t('notion.visao.excluir')}><Trash2 size={11} /></button>
                    </>
                  )}
                </div>
              )}
              <span className="ml-auto" />
              <button type="button" className={`${iconButtonClass} shrink-0`} onClick={startCreatingView} aria-label={t('notion.visao.criarNova')} title={t('notion.visao.novaComFiltro')}><Plus size={14} /></button>
              {canCreateRepoViews && (
                <button type="button" className={`${iconButtonClass} shrink-0`} onClick={createRepoViews} aria-label={t('notion.porRepo.rotulo', { nome: repoViewsLabel(boardGroupBy) })} title={t('notion.porRepo.dica', { nome: repoViewsLabel(boardGroupBy) })}><Layers size={14} /></button>
              )}
            </div>

            {taskMode && !isBoard && completeKey === dataScopeKey && tabCounts.all > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-zinc-400 classico:mt-2 classico:gap-y-1 classico:text-xs" data-testid="notion-tasks-summary">
                <strong className="min-w-0 max-w-full truncate font-(family-name:--f-core-font-display) text-base font-semibold text-zinc-100 classico:text-xs classico:font-medium classico:[font-family:inherit]">{scopeLabel}</strong>
                <span className="tabular-nums">
                  {t('notion.placar.faltam')} <strong className="font-(family-name:--f-core-font-display) text-lg leading-none font-semibold text-zinc-50 classico:text-xs classico:leading-4 classico:text-zinc-100 classico:[font-family:inherit]">{tabCounts.open.toLocaleString(locale)}</strong> {t('notion.de')} {tabCounts.all.toLocaleString(locale)}
                </span>
                <span className="h-2 min-w-24 flex-1 classico:h-1.5 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
                  <span className="block h-full rounded-full bg-(--marca) classico:bg-emerald-400" style={{ width: `${donePercent}%` }} />
                </span>
                <span className="tabular-nums">{t('notion.placar.pronto', { total: donePercent })}</span>
              </div>
            )}

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <label className="relative min-w-40 flex-1">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                <input className={`${inputClass} h-8 pl-8`} value={search} onChange={(event) => setSearch(event.target.value)} placeholder={isBoard ? t('notion.busca.cartoes') : t('notion.busca.tarefas')} aria-label={t('notion.busca.rotulo')} />
              </label>
              {!isBoard && (stageOptions.length > 1 || taskScope.stage) && (
                <div className="w-44 max-w-full">
                  <FelixoSelect value={taskScope.stage} options={stageOptions} onChange={(stage) => persistTaskScope({ stage })} searchable={stageOptions.length > 8} aria-label={t('notion.filtro.etapa')} />
                </div>
              )}
              {!isBoard && repoOptions.length > 0 && (
                <div className="w-52 max-w-full">
                  <FelixoSelect value={groupFilter?.key ?? ''} options={repoOptions} onChange={selectRepo} searchable={repoOptions.length > 8} aria-label={t('notion.filtro.repositorio')} />
                </div>
              )}
              <button type="button" className={iconButtonClass} onClick={syncNow} disabled={busy || syncing} aria-label={t('notion.sinc.agora')} title={t('notion.sinc.agora')}><RefreshCw size={14} className={busy || syncing ? 'animate-spin' : ''} /></button>
              <button
                type="button"
                className={`${iconButtonClass} ${autoSyncEnabled ? 'text-(--f-core-white-soft)' : ''}`}
                onClick={() => {
                  setAutoSyncEnabled(!autoSyncEnabled)
                  onAutoSyncChange?.(!autoSyncEnabled)
                }}
                aria-pressed={autoSyncEnabled}
                aria-label={autoSyncEnabled ? t('notion.sinc.desligar') : t('notion.sinc.ligar')}
                title={autoSyncEnabled ? t('notion.sinc.ligada') : t('notion.sinc.desligada')}
              >
                <Clock size={14} />
              </button>
              <div ref={columnPickerRef} className={isBoard ? 'hidden' : 'relative'}>
                <button
                  type="button"
                  className={`${iconButtonClass} ${visibleColumns.length > 0 ? 'text-(--f-core-white-soft)' : ''}`}
                  onClick={() => setShowColumnPicker((value) => !value)}
                  aria-expanded={showColumnPicker}
                  aria-label={t('notion.colunas.escolher')}
                  title={t('notion.colunas.dica')}
                >
                  <Columns3 size={14} />
                </button>
                <ExitPresence>
                  {showColumnPicker && (
                    <div className="felixo-anim-menu-in absolute right-0 top-[calc(100%+0.375rem)] z-20 w-64 rounded-lg border border-white/10 bg-zinc-900 p-2 shadow-xl">
                      <p className="mb-1.5 px-1 text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{t('notion.colunas.titulo')}</p>
                      {columnableProperties.length === 0 ? (
                        <p className="px-1 py-1 text-[11px] text-zinc-500">{t('notion.colunas.nenhuma')}</p>
                      ) : (
                        <div className="max-h-64 space-y-0.5 overflow-y-auto">
                          {columnableProperties.map((name) => (
                            <label key={name} className="flex items-center gap-2 rounded-sm px-1 py-1 text-[11px] text-zinc-300 hover:bg-white/5">
                              <input type="checkbox" checked={visibleColumns.includes(name)} onChange={() => toggleColumn(name)} />
                              <span className="truncate" title={name}>{name}</span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </ExitPresence>
              </div>
              {!isBoard && <ExportMenu disabled={visibleTasks.length === 0} onExport={(format) => void exportTable(format)} />}
            </div>

            <ExitPresence>
              {showViewBuilder && (
                <form className="felixo-anim-menu-in mt-3 space-y-3 rounded-lg border border-white/10 bg-zinc-950/50 p-3" onSubmit={submitViewBuilder}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1"><p className="font-medium text-zinc-100">{editingViewId ? t('notion.visao.editar') : t('notion.visao.nova')}</p><p className="text-[11px] text-zinc-500">{t('notion.visao.explica')}</p></div>
                    <button type="button" className="felixo-btn-icon rounded-sm p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100" onClick={cancelViewBuilder} aria-label={t('notion.visao.fecharEditor')} title={t('notion.fechar')}><X size={14} /></button>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <input className={`${inputClass} h-9`} value={viewDraft.name} onChange={(event) => setViewDraft((current) => ({ ...current, name: event.target.value }))} placeholder={t('notion.visao.nome')} aria-label={t('notion.visao.nome')} required />
                    <FelixoSelect
                      value={viewDraft.statusFilter}
                      options={STATUS_SCOPE_OPTIONS}
                      onChange={(value) => setViewDraft((current) => ({ ...current, statusFilter: value as NotionStatusScope }))}
                      aria-label={t('notion.visao.estado')}
                    />
                  </div>
                  {filterableProperties.length > 0 ? (
                    <div className="space-y-2">
                      <FelixoSelect
                        value={viewDraft.property}
                        options={[
                          { value: '', label: t('notion.visao.semFiltro') },
                          ...filterableProperties.map((property) => ({ value: property.name, label: property.name })),
                        ]}
                        onChange={(value) => setViewDraft((current) => ({ ...current, property: value, values: [] }))}
                        aria-label={t('notion.visao.propriedade')}
                      />
                      {viewDraft.property && (
                        <div className="flex flex-wrap gap-1.5" role="group" aria-label={t('notion.visao.valores', { propriedade: viewDraft.property })}>
                          {draftFilterChoices.map((choice) => {
                            const checked = viewDraft.values.includes(choice.value)
                            return (
                              <button key={choice.value} type="button" aria-pressed={checked} className={`rounded-full border px-2.5 py-1 text-[11px] ${checked ? 'border-white/10 bg-(--f-core-white)/15 text-(--f-core-white)' : 'border-white/10 text-zinc-400 hover:bg-white/5'}`} onClick={() => toggleViewDraftValue(choice.value)}>{choice.label}</button>
                            )
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <p className="rounded-sm border border-dashed border-white/10 px-2 py-2 text-[11px] text-zinc-500">{t('notion.visao.semPropriedades')}</p>
                  )}
                  <div className="flex justify-end gap-2"><button type="button" className="felixo-btn rounded-md px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-100" onClick={cancelViewBuilder}>{t('notion.cancelar')}</button><button type="submit" className="felixo-btn flex items-center gap-1.5 rounded-md felixo-primary-action px-3 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50"><Save size={13} /> {editingViewId ? t('notion.salvarAlteracoes') : t('notion.visao.criar')}</button></div>
                </form>
              )}
            </ExitPresence>

            <ExitPresence>
              {showTaskComposer && (
                <form className="felixo-anim-menu-in mt-3 space-y-3 rounded-lg border border-white/10 bg-zinc-950/50 p-3" onSubmit={(event) => void submitTask(event)}>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1"><p className="font-medium text-zinc-100">{editingId ? t('notion.tarefa.editar') : t('notion.tarefa.nova')}</p><p className="text-[11px] text-zinc-500">{t('notion.tarefa.campos')}</p></div>
                    <button type="button" className="felixo-btn-icon rounded-sm p-1.5 text-zinc-400 hover:bg-white/10 hover:text-zinc-100" onClick={cancelTaskComposer} aria-label={t('notion.fecharEditor')} title={t('notion.fecharEditor')}><X size={14} /></button>
                  </div>
                  <div className="grid gap-2 lg:grid-cols-[minmax(0,2fr)_minmax(10rem,1fr)_minmax(9rem,1fr)_auto]">
                    <input className={`${inputClass} h-9`} value={draft.title} onChange={(event) => setDraft((current) => ({ ...current, title: event.target.value }))} placeholder={t('notion.tarefa.titulo')} aria-label={t('notion.tarefa.tituloRotulo')} required />
                    <FelixoSelect
                      value={draft.status}
                      options={[
                        { value: '', label: t('notion.tarefa.estadoAutomatico') },
                        ...statusOptions.map((option) => ({ value: option, label: option })),
                      ]}
                      onChange={(value) => setDraft((current) => ({ ...current, status: value }))}
                      aria-label={t('notion.tarefa.estadoRotulo')}
                    />
                    <input className={`${inputClass} h-9`} type="date" value={draft.dueDate} onChange={(event) => setDraft((current) => ({ ...current, dueDate: event.target.value }))} aria-label={t('notion.tarefa.prazoRotulo')} />
                    <label className="flex h-9 items-center gap-2 rounded-sm border border-white/10 px-2 text-xs text-zinc-300"><input type="checkbox" checked={draft.completed} onChange={(event) => setDraft((current) => ({ ...current, completed: event.target.checked }))} /> {t('notion.concluida')}</label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <input className={`${inputClass} h-9 min-w-48 flex-1`} value={draft.priority} onChange={(event) => setDraft((current) => ({ ...current, priority: event.target.value }))} placeholder={t('notion.tarefa.prioridade')} aria-label={t('notion.tarefa.prioridadeRotulo')} />
                    <textarea className={`${inputClass} min-h-9 min-w-[18rem] flex-2 resize-y`} value={draft.text} onChange={(event) => setDraft((current) => ({ ...current, text: event.target.value }))} placeholder={t('notion.tarefa.descricao')} aria-label={t('notion.tarefa.descricaoRotulo')} />
                  </div>
                  <div className="flex justify-end gap-2"><button type="button" className="felixo-btn rounded-md px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-100" onClick={cancelTaskComposer}>{t('notion.cancelar')}</button><button type="submit" className="felixo-btn flex items-center gap-1.5 rounded-md felixo-primary-action px-3 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50" disabled={busy}><Save size={13} /> {editingId ? t('notion.salvarAlteracoes') : t('notion.tarefa.criar')}</button></div>
                </form>
              )}
            </ExitPresence>

            {isBoard ? (
              <NotionRepoBoard
                cards={boardCards}
                totalCards={allBoardCards.length}
                ready={boardReady}
                taskCount={tasks.length}
                groupBy={boardGroupBy}
                groupOptions={boardGroupOptions}
                detailsVia={boardDetailsVia}
                detailsOptions={boardDetailsOptions}
                detailsLocked={boardGroupIsRelation}
                details={detailsSource}
                tagCandidates={tagCandidates}
                tagProperties={tagProperties}
                showEmpty={boardSettings.showEmpty}
                onOpenCard={openRepoCard}
                onOpenFolder={openRepoFolder}
                onChangeSettings={persistBoardSettings}
              />
            ) : (
            <>
            {onOpenBatch && batchTasks.length > 0 && (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-white/3 px-3 py-2 text-xs text-zinc-300" role="group" aria-label={t('notion.lote.rotulo')}>
                <span className="min-w-0 flex-1">
                  {t(batchTasks.length === 1 ? 'notion.lote.selecionada.um' : 'notion.lote.selecionada.varios', { total: batchTasks.length })}
                  {batchTasks.length >= MAX_BATCH_TASKS ? t('notion.lote.maximo', { total: MAX_BATCH_TASKS }) : ''}
                </span>
                <button type="button" className="felixo-btn rounded-md px-3 py-1.5 text-xs text-zinc-400 hover:bg-white/5 hover:text-zinc-100 disabled:opacity-50" onClick={() => setBatchState({ key: dataSourceId, ids: [] })} disabled={batchBusy}>{t('notion.lote.limpar')}</button>
                <button type="button" className="felixo-btn felixo-primary-action flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50" onClick={() => void openSelectedBatch()} disabled={batchBusy}><Bot size={13} aria-hidden="true" /> {batchBusy ? t('notion.abrindo') : t('notion.lote.abrir')}</button>
              </div>
            )}
            <div className="mt-3 overflow-hidden rounded-lg border border-white/10 bg-zinc-950/35">
              <div className="overflow-x-auto">
                <table className="min-w-[760px] w-full table-fixed border-collapse text-xs" aria-label={t('notion.tabela.rotulo')}>
                  <thead className="bg-white/3 text-left text-[10px] uppercase tracking-[0.12em] text-zinc-500">
                    <tr className="border-b border-white/10">
                      {taskMode && <th className="sticky left-0 z-10 w-12 bg-zinc-950 px-3 py-2 font-medium" scope="col"><span className="sr-only">{t('notion.concluida')}</span></th>}
                      <th className={`sticky ${taskMode ? 'left-12' : 'left-0'} z-10 w-88 bg-zinc-950 px-3 py-2 font-medium`} scope="col"><SortableHeader column="title" label={taskMode ? t('notion.coluna.tarefa') : t('notion.coluna.nome')} sort={sortState} onSort={toggleSort} /></th>
                      {taskMode && <th className="w-36 px-3 py-2 font-medium" scope="col"><SortableHeader column="status" label={t('notion.coluna.estado')} sort={sortState} onSort={toggleSort} /></th>}
                      {taskMode && <th className="w-32 px-3 py-2 font-medium" scope="col"><SortableHeader column="priority" label={t('notion.coluna.prioridade')} sort={sortState} onSort={toggleSort} /></th>}
                      {taskMode && <th className="w-36 px-3 py-2 font-medium" scope="col"><SortableHeader column="dueDate" label={t('notion.coluna.prazo')} sort={sortState} onSort={toggleSort} /></th>}
                      {visibleColumns.map((name) => (
                        <th key={name} className="w-36 px-3 py-2 font-medium" scope="col"><SortableHeader column={name} label={name} sort={sortState} onSort={toggleSort} /></th>
                      ))}
                      <th className="w-24 px-3 py-2 text-right font-medium" scope="col"><span className="sr-only">{t('notion.coluna.acoes')}</span></th>
                    </tr>
                  </thead>
                  <tbody aria-live="polite">
                    {visibleTasks.length === 0 ? (
                      (busy || syncing) && tasks.length === 0 ? (
                        <tr><td colSpan={fixedColumnCount + visibleColumns.length} className="px-3 py-12 text-center text-xs text-zinc-500"><span className="inline-flex items-center gap-2"><RefreshCw size={13} className="animate-spin" aria-hidden="true" /> {t('notion.carregando')}</span><span className="mt-1 block text-[11px] text-zinc-600">{t('notion.carregandoDica')}</span></td></tr>
                      ) : <tr><td colSpan={fixedColumnCount + visibleColumns.length} className="px-3 py-12 text-center text-xs text-zinc-500">{t('notion.nenhumaTarefa')}{hasFilter && <>{' '}<button type="button" className="text-(--f-core-white-soft) underline hover:text-(--f-core-white)" onClick={clearFilters}>{t('notion.limparFiltros')}</button></>}</td></tr>
                    ) : visibleTasks.slice(0, rowLimit).map((task) => {
                      const hasDetails = true
                      const isExpanded = expandedTaskId === task.id
                      const taskContent = taskContentById[task.id]
                      const detailText = taskContent?.content || task.text
                      const properties = getTaskProperties(task, schema, visibleColumns)
                      return (
                        <Fragment key={task.id}>
                          <tr className={`group border-b border-white/[0.07] align-middle last:border-0 hover:bg-white/[0.035] ${task.completed ? 'text-zinc-500' : 'text-zinc-300'}`}>
                            {taskMode && <td className="sticky left-0 z-10 bg-zinc-950 px-3 py-2.5 group-hover:bg-zinc-900">
                              <button
                                type="button"
                                className={`felixo-btn-icon flex h-5 w-5 items-center justify-center rounded-full border ${task.completed ? 'border-white/10 felixo-primary-action text-white' : 'border-zinc-500 text-zinc-600 hover:border-zinc-300 hover:text-zinc-300'} disabled:opacity-50`}
                                onClick={() => void toggleTask(task)}
                                disabled={busyTaskId === task.id}
                                aria-label={task.completed ? t('notion.acao.reabrir', { titulo: task.title }) : t('notion.acao.concluir', { titulo: task.title })}
                                title={task.completed ? t('notion.acao.reabrirDica') : t('notion.acao.marcar')}
                              ><Check size={12} /></button>
                            </td>}
                            <td className={`sticky ${taskMode ? 'left-12' : 'left-0'} z-10 bg-zinc-950 px-3 py-2.5 group-hover:bg-zinc-900`}>
                              <div className="flex min-w-0 items-center gap-1">
                                {onOpenBatch && <input type="checkbox" className="shrink-0" checked={batchIds.has(task.id)} onChange={() => toggleBatchTask(task.id)} disabled={batchBusy || (!batchIds.has(task.id) && batchIds.size >= MAX_BATCH_TASKS)} aria-label={t('notion.acao.selecionarTarefa', { titulo: task.title })} title={t('notion.acao.selecionar')} />}
                                {hasDetails ? <button type="button" className="felixo-btn-icon shrink-0 rounded-sm p-0.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200" onClick={() => toggleTaskDetails(task)} aria-label={isExpanded ? t('notion.acao.recolherTarefa', { titulo: task.title }) : t('notion.acao.detalhesTarefa', { titulo: task.title })} title={isExpanded ? t('notion.acao.recolher') : t('notion.acao.detalhes')}>{isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button> : <span className="w-[19px] shrink-0" />}
                                <span className={`min-w-0 flex-1 whitespace-normal wrap-break-word font-medium ${task.completed ? 'line-through' : 'text-zinc-100'}`} title={task.title}>{task.title}</span>
                                {task.url && <a className="felixo-btn-icon shrink-0 rounded-sm p-0.5 text-zinc-600 hover:bg-white/10 hover:text-(--f-core-white-soft)" href={task.url} target="_blank" rel="noreferrer" aria-label={t('notion.acao.abrirTarefa', { titulo: task.title })} title={t('notion.acao.abrirNotion')}><ExternalLink size={13} /></a>}
                              </div>
                            </td>
                            {taskMode && <td className="px-3 py-2.5"><span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 px-2 py-0.5 text-[11px] text-zinc-300"><span className={`h-1.5 w-1.5 shrink-0 rounded-full ${STAGE_DOT[stageColor(schema, task.status)] ?? STAGE_DOT.default}`} aria-hidden="true" /><span className="truncate">{statusText(task)}</span></span></td>}
                            {taskMode && <td className="px-3 py-2.5"><span className="truncate text-[11px] text-zinc-400">{task.priority || '—'}</span></td>}
                            {taskMode && <td className="px-3 py-2.5"><span className="flex items-center gap-1 text-[11px] text-zinc-400">{task.dueDate ? <><CalendarDays size={12} className="text-zinc-600" /> {formatShortDate(task.dueDate)}</> : '—'}</span></td>}
                            {visibleColumns.map((name) => {
                              const cell = formatPropertyValue(task.fields?.[name], schema[name]?.type)
                              return <td key={name} className="px-3 py-2.5"><span className="block truncate text-[11px] text-zinc-400" title={cell}>{cell || '—'}</span></td>
                            })}
                            <td className="px-3 py-2.5"><div className="flex justify-end gap-0.5 opacity-50 transition-opacity group-hover:opacity-100">{onSendToAgent && <button type="button" className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-(--f-core-white-soft) disabled:opacity-50" onClick={() => void sendTaskToAgent(task)} disabled={busyTaskId === task.id} aria-label={t('notion.acao.enviarTarefa', { titulo: task.title })} title={t('notion.acao.enviar')}><Bot size={13} /></button>}<button type="button" className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-(--f-core-white-soft) disabled:opacity-50" onClick={() => editTask(task)} disabled={busyTaskId === task.id} aria-label={t('notion.acao.editarTarefa', { titulo: task.title })} title={t('notion.acao.editar')}><Pencil size={13} /></button><button type="button" className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-theme-error disabled:opacity-50" onClick={() => void archiveTask(task)} disabled={busyTaskId === task.id} aria-label={t('notion.acao.excluirTarefa', { titulo: task.title })} title={t('notion.acao.lixeira')}><Trash2 size={13} /></button></div></td>
                          </tr>
                          {isExpanded && <tr className="border-b border-white/[0.07] bg-white/2"><td colSpan={fixedColumnCount + visibleColumns.length} className="px-12 pb-3 pt-1"><div className="max-w-4xl space-y-3 text-[11px] leading-5 text-zinc-400">{properties.length > 0 && <section className="rounded-md border border-white/8 bg-black/10 p-2.5" aria-label={t('notion.detalhe.propriedadesDe', { titulo: task.title })}><p className="mb-2 text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{t('notion.detalhe.propriedades')}</p><div className="grid gap-x-4 gap-y-2 sm:grid-cols-2 lg:grid-cols-3">{properties.map((property) => <div key={property.name} className="min-w-0"><p className="truncate text-[10px] uppercase tracking-wide text-zinc-600" title={property.name}>{property.name}</p><p className="wrap-break-word text-zinc-300" title={property.value}>{property.value}</p></div>)}</div></section>}{taskContent?.status === 'loading' && <p className="text-zinc-500">{t('notion.detalhe.carregando')}</p>}{detailText ? <div className="min-w-0 rounded-md border border-white/8 bg-black/10 p-3"><DeferredMarkdownContent content={detailText} /></div> : taskContent?.status !== 'loading' && <p className="text-zinc-500">{t('notion.detalhe.vazio')}</p>}{taskContent?.status === 'error' && <div className="flex flex-wrap items-center gap-2 text-(--color-warning)"><span>{taskContent.message}</span><button type="button" className="text-(--f-core-white-soft) underline hover:text-(--f-core-white)" onClick={() => void loadTaskContent(task)}>{t('notion.tentarNovamente')}</button></div>}{task.url && <div className="flex flex-wrap items-center gap-3"><button type="button" className="flex w-fit items-center gap-1 text-zinc-400 hover:text-zinc-200" onClick={() => void copyTaskLink(task)}>{copiedTaskId === task.id ? <><Check size={12} className="text-(--f-core-white-soft)" /> {t('notion.link.copiado')}</> : <><Copy size={12} /> {t('notion.link.copiar')}</>}</button></div>}</div></td></tr>}
                        </Fragment>
                      )
                    })}
                    {visibleTasks.length > rowLimit && (
                      <tr>
                        <td colSpan={fixedColumnCount + visibleColumns.length} className="px-3 py-3 text-center text-[11px] text-zinc-500">
                          {t('notion.linhas.mostrando', { visiveis: rowLimit, total: visibleTasks.length })}{' '}
                          <button type="button" className="text-(--f-core-white-soft) underline hover:text-(--f-core-white)" onClick={() => setRowLimitState({ key: dataSourceId, limit: nextRowLimit(rowLimit, visibleTasks.length) })}>{t('notion.linhas.mais', { total: ROW_PAGE_SIZE })}</button>
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            </>
            )}
          </>
        )}
        {message && (
          <div className="pointer-events-none sticky bottom-0 z-20 mt-3 flex justify-center">
            <p className="pointer-events-auto flex max-w-full items-center gap-2 rounded-md border border-white/10 bg-zinc-900 px-3 py-2 text-[11px] text-(--f-core-white) shadow-xl" role="status">
              <Check size={12} className="shrink-0 text-(--f-core-white-soft)" aria-hidden="true" />
              <span className="min-w-0">{message}</span>
              <button type="button" className="felixo-btn-icon shrink-0 rounded-sm p-0.5 text-zinc-500 hover:bg-white/10 hover:text-zinc-200" onClick={() => setMessage(null)} aria-label={t('notion.fecharAviso')} title={t('notion.fechar')}><X size={12} /></button>
            </p>
          </div>
        )}
      </div>
  )
}

function emptyDraft(): TaskDraft {
  return { title: '', completed: false, status: '', dueDate: '', priority: '', text: '' }
}

function emptyViewDraft(): { name: string; statusFilter: NotionStatusScope; property: string; values: string[] } {
  return { name: '', statusFilter: 'open', property: '', values: [] }
}

function formatDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString(getLocale())
}

/**
 * Propriedades a listar no detalhe expandido. `hiddenNames` tira as que já
 * aparecem como coluna na tabela (Colunas), pra não repetir a informação.
 */
function getTaskProperties(
  task: NotionTask,
  schema: Record<string, NotionSchemaProperty>,
  hiddenNames: string[] = [],
) {
  const names = [...new Set([...Object.keys(schema), ...Object.keys(task.fields || {})])]
  return names
    .map((name) => {
      const definition = schema[name]
      const value = task.fields?.[name]
      return {
        name,
        type: definition?.type || 'unknown',
        value: formatPropertyValue(value, definition?.type),
      }
    })
    .filter((property) => property.type !== 'title' && property.value && !hiddenNames.includes(property.name))
}

function tabClass(active: boolean): string {
  return `rounded-md px-2 py-1 text-[11px] ${active ? 'bg-zinc-700 text-zinc-100' : 'text-zinc-500 hover:bg-white/5 hover:text-zinc-200'}`
}
