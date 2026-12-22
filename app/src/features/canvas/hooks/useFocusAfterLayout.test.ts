// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useFocusAfterLayout } from './useFocusAfterLayout'

let largura = 1000
const container = { current: { getBoundingClientRect: () => ({ width: largura }) } as unknown as HTMLElement }
const quadros = (n: number) => act(() => { for (let i = 0; i < n; i += 1) vi.advanceTimersToNextFrame() })

describe('useFocusAfterLayout', () => {
  beforeEach(() => {
    largura = 1000
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame', 'performance'] })
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('espera a gaveta parar de encolher o canvas e usa o focusNode já com a área nova', () => {
    const antes = vi.fn()
    const depois = vi.fn()
    const { result, rerender } = renderHook(({ focar }) => useFocusAfterLayout(container, focar), { initialProps: { focar: antes } })
    act(() => result.current('a'))
    for (largura of [900, 800, 700, 600]) quadros(1)
    expect(antes).not.toHaveBeenCalled()

    rerender({ focar: depois })
    quadros(5)
    expect(antes).not.toHaveBeenCalled()
    expect(depois.mock.calls).toEqual([['a']])
  })

  it('cliques seguidos levam só ao último, e repetir o mesmo bloco centraliza de novo', () => {
    const focar = vi.fn()
    const { result } = renderHook(() => useFocusAfterLayout(container, focar))
    act(() => result.current('a'))
    quadros(1)
    act(() => result.current('b'))
    quadros(5)
    expect(focar.mock.calls).toEqual([['b']])

    act(() => result.current('b'))
    quadros(5)
    expect(focar.mock.calls).toEqual([['b'], ['b']])
  })
})
