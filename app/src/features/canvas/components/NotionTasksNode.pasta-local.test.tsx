// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { saveRepoBoardSettings } from '../services/notion-repo-board'
import { NotionTasksNode } from './NotionTasksNode'

/** O bloco como o CanvasView o monta: a escolha gravada e a lista de projetos do canvas no `data`. */
function bloco(canvasProjects: typeof projetos) {
  const data = { notionConnectionId: 'c1', notionDataSourceId: 'd1', canvasProjects }
  return (
    <ReactFlowProvider>
      <NotionTasksNode {...({ id: 'n1', data, selected: false } as unknown as NodeProps)} />
    </ReactFlowProvider>
  )
}

// A carga passa por três temporizadores encadeados; 1 s (padrão) falta num PC ocupado.
const ESPERA = { timeout: 4_000 }

const carga = {
  ok: true,
  tasks: [{ id: 't1', title: 'Tarefa', completed: false, fields: { Repositório: 'loja' } }],
  schema: { Repositório: { id: 'r', name: 'Repositório', type: 'select' } },
  hasMore: false,
}

let projetos: { id: string; name: string; path: string }[] = []

beforeEach(() => {
  projetos = []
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
      getCachedTasks: vi.fn(async () => carga),
      listTasks: vi.fn(async () => carga),
    },
    projects: { list: vi.fn(async () => ({ ok: true, projects: [...projetos] })) },
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('marca "pasta local" do Painel', () => {
  it('muda quando a lista de projetos do canvas muda, sem remontar o bloco', { timeout: 15_000 }, async () => {
    const tela = render(bloco([]))
    expect(await screen.findByText('sem pasta local', undefined, ESPERA)).toBeTruthy()

    projetos = [{ id: 'p1', name: 'loja', path: '/repos/loja' }]
    tela.rerender(bloco([...projetos]))
    expect(await screen.findByText('pasta local · /repos/loja', undefined, ESPERA)).toBeTruthy()

    projetos = []
    tela.rerender(bloco([]))
    expect(await screen.findByText('sem pasta local', undefined, ESPERA)).toBeTruthy()
  })
})
