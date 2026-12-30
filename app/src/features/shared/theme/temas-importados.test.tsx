// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { instalarLocalStorageEmMemoria } from '../test-support/jsdom-storage'
import mare from './exemplos/mare.felixo-theme.json'
import papel from './exemplos/papel.felixo-theme.json'
import type { Tema } from './tema-arquivo'

const MARE = mare as Tema
const PAPEL = papel as Tema

/** O processo principal de mentira: guarda os espelhos e sabe pedir "Voltar ao tema padrão". */
function processoPrincipal() {
  const espelho = { tema: null as string | null, temas: [] as unknown[] }
  let voltar = () => {}
  return {
    espelho,
    voltarAoPadrao: () => act(() => voltar()),
    settings: {
      setTheme: vi.fn((tema: string) => void (espelho.tema = tema)),
      getTheme: async () => espelho.tema,
      setCustomThemes: vi.fn((temas: unknown[]) => void (espelho.temas = structuredClone(temas))),
      getCustomThemes: async () => espelho.temas,
      onResetTheme: (avisar: () => void) => {
        voltar = avisar
        return () => {}
      },
    },
  }
}

/** Abre o app do zero: os módulos perdem o que tinham na memória, como numa janela nova. */
async function abrirApp() {
  cleanup()
  vi.resetModules()
  document.head.innerHTML = ''
  document.documentElement.removeAttribute('data-tema-proprio')
  const { ThemeProvider } = await import('./ThemeProvider')
  const { useAppTheme } = await import('./theme-context')
  const temas = await import('./temas-importados')
  let setTheme: ReturnType<typeof useAppTheme>['setTheme'] = () => {}
  function Sonda() {
    const contexto = useAppTheme()
    setTheme = contexto.setTheme
    return <output data-testid="estado">{`${contexto.theme}|${contexto.resolvedTheme}`}</output>
  }
  render(<ThemeProvider><Sonda /></ThemeProvider>)
  return { ...temas, usar: (tema: Tema) => act(() => setTheme(temas.guardarTema(tema)!)) }
}

const estado = () => screen.getByTestId('estado').textContent
const folha = () => document.getElementById('felixo-tema')?.textContent ?? ''

let principal: ReturnType<typeof processoPrincipal>
beforeEach(() => {
  instalarLocalStorageEmMemoria()
  principal = processoPrincipal()
  ;(window as unknown as { felixo: unknown }).felixo = { settings: principal.settings }
})

afterEach(() => {
  cleanup()
  delete (window as unknown as { felixo?: unknown }).felixo
})

describe('temas importados', () => {
  it('usar um tema aplica a base, a folha e o terminal na hora, e avisa quem pinta fora do CSS', async () => {
    const app = await abrirApp()
    const avisos: unknown[] = []
    app.aoMudarTemaAtivo(() => avisos.push(app.coresDoXterm().theme.background))
    expect(app.coresDoXterm()).toMatchObject({ theme: { background: '#0b0f14' }, minimumContrastRatio: 1 })

    app.usar(PAPEL)
    expect(estado()).toBe('tema:Papel/Felixo|light')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(document.documentElement.hasAttribute('data-tema-proprio')).toBe(true)
    expect(folha()).toContain(`--marca: ${PAPEL.colors.accent}`)
    expect(app.coresDoXterm()).toMatchObject({ theme: { background: PAPEL.terminal.background }, minimumContrastRatio: 4.5 })
    expect(avisos).toEqual([PAPEL.terminal.background])
  })

  it('sobrevive a fechar e abrir, também quando o localStorage chega vazio', async () => {
    ;(await abrirApp()).usar(MARE)

    await abrirApp()
    expect(estado()).toBe('tema:Maré/Felixo|dark')
    expect(folha()).toContain(`--marca: ${MARE.colors.accent}`)

    window.localStorage.clear()
    await abrirApp()
    await waitFor(() => expect(estado()).toBe('tema:Maré/Felixo|dark'))
    expect(folha()).toContain(`--marca: ${MARE.colors.accent}`)
  })

  it('o que está gravado é conferido de novo: tema estragado some, cor inválida cai na base', async () => {
    window.localStorage.setItem('felixo-ai-core.temas', JSON.stringify([{ ...MARE, colors: { ...MARE.colors, accent: 'red;}' } }, { nome: 'lixo' }, 7]))
    window.localStorage.setItem('felixo-ai-core.theme', 'tema:Maré/Felixo')
    const app = await abrirApp()
    expect(app.listarTemas()).toHaveLength(1)
    expect(folha()).toContain('--marca: #c084fc')
    expect(folha()).not.toContain('red;')
  })

  it('importar de novo o tema em uso atualiza a tela, sem repetir na lista', async () => {
    const app = await abrirApp()
    app.usar(MARE)
    act(() => void app.guardarTema({ ...MARE, colors: { ...MARE.colors, accent: '#ff00ff' } }))
    expect(app.listarTemas()).toHaveLength(1)
    expect(folha()).toContain('--marca: #ff00ff')
  })

  it('"Voltar ao tema padrão" tira o tema sem apagá-lo da lista', async () => {
    const app = await abrirApp()
    app.usar(PAPEL)
    principal.voltarAoPadrao()
    expect(estado()).toBe('dark|dark')
    expect(folha()).toBe('')
    expect(document.documentElement.hasAttribute('data-tema-proprio')).toBe(false)
    expect(principal.espelho.tema).toBe('dark')
    expect(app.listarTemas()).toHaveLength(1)
  })

  it('remover o tema em uso volta ao Escuro', async () => {
    const app = await abrirApp()
    app.usar(PAPEL)
    act(() => app.removerTema('tema:Papel/Felixo'))
    expect(estado()).toBe('dark|dark')
    expect(folha()).toBe('')
    expect(principal.espelho).toEqual({ tema: 'dark', temas: [] })
  })

  it('a lista tem teto, e um tema que já está nela ainda pode ser atualizado', async () => {
    const app = await abrirApp()
    for (let i = 0; i < app.TEMAS_MAXIMO; i++) expect(app.guardarTema({ ...MARE, name: `Tema ${i}` })).not.toBeNull()
    expect(app.guardarTema(PAPEL)).toBeNull()
    expect(app.guardarTema({ ...MARE, name: 'Tema 3' })).toBe('tema:Tema 3/Felixo')
  })

  it('exporta um modelo completo do que está na tela: o tema próprio ou o do app', async () => {
    const app = await abrirApp()
    expect(app.temaParaExportar('dark')).toMatchObject({ base: 'dark', colors: { accent: '#c084fc' }, terminal: { background: '#0b0f14', red: '#cc0000' } })
    expect(app.temaParaExportar('light')).toMatchObject({ base: 'light', terminal: { background: '#0b0f14' } })
    expect(app.temaParaExportar('high_contrast')).toMatchObject({ base: 'dark', colors: { accent: '#67e8f9' } })
    app.usar(PAPEL)
    expect(app.temaParaExportar('light')).toEqual(PAPEL)
  })
})
