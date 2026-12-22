// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { ReactFlowProvider } from '@xyflow/react'
import type { ComponentType } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DrawingNode } from './DrawingNode'
import { instalarShimsDeLayout } from '../../shared/test-support/jsdom-shims'

instalarShimsDeLayout()

const Bloco = DrawingNode as unknown as ComponentType<{ id: string; data: Record<string, unknown> }>

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('desenho com o canvas afastado', () => {
  it('o traço é guardado nas medidas do bloco, não nas da tela', () => {
    const onDataChange = vi.fn()
    const { container } = render(
      <ReactFlowProvider>
        <Bloco id="d" data={{ onDataChange }} />
      </ReactFlowProvider>,
    )
    const svg = container.querySelector('svg.touch-none') as SVGSVGElement
    // Canvas a 50%: os 400 px do desenho ocupam 200 px na tela, a partir de (100, 50).
    Object.defineProperty(svg, 'clientWidth', { value: 400 })
    svg.setPointerCapture = () => {}
    vi.spyOn(svg, 'getBoundingClientRect').mockReturnValue({ left: 100, top: 50, width: 200, height: 150 } as DOMRect)

    fireEvent.pointerDown(svg, { button: 0, clientX: 110, clientY: 60 })
    fireEvent.pointerMove(svg, { clientX: 150, clientY: 80 })
    fireEvent.pointerUp(svg, { clientX: 150, clientY: 80 })

    expect(JSON.parse(onDataChange.mock.calls.at(-1)![1].strokes)[0].d).toBe('M 20 20 L 100 60')
  })
})
