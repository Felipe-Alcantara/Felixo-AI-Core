// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { NodeProps } from '@xyflow/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TerminalResumeBanner } from '../services/terminal-resume-banner'

const estado = vi.hoisted(() => ({
  snapshot: undefined as Record<string, unknown> | undefined,
  membros: null as Record<string, unknown>[] | null,
  store: { ensure: vi.fn() },
}))

// React Flow, sessão e conta vivem em outros arquivos: o teste olha só as faixas do cartão.
vi.mock('@xyflow/react', () => ({
  Handle: () => null,
  NodeResizer: () => null,
  Position: { Top: 'top', Right: 'right', Bottom: 'bottom', Left: 'left' },
  useReactFlow: () => ({ deleteElements: vi.fn() }),
}))
vi.mock('../terminal/terminal-session-context', () => ({
  useTerminalSessions: () => estado.store,
  useSessionSnapshot: () => estado.snapshot,
  useSessionMetadata: () => undefined,
}))
vi.mock('../hooks/useAccountChain', () => ({
  useAccountChain: () => ({
    snapshot: {
      state: estado.membros && { members: estado.membros, pendingProposals: [] },
      detections: {},
      keptWaiting: new Set(),
    },
  }),
  useCliAccountLabel: () => null,
}))
vi.mock('./AgentUsageBadge', () => ({ AgentUsageBadge: () => null }))
vi.mock('../../shared/performance/performance-mode-context', () => ({
  usePerformanceMode: () => ({ performanceMode: false }),
}))

import { TerminalNode } from './TerminalNode'

const retomada: TerminalResumeBanner = {
  title: 'A conversa anterior é de outra pasta',
  detail: 'Nada foi iniciado.',
  target: 'Codex · /outra-pasta',
  actions: [{ id: 'new', label: 'Abrir conversa nova' }],
  failure: false,
}

function cartao(data: Record<string, unknown>, height?: number) {
  const props = { id: 'no-1', height, data: { initialTextReady: false, ...data } } as unknown as NodeProps
  return <TerminalNode {...props} />
}

/** A região viva do bloco é o `role="status"` invisível. */
const regiao = () => screen.getByRole('status')
const lidas = () => [...regiao().querySelectorAll('p')].map((p) => p.textContent)

afterEach(() => {
  cleanup()
  estado.snapshot = undefined
  estado.membros = null
})

describe('faixas do cartão do terminal na região viva', () => {
  it('a retomada entra na região que já existia, e a faixa visível não é região viva', () => {
    const { rerender, container } = render(cartao({}))
    const vazia = regiao()
    expect(lidas()).toEqual([])
    // role="status" é atômico por padrão: cada faixa nova releria as que já estavam.
    expect(vazia.getAttribute('aria-atomic')).toBe('false')

    rerender(cartao({ resumeBanner: retomada }))

    expect(regiao()).toBe(vazia)
    expect(lidas()).toEqual(['A conversa anterior é de outra pasta. Nada foi iniciado. Codex · /outra-pasta'])
    const faixa = container.querySelector('[data-terminal-resume-banner]')!
    expect(faixa.closest('[role="status"], [aria-live]')).toBeNull()
  })

  // jsdom não calcula layout: aqui se prova a escolha pela altura do bloco; o que cabe, o smoke de sobreposições mede.
  it('no cartão baixo a retomada vira uma linha que leva à gaveta; no alto, as ações ficam no cartão', () => {
    const onExpand = vi.fn()
    const { rerender, container } = render(cartao({ resumeBanner: retomada, onExpand }, 120))

    expect(screen.queryByRole('button', { name: 'Abrir conversa nova' })).toBeNull()
    expect(container.querySelector('[data-terminal-resume-banner]')!.textContent).toContain(retomada.title)
    fireEvent.click(screen.getByRole('button', { name: 'Ver opções' }))
    expect(onExpand).toHaveBeenCalledWith('no-1', { sideBySide: false })

    rerender(cartao({ resumeBanner: retomada, onExpand }, 360))
    expect(screen.getByRole('button', { name: 'Abrir conversa nova' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Ver opções' })).toBeNull()
  })

  it('o bloco da conta pergunta pelo uso extra quando a espera vence; o de outra conta não', () => {
    estado.membros = [
      {
        accountId: 'conta-a',
        label: 'Pessoal',
        cooldown: { needsCheck: true, detectedAt: '2026-11-17T14:00:00.000Z', evidence: "You're out of extra usage · resets 1:20pm" },
      },
    ]
    render(cartao({ accountId: 'conta-b' }))
    expect(lidas()).toEqual([])
    cleanup()

    render(cartao({ accountId: 'conta-a' }))
    expect(lidas()).toEqual(['Pode usar o uso extra? A espera da conta Pessoal venceu, e ela só volta com a sua resposta.'])
  })

  it.each([
    {
      faixa: 'chave recusada',
      data: { command: 'openia', args: ['run'] },
      snapshot: { activity: 'exited', exitCode: 3 },
      seletor: '[data-terminal-key-refused-banner]',
      titulo: 'O OpenRouter recusou a chave',
    },
    {
      faixa: 'conta recusada',
      data: { command: 'gemini' },
      snapshot: { activity: 'idle', accountRefused: true },
      seletor: '[data-terminal-account-refused-banner]',
      titulo: 'O Google não aceita mais conta pessoal no Gemini CLI',
    },
  ])('a faixa de $faixa também é anunciada só pela região do bloco', ({ data, snapshot, seletor, titulo }) => {
    const { rerender, container } = render(cartao(data))
    estado.snapshot = snapshot
    // `memo`: só um dado novo faz o cartão reler o snapshot do mock.
    rerender(cartao({ ...data }))

    expect(lidas()).toHaveLength(1)
    expect(lidas()[0]).toMatch(new RegExp(`^${titulo}\\. `))
    expect(container.querySelector(seletor)!.closest('[role="status"], [aria-live]')).toBeNull()
  })
})
