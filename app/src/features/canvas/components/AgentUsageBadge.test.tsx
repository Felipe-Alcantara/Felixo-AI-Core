// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { AgentUsageBadge, SessionUsageDetails } from './AgentUsageBadge'
import type { AgentUsageSessionBatch, AgentUsageSessionReading } from '../../shared/agent-usage/agent-usage'

const janela = (used: number) => [{ key: 'a', label: 'Janela de 5 horas', used, limit: 100, remaining: 100 - used, unit: '%', precision: 'percentage', resetAt: null }]
const leitura = (id: string, used: number, tokens: number, costUsdEquivalent = 4.12): AgentUsageSessionReading => ({
  ptySessionId: id,
  providerId: 'claude',
  accountId: 'c1',
  agentSessionId: 'x',
  source: 'claude-statusline',
  measuredAt: new Date().toISOString(),
  session: { tokens: { input: tokens, output: 0, cacheRead: null, cacheWrite: null, reasoning: null, total: tokens }, contextTokens: 62000, contextUsedPercent: 31, contextWindowTokens: 200000, costUsdEquivalent, model: 'claude-opus', effort: 'high', fastMode: true },
  accountWindows: janela(used),
})

let avisar: (batch: AgentUsageSessionBatch) => void = () => {}
const flush = () => act(async () => new Promise((ok) => setTimeout(ok, 0)))

describe('selo de limite e consumo no bloco', () => {
  beforeAll(() => {
    window.felixo = {
      agentUsage: {
        list: async () => ({ ok: true, accounts: [] }),
        listSessions: async () => [leitura('canvas:a', 84, 1000), leitura('canvas:b', 84, 1000)],
        onSessionsChanged: (callback: typeof avisar) => {
          avisar = callback
          return () => {}
        },
        onAccountChanged: () => () => {},
        onChanged: () => () => {},
      },
    } as unknown as typeof window.felixo
  })
  afterEach(cleanup)
  afterAll(() => delete window.felixo)

  it('mostra a janela da conta e o consumo da sessão, com texto alternativo e nível sem depender de cor', async () => {
    const { container } = render(<AgentUsageBadge nodeId="a" command="claude" accountId="c1" />)
    await flush()
    const selo = container.querySelector('.felixo-node-usage') as HTMLElement
    expect(selo.textContent).toBe('! 5h 84%ctx 31%US$ 4,12 eq.')
    expect(selo.getAttribute('aria-label')).toBe('Conta: 5h 84%, perto do limite. Sessão: ctx 31%, US$ 4,12 eq.')

    const depois = { ...leitura('canvas:a', 96, 5000, 5.12), measuredAt: new Date(Date.now() + 1000).toISOString() }
    await act(async () => avisar({ changed: [depois], removed: [] }))
    expect(selo.textContent).toBe('!! 5h 96%ctx 31%US$ 5,12 eq.≈12% est.')
    expect(selo.querySelector('[data-level="critico"]')).toBeTruthy()
  })

  it('dois agentes da mesma conta veem a mesma janela; sem fonte é traço com motivo; shell não tem selo', async () => {
    const { container } = render(
      <>
        <AgentUsageBadge nodeId="b" command="claude" accountId="c1" />
        <AgentUsageBadge nodeId="g" command="gemini" />
        <AgentUsageBadge nodeId="o" command="agy" />
        <AgentUsageBadge nodeId="s" command="bash" />
      </>,
    )
    await flush()
    const [b, gemini, agy, ...resto] = [...container.querySelectorAll('.felixo-node-usage')]
    expect(b.textContent).toContain('5h 96%')
    expect(gemini.textContent).toBe('cota indisponível—')
    // A Antigravity tem fonte de quota: sem medição, é o traço de quem ainda não consultou.
    expect(agy.textContent).toBe('——')
    expect(resto).toHaveLength(0)
    expect(container.textContent).not.toContain(' 0%')
  })

  it('mostra quantas ações do Zapier o terminal fez, no bloco, no texto alternativo e nos detalhes', async () => {
    const { container } = render(
      <>
        <AgentUsageBadge nodeId="b" command="claude" accountId="c1" />
        <SessionUsageDetails nodeId="b" command="claude" />
      </>,
    )
    await flush()
    expect(container.textContent).not.toContain('Zapier')
    const base = leitura('canvas:b', 96, 1000)
    await act(async () => avisar({ changed: [{ ...base, session: { ...base.session, zapierAcoes: 3 } }], removed: [] }))
    const selo = container.querySelector('.felixo-node-usage') as HTMLElement
    expect(selo.textContent).toContain('Zapier: 3 ações')
    expect(selo.getAttribute('aria-label')).toContain('Zapier: 3 ações.')
    expect(container.textContent).toContain('cada ação gasta 1 tarefa')
  })

  it('o modelo com a janela de 1 milhão não difere do configurado', async () => {
    const { container } = render(<SessionUsageDetails nodeId="b" command="claude" args={['--model', 'claude-opus[1m]']} />)
    await flush()
    expect(container.textContent).toContain('claude-opus')
    expect(container.textContent).not.toContain('difere')
  })

  it('os detalhes separam tokens, contexto, custo, modelo ao vivo e fonte', async () => {
    const { container } = render(<SessionUsageDetails nodeId="b" command="claude" args={['--model', 'opus-antigo']} />)
    await flush()
    const texto = container.textContent ?? ''
    for (const trecho of ['Uso desta sessão', 'entrada 1.000', 'ctx 31% · 62.000 de 200.000 tokens', 'estimativa da CLI', 'claude-opus', 'difere do configurado (opus-antigo)', 'high', 'fast ligado', 'status line do Claude']) {
      expect(texto).toContain(trecho)
    }
  })
})
