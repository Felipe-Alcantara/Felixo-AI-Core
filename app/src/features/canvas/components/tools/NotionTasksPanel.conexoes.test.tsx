// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotionTasksPanel } from './NotionTasksPanel'

// A carga passa por temporizadores encadeados; 1 s (padrão) falta num PC ocupado.
const ESPERA = { timeout: 4_000 }

beforeEach(() => {
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  Element.prototype.scrollIntoView = () => {}
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete (window as { felixo?: unknown }).felixo
})

const tarefa = (id: string, title: string) => ({ id, title, completed: false, status: 'Entrada', dueDate: '', priority: '', text: '', url: '', archived: false, createdAt: null, updatedAt: null, fields: {} })
const carga = (tasks: unknown[]) => ({ ok: true, tasks, schema: { Status: { id: 's', name: 'Status', type: 'status' } }, hasMore: false })
const bancoA = { ok: true, databases: [{ id: 'db-a', name: 'Banco da conta A' }] }

function montar(listDatabases: (input: { connectionId: string }) => Promise<unknown>) {
  const notion = {
    cliStatus: vi.fn(async () => ({ ok: true })),
    listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'a', label: 'Conta A', hasToken: true }, { id: 'b', label: 'Conta B', hasToken: true }] })),
    listDatabases: vi.fn(listDatabases),
    getCachedTasks: vi.fn(async () => ({ ok: true, hasCache: false, tasks: [] })),
    listTasks: vi.fn(async ({ connectionId }: { connectionId: string }) =>
      connectionId === 'a' ? carga([tarefa('1', 'Tarefa da conta A')]) : { ok: false, message: 'Token recusado pelo Notion.' }),
    saveConnection: vi.fn<(input: unknown) => Promise<unknown>>(async () => ({ ok: true, connection: { id: 'c', label: 'Conta C', hasToken: true } })),
    updateTask: vi.fn<(input: unknown) => Promise<unknown>>(async () => ({ ok: true })),
  }
  Object.assign(window, { felixo: { notion } })
  render(<NotionTasksPanel savedSelection={{ connectionId: 'a', dataSourceId: 'db-a' }} savedAutoSync={false} />)
  return notion
}

async function abrirAba() {
  fireEvent.click(await screen.findByRole('tab', { name: /^Para fazer/ }, ESPERA))
  await screen.findByText('Tarefa da conta A', undefined, ESPERA)
  fireEvent.click(screen.getByRole('button', { name: /Configurar/ }))
}

async function escolherConexao(nome: RegExp) {
  fireEvent.click(screen.getByRole('combobox', { name: 'Conexão Notion' }))
  fireEvent.click(await screen.findByRole('option', { name: nome }))
}

const preencher = (rotulo: string, valor: string) => fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } })

describe('conexões Notion no painel', () => {
  it('"Adicionar" com uma conexão escolhida cria outra, sem trocar o token dela', { timeout: 15_000 }, async () => {
    const notion = montar(async () => bancoA)
    await abrirAba()

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar' }))
    preencher('Nome da conexão Notion', 'Conta C')
    preencher('Token do Notion', 'token-de-teste')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar conexão' }))

    await waitFor(() => expect(notion.saveConnection).toHaveBeenCalledOnce())
    expect(notion.saveConnection.mock.calls[0][0]).toMatchObject({ id: undefined, label: 'Conta C', token: 'token-de-teste' })
  })

  it('"Editar conexão" atualiza a escolhida, com o nome já preenchido', { timeout: 15_000 }, async () => {
    const notion = montar(async () => bancoA)
    await abrirAba()

    fireEvent.click(screen.getByRole('button', { name: 'Editar conexão' }))
    expect((screen.getByLabelText('Nome da conexão Notion') as HTMLInputElement).value).toBe('Conta A')
    fireEvent.click(screen.getByRole('button', { name: 'Guardar conexão' }))

    await waitFor(() => expect(notion.saveConnection).toHaveBeenCalledOnce())
    expect(notion.saveConnection.mock.calls[0][0]).toMatchObject({ id: 'a', label: 'Conta A', token: undefined })
  })

  it('trocar para uma conexão que falha tira da tela o que era da anterior', { timeout: 15_000 }, async () => {
    montar(async ({ connectionId }) => (connectionId === 'a' ? bancoA : { ok: false, message: 'Token recusado pelo Notion.' }))
    await abrirAba()
    expect(document.body.textContent).toContain('Banco da conta A')

    await escolherConexao(/Conta B/)

    await screen.findByText('Token recusado pelo Notion.', undefined, ESPERA)
    expect(document.body.textContent).not.toContain('Tarefa da conta A')
    expect(document.body.textContent).not.toContain('Banco da conta A')
  })

  it('a escrita que termina depois da troca não leva a tarefa para a outra conexão', { timeout: 15_000 }, async () => {
    let soltar: (value: unknown) => void = () => {}
    const notion = montar(async ({ connectionId }) => (connectionId === 'a' ? bancoA : { ok: true, databases: [{ id: 'db-b', name: 'Banco da conta B' }] }))
    notion.listTasks.mockImplementation(async ({ connectionId }) =>
      carga([connectionId === 'a' ? tarefa('1', 'Tarefa da conta A') : tarefa('2', 'Tarefa da conta B')]))
    notion.updateTask.mockImplementation(() => new Promise((resolve) => { soltar = resolve }))
    await abrirAba()
    fireEvent.click(screen.getByRole('button', { name: 'Concluir Tarefa da conta A' }))

    await escolherConexao(/Conta B/)
    // Só depois da carga da database de B: antes disso a lista ainda seria substituída.
    await waitFor(() => expect(notion.listTasks).toHaveBeenCalledWith(expect.objectContaining({ connectionId: 'b', dataSourceId: 'db-b' })), ESPERA)
    await screen.findByText('Tarefa da conta B', undefined, ESPERA)
    await new Promise((resolve) => setTimeout(resolve, 50))
    soltar({ ok: true, task: tarefa('1', 'Tarefa da conta A') })
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(document.body.textContent).not.toContain('Tarefa da conta A')
  })

  it('a lista de databases da conexão anterior que chega atrasada é descartada', { timeout: 15_000 }, async () => {
    let soltar: (value: unknown) => void = () => {}
    let pedidosDeA = 0
    const notion = montar(({ connectionId }) => {
      if (connectionId !== 'a') return Promise.resolve({ ok: true, databases: [] })
      pedidosDeA += 1
      return pedidosDeA === 1 ? Promise.resolve(bancoA) : new Promise((resolve) => { soltar = resolve })
    })
    await abrirAba()
    fireEvent.click(screen.getByRole('button', { name: 'Buscar' }))

    await escolherConexao(/Conta B/)
    await waitFor(() => expect(notion.listDatabases).toHaveBeenCalledWith({ connectionId: 'b', query: '' }), ESPERA)
    soltar(bancoA)
    await new Promise((resolve) => setTimeout(resolve, 50))

    expect(document.body.textContent).not.toContain('Banco da conta A')
  })
})
