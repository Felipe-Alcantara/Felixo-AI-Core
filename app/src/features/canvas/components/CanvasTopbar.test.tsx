// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CanvasTopbar } from './CanvasTopbar'

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

describe('CanvasTopbar', () => {
  it.each([
    ['win32', 'Ctrl+K', 'Control+K'],
    ['darwin', '⌘K', 'Meta+K'],
  ])('o botão de busca mostra a tecla do %s sem mudar o nome dele', (platform, tecla, atalho) => {
    Object.assign(window, { felixo: { platform } })
    render(<CanvasTopbar onOpenSearch={() => {}} />)
    const botao = screen.getByRole('button', { name: 'Buscar blocos no canvas…' })
    expect(botao.querySelector('kbd')?.textContent).toBe(tecla)
    expect(botao.getAttribute('aria-keyshortcuts')).toBe(atalho)
  })
})
