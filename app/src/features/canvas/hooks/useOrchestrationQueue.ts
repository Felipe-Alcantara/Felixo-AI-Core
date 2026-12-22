import { useCallback, useEffect, useMemo, useRef } from 'react'

import { countOccupiedSlots, deriveTaskState, listOrchestrationBatches } from '../services/orchestration-batch'
import { useSessionSnapshotsSelector } from '../terminal/terminal-session-context'
import type { SessionSnapshot } from '../terminal/terminal-session-api'
import type { OrchestrationTask } from '../types'

/** Quanto a fila espera antes de usar uma vaga: o "ocioso" de uma CLI oscila no meio do turno. */
export const QUEUE_SETTLE_MS = 10_000

type Live = Record<string, Pick<SessionSnapshot, 'activity' | 'exitCode' | 'submitted'>>

function sameLive(previous: Live, next: Live): boolean {
  const keys = Object.keys(previous)
  if (keys.length !== Object.keys(next).length) return false
  return keys.every(
    (key) =>
      next[key]?.activity === previous[key].activity &&
      next[key]?.exitCode === previous[key].exitCode &&
      next[key]?.submitted === previous[key].submitted,
  )
}

/**
 * Anda os lotes do orquestrador com o painel aberto ou fechado: grava no grupo
 * o estado que o terminal mostra e, onde a pessoa autorizou, pede para abrir as
 * que esperam quando há vaga. Precisa ficar montado no canvas.
 */
export function useOrchestrationQueue({
  nodes,
  onPatchTask,
  onOpenWaiting,
}: {
  nodes: readonly { id: string; type?: string; data?: unknown }[]
  onPatchTask: (groupId: string, taskId: string, patch: Partial<Omit<OrchestrationTask, 'id'>>) => void
  /** Abre no grupo o que os tetos deixarem das tasks que esperam. */
  onOpenWaiting: (groupId: string) => Promise<void>
}): void {
  const batches = useMemo(() => listOrchestrationBatches(nodes), [nodes])
  const terminalIds = useMemo(
    () => batches.flatMap((batch) => batch.orchestration.tasks.flatMap((task) => (task.terminalId ? [task.terminalId] : []))),
    [batches],
  )
  const select = useCallback(
    (snapshots: Record<string, SessionSnapshot>) => {
      const live: Live = {}
      for (const id of terminalIds) {
        const snapshot = snapshots[id]
        if (snapshot) live[id] = { activity: snapshot.activity, exitCode: snapshot.exitCode, submitted: snapshot.submitted }
      }
      return live
    },
    [terminalIds],
  )
  const live = useSessionSnapshotsSelector(select, sameLive)

  // A atividade do terminal só existe com o app aberto: grava o que ela mostra, para valer depois de reiniciar.
  useEffect(() => {
    for (const { groupId, orchestration } of batches) {
      for (const task of orchestration.tasks) {
        const snapshot = task.terminalId ? live[task.terminalId] : undefined
        const derived = deriveTaskState(task, snapshot?.activity, snapshot?.exitCode, snapshot?.submitted)
        if (derived.state === task.state && (!derived.worked || task.worked === true)) continue
        onPatchTask(groupId, task.id, { state: derived.state, ...(derived.worked ? { worked: true } : {}) })
      }
    }
  }, [batches, live, onPatchTask])

  // Uma linha por lote que pode andar; muda quando muda a fila ou a ocupação dele.
  const queueKey = batches
    .flatMap(({ groupId, orchestration }) => {
      const waiting = orchestration.tasks.filter((task) => task.state === 'waiting').length
      return orchestration.autoOpen && waiting ? [`${groupId} ${waiting} ${countOccupiedSlots(orchestration.tasks)}`] : []
    })
    .join('\n')
  const openRef = useRef(onOpenWaiting)
  const openingRef = useRef(new Set<string>())
  useEffect(() => {
    openRef.current = onOpenWaiting
  }, [onOpenWaiting])
  useEffect(() => {
    if (!queueKey) return
    const timer = setTimeout(() => {
      for (const line of queueKey.split('\n')) {
        const [groupId] = line.split(' ')
        // Uma abertura por vez em cada lote: a anterior ainda pode estar preparando os terminais.
        if (openingRef.current.has(groupId)) continue
        openingRef.current.add(groupId)
        void openRef
          .current(groupId)
          .catch(() => {})
          .finally(() => openingRef.current.delete(groupId))
      }
    }, QUEUE_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [queueKey])
}
