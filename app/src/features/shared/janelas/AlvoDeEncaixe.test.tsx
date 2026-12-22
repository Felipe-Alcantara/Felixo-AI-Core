// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { AlvoDeEncaixe, type DicaDeEncaixe } from './AlvoDeEncaixe'

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('alvo de encaixe', () => {
  it('só aparece durante o arrasto, no lugar que o processo principal mandou, e avisa quando já pode soltar', () => {
    let avisar: (dica: DicaDeEncaixe | null) => void = () => {}
    ;(window as unknown as { felixo: unknown }).felixo = {
      auxWindows: { onDockHint: (callback: typeof avisar) => ((avisar = callback), () => {}) },
    }
    render(<AlvoDeEncaixe />)
    expect(screen.queryByRole('status')).toBeNull()

    act(() => avisar({ left: 420, top: 40, width: 360, height: 96, sobre: false }))
    const alvo = screen.getByRole('status')
    expect(alvo.textContent).toBe('Arraste até aqui para encaixar de volta')
    expect([alvo.style.left, alvo.style.top, alvo.style.width, alvo.style.height]).toEqual(['420px', '40px', '360px', '96px'])

    act(() => avisar({ left: 420, top: 40, width: 360, height: 96, sobre: true }))
    expect(alvo.textContent).toBe('Solte para encaixar de volta')

    act(() => avisar(null))
    expect(screen.queryByRole('status')).toBeNull()
  })
})
