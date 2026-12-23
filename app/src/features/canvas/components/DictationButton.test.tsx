// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Dictation } from '../hooks/useDictation'
import { DictationButton } from './DictationButton'
import { shouldCloseOnOutsideClick } from './terminal-drawer-pin'

const gravando: Dictation = {
  state: { phase: 'recording' },
  elapsedMs: 0,
  notice: null,
  toggle: vi.fn(),
  confirmCost: vi.fn(),
  cancel: vi.fn(),
  dismiss: vi.fn(),
}

describe('DictationButton', () => {
  afterEach(() => cleanup())

  it('clicar no microfone ou em descartar não fecha a gaveta nem tira o foco do terminal', () => {
    render(<DictationButton dictation={gravando} shortcutLabel="Ctrl+Shift+M" />)
    const gaveta = document.createElement('div')
    const botoes = screen.getAllByRole('button')
    expect(botoes).toHaveLength(2)
    for (const botao of botoes) {
      // A gaveta é o destino do texto: fechá-la no clique mandava o ditado para a área de transferência.
      expect(shouldCloseOnOutsideClick(false, gaveta, botao)).toBe(false)
      // mousedown cancelado: o foco fica no terminal, e o Enter seguinte vai para ele, não para o botão.
      expect(fireEvent.mouseDown(botao)).toBe(false)
    }
  })
})
