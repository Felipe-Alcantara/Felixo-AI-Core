import { useCallback, useEffect, useRef, useState } from 'react'
import type { Node } from '@xyflow/react'
import {
  deleteCanvasNode,
  loadCanvasNodes,
  saveCanvasNode,
} from '../services/canvas-storage'
import { createDebouncedSaveQueue } from '../services/debounced-save-queue'
import { normalizeLoaded } from '../services/cloud-session-state'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import type { CanvasNodeData, CanvasNodeType, PersistedCanvasNode } from '../types'

/** A React Flow node whose `data` is typed as the canvas' own node data. */
export type CanvasFlowNode = Node<CanvasNodeData>

const SAVE_DEBOUNCE_MS = 400

/**
 * Loads persisted canvas nodes once into local state and persists changes
 * (position/size/data) with a short debounce, so dragging a node doesn't write
 * on every frame. Owns the nodes state so the view never needs to sync the
 * loaded data through an effect.
 */
export function useCanvasPersistence() {
  const [nodes, setNodes] = useState<CanvasFlowNode[]>([])
  const [hydrated, setHydrated] = useState(false)
  /** A leitura do disco falhou: o canvas vazio não significa "sem blocos salvos". */
  const [loadFailed, setLoadFailed] = useState(false)
  const [saveQueue] = useState(() =>
    createDebouncedSaveQueue<CanvasFlowNode>(
      (_id, node) => void saveCanvasNode(toPersistedNode(node)),
      SAVE_DEBOUNCE_MS,
    ),
  )
  const latestNodesRef = useRef(nodes)
  useEffect(() => {
    latestNodesRef.current = nodes
  }, [nodes])
  /** O canvas está saindo (Chat, recarregar, fechar o app). */
  const leavingRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    leavingRef.current = false

    void loadCanvasNodes().then(({ nodes: persisted, failed }) => {
      if (cancelled) {
        return
      }
      setLoadFailed(failed)

      // A ordem carregada vira índice explícito antes de qualquer outra coisa.
      // Sem isso, um canvas que nunca foi reordenado volta na ordem de
      // `updated_at`: arrastar um bloco reescreve a linha dele, e no próximo
      // início ele aparece no fim do dock — com outro `#N` e, agora, em outra
      // célula do Organizar. O primeiro carregamento congela a ordem que
      // existe; a partir daí ela é identidade, não efeito colateral de salvar.
      const sorted = sortByOrderIndex(persisted)
      const loaded = withOrderIndex(sorted)
      loaded.forEach((node, index) => {
        if (sorted[index] !== node) {
          void saveCanvasNode(node)
        }
      })
      setNodes(loaded.map(toFlowNode))
      setHydrated(true)
    })

    // Sair da tela (trocar para o Chat, recarregar, fechar o app) grava o que
    // ainda esperava o debounce em vez de descartar a última mudança. Os blocos
    // entregam as deles DEPOIS disto (o React limpa o pai antes dos filhos, e a
    // captura no `pagehide` vem antes dos ouvintes deles): ver `persistNodeDataOnLeave`.
    const leave = () => {
      leavingRef.current = true
      saveQueue.flush()
    }
    window.addEventListener('pagehide', leave, true)

    return () => {
      cancelled = true
      window.removeEventListener('pagehide', leave, true)
      leave()
    }
  }, [saveQueue])

  // Um pedido de escrita confirmado já foi persistido pelo processo principal
  // quando este evento chega — só falta o nó vivo (React) saber. Qualquer
  // save pendente daquele mesmo nó (posição arrastada, por exemplo) carrega
  // o `data` de ANTES da escrita do agente; sem cancelar, ele dispararia
  // depois e sobrescreveria a escrita com o texto velho.
  useEffect(() => {
    return window.felixo?.canvas?.onNodeUpdated(({ id, data }) => {
      saveQueue.cancel(id)
      setNodes((current) =>
        current.map((node) => (node.id === id ? { ...node, data: { ...node.data, ...data } } : node)),
      )
    })
  }, [saveQueue])

  const persistNode = useCallback(
    (node: CanvasFlowNode) => saveQueue.schedule(node.id, node),
    [saveQueue],
  )

  /**
   * Última entrega de um bloco com gravação própria em espera. Na saída do canvas
   * o atualizador do `setNodes` não roda mais, então grava direto, sobre o último
   * estado renderizado. Com o canvas vivo não faz nada: inclusive quando só o
   * bloco fecha, para não recriar no disco o que acabou de ser excluído.
   */
  const persistNodeDataOnLeave = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      if (!leavingRef.current) return
      latestNodesRef.current = latestNodesRef.current.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, ...patch } } : node,
      )
      const changed = latestNodesRef.current.find((node) => node.id === nodeId)
      if (!changed) return
      // Pela fila, para substituir um save mais antigo do mesmo bloco.
      saveQueue.schedule(nodeId, changed)
      saveQueue.flush()
    },
    [saveQueue],
  )

  const removeNode = useCallback(
    (nodeId: string) => {
      saveQueue.cancel(nodeId)
      void deleteCanvasNode(nodeId)
    },
    [saveQueue],
  )

  const cancelPendingSaves = useCallback(() => saveQueue.cancelAll(), [saveQueue])

  return {
    nodes,
    setNodes,
    hydrated,
    loadFailed,
    persistNode,
    persistNodeDataOnLeave,
    removeNode,
    cancelPendingSaves,
  }
}

/**
 * Restores the user's dock ordering (see `OrderedNodeData`). The backend lists
 * nodes by `updated_at`, so persisted order drifts every time a node is saved
 * — the stored `data.orderIndex` is the only stable source of truth. Nodes
 * without one (created before the feature, or never reordered) keep their
 * relative load order and sit after the explicitly ordered ones.
 */
export function sortByOrderIndex(
  nodes: readonly PersistedCanvasNode[],
): PersistedCanvasNode[] {
  return nodes
    .map((node, loadedAt) => ({ node, loadedAt }))
    .sort((left, right) => {
      const leftOrder = left.node.data?.orderIndex
      const rightOrder = right.node.data?.orderIndex
      const leftHas = typeof leftOrder === 'number'
      const rightHas = typeof rightOrder === 'number'

      if (leftHas && rightHas && leftOrder !== rightOrder) {
        return leftOrder - rightOrder
      }
      if (leftHas !== rightHas) {
        return leftHas ? -1 : 1
      }
      return left.loadedAt - right.loadedAt
    })
    .map((entry) => entry.node)
}

/**
 * Carimba em cada bloco o índice que ele ocupa na lista, quando ele ainda não
 * tem esse índice ou tem outro. Devolve o mesmo objeto para quem já está certo,
 * para que quem chama consiga distinguir o que precisa ser gravado.
 */
export function withOrderIndex(
  nodes: readonly PersistedCanvasNode[],
): PersistedCanvasNode[] {
  return nodes.map((node, index) =>
    node.data?.orderIndex === index
      ? node
      : { ...node, data: { ...node.data, orderIndex: index } },
  )
}

/**
 * Dados de um cartão "Agente na nuvem" ao reabrir: só os campos genéricos de
 * bloco (nome, ordem, moldura) e os `cloud*` já normalizados. O cartão nunca
 * reabre "disparando" (o processo morreu com o app e a sessão pode ou não ter
 * sido criada; I9 do spec), e nada de outro tipo de bloco, nem campo solto
 * incoerente com o status, atravessa.
 */
function loadCloudSessionData(raw: CanvasNodeData): CanvasNodeData {
  const { label, orderIndex, frameColor } = raw ?? {}
  return {
    ...(label === undefined ? {} : { label }),
    ...(orderIndex === undefined ? {} : { orderIndex }),
    ...(frameColor === undefined ? {} : { frameColor }),
    ...normalizeLoaded(raw),
  }
}

export function toFlowNode(node: PersistedCanvasNode): CanvasFlowNode {
  // Só o Excalidraw: o mínimo dele subiu, e um bloco gravado menor continuaria com o menu cortado.
  const min = node.type === 'excalidrawDrawing' ? NODE_MIN_SIZE.excalidrawDrawing : { width: 0, height: 0 }
  return {
    id: node.id,
    type: node.type,
    position: node.position,
    data: node.type === 'cloud-session' ? loadCloudSessionData(node.data) : node.data,
    // Restore group membership; children are clamped to the group bounds.
    ...(node.parentId
      ? { parentId: node.parentId, extent: 'parent' as const }
      : {}),
    ...(node.width && node.height
      ? { width: Math.max(node.width, min.width), height: Math.max(node.height, min.height) }
      : {}),
  }
}

export function toPersistedNode(node: CanvasFlowNode): PersistedCanvasNode {
  return {
    id: node.id,
    type: (node.type ?? 'note') as CanvasNodeType,
    parentId: node.parentId ?? null,
    position: node.position,
    width: node.width ?? null,
    height: node.height ?? null,
    data: stripFunctions(node.data as Record<string, unknown>),
  }
}

/** Persisted data must be plain JSON; drop injected callbacks like onTextChange. */
/** Data keys that are transient (computed at creation/render), never persisted. */
const TRANSIENT_DATA_KEYS = new Set<string>([
  'initialTextReady',
  'handoffText',
  'contextWithoutRequest',
  'apiFirstRequest',
  'initialTextIsHandoff',
  'resumeAgentSession',
  'restartContext',
  // Ticket da cadeia: vale uma vez, no primeiro spawn. Persistido, um reload
  // tentaria reusá-lo; sem ele, o bloco reabre como spawn comum na mesma conta.
  'chainTicket',
  // Escolha da faixa de retomada (lista ou conversa nova): vale para esta
  // execução. Gravada, o próximo reload decidiria sozinho com a escolha de
  // ontem em vez de mostrar à pessoa por que a retomada não é exata.
  'resumeChoice',
  // Plano e faixa são derivados a cada render do próprio `data`; gravados,
  // ficariam velhos assim que conta, pasta ou conversa mudassem.
  'resumePlan',
  'resumeBanner',
  'resumeCliVersion',
  'resumeVersionPending',
  // A pasta da worktree é conferida no disco a cada abertura.
  'worktreeRemoved',
  // Lista de projetos do canvas injetada nos blocos "Agente na nuvem" e
  // "Tarefas Notion": mudaria com os projetos, então nunca é gravada junto.
  'cloudProjects',
  'canvasProjects',
  // Bloco de conversa do Claude por chave: a lista de contas é lida ao vivo.
  'apiAccounts',
  // Terminais abertos, a quem o bloco Diagrama pode pedir o desenho: também lidos ao vivo.
  'agents',
])

function stripFunctions(data: Record<string, unknown>): CanvasNodeData {
  const clean: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(data ?? {})) {
    if (typeof value === 'function' || TRANSIENT_DATA_KEYS.has(key)) continue
    if (key === 'lastPromptInsertion' && value && typeof value === 'object') {
      // A live snapshot contains the body for the terminal/details runtime;
      // persisted canvas data keeps only safe provenance fields.
      const metadata = Object.fromEntries(
        Object.entries(value as Record<string, unknown>).filter(([name]) => name !== 'content'),
      ) as Record<string, unknown>
      clean[key] = {
        ...metadata,
        ...(Array.isArray(metadata.combinedNames)
          ? { combinedNames: [...metadata.combinedNames] }
          : {}),
      }
      continue
    }
    clean[key] = value
  }

  return clean as CanvasNodeData
}
