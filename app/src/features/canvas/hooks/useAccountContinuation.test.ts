// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAccountContinuation } from './useAccountContinuation'
import { makeProposal, makeState } from '../services/__fixtures__/account-chain-fixtures'

/** Última saída do terminal antigo, como o main a calcularia a cada `get-state`. */
let ultimaSaida = '2026-09-28T17:32:05.000Z'
const getState = vi.fn(async () => ({ ok: true, ...makeState({ pendingProposals: [makeProposal({ sourceLastOutputAt: ultimaSaida })] }) }))
const assinar = () => () => {}

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('felixo', { accountChain: { getState, onChanged: assinar, onProposal: assinar, onDetection: assinar, redactTranscript: async () => ({ ok: false, message: 'sem texto' }) } })
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useAccountContinuation', () => {
  it('com o diálogo aberto, relê o estado: o terminal antigo que segue imprimindo não aparece parado', async () => {
    const { result } = renderHook(() =>
      useAccountContinuation({
        nodesRef: { current: [] },
        sessions: { getHandoffTranscript: async () => ({ text: '', screenOnly: false, fromSessionFile: false, truncated: false }) } as never,
        createContinuationNode: () => null,
        updateNodeData: () => {},
        focusNode: () => {},
        openTerminal: () => {},
        openHandoff: () => {},
        openChainSettings: () => {},
      }),
    )
    await act(() => vi.advanceTimersByTimeAsync(0))
    act(() => result.current.openProposal('proposta-1', null))

    ultimaSaida = '2026-09-28T17:40:00.000Z'
    await act(() => vi.advanceTimersByTimeAsync(3_000))
    expect(result.current.dialog?.proposal.sourceLastOutputAt).toBe(ultimaSaida)

    act(() => result.current.dialog?.onClose())
    const leituras = getState.mock.calls.length
    await act(() => vi.advanceTimersByTimeAsync(20_000))
    expect(getState.mock.calls.length).toBe(leituras)
  })
})
