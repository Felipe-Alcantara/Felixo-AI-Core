import { useI18n } from '../../i18n/useI18n'
import { memo, Suspense, useCallback, useEffect, useMemo, useRef } from 'react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import {
  Handle,
  Position,
  NodeResizer,
  useReactFlow,
  type NodeProps,
} from '@xyflow/react'
import { Loader2 } from 'lucide-react'
import { NodeHeader } from './NodeHeader'
import { BlockErrorBoundary } from './BlockErrorBoundary'
import { lazyRecarregavel } from './lazy-recarregavel'
import type { ExcalidrawDrawingNodeData } from '../types'
import type { ExcalidrawScene } from './ExcalidrawCanvas'
import { sceneToPersist } from './excalidraw-scene'

/**
 * Data carried by an Excalidraw drawing node. `onDataChange` is injected by
 * CanvasView so scene edits flow back into canvas state and storage.
 */
type ExcalidrawDrawingNodeDataWithHandler = ExcalidrawDrawingNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<ExcalidrawDrawingNodeData>) => void
  /** Grava direto quando o canvas inteiro está saindo; com ele vivo não faz nada. */
  onLeaveDataChange?: (nodeId: string, patch: Partial<ExcalidrawDrawingNodeData>) => void
}

// Só baixa/executa `@excalidraw/excalidraw` quando este node é montado de
// verdade — o mesmo padrão de code-splitting de `canvas-tool-loaders.tsx`,
// aplicado a um node do canvas em vez de um painel lateral.
const excalidrawCanvas = lazyRecarregavel(() => import('./ExcalidrawCanvas'))

const SCENE_SAVE_DEBOUNCE_MS = 600

function parseScene(raw: string | undefined): ExcalidrawScene | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === 'object' && 'elements' in parsed) {
      return parsed as ExcalidrawScene
    }
    return null
  } catch {
    return null
  }
}

/**
 * Modo avançado do desenho no canvas: o Excalidraw de verdade (formas, texto,
 * setas, cores), lazy-loaded — pro custo de bundle/CPU só existir pra quem
 * escolhe abrir este node, nunca pra quem usa só o node leve ('drawing').
 */
function ExcalidrawDrawingNodeComponent({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const nodeData = (data ?? {}) as ExcalidrawDrawingNodeDataWithHandler
  const onDataChange = nodeData.onDataChange
  const initialScene = useMemo(() => parseScene(nodeData.scene), [nodeData.scene])
  const saveTimer = useRef<number | undefined>(undefined)
  const { deleteElements } = useReactFlow()

  // A cena que o bloco já tem gravada: o `onChange` do Excalidraw também dispara
  // sem edição (a cada atualização do componente), e gravar de novo a mesma cena
  // reiniciava o ciclo uma vez por segundo. Fica numa ref sincronizada por efeito
  // para o callback agendado comparar com o valor de agora, não o de quando foi
  // agendado.
  const savedSceneRef = useRef(nodeData.scene)
  useEffect(() => {
    savedSceneRef.current = nodeData.scene
  }, [nodeData.scene])

  /** Cena que ainda espera o debounce; sai pelo timer ou, no desmonte, na hora. */
  const pendingSceneRef = useRef<ExcalidrawScene | null>(null)
  const onDataChangeRef = useRef(onDataChange)
  const onLeaveDataChangeRef = useRef(nodeData.onLeaveDataChange)
  useEffect(() => {
    onDataChangeRef.current = onDataChange
    onLeaveDataChangeRef.current = nodeData.onLeaveDataChange
  }, [onDataChange, nodeData.onLeaveDataChange])

  const commitScene = useCallback(
    (scene: ExcalidrawScene) => {
      const next = sceneToPersist(scene, savedSceneRef.current)
      if (next === null) return
      // Antes de o estado voltar do canvas: um segundo `onChange` na espera não regrava.
      savedSceneRef.current = next
      onDataChangeRef.current?.(id, { scene: next })
      onLeaveDataChangeRef.current?.(id, { scene: next })
    },
    [id],
  )

  const handleSceneChange = useCallback(
    (scene: ExcalidrawScene) => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      pendingSceneRef.current = scene
      saveTimer.current = window.setTimeout(() => {
        saveTimer.current = undefined
        pendingSceneRef.current = null
        commitScene(scene)
      }, SCENE_SAVE_DEBOUNCE_MS)
    },
    [commitScene],
  )

  // Sair não pode deixar o timer vivo nem levar o último traço junto: fechar o
  // bloco ou ir para o Chat desmonta; fechar o app só dispara `pagehide`.
  useEffect(() => {
    const flushScene = () => {
      if (saveTimer.current) window.clearTimeout(saveTimer.current)
      saveTimer.current = undefined
      const pending = pendingSceneRef.current
      pendingSceneRef.current = null
      if (pending) commitScene(pending)
    }
    window.addEventListener('pagehide', flushScene)
    return () => {
      window.removeEventListener('pagehide', flushScene)
      flushScene()
    }
  }, [commitScene])

  return (
    <div className="felixo-canvas-card felixo-canvas-card-excalidraw flex h-full w-full flex-col overflow-hidden rounded-lg border border-zinc-700 bg-white shadow-xl">
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE.excalidrawDrawing.width}
        minHeight={NODE_MIN_SIZE.excalidrawDrawing.height}
      />
      <Handle type="target" position={Position.Left} />
      <NodeHeader
        editableValue={nodeData.label ?? ''}
        placeholder={t('blocos.desenho.excalidraw')}
        onTitleChange={(label) => onDataChange?.(id, { label })}
        className="bg-zinc-800 text-zinc-100"
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      />

      <div className="min-h-0 flex-1">
        <BlockErrorBoundary rotulo={t('blocos.erroBloco.excalidraw')} aoTentarDeNovo={excalidrawCanvas.renovar}>
          {() => {
            const Canvas = excalidrawCanvas.atual()
            return (
              <Suspense
                fallback={
                  <div className="flex h-full w-full items-center justify-center gap-2 bg-zinc-900 text-sm text-zinc-400">
                    <Loader2 size={16} className="animate-spin" />
                    {t('blocos.desenho.carregando')}
                  </div>
                }
              >
                <Canvas initialScene={initialScene} onSceneChange={handleSceneChange} />
              </Suspense>
            )
          }}
        </BlockErrorBoundary>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export const ExcalidrawDrawingNode = memo(ExcalidrawDrawingNodeComponent)
