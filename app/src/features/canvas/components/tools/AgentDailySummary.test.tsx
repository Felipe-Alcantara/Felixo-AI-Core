// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarShimsDeLayout } from '../../../shared/test-support/jsdom-shims'
import { localDateString, localPeriodBounds } from '../../services/agent-daily-summary'
import { AgentDailySummary } from './AgentDailySummary'

instalarShimsDeLayout()

const agente = (agent: string, model: string, interactions: number, results: string[] = [], no_result = 0) => ({
  agent, model, sessions: 1, changed: 0, interactions, active_ms: 60_000, results, no_result,
})
const dailySummary = vi.fn()
const exportar = vi.fn()
const saveTextFile = vi.fn()
const report = vi.fn()
const writeText = vi.fn()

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
  report.mockResolvedValue({ ok: true, markdown: '# Relatório da sessão\n\n- Horas ativas: 0h20' })
  writeText.mockResolvedValue(undefined)
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
  ;(window as unknown as { felixo: unknown }).felixo = {
    agentSessionLog: { dailySummary, export: exportar, report },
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
  it('mostra por agente as últimas entregas e quantas sessões ficaram sem resultado', async () => {
    const entregas = Array.from({ length: 7 }, (_, i) => `feat: entrega ${i + 1}`)
    dailySummary.mockResolvedValue({
      ok: true,
      summary: {
        generatedAt: '', from: null, to: null, sessions: 9,
        people: [{
          responsible: 'Ana', sessions: 9, interactions: 5, active_ms: 0, wall_ms: 0, open: 0, interrupted: 0, idle: 0,
          agents: [agente('claude', 'opus', 3, entregas), agente('codex', 'gpt', 2, [], 2)],
        }],
      },
    })
    render(<AgentDailySummary />)
    await esperar()
    expect(screen.getByText('feat: entrega 7')).toBeTruthy()
    expect(screen.queryByText('feat: entrega 2')).toBeNull()
    expect(screen.getByText('2 entrega(s) anterior(es) na exportação')).toBeTruthy()
    expect(screen.getByText('sem resultado registrado: 2 sessão(ões)')).toBeTruthy()
  })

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

  it('gera o relatório do intervalo De/até e só o tira do app quando a pessoa copia ou salva', async () => {
    render(<AgentDailySummary />)
    await esperar()
    escolher('Período', 'De / até')
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-11-16' } })
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-17' } })
    await esperar()
    const intervalo = localPeriodBounds('2026-11-16', 'range', '2026-11-17')!
    expect(dailySummary).toHaveBeenLastCalledWith(intervalo)

    fireEvent.click(screen.getByRole('button', { name: 'Gerar relatório' }))
    await esperar()
    expect(report).toHaveBeenCalledWith({ ...intervalo, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
    expect(screen.getByRole('region', { name: 'Relatório da sessão' }).textContent).toContain('Horas ativas: 0h20')
    expect(writeText).not.toHaveBeenCalled()
    expect(saveTextFile).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Copiar relatório' }))
    await esperar()
    expect(writeText).toHaveBeenCalledWith('# Relatório da sessão\n\n- Horas ativas: 0h20')
    expect(screen.getByRole('status').textContent).toBe('Relatório copiado.')

    fireEvent.click(screen.getByRole('button', { name: 'Salvar relatório' }))
    await esperar()
    expect(saveTextFile).toHaveBeenCalledWith({
      defaultPath: 'relatorio-da-sessao-2026-11-16-a-2026-11-17.md',
      content: '# Relatório da sessão\n\n- Horas ativas: 0h20',
      filters: [{ name: 'Markdown', extensions: ['md'] }],
    })
    expect(screen.getByRole('status').textContent).toBe('Relatório salvo.')

    // Outro período: o texto antigo não pode ficar na tela como se fosse o dele.
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-11-18' } })
    await esperar()
    expect(screen.queryByRole('region', { name: 'Relatório da sessão' })).toBeNull()

    report.mockResolvedValueOnce({ ok: false, message: 'Falha ao gerar o relatório da sessão.' })
    fireEvent.click(screen.getByRole('button', { name: 'Gerar relatório' }))
    await esperar()
    expect(screen.getByRole('alert').textContent).toBe('Falha ao gerar o relatório da sessão.')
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
