// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { AgentSchedule } from '../services/agent-schedule'
import { AgentScheduleDetails } from './AgentScheduleDetails'

const SALVO: AgentSchedule = {
  nodeId: 'a1',
  prompt: 'Resuma o dia',
  times: ['06:00', '12:00'],
  timeZone: 'America/Sao_Paulo',
  weekdays: [1, 2],
  runs: [{ slotAt: 1, at: 2, outcome: 'dismissed', missed: true }],
}

function montarPonte(schedules: AgentSchedule[], falha?: string) {
  const agentSchedule = {
    list: vi.fn(async () => ({ ok: true, schedules })),
    save: vi.fn(async (input: AgentSchedule) =>
      falha ? { ok: false, message: falha } : { ok: true, schedule: input },
    ),
    remove: vi.fn(async () => ({ ok: true, removed: true })),
  }
  ;(window as unknown as { felixo: unknown }).felixo = { agentSchedule }
  return agentSchedule
}

async function abrir() {
  render(<AgentScheduleDetails nodeId="a1" />)
  await act(async () => {})
}

const campo = (name: RegExp) => screen.getByRole('textbox', { name }) as HTMLInputElement
const clicar = async (name: string) => {
  fireEvent.click(screen.getByRole('button', { name }))
  await act(async () => {})
}

describe('AgentScheduleDetails', () => {
  afterEach(() => cleanup())

  it('marca o agente com horários, dias, fuso e pedido fixo', async () => {
    const ponte = montarPonte([])
    await abrir()
    expect(screen.queryByRole('button', { name: 'Remover horários' })).toBeNull()

    fireEvent.change(campo(/Horários/), { target: { value: '9:00, 18:00' } })
    fireEvent.change(campo(/Pedido fixo/), { target: { value: 'Rode os testes' } })
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dom' }))
    await clicar('Salvar horários')

    expect(ponte.save).toHaveBeenCalledWith({
      nodeId: 'a1',
      prompt: 'Rode os testes',
      times: ['09:00', '18:00'],
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      weekdays: [1, 2, 3, 4, 5, 6],
    })
    expect(screen.getByRole('status').textContent).toBe('Horários salvos.')
  })

  it('abre com o que está salvo, mostra o registro e remove', async () => {
    const ponte = montarPonte([SALVO])
    await abrir()
    expect(campo(/Horários/).value).toBe('06:00, 12:00')
    expect((screen.getByRole('checkbox', { name: 'Dom' }) as HTMLInputElement).checked).toBe(false)
    expect(screen.getByRole('listitem').textContent).toMatch(/dispensado \(atrasado\)/)

    await clicar('Remover horários')
    expect(ponte.remove).toHaveBeenCalledWith('a1')
    expect(screen.queryByRole('listitem')).toBeNull()
  })

  it('mostra a recusa do main', async () => {
    montarPonte([], 'Horário inválido: "25:00". Use HH:MM de 00:00 a 23:59.')
    await abrir()
    await clicar('Salvar horários')
    expect(screen.getByRole('alert').textContent).toMatch(/Horário inválido/)
  })
})
