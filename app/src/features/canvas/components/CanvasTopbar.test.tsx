// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { cssDoEstilo } from '../../shared/test-support/css-do-estilo'
import { CanvasTopbar } from './CanvasTopbar'

afterEach(() => {
  cleanup()
  delete (window as { felixo?: unknown }).felixo
})

describe('CanvasTopbar', () => {
  // jsdom não calcula layout: prende só o que impede a busca de passar por cima da marca quando o topo encolhe.
  it('a busca ocupa a própria coluna: não é centralizada por cima da marca', () => {
    const css = cssDoEstilo('colorido')
    const regras = [...css.matchAll(/^\s*\.felixo-command-trigger\s*\{([^}]*)\}/gm)].map((regra) => regra[1])
    expect(regras.length).toBeGreaterThan(0)
    expect(regras.join('')).not.toMatch(/position:\s*absolute|transform:|min-width:\s*[1-9]/)
    expect(css).toMatch(/grid-template-columns:\s*minmax\(max-content, 1fr\) minmax\(0, var\(--felixo-search-width\)\) minmax\(max-content, 1fr\)/)

    render(<CanvasTopbar onOpenSearch={() => {}} />)
    // O divisor vai junto da marca para não virar uma coluna a mais.
    const colunas = [...screen.getByRole('banner').children].slice(1).map((filho) => filho.classList[0])
    expect(colunas).toEqual(['felixo-topbar-brand', 'felixo-command-trigger'])
  })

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
