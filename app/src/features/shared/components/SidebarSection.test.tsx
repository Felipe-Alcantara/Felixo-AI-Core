// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SidebarSection } from './SidebarSection'

afterEach(() => {
  cleanup()
  delete (HTMLElement.prototype as { animate?: unknown }).animate
})

const montar = () => render(<SidebarSection title="Criar"><p>conteúdo</p></SidebarSection>)
const titulo = () => screen.getByRole('button', { name: 'Criar' })

describe('SidebarSection', () => {
  it('recolhe animando e só tira o conteúdo quando a animação termina', () => {
    const animacoes: { onfinish: (() => void) | null }[] = []
    HTMLElement.prototype.animate = vi.fn(() => {
      const animacao = { onfinish: null }
      animacoes.push(animacao)
      return animacao as unknown as Animation
    })
    montar()
    fireEvent.click(titulo())
    fireEvent.click(titulo()) // clique durante o recolhimento não empilha outra
    expect(animacoes).toHaveLength(1)
    expect(screen.queryByText('conteúdo')).not.toBeNull()
    act(() => animacoes[0].onfinish?.())
    expect(screen.queryByText('conteúdo')).toBeNull()

    fireEvent.click(titulo())
    expect(screen.queryByText('conteúdo')).not.toBeNull()
    expect(animacoes).toHaveLength(2)
  })

  it('sem animação disponível, abre e fecha na hora', () => {
    montar()
    fireEvent.click(titulo())
    expect(screen.queryByText('conteúdo')).toBeNull()
  })
})
