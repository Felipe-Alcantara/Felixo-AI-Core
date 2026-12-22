// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarShimsDeLayout } from '../../../shared/test-support/jsdom-shims'
import { localDateString, localPeriodBounds } from '../../services/agent-daily-summary'
import { AgentDailySummary } from './AgentDailySummary'

instalarShimsDeLayout()

const agente = (agent: string, model: string, interactions: number) => ({
  agent, model, sessions: 1, changed: 0, interactions, active_ms: 60_000,
})
const dailySummary = vi.fn()
const exportar = vi.fn()
const saveTextFile = vi.fn()

beforeEach(() => {
  vi.resetAllMocks()
  dailySummary.mockImplementation(async ({ from, to }) => ({
    ok: true,
    summary: {
      generatedAt: to, from, to, sessions: 2,
      people: [{
        responsible: 'Ana', sessions: 2, interactions: 5, active_ms: 120_000, wall_ms: 0, open: 0, interrupted: 0, idle: 0,
        agents: [agente('claude', 'opus', 3), agente('codex', 'gpt', 2)],
      }],
    },
  }))
  exportar.mockResolvedValue({ ok: true, content: 'id,agent\r\n1,claude' })
  saveTextFile.mockResolvedValue({ ok: true })
  ;(window as unknown as { felixo: unknown }).felixo = {
    agentSessionLog: { dailySummary, export: exportar },
    files: { saveTextFile },
  }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const esperar = () => act(() => new Promise<void>((resolve) => window.setTimeout(resolve, 0)))
const escolher = (campo: string, opcao: string) => {
  fireEvent.click(screen.getByRole('combobox', { name: campo }))
  fireEvent.click(screen.getByRole('option', { name: opcao }))
}
const exportarRegistro = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Exportar registro' }))
  await esperar()
}

describe('aba Resumo: totais e exportação', () => {
  it('mostra os totais dos dois agentes e exporta o período e o formato escolhidos', async () => {
    render(<AgentDailySummary />)
    await esperar()
    expect(screen.getByText(/Total de .*: 2 sessão\(ões\) · 5 interação\(ões\) · 2 min ativo/)).toBeTruthy()
    expect(screen.getByText(/claude · opus: 1 sessão/)).toBeTruthy()
    expect(screen.getByText(/codex · gpt: 1 sessão/)).toBeTruthy()

    escolher('Período', 'Semana')
    await esperar()
    const semana = localPeriodBounds(localDateString(), 'week')!
    expect(dailySummary).toHaveBeenLastCalledWith(semana)

    escolher('Formato', 'JSON')
    await exportarRegistro()
    expect(exportar).toHaveBeenCalledWith({ ...semana, format: 'json' })
    expect(saveTextFile).toHaveBeenCalledWith({
      defaultPath: expect.stringMatching(/^registro-de-sessoes-\d{4}-\d{2}-\d{2}-a-\d{4}-\d{2}-\d{2}\.json$/),
      content: 'id,agent\r\n1,claude',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    })
    expect(screen.getByRole('status').textContent).toBe('Registro exportado.')
  })

  it('não grava arquivo quando a exportação é recusada e não reclama de quem cancelou o diálogo', async () => {
    render(<AgentDailySummary />)
    await esperar()
    exportar.mockResolvedValueOnce({ ok: false, message: 'Falha ao exportar o registro.' })
    await exportarRegistro()
    expect(saveTextFile).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toBe('Falha ao exportar o registro.')

    saveTextFile.mockResolvedValueOnce({ ok: false, canceled: true })
    await exportarRegistro()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})
