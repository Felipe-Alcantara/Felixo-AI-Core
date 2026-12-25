import { describe, expect, it } from 'vitest'
import type { CanvasFlowNode } from '../hooks/useCanvasPersistence'
import { presetLaunchBlocks } from './preset-launch-blocks'

const node = (id: string, type: string, data: Record<string, unknown> = {}) =>
  ({ id, type, data, position: { x: 0, y: 0 } }) as unknown as CanvasFlowNode

describe('presetLaunchBlocks', () => {
  it('deixa grupos de fora e nomeia cada bloco, com o arquivo só no bloco de arquivo', () => {
    expect(
      presetLaunchBlocks([
        node('g', 'group'),
        node('n', 'note'),
        node('f', 'file', { fileName: 'a.md', filePath: 'docs/a.md' }),
      ]),
    ).toEqual([
      { id: 'n', type: 'note', label: 'note' },
      { id: 'f', type: 'file', label: 'a.md', fileName: 'a.md', filePath: 'docs/a.md' },
    ])
  })
})
