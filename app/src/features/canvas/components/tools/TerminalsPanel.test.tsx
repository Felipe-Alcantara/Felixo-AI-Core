// @vitest-environment jsdom
import { act, cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../../../shared/test-support/jsdom-storage'
import { TerminalSessionContext } from '../../terminal/terminal-session-context'
import type { TerminalSessionStoreApi } from '../../terminal/terminal-session-api'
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
