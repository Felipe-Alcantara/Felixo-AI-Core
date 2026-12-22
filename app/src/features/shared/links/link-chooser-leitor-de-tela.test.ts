// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { LinkChooserHost } from './LinkChooserHost'
import { closeLinkChooser, openLinkChooser } from './link-chooser-store'

/** Medido com o NVDA 2026.3.1: o destino só na lista (`role=menu`) não era lido ao focar uma escolha. */
describe('menu de destino no leitor de tela', () => {
  let raiz: Root

  beforeEach(async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    raiz = createRoot(document.body.appendChild(document.createElement('div')))
    await act(async () => raiz.render(createElement(LinkChooserHost)))
  })

  afterEach(async () => {
    await act(async () => {
      closeLinkChooser()
      raiz.unmount()
    })
    document.body.innerHTML = ''
  })

  const abrir = () =>
    act(async () => openLinkChooser({ url: 'https://example.com/destino', origin: 'terminal', anchor: { x: 10, y: 10 } }))

  it('cada escolha é descrita pelo destino', async () => {
    await abrir()

    const escolhas = [...document.querySelectorAll('[role=menuitem]')]
    expect(escolhas.length).toBeGreaterThan(1)
    for (const escolha of escolhas) {
      const descricao = document.getElementById(escolha.getAttribute('aria-describedby') ?? '')
      expect(descricao?.textContent).toContain('https://example.com/destino')
    }
  })
})
