// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { requestTerminalOnCanvas } from '../services/pending-terminal'
import { usePendingTerminal } from './usePendingTerminal'

afterEach(cleanup)

describe('terminal pedido fora do canvas', () => {
  const login = { command: 'claude', args: ['auth', 'login'], label: 'Entrar' }

  it('pedido no Chat espera os blocos salvos carregarem e abre uma vez só', () => {
    const open = vi.fn()
    requestTerminalOnCanvas(login)
    const { rerender } = renderHook(({ ready }) => usePendingTerminal(ready, open), { initialProps: { ready: false } })
    expect(open).not.toHaveBeenCalled()
    rerender({ ready: true })
    rerender({ ready: true })
    expect(open.mock.calls).toEqual([[login]])
  })

  it('pedido nas Configurações, com o canvas já na tela, abre na hora', () => {
    const open = vi.fn()
    const { unmount } = renderHook(() => usePendingTerminal(true, open))
    requestTerminalOnCanvas(login)
    expect(open.mock.calls).toEqual([[login]])
    unmount()
    requestTerminalOnCanvas(login)
    expect(open).toHaveBeenCalledTimes(1)
    renderHook(() => usePendingTerminal(true, open)) // e o de agora fica para quando o canvas voltar
    expect(open).toHaveBeenCalledTimes(2)
  })
})
