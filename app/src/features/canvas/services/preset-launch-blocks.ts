import type { PresetLaunchBlock } from '../components/PresetLaunchDialog'
import type { CanvasFlowNode } from '../hooks/useCanvasPersistence'

/** Os blocos que uma entrada "bloco do canvas" de um preset pode escolher (grupo fica de fora). */
export function presetLaunchBlocks(nodes: CanvasFlowNode[]): PresetLaunchBlock[] {
  return nodes.flatMap((node) =>
    node.type && node.type !== 'group'
      ? [{
          id: node.id,
          type: node.type,
          label: String(node.data.label || node.data.fileLabel || node.data.fileName || node.type),
          ...(node.type === 'file' ? { fileName: node.data.fileName as string | undefined, filePath: node.data.filePath as string | undefined } : {}),
        }]
      : [],
  )
}
