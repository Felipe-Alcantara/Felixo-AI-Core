// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsageDashboard, AgentUsageProgress, AgentUsageSessionReading } from './agent-usage'

const agora = () => new Date().toISOString()
const daqui = (horas: number) => new Date(Date.now() + horas * 3_600_000).toISOString()

const metrica = (label: string, livre: number) => ({
  key: label,
  label,
  used: 100 - livre,
  limit: 100,
  remaining: livre,
  unit: '%',
  precision: 'reported',
  resetAt: daqui(2),
})
const login = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, ownLogin: true, loggedOut: false, ...extra })

function conta(id: string, livre: number | null, extra: Record<string, unknown> = {}) {
  const amostra =
    livre === null
      ? null
      : {
          id: `s-${id}`,
          accountId: id,
          status: 'current',
          sourceLabel: 'fonte de teste',
          sourceUrl: null,
          collectedAt: agora(),
          metrics: [metrica('Janela de 5 horas', livre)],
          errorMessage: null,
          metadata: { plan: 'plus' },
        }
  return {
    id,
    providerId: 'codex',
    label: id,
    identityDisplay: `${id}@exemplo.com`,
    ownLogin: true,
    logins: [login(id)],
    availability: { state: 'available', message: null },
    latestSample: amostra,
    lastKnownSample: amostra,
    ...extra,
  }
}

const codex = {
  id: 'codex',
  name: 'Codex CLI',
  provider: 'OpenAI',
  command: 'codex',
  detected: true,
  version: '1',
  usageSource: { capability: 'available', limitation: '', label: '', docsUrl: null, kind: 'live-query' },
}
const painel = (accounts: unknown[]) => ({ ok: true, providers: [codex], accounts, refreshedAt: agora() }) as unknown as AgentUsageDashboard

const leitura = (id: string, accountId: string | null, total: number) =>
  ({
    ptySessionId: `canvas:${id}`,
    providerId: 'codex',
    accountId,
    measuredAt: agora(),
    session: { tokens: { input: total, output: 0, cacheWrite: 0, total }, contextUsedPercent: null, costUsdEquivalent: null },
    accountWindows: [],
  }) as unknown as AgentUsageSessionReading

let andamento: (progress: AgentUsageProgress) => void
let ponte: Record<string, ReturnType<typeof vi.fn>>

type Opcoes = { sessoes?: AgentUsageSessionReading[]; nodeLabels?: ReadonlyMap<string, string>; externas?: () => unknown[] }

/** A store é uma por janela: cada teste carrega a sua, com a própria ponte. */
async function montar(dashboard: AgentUsageDashboard, { sessoes = [], nodeLabels, externas = () => [] }: Opcoes = {}) {
  vi.resetModules()
  ponte = {
    list: vi.fn(async () => dashboard),
    refresh: vi.fn(async () => dashboard),
    reconnect: vi.fn(async () => dashboard),
    refreshAccount: vi.fn(async () => dashboard),
    removeAccount: vi.fn(async () => dashboard),
    listSessions: vi.fn(async () => sessoes),
    listExternalSessions: vi.fn(async () => externas()),
    onSessionsChanged: vi.fn(() => () => {}),
    onAccountChanged: vi.fn(() => () => {}),
    onChanged: vi.fn(() => () => {}),
    onProgress: vi.fn((callback) => {
      andamento = callback
      return () => {}
    }),
    setSchedulerState: vi.fn(),
  }
  window.felixo = { agentUsage: ponte } as unknown as typeof window.felixo
  const { UsageLimits } = await import('./UsageLimits')
  const acoes = { onOpenLogin: vi.fn(), onManageAccounts: vi.fn(), onFocusNode: vi.fn() }
  render(<UsageLimits consumerId="canvas-panel" nodeLabels={nodeLabels} {...acoes} />)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 5))
  })
  return acoes
}

const contasNaTela = () => screen.getAllByRole('listitem').filter((item) => item.dataset.felixoUsageAccount)

describe('tela de limites', () => {
  beforeEach(() => {
    vi.stubGlobal('confirm', vi.fn(() => true))
  })
  afterEach(() => {
    cleanup()
    window.felixo = undefined
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('responde de cara: a melhor conta, quanto falta em cada uma e quem está gastando', async () => {
    const acoes = await montar(painel([conta('trabalho', 30), conta('pessoal', 88)]), {
      sessoes: [leitura('pouco', 'trabalho', 2000), leitura('muito', 'trabalho', 900_000)],
      nodeLabels: new Map([['muito', 'Migração do banco']]),
    })
    expect(within(screen.getByRole('region', { name: 'Melhor conta agora' })).getByText('Codex · pessoal')).toBeTruthy()
    expect(contasNaTela().map((item) => item.dataset.felixoUsageAccount)).toEqual(['pessoal', 'trabalho'])
    expect(within(contasNaTela()[0]).getByText('88% livre')).toBeTruthy()

    const gastando = within(screen.getByRole('region', { name: 'Gastando agora' })).getAllByRole('button')
    expect(gastando.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Migração do banco · trabalho'),
      expect.stringContaining('Terminal sem nome'),
    ])
    fireEvent.click(gastando[0])
    expect(acoes.onFocusNode).toHaveBeenCalledWith('muito')
  })

  it('sessão do Claude aberta fora do app aparece marcada como externa, sem clique, e some ao encerrar', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    let abertas: unknown[] = [{ pid: 42, accountId: 'trabalho', name: 'projeto-a1', idle: true }]
    const claude = { ...codex, id: 'claude', name: 'Claude Code', command: 'claude' }
    await montar({ ...painel([conta('trabalho', 30, { providerId: 'claude' })]), providers: [claude] } as AgentUsageDashboard, { externas: () => abertas })

    const gastando = within(screen.getByRole('region', { name: 'Gastando agora' }))
    const linha = gastando.getByRole('listitem')
    expect(linha.textContent).toContain('projeto-a1 · trabalho')
    expect(within(linha).getByText('Externa')).toBeTruthy()
    expect(within(linha).getByText('parada')).toBeTruthy()
    expect(gastando.queryByRole('button')).toBeNull()

    abertas = []
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(screen.queryByRole('region', { name: 'Gastando agora' })).toBeNull()
  })

  it('conta sem login traz o botão que resolve, no login certo', async () => {
    const saiu = conta('novo', null, {
      identityDisplay: null,
      availability: { state: 'auth-required', message: 'x' },
      logins: [login('novo', { loggedOut: true })],
    })
    const acoes = await montar(painel([conta('ok', 50), saiu]))
    fireEvent.click(within(screen.getByRole('region', { name: 'Precisa de você' })).getByRole('button', { name: 'Entrar' }))
    expect(acoes.onOpenLogin).toHaveBeenCalledWith(expect.objectContaining({ command: 'codex', args: ['login'], accountId: 'novo' }))
  })

  it('durante a rodada mostra o andamento, gira só o que falta e o Atualizar continua com o foco', async () => {
    const dashboard = painel([conta('a', 50), conta('b', 60)])
    await montar(dashboard)
    let soltar: (value: AgentUsageDashboard) => void = () => {}
    ponte.refresh.mockImplementation(
      () =>
        new Promise((resolve) => {
          soltar = resolve
        }),
    )
    const atualizar = screen.getByRole('button', { name: 'Atualizar' }) as HTMLButtonElement
    atualizar.focus()
    fireEvent.click(atualizar)
    act(() => andamento({ done: 1, total: 2, pending: ['b'] }))

    expect(screen.getByText('Atualizando 1 de 2…')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Atualizar a conta b' }).getAttribute('aria-busy')).toBe('true')
    expect(screen.getByRole('button', { name: 'Atualizar a conta a' }).getAttribute('aria-busy')).toBe('false')
    // `disabled` tiraria o foco, e o Esc deixaria de fechar o painel.
    expect(document.activeElement).toBe(atualizar)
    expect(atualizar.disabled).toBe(false)
    fireEvent.click(atualizar)
    expect(ponte.refresh).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'Recomeçar' }))
    expect(ponte.reconnect).toHaveBeenCalledTimes(1)
    await act(async () => soltar(dashboard))
    act(() => andamento({ done: 2, total: 2, pending: [] }))
    expect(screen.queryByText(/Atualizando/)).toBeNull()
  })

  it('a conta em três logins aparece uma vez, e os detalhes dizem onde ela está', async () => {
    const logins = [login('pessoal'), login('p2', { label: 'pessoal 2', loggedOut: true }), login('s', { label: 'Conta desta máquina', ownLogin: false })]
    const acoes = await montar(painel([conta('pessoal', 70, { logins })]))
    expect(contasNaTela()).toHaveLength(1)
    const detalhes = within(contasNaTela()[0])
    expect(detalhes.getByText('login deste computador')).toBeTruthy()
    expect(detalhes.getByText(/está em 2 logins do app/)).toBeTruthy()
    fireEvent.click(detalhes.getByRole('button', { name: 'Entrar de novo' }))
    expect(acoes.onOpenLogin).toHaveBeenCalledWith(expect.objectContaining({ accountId: 'p2' }))
  })

  it('conta de versão antiga, sem login aqui: sem Atualizar, e sai da lista com um clique', async () => {
    await montar(painel([conta('antiga', 40, { logins: [] })]))
    expect(screen.queryByRole('button', { name: /Atualizar a conta/ })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Tirar da lista' }))
    expect(ponte.removeAccount).toHaveBeenCalledWith('antiga')
  })
})
