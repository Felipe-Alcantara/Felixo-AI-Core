// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LinkChooserHost } from './LinkChooserHost'
import { closeLinkChooser, openLinkChooser } from './link-chooser-store'

/**
 * O que a medição com o NVDA 2026.3.1 reprovou: o destino só na lista (`role=menu`)
 * não era lido ao focar uma escolha, e a segunda cópia seguida não era anunciada.
 */
describe('menu de destino no leitor de tela', () => {
  let raiz: Root

  beforeEach(async () => {
    vi.useFakeTimers()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => undefined } })
    raiz = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => raiz.render(createElement(LinkChooserHost)))
  })

  afterEach(async () => {
    await act(async () => {
      closeLinkChooser()
      raiz.unmount()
    })
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  const abrir = () =>
    act(async () => openLinkChooser({ url: 'https://example.com/destino', origin: 'terminal', anchor: { x: 10, y: 10 } }))
  const copiar = () =>
    act(async () => document.querySelector<HTMLElement>('[data-link-choice="copiar-link"]')!.click())
  const passar = (ms: number) => act(async () => void vi.advanceTimersByTime(ms))
  const anuncio = () => document.querySelector('[role=status]')!.textContent

  it('cada escolha é descrita pelo destino', async () => {
    await abrir()

    const escolhas = [...document.querySelectorAll('[role=menuitem]')]
    expect(escolhas.length).toBeGreaterThan(1)
    for (const escolha of escolhas) {
      const descricao = document.getElementById(escolha.getAttribute('aria-describedby') ?? '')
      expect(descricao?.textContent).toContain('https://example.com/destino')
    }
  })

  it('uma segunda cópia em menos de 1,4 s esvazia a região e anuncia de novo', async () => {
    await abrir()
    await copiar()
    await passar(300)
    expect(anuncio()).toBe('Link copiado')

    await abrir()
    await copiar()
    expect(anuncio()).toBe('')
    await passar(300)
    expect(anuncio()).toBe('Link copiado')

    await passar(1400)
    expect(anuncio()).toBe('')
  })
})
