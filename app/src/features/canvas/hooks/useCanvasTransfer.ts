import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react'
import type { Edge, Node } from '@xyflow/react'
import { toFlowNode, toPersistedNode } from './useCanvasPersistence'
import {
  clearCanvas,
  exportCanvasBundle,
  importCanvasBundle,
  validateCanvasBundle,
} from '../services/canvas-storage'
import { allowWholeCanvasReplace } from '../services/canvas-removal-guard'
import { clearArchivedOutput } from '../terminal/terminal-output-archive'
import type { PersistedCanvasEdge } from '../types'

function toPersistedEdge(edge: Edge): PersistedCanvasEdge {
  return { id: edge.id, source: edge.source, target: edge.target }
}

function toFlowEdge(edge: PersistedCanvasEdge): Edge {
  return { id: edge.id, source: edge.source, target: edge.target }
}

type TerminalSessionsStore = { clear: () => void }

type OpenedFile = { name: string } & ({ content: string } | { error: string })

type UseCanvasTransferOptions = {
  nodes: Node[]
  edges: Edge[]
  store: TerminalSessionsStore
  cancelPendingSaves: () => void
  persistNode: (node: Node) => void
  setNodes: (updater: (current: Node[]) => Node[]) => void
  setEdges: (updater: (current: Edge[]) => Edge[]) => void
  onReset: () => void
  /** Canvas travado: Limpar e importar recusam (apagam todos os blocos). */
  locked?: boolean
  /** Canvas carregado: só então dá para importar o arquivo aberto pelo sistema. */
  ready?: boolean
}

/**
 * Owns the "whole canvas" bulk operations — clear, export (.fxcanvas) and
 * import — plus the busy flags that gate them. Extracted from CanvasView so
 * the view itself only wires callbacks to the toolbar, instead of also
 * containing the file dialogs / confirm prompts / bundle (de)serialization.
 */
export function useCanvasTransfer({
  nodes,
  edges,
  store,
  cancelPendingSaves,
  persistNode,
  setNodes,
  setEdges,
  onReset,
  locked = false,
  ready = false,
}: UseCanvasTransferOptions) {
  const [isClearing, setIsClearing] = useState(false)
  const [isTransferring, setIsTransferring] = useState(false)
  const [canvasRevision, setCanvasRevision] = useState(0)
  const [isConfirmingClear, setIsConfirmingClear] = useState(false)

  const requestClear = useCallback(() => {
    if (!allowWholeCanvasReplace(locked, (message) => window.alert(message))) return
    setIsConfirmingClear(true)
  }, [locked])

  const cancelClear = useCallback(() => setIsConfirmingClear(false), [])

  const clearAll = useCallback(async (deleteTerminalHistory: boolean) => {
    setIsConfirmingClear(false)
    if (!allowWholeCanvasReplace(locked, (message) => window.alert(message))) return

    setIsClearing(true)
    cancelPendingSaves()
    const result = await clearCanvas()

    if (!result.ok) {
      setIsClearing(false)
      window.alert(result.message ?? translate('blocos.transfer.falhaLimpar'))
      return
    }

    store.clear()
    onReset()
    setNodes(() => [])
    setEdges(() => [])
    // Só depois de encerrar os terminais: vivos, eles voltariam a escrever.
    const history = deleteTerminalHistory ? await clearArchivedOutput() : undefined
    setIsClearing(false)
    if (history && !history.ok) window.alert(history.message)
  }, [cancelPendingSaves, locked, onReset, setEdges, setNodes, store])

  const exportAll = useCallback(async (options: { includeTerminalOutput?: boolean } = {}) => {
    setIsTransferring(true)
    const result = await exportCanvasBundle(
      nodes.map(toPersistedNode),
      edges.map(toPersistedEdge),
      options,
    )

    if (!result.ok || !result.bundle) {
      setIsTransferring(false)
      window.alert(result.message ?? translate('blocos.transfer.falhaExportar'))
      return
    }

    let saveResult
    try {
      saveResult = await window.felixo?.files?.saveTextFile({
        defaultPath: `felixo-canvas-${new Date().toISOString().slice(0, 10)}.fxcanvas`,
        content: JSON.stringify(result.bundle, null, 2),
        filters: [{ name: translate('blocos.transfer.canvasFelixo'), extensions: ['fxcanvas'] }],
      })
    } catch (error) {
      setIsTransferring(false)
      window.alert(error instanceof Error ? error.message : translate('blocos.transfer.falhaExportarCurto'))
      return
    }
    setIsTransferring(false)

    if (saveResult && !saveResult.ok && !saveResult.canceled) {
      window.alert(saveResult.message ?? translate('blocos.transfer.falhaSalvar'))
    }
  }, [edges, nodes])

  const importContent = useCallback(
    async (content: string, question: string) => {
      setIsTransferring(true)
      const validation = await validateCanvasBundle(content)
      setIsTransferring(false)
      if (!validation.ok) {
        window.alert(validation.message ?? translate('blocos.transfer.invalido'))
        return
      }
      if (
        !window.confirm(translate('blocos.transfer.substituir', { pergunta: question }))
      ) {
        return
      }

      setIsTransferring(true)
      cancelPendingSaves()
      const result = await importCanvasBundle(content)
      setIsTransferring(false)
      if (!result.ok || !result.nodes || !result.edges) {
        nodes.forEach(persistNode)
        window.alert(result.message ?? translate('blocos.transfer.falhaImportar'))
        return
      }

      store.clear()
      onReset()
      setNodes(() => result.nodes!.map(toFlowNode))
      setEdges(() => result.edges!.map(toFlowEdge))
      setCanvasRevision((revision) => revision + 1)
    },
    [cancelPendingSaves, nodes, onReset, persistNode, setEdges, setNodes, store],
  )

  const importFile = useCallback(
    async (event: ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0]
      event.target.value = ''
      if (!file) {
        return
      }
      if (!allowWholeCanvasReplace(locked, (message) => window.alert(message))) return
      if (file.size > 60 * 1024 * 1024) {
        window.alert(translate('blocos.transfer.grande'))
        return
      }
      setIsTransferring(true)
      let content: string
      try {
        content = await file.text()
      } catch {
        setIsTransferring(false)
        window.alert(translate('blocos.transfer.falhaLer'))
        return
      }
      await importContent(content, translate('blocos.transfer.importarEste'))
    },
    [importContent, locked],
  )

  // Duplo clique num `.fxcanvas`: o main guarda o arquivo até o canvas pedir.
  const importOpenedRef = useRef<(opened: OpenedFile) => void>(() => {})
  useEffect(() => {
    importOpenedRef.current = (opened) => {
      if (!allowWholeCanvasReplace(locked, (message) => window.alert(message))) return
      if ('error' in opened) {
        window.alert(opened.error)
        return
      }
      void importContent(opened.content, translate('blocos.transfer.importarArquivo', { nome: opened.name }))
    }
  }, [importContent, locked])
  useEffect(() => {
    const bridge = window.felixo?.fileOpen
    if (!ready || !bridge) return
    const openPending = () =>
      void bridge.getPending().then((opened) => opened && importOpenedRef.current(opened))
    openPending()
    return bridge.onOpened(openPending)
  }, [ready])

  return {
    isClearing,
    isTransferring,
    isBusy: isClearing || isTransferring,
    canvasRevision,
    isConfirmingClear,
    requestClear,
    cancelClear,
    clearAll,
    exportAll,
    importFile,
  }
}
