// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AccountSpenders } from './AccountSpenders'
import type { AgentUsageSessionReading } from '../../../shared/agent-usage/agent-usage'

const leitura = (id: string, accountId: string | null, total: number): AgentUsageSessionReading => ({
  ptySessionId: `canvas:${id}`,
  providerId: 'codex',
  accountId,
  agentSessionId: 'x',
  source: 'codex-rollout',
  measuredAt: new Date().toISOString(),
  session: { tokens: { input: total, output: 0, cacheRead: 0, cacheWrite: null, reasoning: null, total }, contextUsedPercent: null, contextWindowTokens: null, costUsdEquivalent: null, model: null, effort: null, fastMode: false },
  accountWindows: [],
})

describe('quem está gastando esta conta', () => {
  beforeAll(() => {
    window.felixo = {
      agentUsage: {
        list: async () => ({ ok: true, accounts: [] }),
        listSessions: async () => [leitura('pouco', 'c1', 2000), leitura('muito', 'c1', 900_000), leitura('outra', 'c2', 5), leitura('maquina', null, 7000)],
        onSessionsChanged: () => () => {},
        onAccountChanged: () => () => {},
        onChanged: () => () => {},
      },
    } as unknown as typeof window.felixo
  })
  afterEach(cleanup)
  afterAll(() => delete window.felixo)

  it('lista os agentes da conta do maior consumo para o menor, e o clique leva ao bloco', async () => {
    const foco = vi.fn()
    render(<AccountSpenders providerId="codex" accountId="c1" nodeLabels={new Map([['muito', 'Revisor']])} onFocusNode={foco} />)
    await act(async () => new Promise((ok) => setTimeout(ok, 0)))
    const itens = screen.getAllByRole('button').map((botao) => botao.textContent)
    expect(itens).toEqual(['Revisor900 mil tok', 'Terminal sem nome2 mil tok'])
    fireEvent.click(screen.getByRole('button', { name: /Revisor/ }))
    expect(foco).toHaveBeenCalledWith('muito')
  })

  it('o login do sistema junta os terminais sem conta; conta sem agente gastando não ocupa espaço', async () => {
    const { container } = render(<AccountSpenders providerId="codex" accountId={null} nodeLabels={new Map()} onFocusNode={() => {}} />)
    await act(async () => {})
    expect(container.textContent).toContain('7 mil tok')
    cleanup()
    const vazio = render(<AccountSpenders providerId="claude" accountId="nenhuma" nodeLabels={new Map()} onFocusNode={() => {}} />)
    expect(vazio.container.textContent).toBe('')
  })
})
