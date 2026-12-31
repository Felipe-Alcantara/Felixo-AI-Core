import { useEffect, type RefObject } from 'react'
import type { Node } from '@xyflow/react'
import type { CanvasImageArtifact, CanvasNodeType } from '../types'
import { generatedMediaNode } from '../services/generated-media-node'
import { getDefaultNodeSize } from '../services/node-geometry'

type Options = {
  /** Só depois de carregar: o que chegou antes (ou com o canvas fechado) espera no preload. */
  ready: boolean
  nodesRef: RefObject<Node[]>
  addNode: (type: CanvasNodeType, data?: Record<string, unknown>, position?: { x: number; y: number }) => string
  addImageNode: (artifact: CanvasImageArtifact) => string
}

/** Imagem, áudio e vídeo gerados viram bloco assim que o processo principal avisa. */
export function useGeneratedMediaNodes({ ready, nodesRef, addNode, addImageNode }: Options): void {
  useEffect(() => {
    if (!ready) return
    const unsubscribe = window.felixo?.canvas?.onImageGenerated?.((artifact) => {
      if (!artifact?.path) return
      if (artifact.kind !== 'generated-media' && !artifact.agentNodeId) {
        addImageNode(artifact)
        return
      }
      // Quem gerou foi um agente, enquanto a pessoa faz outra coisa: não muda a seleção nem a câmera.
      const media = generatedMediaNode(nodesRef.current, artifact, getDefaultNodeSize('file', window.innerWidth))
      const id = addNode('file', media.data, media.position)
      // Vários guardados chegam juntos: o próximo não pode cair em cima deste.
      nodesRef.current = [...nodesRef.current, { id, type: 'file', ...media }]
    })
    return () => unsubscribe?.()
  }, [addImageNode, addNode, nodesRef, ready])
}
