// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ReactFlowProvider, type NodeProps } from '@xyflow/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotionTasksNode } from './NotionTasksNode'

// A carga passa por três temporizadores encadeados; 1 s (padrão) falta num PC ocupado.
const ESPERA = { timeout: 4_000 }

beforeEach(() => {
  // O Node 25 traz um `localStorage` global próprio, sem métodos, por cima do jsdom.
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
  const carga = { ok: true, tasks: [], schema: {}, hasMore: false }
  ;(window as unknown as { felixo: unknown }).felixo = {
    notion: {
      cliStatus: vi.fn(async () => ({ ok: true })),
      listConnections: vi.fn(async () => ({ ok: true, connections: [{ id: 'c1', label: 'Conexão' }] })),
      listDatabases: vi.fn(async () => ({ ok: true, databases: [{ id: 'd1', name: 'Tarefas' }] })),
      getCachedTasks: vi.fn(async () => carga),
      listTasks: vi.fn(async () => carga),
    },
  }
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('sincronização automática do bloco Tarefas Notion', () => {
  it('desligada continua desligada quando o bloco é montado de novo', { timeout: 15_000 }, async () => {
    // O `data` do bloco como o CanvasView o guarda: cada patch se junta ao que já existe.
    let data: Record<string, unknown> = { notionConnectionId: 'c1', notionDataSourceId: 'd1' }
    const onDataChange = (_id: string, patch: Record<string, unknown>) => {
      data = { ...data, ...patch }
    }
    const montar = () =>
      render(
        <ReactFlowProvider>
          <NotionTasksNode {...({ id: 'n1', data: { ...data, onDataChange }, selected: false } as unknown as NodeProps)} />
        </ReactFlowProvider>,
      )

    const primeira = montar()
    fireEvent.click(await screen.findByRole('button', { name: 'Desligar sincronização automática' }, ESPERA))
    expect(data.notionAutoSync).toBe(false)
    primeira.unmount()

    montar()
    const botao = await screen.findByRole('button', { name: 'Ligar sincronização automática' }, ESPERA)
    expect(botao.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(botao)
    expect(data.notionAutoSync).toBe(true)
  })
})
