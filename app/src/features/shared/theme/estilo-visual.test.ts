// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { renderHook, act } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../test-support/jsdom-storage'
import {
  ESTILOS_VISUAIS, ESTILO_PADRAO, ESTILO_STORAGE_KEY, aplicarEstiloVisual, escolherEstiloVisual, estiloVisualAtual, lerEstiloVisual,
  medidasDoEstilo, useEstiloVisual,
} from './estilo-visual'

const raiz = document.documentElement
beforeEach(() => void instalarLocalStorageEmMemoria())
afterEach(() => {
  delete raiz.dataset.visual
})

/** O script do <head>, que roda antes do React. */
function abrirOApp() {
  const html = readFileSync('index.html', 'utf8')
  const script = /<script>([\s\S]*?)<\/script>/.exec(html.slice(0, html.indexOf('</head>')))![1]
  delete raiz.dataset.visual
  new Function(script)()
}

describe('estilo do app', () => {
  it.each(ESTILOS_VISUAIS)('%s: grava, aplica na hora e volta ao reabrir, antes da primeira pintura', (estilo) => {
    escolherEstiloVisual(estilo)
    expect(raiz.dataset.visual).toBe(estilo)

    abrirOApp()
    expect(raiz.dataset.visual).toBe(estilo)
    expect(lerEstiloVisual()).toBe(estilo)
  })

  it('sem escolha, ou com um estilo que não existe, vale o padrão', () => {
    abrirOApp()
    expect([lerEstiloVisual(), estiloVisualAtual()]).toEqual([ESTILO_PADRAO, ESTILO_PADRAO])

    window.localStorage.setItem(ESTILO_STORAGE_KEY, 'neon')
    abrirOApp()
    expect([lerEstiloVisual(), estiloVisualAtual()]).toEqual([ESTILO_PADRAO, ESTILO_PADRAO])
    aplicarEstiloVisual(lerEstiloVisual())
    expect(raiz.dataset.visual).toBe(ESTILO_PADRAO)
  })

  it('quem usa o estilo desenha de novo na troca, com as medidas do novo', () => {
    const { result } = renderHook(() => medidasDoEstilo(useEstiloVisual()))
    expect(result.current).toMatchObject({ topo: 64, rodape: 40, trilho: 62 })
    act(() => escolherEstiloVisual('classico'))
    expect(result.current).toMatchObject({ topo: 48, rodape: 30, trilho: 52 })
  })
})
