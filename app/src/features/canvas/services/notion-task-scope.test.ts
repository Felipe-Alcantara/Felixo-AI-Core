import { describe, expect, it } from 'vitest'
import type { NotionSchemaProperty, NotionTask } from '../../shared/types/notion'
import { buildRepoCards, filterTasksByGroup } from './notion-repo-board'
import {
  DEFAULT_TASK_SCOPE,
  effectiveRepoFilter,
  migrateHiddenCompleted,
  filterByStage,
  filterBySearch,
  readTaskScope,
  repoChoices,
  saveTaskScope,
  stageChoices,
  stageColor,
} from './notion-task-scope'
import { BUILT_IN_VIEWS } from './notion-task-views'

function task(id: string, repo: string | null, completed = false): NotionTask {
  return {
    id,
    title: `Tarefa ${id}`,
    completed,
    status: completed ? 'Concluído' : 'A fazer',
    dueDate: '',
    priority: '',
    text: '',
    url: null,
    archived: false,
    createdAt: null,
    updatedAt: null,
    fields: repo ? { Repositório: repo } : {},
  }
}

function memoryStorage(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  return {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    data,
  }
}

const SCHEMA: Record<string, NotionSchemaProperty> = {
  Tarefa: { id: 'title', name: 'Tarefa', type: 'title' },
  Repositório: { id: 'r', name: 'Repositório', type: 'select' },
}

const TASKS = [
  task('1', 'felixo'),
  task('2', 'felixo'),
  task('3', 'felixo', true),
  task('4', 'midia'),
  task('5', 'midia', true),
  task('6', 'antigo', true),
  task('7', null),
]

describe('recorte da tabela do bloco Tarefas Notion', () => {
  const ABERTAS = TASKS.filter((item) => !item.completed)

  it('nasce com todos os repositórios e todas as etapas', () => {
    expect(DEFAULT_TASK_SCOPE).toEqual({ repo: null, stage: '' })
    expect(readTaskScope('c', 'd', memoryStorage())).toEqual(DEFAULT_TASK_SCOPE)
  })

  it('grava e relê por conexão + database', () => {
    const storage = memoryStorage()
    const scope = { repo: { property: 'Repositório', key: 'felixo', label: 'felixo' }, stage: 'Urgente' }
    saveTaskScope('c', 'd', scope, storage)
    expect(readTaskScope('c', 'd', storage)).toEqual(scope)
    expect(readTaskScope('c', 'outra', storage)).toEqual(DEFAULT_TASK_SCOPE)
    expect([...storage.data.keys()]).toEqual(['felixo:notion-task-scope:c:d'])
  })

  it('campo inválido volta ao padrão sem derrubar o outro', () => {
    const storage = memoryStorage({ 'felixo:notion-task-scope:c:d': JSON.stringify({ repo: { key: 1 }, stage: 'Urgente' }) })
    expect(readTaskScope('c', 'd', storage)).toEqual({ repo: null, stage: 'Urgente' })
    expect(readTaskScope('c', 'd', memoryStorage({ 'felixo:notion-task-scope:c:d': '{quebrado' }))).toEqual(DEFAULT_TASK_SCOPE)
  })

  it('sem storage ou sem database não lê nem grava', () => {
    expect(readTaskScope('c', 'd', undefined)).toEqual(DEFAULT_TASK_SCOPE)
    const storage = memoryStorage()
    saveTaskScope('c', '', { repo: null, stage: '' }, storage)
    expect(storage.data.size).toBe(0)
  })

  it('as três abas fixas estão sempre na barra, com Para fazer primeiro', () => {
    expect(BUILT_IN_VIEWS.map((view) => view.id)).toEqual(['open', 'done', 'all'])
  })

  it('busca por texto sem diferenciar maiúsculas, também nas propriedades', () => {
    expect(filterBySearch(TASKS, '  ')).toBe(TASKS)
    expect(filterBySearch(TASKS, 'MIDIA').map((item) => item.id)).toEqual(['4', '5'])
    expect(filterBySearch(TASKS, 'tarefa 7').map((item) => item.id)).toEqual(['7'])
  })

  it('filtra por etapa', () => {
    expect(filterByStage(TASKS, '')).toBe(TASKS)
    expect(filterByStage(TASKS, 'Concluído').map((item) => item.id)).toEqual(['3', '5', '6'])
  })

  it('lista as etapas na ordem do schema, com a contagem, e mantém a escolhida', () => {
    const schema: Record<string, NotionSchemaProperty> = {
      Etapa: { id: 's', name: 'Etapa', type: 'status', status: { options: [{ id: '1', name: 'A fazer', color: 'red' }, { id: '2', name: 'Delegar', color: 'blue' }, { id: '3', name: 'Concluído' }] } },
    }
    expect(stageChoices(ABERTAS, schema, '')).toEqual([
      { value: '', label: 'Todas as etapas' },
      { value: 'A fazer', label: 'A fazer', meta: '4' },
    ])
    expect(stageChoices(ABERTAS, schema, 'Delegar').at(-1)).toEqual({ value: 'Delegar', label: 'Delegar', meta: '0' })
    expect(stageColor(schema, 'A fazer')).toBe('red')
    expect(stageColor(schema, 'Inexistente')).toBe('default')
  })

  it('o repositório gravado só vale com o Painel agrupando pela mesma coluna', () => {
    const scope = { repo: { property: 'Repositório', key: 'felixo', label: 'felixo' }, stage: '' }
    expect(effectiveRepoFilter(scope, 'Repositório')).toEqual(scope.repo)
    expect(effectiveRepoFilter(scope, 'Projeto')).toBeNull()
    expect(effectiveRepoFilter(scope, '')).toBeNull()
    expect(effectiveRepoFilter(DEFAULT_TASK_SCOPE, 'Repositório')).toBeNull()
  })

  const cartoes = (tasks: NotionTask[]) =>
    buildRepoCards({ tasks, schema: SCHEMA, groupBy: 'Repositório', detailsVia: '', details: null, tagProperties: [], showEmpty: false, search: '' })

  it('o seletor conta as tarefas do recorte: abertas, concluídas ou todas', () => {
    expect(repoChoices(cartoes(ABERTAS), 'Repositório', null, 'open')).toEqual([
      { value: '', label: 'Todos os repositórios' },
      { value: 'felixo', label: 'felixo', meta: '2' },
      { value: 'midia', label: 'midia', meta: '1' },
      { value: '__sem-valor__', label: 'Sem Repositório', meta: '1' },
    ])
    const todas = repoChoices(cartoes(TASKS), 'Repositório', null, 'all')
    expect(todas.find((choice) => choice.value === 'felixo')?.meta).toBe('3')
    const feitas = repoChoices(cartoes(TASKS.filter((item) => item.completed)), 'Repositório', null, 'done')
    expect(feitas.find((choice) => choice.value === 'antigo')?.meta).toBe('1')
  })

  it('mantém na lista o repositório escolhido que ficou sem tarefas', () => {
    const selected = { property: 'Repositório', key: 'antigo', label: 'antigo' }
    expect(repoChoices([], 'Repositório', selected, 'open')).toEqual([
      { value: '', label: 'Todos os repositórios' },
      { value: 'antigo', label: 'antigo', meta: '0' },
    ])
  })

  it('coluna sem "reposit" no nome rotula o item de todos pela coluna', () => {
    expect(repoChoices([], 'Projeto', null, 'open')[0]).toEqual({ value: '', label: 'Projeto: todos' })
  })

  it('escolher um repositório filtra a tabela por ele', () => {
    const repo = effectiveRepoFilter({ repo: { property: 'Repositório', key: 'midia', label: 'midia' }, stage: '' }, 'Repositório')
    expect(filterTasksByGroup(ABERTAS, SCHEMA, repo).map((item) => item.id)).toEqual(['4'])
  })

  it('converte uma vez as abas "todos os estados" de quem via as concluídas escondidas', () => {
    const views = JSON.stringify([{ id: 'v', name: 'Blog', statusFilter: 'all', propertyFilters: [] }])
    const lidas = (storage: ReturnType<typeof memoryStorage>) => JSON.parse(storage.getItem('felixo:notion-task-views:c:d') ?? '[]')[0].statusFilter
    const escondidas = memoryStorage({ 'felixo:notion-task-views:c:d': views })
    migrateHiddenCompleted('c', 'd', escondidas)
    expect(lidas(escondidas)).toBe('open')
    // Depois da conversão, "todos os estados" escolhido pela pessoa é respeitado.
    escondidas.setItem('felixo:notion-task-views:c:d', views)
    migrateHiddenCompleted('c', 'd', escondidas)
    expect(lidas(escondidas)).toBe('all')

    const aMostra = memoryStorage({ 'felixo:notion-task-views:c:d': views, 'felixo:notion-task-scope:c:d': '{"repo":null,"showCompleted":true}' })
    migrateHiddenCompleted('c', 'd', aMostra)
    expect(lidas(aMostra)).toBe('all')
  })
})
