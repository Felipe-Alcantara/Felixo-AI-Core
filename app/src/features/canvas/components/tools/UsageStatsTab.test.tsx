// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { localDay } from '../../../shared/agent-usage/usage-stats'
import { UsageStatsTab } from './UsageStatsTab'

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

const DAY = 86_400_000

function session(id: string, daysAgo: number, model: string) {
  const time = Date.now() - daysAgo * DAY
  return { id, origin: 'claude', project: `loja-${id}`, start: time, end: time, days: { [localDay(time)]: { ms: 3_600_000, models: { [model]: [1000, 10, 0, 0, 3_600_000] } } } }
}

function bridge(result: unknown) {
  const usageStats = vi.fn(async () => result)
  ;(window as unknown as { felixo: unknown }).felixo = { agentUsage: { usageStats } }
  return usageStats
}

describe('UsageStatsTab', () => {
  it('mostra visão geral, modelos e sessões, e troca o período sem reler', async () => {
    const usageStats = bridge({ ok: true, sessions: [session('a', 0, 'modelo-novo'), session('b', 20, 'modelo-velho')], truncated: false, warning: null })
    render(<UsageStatsTab />)

    const models = await screen.findByRole('table', { name: 'Modelos' })
    expect(within(models).getByRole('rowheader', { name: /^modelo-velho · Claude/ })).toBeTruthy()
    expect(within(screen.getByRole('table', { name: 'Sessões recentes' })).getByText('loja-b')).toBeTruthy()
    expect(screen.getByText(/do pedido até a resposta/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: '7 dias' }))
    expect(within(models).queryByRole('rowheader', { name: /^modelo-velho · Claude/ })).toBeNull()
    expect(screen.queryByText('loja-b')).toBeNull()
    expect(usageStats).toHaveBeenCalledTimes(1)
  })

  it('avisa quando o registro foi recuperado e mostra a falha da leitura', async () => {
    bridge({ ok: true, sessions: [], truncated: false, warning: 'recovered' })
    render(<UsageStatsTab />)
    expect((await screen.findByRole('alert')).textContent).toContain('corrompido')
    expect(screen.getByText('Nenhum uso do Claude ou do Codex registrado no período.')).toBeTruthy()

    bridge({ ok: false, message: 'Falhou ao ler.' })
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar' }))
    expect(await screen.findByText('Falhou ao ler.')).toBeTruthy()
  })
})
