// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CanvasZoomPill } from './CanvasZoomPill'

const camera = vi.hoisted(() => ({ zoomIn: vi.fn(), zoomOut: vi.fn() }))

vi.mock('@xyflow/react', () => ({
  useReactFlow: () => camera,
  Panel: ({ children }: { children: ReactNode }) => children,
}))

describe('animação do zoom na pílula', () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it.each([
    { reduceMotion: false, duration: 180 },
    { reduceMotion: true, duration: 0 },
  ])('com reduceMotion=$reduceMotion, os dois botões usam $duration ms', ({ reduceMotion, duration }) => {
    render(
      <CanvasZoomPill
        zoomPercent={100}
        locked={false}
        onLockedChange={() => {}}
        onFit={() => {}}
        reduceMotion={reduceMotion}
      />,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Reduzir zoom' }))
    fireEvent.click(screen.getByRole('button', { name: 'Aumentar zoom' }))

    expect(camera.zoomOut).toHaveBeenCalledWith({ duration })
    expect(camera.zoomIn).toHaveBeenCalledWith({ duration })
  })
})
