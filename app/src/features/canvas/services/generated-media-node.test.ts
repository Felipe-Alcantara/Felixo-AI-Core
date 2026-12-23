import { describe, expect, it } from 'vitest'
import type { Node } from '@xyflow/react'
import { judgeCanvasRemoval } from './canvas-removal-guard'
import { generatedMediaNode } from './generated-media-node'

const artifact = {
  kind: 'generated-media' as const,
  path: '/dados/generated-media/terminal-1/voz.mp3',
  name: 'voz.mp3',
  mimeType: 'audio/mpeg',
  size: 9,
  agentNodeId: 'terminal-1',
}
const size = { width: 320, height: 260 }
const block = (id: string, x: number, y: number, extra: Partial<Node> = {}): Node => ({
  id,
  type: 'terminal',
  position: { x, y },
  width: 500,
  height: 300,
  data: {},
  ...extra,
})

describe('generatedMediaNode', () => {
  it('nasce temporário, com o caminho do arquivo, à direita do agente que o gerou', () => {
    const { data, position } = generatedMediaNode([block('terminal-1', 1000, 400)], artifact, size)
    expect(data).toEqual({ filePath: artifact.path, fileLabel: 'voz.mp3', label: 'voz.mp3', temporary: true })
    expect(position).toEqual({ x: 1532, y: 400 })
  })

  it('imagem que um agente gerou: ao lado dele, com modelo e custo', () => {
    const image = { kind: 'generated-image' as const, path: '/dados/a.png', name: 'a.png', mimeType: 'image/png', size: 9, model: 'acme/pincel', cost: 0.0385, temporary: true, agentNodeId: 'terminal-1' }
    const { data, position } = generatedMediaNode([block('terminal-1', 1000, 400)], image, size)
    expect(data).toEqual({
      filePath: '/dados/a.png',
      fileLabel: 'a.png',
      label: 'a.png',
      fileKind: 'image',
      image: { kind: 'generated-image', mimeType: 'image/png', model: 'acme/pincel', cost: 0.0385, temporary: true },
    })
    expect(position).toEqual({ x: 1532, y: 400 })
  })

  it('agente dentro de um grupo: o bloco fica ao lado do grupo', () => {
    const group = block('g', 100, 100, { type: 'group', width: 800, height: 600 })
    const agent = block('terminal-1', 20, 40, { parentId: 'g' })
    expect(generatedMediaNode([group, agent], artifact, size).position).toEqual({ x: 932, y: 100 })
  })

  it('remover o bloco avisa que o arquivo de áudio ou vídeo sai do disco', () => {
    const verdict = judgeCanvasRemoval([{ id: 'f', type: 'file', data: { temporary: true } }], {
      locked: false,
      isLiveTerminal: () => false,
    })
    expect((verdict as { confirmMessage: string }).confirmMessage).toContain(
      '1 áudio ou vídeo temporário: o arquivo será apagado do disco.',
    )
  })
})
