import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Node } from '@xyflow/react'

import { answerInputRequest, deliverLateAnswer, sendBlocker } from '../components/tools/canvas-write-agent-requests'
import { setAgentPermission } from '../services/agent-permissions'
import { useAutoAcceptGranted } from './useAutoAcceptGranted'

import { useProviderSwitchRequests } from '../../chat/hooks/useProviderSwitchRequests'
import type { ProviderSwitchRespondResult } from '../../chat/types'
import {
  buildApprovalQueue,
  runApprovalAction,
  sameBlockedTerminals,
  selectPermissionBlocked,
  type ApprovalActionResult,
  type ApprovalItem,
  type ApprovalTransport,
} from '../services/approval-queue'
import { AGENT_SCHEDULE_CHANGED, announceAgentScheduleChange, type AgentScheduleNotice } from '../services/agent-schedule'
import { readAgentLaunchPreferences } from '../services/agent-launch-preferences'
import { reportActionFailure } from '../services/canvas-persistence-status'
import { orchestratedAgentReportsCost } from '../services/orchestrated-agents'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import { useSessionSnapshotsSelector, useTerminalSessions } from '../terminal/terminal-session-context'
import type {
  CanvasAgentInputRequest,
  CanvasAgentLaunchRequest,
  CanvasAgentLaunchTask,
  CanvasAgentQuestion,
  CanvasAgentScriptRequest,
  CanvasGithubRequest,
  CanvasNodeData,
  CanvasRoutineRequest,
  CanvasSystemRequest,
} from '../types'
import { translate } from '../../i18n/i18n-store'

const NO_SCHEDULER = { ok: false, get message() {
  return translate('agentes.aprov.semAgendador')
} }

/** O que só precisa do preload; o que depende do terminal entra dentro do hook. */
const transport: Omit<ApprovalTransport, 'showTerminal' | 'terminalActivity' | 'sendPrompt' | 'decideWrite'> = {
  grant: ({ agente, acao }) => setAgentPermission(agente, [acao], true),
  respondDecision: (params) =>
    window.felixo?.cli?.respondProviderSwitch?.(params) ??
    Promise.resolve<ProviderSwitchRespondResult>({
      ok: false,
      message: translate('agentes.aprov.semTroca'),
    }),
  answerQuestion: async (params) =>
    (await window.felixo?.canvas?.answerQuestion?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semPergunta'),
    },
  decideScript: async (params) =>
    (await window.felixo?.canvas?.decideAgentScript?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semScripts'),
    },
  decideRoutine: async (params) =>
    (await window.felixo?.canvas?.decideRoutineRequest?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semRotinas'),
    },
  decideSystem: async (params) =>
    (await window.felixo?.canvas?.decideSystemRequest?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semSistema'),
    },
  decideGithub: async (params) =>
    (await window.felixo?.canvas?.decideGithubRequest?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semGithub'),
    },
  decideLaunch: async (params) =>
    (await window.felixo?.canvas?.decideAgentLaunch?.(params)) ?? {
      ok: false,
      message: translate('agentes.aprov.semAgentes'),
    },
  confirmSchedule: async (noticeId) => (await window.felixo?.agentSchedule?.confirm(noticeId)) ?? NO_SCHEDULER,
  dismissSchedule: async (noticeId) => (await window.felixo?.agentSchedule?.dismiss(noticeId)) ?? NO_SCHEDULER,
}

/**
 * Fila única do que espera a pessoa: decisões do orquestrador e das CLIs
 * (troca de provedor, teto de custo, permissão), perguntas de agente, pedidos
 * dos agentes (inclusive escrever numa nota e digitar em outro terminal),
 * permissões anunciadas pelo terminal e avisos do agendador. Só consome as fontes
 * que já existem; quem decide é o processo principal (ou a própria CLI, na tela do
 * terminal). O que a pessoa já liberou é atendido aqui sem virar aviso.
 */
export function useApprovalQueue({
  onOpenAgents,
  nodes = [],
  onOpenTerminal,
}: {
  /** Abre os terminais de um pedido de agentes aceito (o canvas é quem cria os blocos). */
  onOpenAgents?: (tasks: CanvasAgentLaunchTask[], cwd: string) => Promise<void>
  /** Blocos do canvas: dão nome aos terminais da fila. */
  nodes?: Node<CanvasNodeData>[]
  /** Leva a pessoa ao terminal que pede permissão. */
  onOpenTerminal?: (nodeId: string) => void
} = {}) {
  const switches = useProviderSwitchRequests()
  const [questions, setQuestions] = useState<CanvasAgentQuestion[]>([])
  const [launches, setLaunches] = useState<CanvasAgentLaunchRequest[]>([])
  const [writes, setWrites] = useState<CanvasAgentInputRequest[]>([])
  const [scripts, setScripts] = useState<CanvasAgentScriptRequest[]>([])
  const [routines, setRoutines] = useState<CanvasRoutineRequest[]>([])
  const [systemChanges, setSystemChanges] = useState<CanvasSystemRequest[]>([])
  const [githubRequests, setGithubRequests] = useState<CanvasGithubRequest[]>([])
  const [schedules, setSchedules] = useState<AgentScheduleNotice[]>([])
  const store = useTerminalSessions()
  const blocked = useSessionSnapshotsSelector(selectPermissionBlocked, sameBlockedTerminals)
  const mountedRef = useRef(true)

  const loadQuestions = useCallback(async () => {
    const result = await window.felixo?.canvas?.listQuestions?.()
    if (mountedRef.current && result?.ok) setQuestions(result.requests ?? [])
  }, [])

  const loadLaunches = useCallback(async () => {
    const result = await window.felixo?.canvas?.listAgentLaunches?.()
    if (mountedRef.current && result?.ok) setLaunches(result.requests ?? [])
  }, [])

  const loadWrites = useCallback(async () => {
    const result = await window.felixo?.canvas?.listWriteRequests?.()
    if (mountedRef.current && result?.ok) setWrites(result.requests ?? [])
  }, [])

  const loadRoutines = useCallback(async () => {
    const result = await window.felixo?.canvas?.listRoutineRequests?.()
    if (mountedRef.current && result?.ok) setRoutines(result.requests ?? [])
  }, [])

  const loadSystemChanges = useCallback(async () => {
    const result = await window.felixo?.canvas?.listSystemRequests?.()
    if (mountedRef.current && result?.ok) setSystemChanges(result.requests ?? [])
  }, [])

  const loadScripts = useCallback(async () => {
    const result = await window.felixo?.canvas?.listAgentScripts?.()
    if (mountedRef.current && result?.ok) setScripts(result.requests ?? [])
  }, [])

  const loadGithub = useCallback(async () => {
    const result = await window.felixo?.canvas?.listGithubRequests?.()
    if (mountedRef.current && result?.ok) setGithubRequests(result.requests ?? [])
  }, [])

  const loadSchedules = useCallback(async () => {
    const result = await window.felixo?.agentSchedule?.pending()
    if (mountedRef.current && result?.ok) setSchedules(result.notices ?? [])
  }, [])

  useEffect(() => {
    mountedRef.current = true
    void loadQuestions().catch(() => {})
    void loadLaunches().catch(() => {})
    void loadWrites().catch(() => {})
    void loadScripts().catch(() => {})
    void loadRoutines().catch(() => {})
    void loadSystemChanges().catch(() => {})
    void loadGithub().catch(() => {})
    void loadSchedules().catch(() => {})
    const refreshSchedules = () => void loadSchedules().catch(() => {})
    const unsubscribeSchedules = window.felixo?.agentSchedule?.onDue?.(refreshSchedules)
    // Respondido no aviso da tela (`AgentScheduleNotice`), sai daqui também.
    window.addEventListener(AGENT_SCHEDULE_CHANGED, refreshSchedules)
    const unsubscribeGithub = window.felixo?.canvas?.onGithubRequests?.((data) => setGithubRequests(data.requests ?? []))
    const unsubscribeScripts = window.felixo?.canvas?.onAgentScripts?.((data) => setScripts(data.requests ?? []))
    const unsubscribeRoutines = window.felixo?.canvas?.onRoutineRequests?.((data) => setRoutines(data.requests ?? []))
    const unsubscribeSystem = window.felixo?.canvas?.onSystemRequests?.((data) => setSystemChanges(data.requests ?? []))
    const unsubscribe = window.felixo?.canvas?.onQuestions?.((data) => setQuestions(data.requests ?? []))
    const unsubscribeWrites = window.felixo?.canvas?.onWriteRequests?.((data) => setWrites(data.requests ?? []))
    const unsubscribeLaunches = window.felixo?.canvas?.onAgentLaunches?.((data) => setLaunches(data.requests ?? []))
    return () => {
      mountedRef.current = false
      unsubscribe?.()
      unsubscribeLaunches?.()
      unsubscribeWrites?.()
      unsubscribeScripts?.()
      unsubscribeRoutines?.()
      unsubscribeSystem?.()
      unsubscribeGithub?.()
      unsubscribeSchedules?.()
      window.removeEventListener(AGENT_SCHEDULE_CHANGED, refreshSchedules)
    }
  }, [loadQuestions, loadLaunches, loadWrites, loadScripts, loadRoutines, loadSystemChanges, loadGithub, loadSchedules])

  // O comando do agente já tinha desistido de esperar: sem isto ele só saberia da resposta se perguntasse de novo.
  useEffect(
    () =>
      window.felixo?.canvas?.onRequestAnswered?.((answer) => {
        if (sendBlocker(store.getSnapshot(answer.nodeId)?.activity)) return
        void deliverLateAnswer(store, answer).catch(() => {})
      }),
    [store],
  )

  const pendingLaunches = useAutoAcceptGranted(launches, async (request) => {
    if (!onOpenAgents) return false
    const result = await window.felixo?.canvas?.decideAgentLaunch?.({ id: request.id, aceitar: true, automatico: true })
    if (!result?.ok || !result.abrir?.length) return false
    // O main já resolveu o pedido: sem os terminais, só a barra de status pode contar.
    await onOpenAgents(result.abrir, request.origem).catch(() =>
      reportActionFailure(`agentes:${request.id}`, translate('agentes.aprov.aceitoSemTerminais')),
    )
    return true
  })
  const pendingWrites = useAutoAcceptGranted(writes, async (request) => {
    // Digitar por cima de uma permissão ou de um terminal parado: aí é a pessoa quem vê.
    if (request.acao === 'canvas-enviar' && sendBlocker(store.getSnapshot(request.idDoElemento)?.activity)) return false
    return (await answerInputRequest(store, request, true, true)).error === null
  })

  const items = useMemo(() => {
    const labels = new Map(
      nodes
        .filter((node) => node.type === 'terminal')
        .map((node) => [node.id, node.data.label || node.data.command || node.id]),
    )
    return buildApprovalQueue({
      decisions: switches.requests,
      questions,
      launches: pendingLaunches,
      writes: pendingWrites,
      nodes,
      agentReportsCost: orchestratedAgentReportsCost(readAgentLaunchPreferences()),
      scripts,
      routines,
      systemChanges,
      github: githubRequests,
      // Sessão sem bloco no canvas não tem para onde levar a pessoa.
      terminals: blocked.flatMap((terminal) => {
        const label = labels.get(terminal.nodeId)
        return label ? [{ ...terminal, label }] : []
      }),
      schedules: schedules.map((notice) => ({ ...notice, label: labels.get(notice.nodeId) })),
    })
  }, [switches.requests, questions, pendingLaunches, pendingWrites, scripts, routines, systemChanges, githubRequests, nodes, blocked, schedules])

  const { dismiss } = switches
  const act = useCallback(
    async (item: ApprovalItem, actionId: string, reason?: string) => {
      const result = await runApprovalAction(item, actionId, {
        ...transport,
        showTerminal: (nodeId) => onOpenTerminal?.(nodeId),
        decideWrite: async (request, aceito) => {
          const blocker = aceito && request.acao === 'canvas-enviar' ? sendBlocker(store.getSnapshot(request.idDoElemento)?.activity) : null
          return blocker ? { error: blocker } : answerInputRequest(store, request, aceito)
        },
        terminalActivity: (nodeId) => store.getSnapshot(nodeId)?.activity,
        sendPrompt: async (nodeId, prompt) => {
          const sent = await store
            .sendText(nodeId, toSubmittedTerminalText(prompt), { kind: 'manual-prompt' })
            .then((delivery) => delivery.delivered, () => false)
          // O aviso já foi consumido e o item some: resta a barra de status para avisar.
          if (!sent) reportActionFailure(`agendamento:${nodeId}`, translate('agentes.aprov.agendadoNaoChegou'))
          return sent
        },
      }, reason).catch((): ApprovalActionResult => ({
        ok: false,
        message: translate('agentes.pergunta.falhaResponder'),
      }))
      if (item.source === 'question') void loadQuestions().catch(() => {})
      else if (item.source === 'launch') void loadLaunches().catch(() => {})
      else if (item.source === 'write') void loadWrites().catch(() => {})
      else if (item.source === 'script') void loadScripts().catch(() => {})
      else if (item.source === 'routine') void loadRoutines().catch(() => {})
      else if (item.source === 'system') void loadSystemChanges().catch(() => {})
      else if (item.source === 'github') void loadGithub().catch(() => {})
      else if (item.source === 'schedule') announceAgentScheduleChange(item.nodeId ?? '')
      else if (result.stale) dismiss(item.requestId)
      if (result.opened && onOpenAgents) {
        // O main já resolveu o pedido: se os terminais não nascerem, a pessoa precisa saber.
        try {
          await onOpenAgents(result.opened.tasks, result.opened.cwd)
        } catch {
          return { ok: false, message: translate('agentes.aprov.aceitoSemTerminais') }
        }
      }
      return result
    },
    [dismiss, loadQuestions, loadLaunches, loadWrites, loadScripts, loadRoutines, loadSystemChanges, loadGithub, loadSchedules, onOpenAgents, onOpenTerminal, store],
  )

  return { items, act }
}
