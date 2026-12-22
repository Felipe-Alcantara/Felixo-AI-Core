import { useCallback, type RefObject } from 'react'
import type { Edge, Node } from '@xyflow/react'
import { judgeCanvasRemoval } from '../services/canvas-removal-guard'
import type { useTerminalSessions } from '../terminal/terminal-session-context'

/** O "pode apagar?" do React Flow: trava do canvas, terminal vivo e limpeza ou importação em andamento. */
export function useBeforeDelete({
  busyRef,
  locked,
  store,
}: {
  busyRef: RefObject<boolean>
  locked: boolean
  store: ReturnType<typeof useTerminalSessions>
}) {
  return useCallback(
    async ({ nodes: doomed }: { nodes: Node[]; edges: Edge[] }) => {
      // Limpar ou importar em andamento: o overlay segura o ponteiro, e o Delete espera também.
      if (busyRef.current) return false
      const verdict = judgeCanvasRemoval(doomed, {
        locked,
        isLiveTerminal: (nodeId) => {
          const activity = store.getSnapshot(nodeId)?.activity
          return activity !== undefined && activity !== 'exited' && activity !== 'error'
        },
      })
      if (!verdict.allow) return false
      return verdict.confirmMessage ? window.confirm(verdict.confirmMessage) : true
    },
    [busyRef, locked, store],
  )
}
