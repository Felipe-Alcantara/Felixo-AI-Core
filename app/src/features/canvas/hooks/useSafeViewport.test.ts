// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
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
