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

  it('a gaveta recém-aberta, ainda com largura zero, não conta como parada', () => {
    const focar = vi.fn()
    const { result, rerender } = renderHook(({ semLargura }) => useFocusAfterLayout(container, focar, semLargura), { initialProps: { semLargura: false } })
    act(() => result.current('a'))
    rerender({ semLargura: true })
    largura = 990
    quadros(10)
    expect(focar).not.toHaveBeenCalled()

    rerender({ semLargura: false })
    // O quadro em que a largura chega ainda mede o tamanho de antes.
    quadros(1)
    for (largura of [800, 600]) quadros(1)
    expect(focar).not.toHaveBeenCalled()
    quadros(5)
    expect(focar.mock.calls).toEqual([['a']])
  })

  it('com a animação da gaveta por começar, a largura inicial parada não conta', () => {
    let animacoes = [{}]
    const gaveta = document.body.appendChild(document.createElement('div'))
    gaveta.dataset.canvasTerminalDrawer = ''
    gaveta.getAnimations = () => animacoes as Animation[]
    const focar = vi.fn()
    const { result } = renderHook(() => useFocusAfterLayout(container, focar))
    act(() => result.current('a'))
    largura = 1270
    quadros(20)
    expect(focar).not.toHaveBeenCalled()

    largura = 816
    animacoes = []
    quadros(5)
    expect(focar.mock.calls).toEqual([['a']])
    gaveta.remove()
  })

  it('gaveta que nunca ocupa o canvas (noutra janela) não prende o pedido', () => {
    const focar = vi.fn()
    const { result } = renderHook(() => useFocusAfterLayout(container, focar, true))
    act(() => result.current('a'))
    quadros(70)
    expect(focar.mock.calls).toEqual([['a']])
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
