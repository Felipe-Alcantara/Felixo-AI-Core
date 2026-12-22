// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveRepoBoardSettings } from '../services/notion-repo-board'
import { saveTaskScope } from '../services/notion-task-scope'
import { NotionTasksNode } from './NotionTasksNode'

const ESPERA = { timeout: 8_000 }

// Database acima das 2.000 linhas: 2.400 da "minha-loja" (600 concluídas) e 100 de outro repositório.
const tarefas = Array.from({ length: 2_500 }, (_, i) => ({
  id: `t${i}`,
  title: `Tarefa ${i}`,
  completed: i % 4 === 0,
  status: i % 10 === 0 ? 'Urgente' : 'Fazer',
  fields: { Repositório: i < 2_400 ? 'minha-loja' : 'site' },
}))

const carga = {
  ok: true,
  tasks: tarefas,
  schema: { Repositório: { id: 'r', name: 'Repositório', type: 'select' } },
  hasMore: false,
}

const listTasks = vi.fn(async () => carga)

beforeEach(() => {
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  const guardado = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (chave: string) => guardado.get(chave) ?? null,
    setItem: (chave: string, valor: string) => void guardado.set(chave, valor),
    removeItem: (chave: string) => void guardado.delete(chave),
  })
  saveRepoBoardSettings('c1', 'd1', { groupBy: null, detailsVia: null, tagProperties: null, showEmpty: false, open: true })
  ;(window as unknown as { felixo: unknown }).felixo = {
    notion: {
      cliStatus: vi.fn(async () => ({ ok: true })),
      listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'c1', label: 'Conexão' }] })),
      listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'd1', name: 'Tarefas' }] })),
      getCachedTasks: vi.fn(async () => ({ ok: true, tasks: [] })),
      listTasks,
    },
    projects: { list: vi.fn(async () => ({ ok: true, projects: [] })) },
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('tabela aberta por um cartão do Painel', () => {
  it('mostra o total do cartão acima de 2.000 linhas, apesar da etapa gravada e da busca de cartões', { timeout: 30_000 }, async () => {
    saveTaskScope('c1', 'd1', { repo: null, stage: 'Urgente' })
    const data = { notionConnectionId: 'c1', notionDataSourceId: 'd1' }
    render(
      <ReactFlowProvider>
        <NotionTasksNode {...({ id: 'n1', data, selected: false } as unknown as NodeProps)} />
      </ReactFlowProvider>,
    )

    const cartao = await screen.findByRole('button', { name: 'Abrir as tarefas de minha-loja' }, ESPERA)
    expect(screen.getByText(/2\.400 no total/)).toBeTruthy()
    // A busca do Painel ignora hífen e acha o cartão; a da tabela não acharia tarefa nenhuma.
    fireEvent.change(screen.getByLabelText('Buscar tarefas Notion'), { target: { value: 'minha loja' } })
    fireEvent.click(cartao)

    expect((await screen.findByRole('tab', { name: /^Para fazer/ }, ESPERA)).textContent).toBe('Para fazer 1.800')
    expect(screen.getByRole('tab', { name: /^Todas/ }).textContent).toBe('Todas 2.400')
    expect((screen.getByLabelText('Buscar tarefas Notion') as HTMLInputElement).value).toBe('')
    expect(listTasks).toHaveBeenCalledWith({ connectionId: 'c1', dataSourceId: 'd1', complete: true })
  })
})
