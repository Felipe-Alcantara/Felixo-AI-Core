// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../shared/test-support/jsdom-storage'
import { NotionTasksNode } from './NotionTasksNode'

// A carga passa por três temporizadores encadeados; 1 s (padrão) falta num PC ocupado.
const BUSCA = /^Buscar/
const ESPERA = { timeout: 4_000 }
const tarefa = (id: string, title: string) => ({ id, title, status: 'A fazer', completed: false, priority: '', dueDate: null, text: '', url: '', updatedAt: '2026-12-23T10:00:00.000Z', properties: {} })
const carga = (...titulos: string[]) => ({ ok: true, tasks: titulos.map((titulo) => tarefa(titulo, titulo)), schema: {}, hasMore: false, fetchedAt: '2026-12-23T12:00:00.000Z' })

// Cada teste usa um bloco próprio: a memória é por bloco e vive até o app fechar.
let bloco = 0
const montar = (data: object = {}) =>
  render(
    <ReactFlowProvider>
      <NotionTasksNode {...({ id: `n${bloco}`, data: { notionConnectionId: 'c1', notionDataSourceId: 'd1', ...data }, selected: false } as unknown as NodeProps)} />
    </ReactFlowProvider>,
  )

describe('o bloco Tarefas Notion sai da vista e volta', () => {
  const listTasks = vi.fn()
  const listDatabases = vi.fn()
  beforeEach(() => {
    bloco += 1
    instalarLocalStorageEmMemoria()
    listTasks.mockReset().mockImplementation(async () => carga('Revisar o PR', 'Escrever o guia'))
    listDatabases.mockReset().mockImplementation(async () => ({ ok: true, databases: [{ id: 'd1', name: 'Tarefas' }, { id: 'd2', name: 'Outra' }] }))
    ;(window as unknown as { felixo: unknown }).felixo = {
      notion: {
        cliStatus: async () => ({ ok: true }),
        listConnections: async () => ({ ok: true, connections: [{ id: 'c1', label: 'Conexão' }] }),
        listDatabases,
        getCachedTasks: async () => ({ ok: true, hasCache: false }),
        listTasks,
      },
    }
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  const primeiraVisita = async () => {
    const tela = montar()
    await screen.findByText('Revisar o PR', undefined, ESPERA)
    await waitFor(() => expect(listDatabases).toHaveBeenCalledTimes(1), ESPERA)
    await act(async () => new Promise((ok) => setTimeout(ok, 20)))
    return tela
  }
  const assentar = () => act(async () => new Promise((ok) => setTimeout(ok, 50)))

  it('a lista está lá na hora, com a busca, e nada é relido do Notion', { timeout: 15_000 }, async () => {
    const tela = await primeiraVisita()
    fireEvent.change(screen.getByLabelText(BUSCA), { target: { value: 'guia' } })
    await waitFor(() => expect(screen.queryByText('Revisar o PR')).toBeNull())
    tela.unmount()

    montar()
    expect(screen.queryByText('Escrever o guia')).not.toBeNull()
    expect(screen.getByLabelText<HTMLInputElement>(BUSCA).value).toBe('guia')
    await assentar()
    expect(listTasks).toHaveBeenCalledTimes(1)
    expect(listDatabases).toHaveBeenCalledTimes(1)
  })

  it('depois de um minuto, atualiza por baixo, sem tirar a lista da tela', { timeout: 15_000 }, async () => {
    const tela = await primeiraVisita()
    tela.unmount()
    const agora = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => agora + 61_000)
    let responder: (resposta: unknown) => void = () => {}
    listTasks.mockImplementation(() => new Promise((ok) => { responder = ok }))

    montar()
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(2), ESPERA)
    expect(screen.queryByText('Revisar o PR')).not.toBeNull()
    await act(async () => responder(carga('Tarefa nova')))
    expect(screen.queryByText('Tarefa nova')).not.toBeNull()
  })

  it('a carga que termina com o bloco fora da vista não se perde', { timeout: 15_000 }, async () => {
    let responder: (resposta: unknown) => void = () => {}
    listTasks.mockImplementation(() => new Promise((ok) => { responder = ok }))
    const tela = montar()
    await waitFor(() => expect(listTasks).toHaveBeenCalledTimes(1), ESPERA)
    tela.unmount()
    await act(async () => responder(carga('Chegou depois')))

    montar()
    expect(screen.queryByText('Chegou depois')).not.toBeNull()
    await assentar()
    expect(listTasks).toHaveBeenCalledTimes(1)
  })

  it('outra database gravada no bloco não mostra a lista da anterior', { timeout: 15_000 }, async () => {
    const tela = await primeiraVisita()
    tela.unmount()
    listTasks.mockImplementation(async () => carga('Da outra database'))

    montar({ notionDataSourceId: 'd2' })
    expect(screen.queryByText('Revisar o PR')).toBeNull()
    await screen.findByText('Da outra database', undefined, ESPERA)
  })
})
