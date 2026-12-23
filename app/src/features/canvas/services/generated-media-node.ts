import type { Node } from '@xyflow/react'
import type { CanvasImageArtifact, CanvasMediaArtifact } from '../types'
import { findFreeNodePositionNearNode } from './node-geometry'

/** Dados do bloco de uma imagem gerada: o arquivo e o que se sabe da geração (descrição, modelo, custo). */
export function imageNodeData(artifact: CanvasImageArtifact) {
  return {
    filePath: artifact.path,
    fileLabel: artifact.name,
    label: artifact.name,
    fileKind: 'image' as const,
    image: {
      kind: artifact.kind,
      mimeType: artifact.mimeType,
      ...(artifact.prompt ? { prompt: artifact.prompt } : {}),
      ...(artifact.model ? { model: artifact.model } : {}),
      ...(artifact.createdAt ? { createdAt: artifact.createdAt } : {}),
      ...(typeof artifact.cost === 'number' ? { cost: artifact.cost } : {}),
      ...(artifact.requestId ? { requestId: artifact.requestId } : {}),
      ...(typeof artifact.temporary === 'boolean' ? { temporary: artifact.temporary } : {}),
    },
  }
}

/** Bloco de um áudio, vídeo ou imagem que um agente gerou: temporário, ao lado de quem o gerou. */
export function generatedMediaNode(
  nodes: Node[],
  artifact: CanvasMediaArtifact | CanvasImageArtifact,
  size: { width: number; height: number },
) {
  const agent = nodes.find((node) => node.id === artifact.agentNodeId)
  return {
    data:
      artifact.kind === 'generated-media'
        ? { filePath: artifact.path, fileLabel: artifact.name, label: artifact.name, temporary: true }
        : imageNodeData(artifact),
    // Dentro de um grupo, a posição é relativa a ele: quem serve de vizinho é o grupo.
    position: findFreeNodePositionNearNode(nodes, agent?.parentId ?? artifact.agentNodeId ?? '', size),
  }
}
