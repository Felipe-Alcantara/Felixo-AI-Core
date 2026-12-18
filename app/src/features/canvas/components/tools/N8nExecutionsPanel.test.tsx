// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { N8nExecution, N8nExecutionsResult } from '../../../settings/topicos/n8n-types'
import { N8nExecutionsPanel } from './N8nExecutionsPanel'

const execucao = (id: string, status: string, startedAt: string, erro: string | null = null): N8nExecution => ({
  id, workflowId: 'w1', workflowName: `Publicar ${id}`, status, mode: 'trigger', startedAt, durationMs: 3500, erro,
})

const LISTA: N8nExecutionsResult = {
  ok: true,
  estado: 'rodando',
  execucoes: [
    execucao('3', 'running', '2026-12-12T12:00:00.000Z'),
    execucao('2', 'error', '2026-12-12T11:00:00.000Z', 'HTTP: recusado'),
    execucao('1', 'success', '2026-12-12T10:00:00.000Z'),
  ],
  workflows: [{ id: 'w1', name: 'Publicar' }],
}

function ponte(resposta: N8nExecutionsResult) {
  const n8n = {
    executions: vi.fn(async () => resposta),
    openEditor: vi.fn(async () => ({ ok: true })),
    start: vi.fn(async () => ({ ok: true })),
    retryExecution: vi.fn(async () => ({ ok: true, message: 'Execução repetida.' })),
    stopExecution: vi.fn(async () => ({ ok: true })),
  }
  window.felixo = { n8n, webviewProfiles: { list: vi.fn(async () => ({ ok: true, profiles: [] })) } } as unknown as Window['felixo']
  return n8n
}

const montar = (props: Partial<Parameters<typeof N8nExecutionsPanel>[0]> = {}) => {
  const onChange = vi.fn()
  const onFalhasNovas = vi.fn()
  render(<N8nExecutionsPanel onChange={onChange} onFalhasNovas={onFalhasNovas} falhasVistasAte="2026-12-12T09:00:00.000Z" {...props} />)
  return { onChange, onFalhasNovas }
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('N8nExecutionsPanel', () => {
  it('lista as execuções, abre uma no editor e repete só depois de confirmar', async () => {
    const n8n = ponte(LISTA)
    const { onFalhasNovas } = montar()

    const lista = await screen.findByRole('list', { name: 'Execuções recentes' })
    expect(within(lista).getAllByRole('listitem')).toHaveLength(3)
    expect(screen.getByText('HTTP: recusado')).toBeTruthy()
    // O aviso sai num efeito, depois de a lista aparecer: sob carga ele ainda não rodou quando a lista chega.
    await waitFor(() => expect(onFalhasNovas).toHaveBeenLastCalledWith(1))

    fireEvent.click(screen.getByText('Publicar 2'))
    await waitFor(() => expect(n8n.openEditor).toHaveBeenCalledWith({ workflowId: 'w1', executionId: '2' }))

    fireEvent.click(screen.getByRole('button', { name: 'Repetir' }))
    expect(n8n.retryExecution).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
    await waitFor(() => expect(n8n.retryExecution).toHaveBeenCalledWith({ id: '2', confirmed: true }))
    expect(await screen.findByText('Execução repetida.')).toBeTruthy()
  })

  it('marcar como vista grava o início da falha; a primeira leitura grava a marca', async () => {
    ponte(LISTA)
    const primeiro = montar()
    fireEvent.click(await screen.findByRole('button', { name: /Marcar a falha como vista/ }))
    expect(primeiro.onChange).toHaveBeenCalledWith({ falhasVistasAte: '2026-12-12T11:00:00.000Z' })
    cleanup()

    const semMarca = montar({ falhasVistasAte: undefined })
    await screen.findByRole('list', { name: 'Execuções recentes' })
    await waitFor(() => expect(semMarca.onChange).toHaveBeenCalledWith({ falhasVistasAte: expect.any(String) }))
    expect(semMarca.onFalhasNovas).toHaveBeenLastCalledWith(0)
  })

  it('com o n8n desligado diz isso, oferece Ligar e recua a consulta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const n8n = ponte({ ok: true, estado: 'parado', modo: 'local' })
    montar()

    expect(await screen.findByText('O n8n está desligado.')).toBeTruthy()
    await vi.advanceTimersByTimeAsync(16_000)
    expect(n8n.executions).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(n8n.executions).toHaveBeenCalledTimes(2)

    fireEvent.click(screen.getByRole('button', { name: 'Ligar' }))
    await waitFor(() => expect(n8n.start).toHaveBeenCalled())
  })

  it('não consulta com o app em segundo plano', async () => {
    const n8n = ponte(LISTA)
    const escondido = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden')
    montar()
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(n8n.executions).not.toHaveBeenCalled()

    escondido.mockReturnValue('visible')
    fireEvent(document, new Event('visibilitychange'))
    await waitFor(() => expect(n8n.executions).toHaveBeenCalledTimes(1))
    escondido.mockRestore()
  })

  it('sem chave explica onde criar', async () => {
    ponte({ ok: true, estado: 'rodando', semChave: true })
    montar()
    expect(await screen.findByText(/precisa de uma chave de API/)).toBeTruthy()
  })
})
