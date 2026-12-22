import type { Node } from '@xyflow/react'
import type { CanvasMediaArtifact } from '../types'
import { findFreeNodePositionNearNode } from './node-geometry'

/** Bloco de um áudio ou vídeo que um agente gerou: temporário, ao lado de quem o gerou. */
export function generatedMediaNode(
  nodes: Node[],
  artifact: CanvasMediaArtifact,
  size: { width: number; height: number },
) {
  const agent = nodes.find((node) => node.id === artifact.agentNodeId)
  return {
    data: { filePath: artifact.path, fileLabel: artifact.name, label: artifact.name, temporary: true },
    // Dentro de um grupo, a posição é relativa a ele: quem serve de vizinho é o grupo.
    position: findFreeNodePositionNearNode(nodes, agent?.parentId ?? artifact.agentNodeId, size),
  }
}
