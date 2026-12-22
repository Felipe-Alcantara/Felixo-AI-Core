// @vitest-environment jsdom
import { act, cleanup, fireEvent, renderHook, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useCanvasSurfaces } from '../../hooks/canvas-surfaces-context'
import { PANEL_MIN_WIDTH, SIDEBAR_RAIL_WIDTH } from '../../services/canvas-surfaces'
import { CanvasSurfacesProvider } from '../CanvasSurfacesProvider'
import { CanvasPanel } from './CanvasPanel'

afterEach(cleanup)

/** Monta o Source Control ao lado de uma gaveta que pede 440 px e de Elementos aberta. */
function abrirComGaveta(largura: number) {
  window.innerWidth = largura
  const { result } = renderHook(useCanvasSurfaces, {
    wrapper: ({ children }: { children: ReactNode }) => (
      <CanvasSurfacesProvider toolbarWidth={240}>
        {children}
        <CanvasPanel title="Source Control" panelId="git" variant="workspace" onClose={() => {}}>
          conteúdo
        </CanvasPanel>
      </CanvasSurfacesProvider>
    ),
  })
  act(() => {
    result.current.reportInspectorWidth(288)
    result.current.reportDrawerWidth(440)
  })
  // Abrir uma ferramenta pela sidebar, com a gaveta aberta, expande a sidebar à mão.
  act(() => result.current.keepSurfaceOpen('sidebar', true))
  const painel = screen.getByRole('region', { name: 'Source Control' })
  return {
    esquerda: parseFloat(painel.style.left),
    largura: parseFloat(painel.style.width),
    gaveta: result.current.occupancy.drawer,
  }
}

describe('arrasto da borda do painel', () => {
  it('avisa as superfícies do começo até soltar, também se o painel fechar no meio', () => {
    let fechado = false
    const { result, rerender } = renderHook(useCanvasSurfaces, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CanvasSurfacesProvider toolbarWidth={240}>
          {children}
          {!fechado && <CanvasPanel title="Arquivos" panelId="arquivos" onClose={() => {}}>conteúdo</CanvasPanel>}
        </CanvasSurfacesProvider>
      ),
    })
    const borda = () => screen.getByRole('separator', { name: 'Redimensionar painel Arquivos' })
    expect(result.current.surfaceDragging).toBe(false)

    fireEvent.mouseDown(borda(), { clientX: 400 })
    expect(result.current.surfaceDragging).toBe(true)
    fireEvent.mouseUp(document)
    expect(result.current.surfaceDragging).toBe(false)

    fireEvent.mouseDown(borda(), { clientX: 400 })
    fechado = true
    rerender()
    expect(result.current.surfaceDragging).toBe(false)
  })
})

describe('painel de ferramenta com a gaveta do terminal aberta', () => {
  it('em 768 px avança sobre a sidebar em vez de ir para baixo da gaveta, sem perder o piso nem cobrir o trilho', () => {
    const painel = abrirComGaveta(768)
    expect(painel.largura).toBeGreaterThanOrEqual(PANEL_MIN_WIDTH)
    expect(painel.esquerda + painel.largura).toBeLessThanOrEqual(768 - painel.gaveta)
    expect(painel.esquerda).toBeGreaterThanOrEqual(SIDEBAR_RAIL_WIDTH)
  })

  it('em 1280 px divide o espaço com a gaveta sem sair do lugar ao lado da sidebar', () => {
    const painel = abrirComGaveta(1280)
    expect(painel.esquerda).toBe(256)
    expect(painel.largura).toBeGreaterThanOrEqual(PANEL_MIN_WIDTH)
    expect(painel.esquerda + painel.largura).toBeLessThanOrEqual(1280 - painel.gaveta)
  })
})
