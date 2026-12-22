import { translate } from '../../i18n/i18n-store'
import type { NotionSchemaProperty, NotionTask } from '../../shared/types/notion'
import type { RepoCard, RepoGroupFilter } from './notion-repo-board'
import { findStatusPropertyName, schemaOptionOrder } from './notion-task-sort'
import { readCustomViews, saveCustomViews, type NotionStatusScope } from './notion-task-views'

/**
 * Recorte da tabela do bloco Tarefas Notion que vale para todas as abas: de
 * qual repositório (valor da coluna de agrupamento do Painel) e em qual etapa
 * estão as tarefas. Fica gravado por conexão + database. Se as concluídas
 * aparecem é assunto das abas (Para fazer, Concluídas, Todas).
 */
export type NotionTaskScope = {
  /** Repositório escolhido no seletor (ou no cartão do Painel); `null` = todos. */
  repo: RepoGroupFilter | null
  /** Valor da coluna de estado (ex.: "Urgente"); '' = todas. */
  stage: string
}

export const DEFAULT_TASK_SCOPE: NotionTaskScope = { repo: null, stage: '' }

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function getStorage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

function storageKey(connectionId: string, dataSourceId: string): string {
  return `felixo:notion-task-scope:${connectionId}:${dataSourceId}`
}

function isRepoFilter(value: unknown): value is RepoGroupFilter {
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  return typeof record.property === 'string' && typeof record.key === 'string' && typeof record.label === 'string'
}

/** Campo inválido volta ao padrão sem derrubar o outro. */
export function readTaskScope(
  connectionId: string,
  dataSourceId: string,
  storage: StorageLike | undefined = getStorage(),
): NotionTaskScope {
  if (!storage || !connectionId || !dataSourceId) return DEFAULT_TASK_SCOPE
  try {
    const raw = storage.getItem(storageKey(connectionId, dataSourceId))
    if (!raw) return DEFAULT_TASK_SCOPE
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return DEFAULT_TASK_SCOPE
    const record = parsed as Record<string, unknown>
    return {
      repo: isRepoFilter(record.repo) ? record.repo : null,
      stage: typeof record.stage === 'string' ? record.stage : '',
    }
  } catch {
    return DEFAULT_TASK_SCOPE
  }
}

export function saveTaskScope(
  connectionId: string,
  dataSourceId: string,
  scope: NotionTaskScope,
  storage: StorageLike | undefined = getStorage(),
): void {
  if (!storage || !connectionId || !dataSourceId) return
  try {
    storage.setItem(storageKey(connectionId, dataSourceId), JSON.stringify(scope))
  } catch {
    // Preferência de tela; storage indisponível não pode quebrar a tabela.
  }
}

/**
 * Antes, um botão à parte escondia as concluídas em todas as abas; agora quem
 * decide é o estado de cada aba. Uma vez só (recorte ainda no formato antigo),
 * as abas "todos os estados" de quem as via sem concluídas viram "só abertas".
 */
export function migrateHiddenCompleted(
  connectionId: string,
  dataSourceId: string,
  storage: StorageLike | undefined = getStorage(),
): void {
  if (!storage || !connectionId || !dataSourceId) return
  let stored: Record<string, unknown> = {}
  try {
    stored = JSON.parse(storage.getItem(storageKey(connectionId, dataSourceId)) || '{}') ?? {}
  } catch {
    // Recorte ilegível vale como o padrão antigo: concluídas escondidas.
  }
  if (typeof stored.stage === 'string') return
  const views = readCustomViews(connectionId, dataSourceId, storage)
  if (stored.showCompleted !== true && views.some((view) => view.statusFilter === 'all')) {
    saveCustomViews(connectionId, dataSourceId, views.map((view) => (view.statusFilter === 'all' ? { ...view, statusFilter: 'open' } : view)), storage)
  }
  saveTaskScope(connectionId, dataSourceId, readTaskScope(connectionId, dataSourceId, storage), storage)
}

/** O repositório gravado só vale enquanto o Painel agrupa pela mesma coluna. */
export function effectiveRepoFilter(scope: NotionTaskScope, groupBy: string): RepoGroupFilter | null {
  return scope.repo && groupBy && scope.repo.property === groupBy ? scope.repo : null
}

/** Busca aplicada na tela sobre a database já carregada: digitar não consulta o Notion. */
export function filterBySearch(tasks: NotionTask[], search: string): NotionTask[] {
  const needle = search.trim().toLocaleLowerCase()
  if (!needle) return tasks
  return tasks.filter((task) =>
    [task.title, task.status, task.priority, task.text, ...Object.values(task.fields || {})]
      .map((value) => (Array.isArray(value) ? value.join(' ') : String(value ?? '')))
      .join(' ')
      .toLocaleLowerCase()
      .includes(needle),
  )
}

export function filterByStage(tasks: NotionTask[], stage: string): NotionTask[] {
  return stage ? tasks.filter((task) => task.status === stage) : tasks
}

/** Opções do seletor de etapa: só as que têm tarefa no recorte (mais a escolhida), na ordem do Notion. */
export function stageChoices(tasks: NotionTask[], schema: Record<string, NotionSchemaProperty>, selected: string): RepoChoice[] {
  const counts = new Map<string, number>()
  for (const task of tasks) if (task.status) counts.set(task.status, (counts.get(task.status) ?? 0) + 1)
  const property = findStatusPropertyName(schema)
  const order = property ? schemaOptionOrder(schema[property]) : []
  const names = [...order, ...[...counts.keys()].filter((name) => !order.includes(name))]
  return [
    { value: '', label: translate('notion.etapa.todas') },
    ...names
      .filter((name) => counts.has(name) || name === selected)
      .map((name) => ({ value: name, label: name, meta: String(counts.get(name) ?? 0) })),
  ]
}

/** Cor que a etapa tem no Notion ("red", "blue"…), para o selo se distinguir como lá. */
export function stageColor(schema: Record<string, NotionSchemaProperty>, stage: string): string {
  const property = findStatusPropertyName(schema)
  const definition = property ? schema[property] : undefined
  const config = definition?.[definition.type] as { options?: Array<{ name?: string; color?: string }> } | undefined
  return config?.options?.find((option) => option.name === stage)?.color || 'default'
}

export type RepoChoice = { value: string; label: string; meta?: string }

/**
 * Opções do seletor: "todos" e um item por cartão (mais abertas primeiro, como
 * no Painel), com a contagem que a aba ativa vai mostrar. O repositório gravado
 * que não tem tarefa na carga atual continua na lista, para não sumir da tela.
 */
export function repoChoices(
  cards: RepoCard[],
  groupBy: string,
  selected: RepoGroupFilter | null,
  statusFilter: NotionStatusScope,
): RepoChoice[] {
  const count = (card: RepoCard) => (statusFilter === 'open' ? card.open : statusFilter === 'done' ? card.total - card.open : card.total)
  const allLabel = /reposit/i.test(groupBy) ? translate('notion.repositorio.todos') : translate('notion.grupo.todos', { nome: groupBy })
  const choices: RepoChoice[] = [
    { value: '', label: allLabel },
    ...cards
      .filter((card) => card.total > 0)
      .map((card) => ({ value: card.key, label: card.label, meta: String(count(card)) })),
  ]
  if (selected && !choices.some((choice) => choice.value === selected.key)) {
    choices.push({ value: selected.key, label: selected.label, meta: '0' })
  }
  return choices
}
