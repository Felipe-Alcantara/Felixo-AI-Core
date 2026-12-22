// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useSafeViewport } from './useSafeViewport'

afterEach(cleanup)

function areaUtil(containerRight: number) {
  window.innerWidth = 900
  const container = document.createElement('div')
  container.getBoundingClientRect = () => new DOMRect(0, 0, containerRight, 655)
  return renderHook(() => useSafeViewport({
    flowContainerRef: { current: container },
    flowInstanceRef: { current: null },
    occupancy: { toolbar: 52, panel: 260, drawer: 320, inspector: 0 },
    reduceMotion: false,
  })).result.current.getSafeCanvasScreenRect()
}

describe('área útil com a gaveta aberta', () => {
  it('gaveta ao lado do canvas não é descontada duas vezes', () => {
    expect(areaUtil(580)).toMatchObject({ left: 328, right: 580 })
  })

  it('gaveta flutuando sobre o canvas em janela estreita sai da área útil', () => {
    expect(areaUtil(900)).toMatchObject({ left: 328, right: 580 })
  })
})

describe('animação ao enquadrar', () => {
  it.each([
    { reduceMotion: false, fit: 240, bounds: 320 },
    { reduceMotion: true, fit: 0, bounds: 0 },
  ])('com reduceMotion=$reduceMotion, Enquadrar usa $fit ms e o enquadramento do Organizar $bounds ms', ({ reduceMotion, fit, bounds }) => {
    const flow = {
      screenToFlowPosition: (position: { x: number; y: number }) => position,
      setCenter: vi.fn(),
      fitView: vi.fn(),
      fitBounds: vi.fn(),
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      setViewport: vi.fn(),
    }
    const { result } = renderHook(() => useSafeViewport({
      flowContainerRef: { current: null },
      flowInstanceRef: { current: flow },
      occupancy: { toolbar: 52, panel: 0, drawer: 0, inspector: 0 },
      reduceMotion,
    }))
    const area = { x: 0, y: 0, width: 100, height: 100 }

    result.current.fitCanvasViewSafely(240)
    result.current.fitBoundsSafely(area, 320)

    expect(flow.fitView).toHaveBeenCalledWith({ padding: 0.15, duration: fit })
    expect(flow.fitBounds).toHaveBeenCalledWith(area, { padding: 0.1, duration: bounds })
  })
})
