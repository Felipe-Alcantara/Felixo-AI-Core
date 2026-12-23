// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotionTasksPanel } from './NotionTasksPanel'

// Página de 5 linhas em vez de 200: cada remontagem das 200 leva meio segundo no jsdom, e o teste passava dos 5 s no Windows.
vi.mock('../../services/notion-table-view', async (original) => ({
  ...(await original<typeof import('../../services/notion-table-view')>()),
  ROW_PAGE_SIZE: 5,
}))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete (window as { felixo?: unknown }).felixo
})

const BOM = String.fromCharCode(0xfeff)
const HEADER = 'Concluída,Tarefa,Estado,Prioridade,Prazo,Repo'
const schema = {
  Nome: { id: 't', name: 'Nome', type: 'title' },
  Status: { id: 's', name: 'Status', type: 'status' },
  Repo: { id: 'r', name: 'Repo', type: 'select' },
}
const task = (index: number) => ({
  id: String(index),
  title: `${index % 2 ? 'ímpar' : 'par'} ${String(index).padStart(3, '0')}`,
  completed: false,
  status: 'Entrada',
  dueDate: '',
  priority: '',
  text: '',
  url: '',
  archived: false,
  createdAt: null,
  updatedAt: null,
  fields: { Repo: 'core' },
})

type Saved = { ok: boolean; canceled?: boolean; message?: string; truncatedCells?: number }

async function abrir({ rows = 20, hasMore = false, saved = { ok: true } as Saved } = {}) {
  const files = {
    saveTextFile: vi.fn<(params: { defaultPath: string; content: string; filters: unknown }) => Promise<Saved>>(async () => saved),
    saveXlsxFile: vi.fn<(params: object) => Promise<Saved>>(async () => saved),
  }
  const notion = {
    listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'conn-1', label: 'Conexão' }] })),
    listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'db-1', name: 'Tarefas: Core' }] })),
    getCachedTasks: vi.fn(async () => ({ ok: false })),
    listTasks: vi.fn(async () => ({ ok: true, tasks: Array.from({ length: rows }, (_, i) => task(i + 1)), schema, hasMore })),
  }
  Object.assign(window, { felixo: { notion, files } })
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  const storage = new Map([['felixo:notion-table-columns:conn-1:db-1', JSON.stringify(['Repo'])]])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  })
  render(<NotionTasksPanel savedSelection={{ connectionId: 'conn-1', dataSourceId: 'db-1' }} savedAutoSync={false} />)
  // As opções de database chegam num pedido à parte: o nome dela vai no arquivo.
  await screen.findByRole('combobox', { name: 'Database Notion' })
  if (rows > 0) await screen.findByTitle('ímpar 001')
  return files
}

const botao = () => screen.getByRole('button', { name: 'Exportar' }) as HTMLButtonElement

function exportar(formato: string) {
  fireEvent.click(botao())
  fireEvent.click(screen.getByRole('menuitem', { name: formato }))
}

describe('exportar a tabela do bloco Tarefas Notion', () => {
  it('manda todas as linhas do filtro, além das já montadas, com as colunas e a ordem da tela', async () => {
    const files = await abrir()
    expect(screen.queryByTitle('ímpar 019')).toBeNull()
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar tarefas Notion' }), { target: { value: 'ímpar' } })
    // Duas vezes: crescente e depois decrescente.
    fireEvent.click(screen.getByRole('button', { name: 'Tarefa' }))
    fireEvent.click(screen.getByRole('button', { name: 'Tarefa' }))
    exportar('CSV (.csv)')

    expect(await screen.findByText('10 linhas exportadas.')).toBeTruthy()
    const [{ content, defaultPath, filters }] = files.saveTextFile.mock.calls[0]
    const lines = content.split('\r\n')
    expect(lines.slice(0, 2)).toEqual([`${BOM}${HEADER}`, 'Não,ímpar 019,Entrada,,,core'])
    expect(lines).toHaveLength(12)
    expect(lines.at(-2)).toBe('Não,ímpar 001,Entrada,,,core')
    expect(defaultPath).toMatch(/^Tarefas Core \d{4}-\d{2}-\d{2}\.csv$/)
    expect(filters).toEqual([{ name: 'CSV', extensions: ['csv'] }])
  })

  it('Markdown vai pelo mesmo salvar, e Excel manda cabeçalhos e linhas ao processo principal', async () => {
    const files = await abrir({ rows: 2, saved: { ok: true, truncatedCells: 2 } })
    exportar('Markdown (.md)')
    await waitFor(() => expect(files.saveTextFile).toHaveBeenCalled())
    expect(files.saveTextFile.mock.calls[0][0].content.split('\n')[2]).toBe('| Não | ímpar 001 | Entrada |  |  | core |')

    exportar('Excel (.xlsx)')
    await waitFor(() => expect(files.saveXlsxFile).toHaveBeenCalled())
    expect(files.saveXlsxFile.mock.calls[0][0]).toEqual({
      defaultPath: expect.stringMatching(/\.xlsx$/),
      sheetName: 'Tarefas: Core',
      headers: HEADER.split(','),
      rows: [
        ['Não', 'ímpar 001', 'Entrada', '', '', 'core'],
        ['Não', 'par 002', 'Entrada', '', '', 'core'],
      ],
    })
    expect(await screen.findByText('2 linhas exportadas. 2 células passavam de 32.767 caracteres e foram cortadas.')).toBeTruthy()
  })

  it('diz que a lista veio incompleta, com o número exportado', async () => {
    await abrir({ rows: 3, hasMore: true })
    exportar('CSV (.csv)')
    expect(await screen.findByText('3 linhas exportadas. A lista carregada veio incompleta: o arquivo não tem o resto da database.')).toBeTruthy()
  })

  it('cancelar não vira mensagem; falha mostra o motivo', async () => {
    const files = await abrir({ rows: 1, saved: { ok: false, canceled: true } })
    exportar('CSV (.csv)')
    await waitFor(() => expect(files.saveTextFile).toHaveBeenCalledTimes(1))
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByText(/exportada/)).toBeNull()

    files.saveTextFile.mockResolvedValueOnce({ ok: false, message: 'EACCES: sem permissão' })
    exportar('CSV (.csv)')
    expect((await screen.findByRole('alert')).textContent).toBe('EACCES: sem permissão')
  })

  it('o menu se usa pelo teclado e fecha com Esc, devolvendo o foco ao botão', async () => {
    await abrir({ rows: 1 })
    fireEvent.click(botao())
    const itens = screen.getAllByRole('menuitem')
    expect(itens.map((item) => item.textContent)).toEqual(['CSV (.csv)', 'Markdown (.md)', 'Excel (.xlsx)'])
    expect(document.activeElement).toBe(itens[0])
    fireEvent.keyDown(itens[0], { key: 'ArrowUp' })
    expect(document.activeElement).toBe(itens[2])
    fireEvent.keyDown(itens[2], { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(botao())
  })

  it('fica desabilitado sem linhas e não existe na aba Painel', async () => {
    await abrir({ rows: 1 })
    expect(botao().disabled).toBe(false)
    fireEvent.change(screen.getByRole('textbox', { name: 'Buscar tarefas Notion' }), { target: { value: 'nada disso' } })
    expect(botao().disabled).toBe(true)
    fireEvent.click(screen.getByRole('tab', { name: 'Painel' }))
    expect(screen.queryByRole('button', { name: 'Exportar' })).toBeNull()
  })
})
