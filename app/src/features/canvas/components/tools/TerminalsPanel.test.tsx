// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps, ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { CanvasSurfacesContext, useCanvasSurfaces } from '../../hooks/canvas-surfaces-context'
import { TerminalSessionContext } from '../../terminal/terminal-session-context'
import type { TerminalSessionStoreApi } from '../../terminal/terminal-session-api'
import { KEEPS_DRAWER_ATTRIBUTE } from '../terminal-drawer-pin'
import { TerminalsPanel } from './TerminalsPanel'

const leitura = {
  ptySessionId: 'canvas:a',
  providerId: 'claude',
  accountId: 'c1',
  agentSessionId: 'x',
  source: 'claude-statusline',
  measuredAt: new Date().toISOString(),
  session: { tokens: null, contextTokens: 310_000, contextUsedPercent: 31, contextWindowTokens: 1_000_000, costUsdEquivalent: 4.12, model: 'claude-opus-5-6[1m]', effort: null, fastMode: false },
  accountWindows: [{ key: 'a', label: 'Janela de 5 horas', used: 84, limit: 100, remaining: 16, unit: '%', precision: 'percentage', resetAt: null }],
}
const store = { getSnapshot: () => undefined, subscribe: () => () => {} } as unknown as TerminalSessionStoreApi
const bloco = (id: string, type: string, data: object) => ({ id, type, position: { x: 0, y: 0 }, data })
const nodes = [
  bloco('a', 'terminal', { label: 'Revisor', command: 'claude', accountId: 'c1' }),
  bloco('b', 'terminal', { label: 'Shell', command: 'bash' }),
  bloco('c', 'note', { label: 'Nota' }),
] as unknown as ComponentProps<typeof TerminalsPanel>['nodes']

describe('selo de consumo na lista Elementos', () => {
  beforeAll(() => {
    instalarLocalStorageEmMemoria()
    window.felixo = {
      agentUsage: { list: async () => ({ ok: true, accounts: [] }), listSessions: async () => [leitura], onSessionsChanged: () => () => {}, onChanged: () => () => {} },
    } as unknown as typeof window.felixo
  })
  afterEach(cleanup)
  afterAll(() => delete window.felixo)

  it('a linha do agente mostra a janela da conta e o consumo; shell e nota não têm selo', async () => {
    const { container } = render(
      <TerminalSessionContext.Provider value={store}>
        <TerminalsPanel nodes={nodes} activeTerminalId={null} onSelectNode={() => {}} onExpandNode={() => {}} onReorder={() => {}} />
      </TerminalSessionContext.Provider>,
    )
    await act(async () => new Promise((ok) => setTimeout(ok, 0)))
    const selos = [...container.querySelectorAll('[data-element-row]')].map((linha) => linha.querySelector('.felixo-node-usage')?.textContent)
    expect(selos).toEqual(['! 5h 84%ctx 31%US$ 4,12 eq.', undefined, undefined])
  })
})

describe('assunto e motivo do bloqueio na lista Elementos', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(cleanup)

  it('só a linha do agente parado diz o motivo; o assunto aparece sempre que existe', () => {
    const sessoes: Record<string, object> = {
      a: { activity: 'waiting_approval', blockKind: 'question', subject: 'Revisar o PR' },
      // `blockKind` que sobrou de um processo encerrado não é motivo de espera.
      b: { activity: 'exited', blockKind: 'auth', subject: 'Build' },
    }
    const comSessoes = { getSnapshot: (id: string) => sessoes[id], subscribe: () => () => {} } as unknown as TerminalSessionStoreApi
    const { container } = render(
      <TerminalSessionContext.Provider value={comSessoes}>
        <TerminalsPanel nodes={nodes} activeTerminalId={null} onSelectNode={() => {}} onExpandNode={() => {}} onReorder={() => {}} />
      </TerminalSessionContext.Provider>,
    )
    const linhas = [...container.querySelectorAll('[data-element-row]')].map((linha) => linha.querySelector('[data-terminal-subject]')?.textContent)
    expect(linhas).toEqual(['aguardando resposta · Revisar o PR', 'Build', undefined])
  })
})

describe('puck da lista Elementos numa faixa estreita', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(cleanup)

  // 1100 px com a sidebar expandida e a gaveta: sobram 240 px de canvas, e o puck caía sobre o Enquadrar e o Travar.
  it.each([
    [1100, 572, 'bottom-16'],
    [1920, 572, 'bottom-2.5'],
  ])('em %i px de janela com a gaveta de %i px, fica em %s e não fecha a gaveta', (width, drawer, classe) => {
    const Superficies = ({ children }: { children: ReactNode }) => {
      const neutro = useCanvasSurfaces()
      const value = { ...neutro, viewport: { width, height: 800 }, occupancy: { toolbar: 288, panel: 0, drawer, inspector: 0 }, inspectorAutoCollapsed: true }
      return <CanvasSurfacesContext.Provider value={value}>{children}</CanvasSurfacesContext.Provider>
    }
    const { container } = render(
      <TerminalSessionContext.Provider value={store}>
        <Superficies>
          <TerminalsPanel nodes={nodes} activeTerminalId={null} onSelectNode={() => {}} onExpandNode={() => {}} onReorder={() => {}} />
        </Superficies>
      </TerminalSessionContext.Provider>,
    )
    const puck = container.querySelector('[data-felixo-tour-anchor="inspector-puck"]')
    expect(puck?.classList.contains(classe)).toBe(true)
    expect(puck?.hasAttribute(KEEPS_DRAWER_ATTRIBUTE)).toBe(true)
  })
})

describe('lista Elementos durante o arrasto', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(cleanup)

  it('o canvas re-renderizar com a mesma lista não refaz as linhas', () => {
    const getSnapshot = vi.fn(() => undefined)
    const espiao = { getSnapshot, subscribe: () => () => {} } as unknown as TerminalSessionStoreApi
    const nada = () => {}
    const painel = () => (
      <TerminalSessionContext.Provider value={espiao}>
        <TerminalsPanel nodes={nodes} activeTerminalId={null} onSelectNode={nada} onExpandNode={nada} onReorder={nada} />
      </TerminalSessionContext.Provider>
    )
    const { rerender } = render(painel())
    const depoisDeMontar = getSnapshot.mock.calls.length
    expect(depoisDeMontar).toBeGreaterThan(0)

    rerender(painel())

    expect(getSnapshot.mock.calls.length).toBe(depoisDeMontar)
  })
})

describe('"Centralizar ao clicar" na lista Elementos', () => {
  beforeEach(() => instalarLocalStorageEmMemoria())
  afterEach(cleanup)

  // Um de cada: a escolha vale para todo tipo de elemento, não só para agentes.
  const tipos = ['terminal', 'note', 'drawing', 'excalidrawDrawing', 'file', 'group', 'webpage', 'notionTasks', 'n8nExecutions', 'cloud-session', 'claude-api']
  const todos = tipos.map((tipo) => bloco(tipo, tipo, { label: `Bloco ${tipo}` })) as unknown as typeof nodes

  function montar() {
    const onSelectNode = vi.fn()
    const onExpandNode = vi.fn()
    render(
      <TerminalSessionContext.Provider value={store}>
        <TerminalsPanel nodes={todos} activeTerminalId={null} onSelectNode={onSelectNode} onExpandNode={onExpandNode} onReorder={() => {}} />
      </TerminalSessionContext.Provider>,
    )
    return { onSelectNode, onExpandNode }
  }
  const botao = () => screen.getByRole('button', { name: 'Centralizar ao clicar' })
  const clicarEmTodos = () => tipos.forEach((tipo) => fireEvent.click(screen.getByTitle(`Bloco ${tipo}`)))
  const esperado = (center: boolean) => tipos.map((tipo) => [tipo, { center }])

  it('nasce desligado: o clique só seleciona, e a dica diz isso', () => {
    const { onSelectNode, onExpandNode } = montar()
    expect(botao().getAttribute('aria-pressed')).toBe('false')
    expect(botao().title).toContain('desligado')
    clicarEmTodos()
    expect(onSelectNode.mock.calls).toEqual(esperado(false))
    expect(onExpandNode.mock.calls).toEqual([['terminal', { sideBySide: false }]])
  })

  it('ligar e desligar vale no clique seguinte, inclusive no Shift+↓', () => {
    const { onSelectNode } = montar()
    fireEvent.click(botao())
    expect(botao().getAttribute('aria-pressed')).toBe('true')
    expect(botao().title).toContain('ligado.')
    expect(botao().title).not.toContain('desligado')
    clicarEmTodos()
    expect(onSelectNode.mock.calls).toEqual(esperado(true))
    fireEvent.keyDown(window, { key: 'ArrowDown', shiftKey: true })
    expect(onSelectNode.mock.lastCall?.[1]).toEqual({ center: true })

    fireEvent.click(botao())
    onSelectNode.mockClear()
    clicarEmTodos()
    expect(onSelectNode.mock.calls).toEqual(esperado(false))
  })

  it('a escolha continua valendo quando o app abre de novo', () => {
    montar()
    fireEvent.click(botao())
    cleanup()
    const { onSelectNode } = montar()
    expect(botao().getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(screen.getByTitle('Bloco note'))
    expect(onSelectNode).toHaveBeenCalledWith('note', { center: true })
  })
})
