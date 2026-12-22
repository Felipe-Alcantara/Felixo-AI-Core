// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveCustomViews } from '../services/notion-task-views'
import { NotionTasksNode } from './NotionTasksNode'

// A carga passa por temporizadores encadeados e o painel é importado sob demanda: num PC cheio leva bem mais que 1 s.
const ESPERA = { timeout: 20_000 }

// O jsdom não tem scrollIntoView, que o seletor de visões usa ao abrir.
Element.prototype.scrollIntoView ??= () => {}

const tarefa = (id: string, repo: string, completed: boolean) => ({
  id, title: `Tarefa ${id}`, completed, status: completed ? 'Concluída' : 'Entrada', fields: { Repositório: repo, Etapa: completed ? 'Concluída' : 'Entrada' },
})
const carga = {
  ok: true,
  tasks: [
    tarefa('l1', 'loja', false), tarefa('l2', 'loja', true), tarefa('l3', 'loja', true),
    tarefa('s1', 'site', false), tarefa('s2', 'site', false),
  ],
  schema: {
    Tarefa: { id: 't', name: 'Tarefa', type: 'title' },
    Etapa: { id: 'e', name: 'Etapa', type: 'status', status: { options: [{ name: 'Entrada' }, { name: 'Concluída' }] } },
    Repositório: { id: 'r', name: 'Repositório', type: 'select', select: { options: [{ name: 'loja' }, { name: 'site' }] } },
  },
  hasMore: false,
}

beforeEach(() => {
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  const guardado = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => guardado.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void guardado.set(chave, valor),
    removeItem: (chave: string) => void guardado.delete(chave),
  })
  saveCustomViews('c1', 'd1', [
    { id: 'v-loja', name: 'Loja', statusFilter: 'open', propertyFilters: [{ property: 'Repositório', values: ['loja'] }] },
  ])
  ;(window as unknown as { felixo: unknown }).felixo = {
    notion: {
      cliStatus: vi.fn(async () => ({ ok: true })),
      listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'c1', label: 'Conexão' }] })),
      listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'd1', name: 'Tarefas' }] })),
      getCachedTasks: vi.fn(async () => carga),
      listTasks: vi.fn(async () => carga),
    },
    projects: { list: vi.fn(async () => ({ ok: true, projects: [] })) },
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const abas = () => ['Para fazer', 'Concluídas', 'Todas'].map((nome) => screen.getByRole('tab', { name: new RegExp(`^${nome}`) }).textContent)
const resumo = () => screen.getByTestId('notion-tasks-summary').textContent
const escolher = async (opcao: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: 'Visões salvas' }))
  fireEvent.click(await screen.findByRole('option', { name: opcao }, ESPERA))
}

describe('números do painel de Tarefas', () => {
  it('as abas contam a visão salva aberta, trocam o estado sem sair dela e o resumo diz de onde são', { timeout: 60_000 }, async () => {
    const data = { notionConnectionId: 'c1', notionDataSourceId: 'd1', canvasProjects: [] }
    render(
      <ReactFlowProvider>
        <NotionTasksNode {...({ id: 'n1', data, selected: false } as unknown as NodeProps)} />
      </ReactFlowProvider>,
    )
    expect(await screen.findByRole('tab', { name: 'Para fazer 3' }, ESPERA)).toBeTruthy()
    expect(abas()).toEqual(['Para fazer 3', 'Concluídas 2', 'Todas 5'])
    expect(resumo()).toBe('Todas as tarefasFaltam 3 de 540% pronto')

    await escolher('Loja')
    expect(abas()).toEqual(['Para fazer 1', 'Concluídas 2', 'Todas 3'])
    expect(resumo()).toBe('LojaFaltam 1 de 366% pronto')

    fireEvent.click(screen.getByRole('tab', { name: 'Concluídas 2' }))
    expect(screen.getByRole('tab', { name: 'Concluídas 2' }).getAttribute('aria-selected')).toBe('true')
    expect(resumo()).toBe('LojaFaltam 1 de 366% pronto')
    expect(await screen.findByText('Tarefa l2')).toBeTruthy()
    expect(screen.queryByText('Tarefa l1')).toBeNull()

    await escolher('Todas as tarefas')
    expect(screen.getByRole('tab', { name: 'Concluídas 2' }).getAttribute('aria-selected')).toBe('true')
    expect(abas()).toEqual(['Para fazer 3', 'Concluídas 2', 'Todas 5'])
  })
})
