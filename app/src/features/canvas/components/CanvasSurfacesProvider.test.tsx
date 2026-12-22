// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { useCanvasSurfaces } from '../hooks/canvas-surfaces-context'
import { CanvasSurfacesProvider } from './CanvasSurfacesProvider'

afterEach(cleanup)

describe('sidebar quando a gaveta aperta a janela', () => {
  it('recolhe sozinha, abre se a pessoa pedir e volta a recolher no próximo aperto', () => {
    window.innerWidth = 1100
    const { result } = renderHook(useCanvasSurfaces, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CanvasSurfacesProvider toolbarWidth={288}>{children}</CanvasSurfacesProvider>
      ),
    })
    expect(result.current.sidebarAutoCollapsed).toBe(false)

    act(() => result.current.reportDrawerWidth(440))
    expect(result.current.sidebarAutoCollapsed).toBe(true)
    expect(result.current.occupancy.toolbar).toBe(52)

    act(() => result.current.keepSurfaceOpen('sidebar', true))
    expect(result.current.sidebarAutoCollapsed).toBe(false)
    expect(result.current.occupancy.toolbar).toBe(288)

    act(() => result.current.reportDrawerWidth(44))
    act(() => result.current.reportDrawerWidth(440))
    expect(result.current.sidebarAutoCollapsed).toBe(true)
  })

  it('em 1008 px nada se sobrepõe, a última abertura à mão vence e tudo volta quando cabe', () => {
    window.innerWidth = 1008
    const { result } = renderHook(useCanvasSurfaces, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CanvasSurfacesProvider toolbarWidth={288}>{children}</CanvasSurfacesProvider>
      ),
    })
    const soma = () => {
      const { toolbar, panel, drawer, inspector } = result.current.occupancy
      return toolbar + panel + drawer + inspector
    }
    act(() => {
      result.current.reportInspectorWidth(288)
      result.current.reportPanelWidth(300)
      result.current.reportDrawerWidth(453)
    })
    expect(result.current).toMatchObject({ sidebarAutoCollapsed: true, inspectorAutoCollapsed: true })
    expect(soma()).toBeLessThanOrEqual(1008)

    act(() => result.current.keepSurfaceOpen('sidebar', true))
    expect(result.current).toMatchObject({ sidebarAutoCollapsed: false, inspectorAutoCollapsed: true })
    expect(soma()).toBeLessThanOrEqual(1008)

    act(() => result.current.keepSurfaceOpen('inspector', true))
    expect(result.current).toMatchObject({ sidebarAutoCollapsed: true, inspectorAutoCollapsed: false })
    expect(soma()).toBeLessThanOrEqual(1008)

    act(() => {
      window.innerWidth = 1920
      window.dispatchEvent(new Event('resize'))
    })
    expect(result.current).toMatchObject({ sidebarAutoCollapsed: false, inspectorAutoCollapsed: false })
    expect(result.current.occupancy).toMatchObject({ toolbar: 288, inspector: 288 })
  })

  it('abrir Elementos à mão vale mesmo antes de a lista pedir espaço', () => {
    window.innerWidth = 1280
    const { result } = renderHook(useCanvasSurfaces, {
      wrapper: ({ children }: { children: ReactNode }) => (
        <CanvasSurfacesProvider toolbarWidth={288}>{children}</CanvasSurfacesProvider>
      ),
    })
    act(() => {
      result.current.reportPanelWidth(300)
      result.current.reportDrawerWidth(453)
    })
    act(() => result.current.keepSurfaceOpen('inspector', true))
    act(() => result.current.reportInspectorWidth(288))
    expect(result.current.inspectorAutoCollapsed).toBe(false)
  })
})
