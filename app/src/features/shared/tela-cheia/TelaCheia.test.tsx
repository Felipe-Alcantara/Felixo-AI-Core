// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TelaCheia, TelaCheiaButton } from './TelaCheia'

let mudar: (cheia: boolean) => void
const toggle = vi.fn()

function ligar({ platform = 'win32', cheia = false } = {}) {
  const ouvintes = new Set<(valor: boolean) => void>()
  mudar = (valor) => ouvintes.forEach((ouvir) => ouvir(valor))
  Object.assign(window, {
    felixo: {
      platform,
      windowFullScreen: {
        get: async () => cheia,
        toggle,
        onChanged: (ouvir: (valor: boolean) => void) => {
          ouvintes.add(ouvir)
          return () => ouvintes.delete(ouvir)
        },
      },
    },
  })
}

const sair = () => screen.queryByRole('button', { name: /Sair da tela cheia/ })
const estado = () => document.documentElement.dataset.telaCheia

describe('tela cheia do app', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    toggle.mockClear()
  })
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    delete (window as { felixo?: unknown }).felixo
  })

  it('ao entrar mostra a saída, some sozinha e volta com o ponteiro no topo', async () => {
    ligar()
    const { container } = render(<TelaCheia />)
    await act(async () => {})
    expect(sair()).toBeNull()
    expect(estado()).toBeUndefined()

    act(() => mudar(true))
    expect(sair()?.textContent).toContain('F11')
    expect(estado()).toBe('a-vista')

    act(() => void vi.advanceTimersByTime(4_000))
    expect(sair()).toBeNull()
    expect(estado()).toBe('oculto')

    fireEvent.pointerEnter(container.querySelector('[data-tela-cheia-borda]')!)
    fireEvent.click(sair()!)
    expect(toggle).toHaveBeenCalledOnce()

    // MouseEvent com o nome do evento de ponteiro: o jsdom não garante clientY no PointerEvent.
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientY: 60 })))
    expect(sair()).not.toBeNull()
    act(() => void window.dispatchEvent(new MouseEvent('pointermove', { clientY: 400 })))
    expect(sair()).toBeNull()

    act(() => mudar(false))
    expect(estado()).toBeUndefined()
  })

  it('janela que já nasceu em tela cheia mostra a saída, com a tecla do macOS', async () => {
    ligar({ platform: 'darwin', cheia: true })
    render(<TelaCheia />)
    await act(async () => {})
    expect(sair()?.textContent).toContain('⌃⌘F')
  })

  it('o Esc não sai: ele é do terminal', async () => {
    ligar({ cheia: true })
    render(<TelaCheia />)
    await act(async () => {})
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(toggle).not.toHaveBeenCalled()
  })

  it('o botão da barra superior alterna e troca de nome', async () => {
    ligar()
    render(<TelaCheiaButton />)
    await act(async () => {})
    const botao = screen.getByRole('button', { name: 'Tela cheia' })
    expect(botao.title).toBe('Tela cheia (F11)')
    fireEvent.click(botao)
    expect(toggle).toHaveBeenCalledOnce()
    act(() => mudar(true))
    expect(screen.getByRole('button', { name: 'Sair da tela cheia' })).toBe(botao)
  })
})
