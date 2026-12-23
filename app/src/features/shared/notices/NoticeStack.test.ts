// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import { NoticeStackItem } from './NoticeStack'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const aviso = (texto: string, documento?: Document) =>
  createElement(NoticeStackItem, { key: texto, documento, children: createElement('p', null, texto) })

describe('pilha única dos avisos', () => {
  it('redesenhar um aviso não varre a página atrás da pilha: isto roda a cada quadro de arrasto', () => {
    const raiz = createRoot(document.body.appendChild(document.createElement('div')))
    act(() => raiz.render(aviso('a')))
    const varreduras = [vi.spyOn(document, 'querySelector'), vi.spyOn(document.body, 'querySelector')]

    act(() => raiz.render(aviso('a')))
    varreduras.forEach((varredura) => expect(varredura).not.toHaveBeenCalled())

    varreduras.forEach((varredura) => varredura.mockRestore())
    act(() => raiz.unmount())
  })

  it('avisos de origens diferentes entram na mesma coluna, uma por janela', () => {
    const outra = document.implementation.createHTMLDocument('janela destacada')
    const raizes = ['perf', 'clis'].map(() => createRoot(document.body.appendChild(document.createElement('div'))))
    act(() => raizes[0].render(aviso('perf')))
    act(() => raizes[1].render([aviso('clis'), aviso('copia', outra)]))

    const pilhas = document.querySelectorAll('body > .felixo-notice-stack')
    expect(pilhas).toHaveLength(1)
    expect([...pilhas[0].children].map((filho) => filho.textContent)).toEqual(['perf', 'clis'])
    expect(outra.querySelector('.felixo-notice-stack')?.textContent).toBe('copia')

    act(() => raizes.forEach((raiz) => raiz.unmount()))
    expect(pilhas[0].children).toHaveLength(0)
  })
})
