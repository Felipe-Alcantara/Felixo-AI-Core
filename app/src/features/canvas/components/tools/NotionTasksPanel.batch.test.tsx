// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotionTasksPanel } from './NotionTasksPanel'

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

const task = (id: string) => ({
  id,
  title: `Task ${id}`,
  completed: false,
  status: 'Entrada',
  dueDate: '',
  priority: '',
  text: '',
  url: '',
  archived: false,
  createdAt: null,
  updatedAt: null,
  fields: {},
})

describe('lote a partir da seleção no bloco Tarefas Notion', () => {
  it('manda as linhas marcadas com o corpo de cada uma e só o id da conexão', async () => {
    const notion = {
      listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'conn-1', label: 'Conexão' }] })),
      listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'db-1', title: 'Tasks' }] })),
      getCachedTasks: vi.fn(async () => ({ ok: false })),
      listTasks: vi.fn(async () => ({ ok: true, tasks: ['1', '2', '3'].map(task), schema: {}, hasMore: false })),
      cliStatus: vi.fn(async () => ({ ok: true, cli: { installed: true } })),
      getTaskContent: vi.fn(async ({ pageId }: { pageId: string }) => ({ ok: true, content: `corpo da ${pageId}` })),
    }
    Object.assign(window, { felixo: { notion } })
    const onOpenBatch = vi.fn(async () => ({ ok: true, message: '2 agentes abertos.' }))
    render(<NotionTasksPanel savedSelection={{ connectionId: 'conn-1', dataSourceId: 'db-1' }} savedAutoSync={false} onOpenBatch={onOpenBatch} />)

    fireEvent.click(await screen.findByRole('tab', { name: /^Para fazer/ }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Selecionar Task 3 para o lote' }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Selecionar Task 1 para o lote' }))
    expect(screen.getByRole('group', { name: 'Lote selecionado' }).textContent).toContain('2 tasks selecionadas')
    fireEvent.click(screen.getByRole('button', { name: 'Abrir lote' }))

    await waitFor(() => expect(screen.queryByRole('group', { name: 'Lote selecionado' })).toBeNull())
    expect(onOpenBatch).toHaveBeenCalledWith([
      { titulo: 'Task 3', contexto: expect.stringContaining('corpo da 3'), notionConnectionId: 'conn-1' },
      { titulo: 'Task 1', contexto: expect.stringContaining('corpo da 1'), notionConnectionId: 'conn-1' },
    ])
  })
})
