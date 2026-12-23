import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Edge, Node } from '@xyflow/react'

import { isKnownAgentCommand } from '../services/agent-launch-options'
import { isAgentSessionReference } from '../services/agent-session'
import {
  AUTO_CONTINUE_MAX_AGE_MS,
  RECOVERY_PROMPT,
  UPDATE_PROMPT,
  advanceResumeRun,
  interruptedAgentIds,
  isResumeRunFinished,
  isWorkMark,
  orderByDelivery,
  startResumeRun,
  workMarkPatch,
  type ResumeRun,
} from '../services/workflow-recovery'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import { useTerminalSessions } from '../terminal/terminal-session-context'

export type InterruptedAgent = { id: string; label: string }

const TICK_MS = 2000

function labelOf(node: Node | undefined, id: string): string {
  const label = (node?.data as { label?: unknown } | undefined)?.label
  return typeof label === 'string' && label.trim() ? label.trim() : id
}

/**
 * Retomada de um workflow multiagente interrompido. Mantém o ponto de
 * salvamento de cada agente no bloco (`workMark`) e, na primeira abertura com
 * o canvas pronto, separa os agentes que estavam trabalhando quando o app
 * fechou. Nada é enviado sem a pessoa pedir: `resume` manda cada um continuar,
 * em ordem de entrega e poucos por vez (ver `workflow-recovery.ts`). Quem não
 * tem conversa associada (`unlinked`) é só listado.
 */
export function useWorkflowRecovery(input: {
  ready: boolean
  /** Os restaurados do disco nesta execução, ainda sem processo (ver `terminalRunRegistry`). */
  holdable: ReadonlySet<string>
  nodesRef: RefObject<Node[]>
  /** As desta renderização, e não uma ref: o efeito do pai que a atualizaria roda depois do daqui. */
  edges: readonly Edge[]
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void
  /** Primeira abertura depois de atualizar: continua sem esperar o clique. `null` enquanto não se sabe. */
  autoContinue?: boolean | null
}) {
  const { ready, holdable, nodesRef, edges, updateNodeData, autoContinue = false } = input
  const store = useTerminalSessions()
  const [interrupted, setInterrupted] = useState<InterruptedAgent[]>([])
  const [unlinked, setUnlinked] = useState<InterruptedAgent[]>([])
  const [run, setRun] = useState<ResumeRun | null>(null)
  const [automatic, setAutomatic] = useState(false)
  const capturedRef = useRef(false)
  // Agentes cujo ponto o rastreio não pode tocar: o `idle` do respawn apagaria
  // a evidência antes de a pessoa decidir.
  const pendingRef = useRef(new Set<string>())
  // Os sem conversa: ao ganhar uma, a pessoa assumiu o agente e o ponto volta ao rastreio.
  const unlinkedRef = useRef(new Set<string>())
  const runRef = useRef<ResumeRun | null>(null)
  const autoRef = useRef(false)

  useEffect(() => {
    if (!ready) return
    if (!capturedRef.current) {
      capturedRef.current = true
      const nodes = nodesRef.current
      // Só quem veio do disco: voltar do chat reabre o canvas com os PTYs vivos, sem queda.
      const found = interruptedAgentIds(nodes)
      const ids = orderByDelivery(found.resumable.filter((id) => holdable.has(id)), edges)
      const lost = found.unlinked.filter((id) => holdable.has(id))
      pendingRef.current = new Set([...ids, ...lost])
      unlinkedRef.current = new Set(lost)
      const describe = (id: string) => ({ id, label: labelOf(nodes.find((n) => n.id === id), id) })
      if (ids.length > 0) setInterrupted(ids.map(describe))
      if (lost.length > 0) setUnlinked(lost.map(describe))
    }
    return store.subscribeAll(() => {
      const snapshots = store.getSnapshots()
      const now = Date.now()
      for (const node of nodesRef.current) {
        if (node.type !== 'terminal') continue
        const data = node.data as { command?: string; workMark?: unknown; agentSession?: unknown }
        if (unlinkedRef.current.has(node.id) && isAgentSessionReference(data.agentSession)) {
          unlinkedRef.current.delete(node.id)
          pendingRef.current.delete(node.id)
        }
        if (pendingRef.current.has(node.id) || !isKnownAgentCommand(data.command)) continue
        const activity = snapshots[node.id]?.activity
        const patch = activity ? workMarkPatch(activity, data.workMark, now) : null
        if (patch) updateNodeData(node.id, patch)
      }
    })
  }, [ready, holdable, store, nodesRef, edges, updateNodeData])

  const finishRun = useCallback((finished: ResumeRun) => {
    const skipped = finished.order.filter((id) => finished.entries[id].phase === 'skipped')
    for (const id of skipped) pendingRef.current.add(id)
    runRef.current = null
    setRun(null)
    // Fica no aviso quem não recebeu e quem nem entrou nesta rodada.
    setInterrupted((current) => current.filter((agent) => skipped.includes(agent.id) || !finished.order.includes(agent.id)))
  }, [])

  const running = run !== null
  useEffect(() => {
    if (!running) return
    const tick = () => {
      const current = runRef.current
      if (!current) return
      const snapshots = store.getSnapshots()
      const activities = Object.fromEntries(current.order.map((id) => [id, snapshots[id]?.activity]))
      const step = advanceResumeRun(current, activities, Date.now())
      runRef.current = step.run
      for (const id of step.send) {
        pendingRef.current.delete(id)
        void store
          .sendText(id, toSubmittedTerminalText(autoRef.current ? UPDATE_PROMPT : RECOVERY_PROMPT), { kind: 'collaboration' })
          .then((result) => {
            const latest = runRef.current
            if (result.delivered || !latest) return
            pendingRef.current.add(id)
            runRef.current = { ...latest, entries: { ...latest.entries, [id]: { phase: 'skipped' } } }
          })
      }
      if (isResumeRunFinished(step.run)) finishRun(step.run)
      else setRun(step.run)
    }
    tick()
    const timer = setInterval(tick, TICK_MS)
    const unsubscribe = store.subscribeAll(tick)
    return () => {
      clearInterval(timer)
      unsubscribe()
    }
  }, [running, store, finishRun])

  const start = useCallback((ids: string[], auto: boolean) => {
    if (runRef.current || ids.length === 0) return
    autoRef.current = auto
    setAutomatic(auto)
    const started = startResumeRun(ids, Date.now())
    runRef.current = started
    setRun(started)
  }, [])

  const resume = useCallback(() => {
    start(interrupted.map((agent) => agent.id), false)
  }, [interrupted, start])

  // Uma vez por abertura, e só com quem trabalhava há pouco: o resto fica no aviso, para a pessoa decidir.
  const triedRef = useRef(false)
  useEffect(() => {
    if (!autoContinue || triedRef.current || interrupted.length === 0) return
    triedRef.current = true
    const since = Date.now() - AUTO_CONTINUE_MAX_AGE_MS
    const marks = new Map(nodesRef.current.map((node) => [node.id, node.data.workMark]))
    const recent = interrupted.map((agent) => agent.id).filter((id) => {
      const mark = marks.get(id)
      return isWorkMark(mark) && mark.at >= since
    })
    start(recent, true)
  }, [autoContinue, interrupted, nodesRef, start])

  const dismiss = useCallback(() => {
    // Quem já voltou ao rastreio tem um ponto novo, que não é deste aviso.
    for (const { id } of [...interrupted, ...unlinked]) {
      if (pendingRef.current.delete(id)) updateNodeData(id, { workMark: undefined })
    }
    unlinkedRef.current.clear()
    setInterrupted([])
    setUnlinked([])
  }, [interrupted, unlinked, updateNodeData])

  return { interrupted, unlinked, run, automatic, resume, dismiss }
}
