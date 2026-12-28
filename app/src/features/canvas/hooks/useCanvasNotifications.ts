import { useCallback, useEffect, useRef, useState } from 'react'
import { reportActionFailure } from '../services/canvas-persistence-status'
import type { Node } from '@xyflow/react'
import { useSessionSnapshotsSelector, type useTerminalSessions } from '../terminal/terminal-session-context'
import type { SessionSnapshot } from '../terminal/terminal-session-api'
import {
  findNewNotificationIds,
  getActionRequiredNodeIds,
  sameIdSet,
} from '../terminal/session-notifications'
import {
  appendCanvasNotifications,
  clearReadCanvasNotifications,
  markAllCanvasNotificationsRead,
  markCanvasNotificationRead,
  removeCanvasNotification,
  type CanvasNotification,
} from '../terminal/canvas-notifications'
import {
  readNotificationHistory,
  saveNotificationHistory,
} from '../services/notification-history-storage'
import {
  onNotificationPreferencesChanged,
  readNotificationPreferences,
  saveNotificationPreferences,
  toggleMuted,
  type NotificationSound,
  type SystemNotificationPreferences,
} from '../services/notification-preferences'
import {
  DESKTOP_ATTENTION_BATCH_MS,
  planDesktopAttention,
  type DesktopAttentionItem,
} from '../services/desktop-attention'
import { notificationCategory } from '../terminal/notification-category'
import type { CanvasNodeData } from '../types'
import { translate } from '../../i18n/i18n-store'

/** Quanto o agente precisa seguir trabalhando para o pedido de resposta dele contar como atendido. */
const ANSWERED_SETTLE_MS = 3000

/** Voltou a trabalhar, dito pela própria CLI (OSC 7501): a leitura da tela oscila e não serve para isto. */
const resumedWork = (snapshot: SessionSnapshot | undefined) =>
  snapshot?.statusSource === 'osc7501' && snapshot.activity === 'working'

type CanvasNotificationsOptions = {
  /** O canvas já leu os blocos do disco. */
  hydrated: boolean
  /**
   * A leitura dos blocos falhou: a lista vazia não diz quais terminais existem,
   * então o histórico não pode ser podado contra ela.
   */
  loadFailed?: boolean
  nodes: Node<CanvasNodeData>[]
  store: ReturnType<typeof useTerminalSessions>
}

/**
 * Notificações dos agentes do canvas: o histórico (persistido), o som, e a
 * regra de quando um agente que ficou aguardando vira notificação nova —
 * sem repetir o mesmo pedido depois que a pessoa já o consumiu.
 */
export function useCanvasNotifications({
  hydrated,
  loadFailed = false,
  nodes,
  store,
}: CanvasNotificationsOptions) {
  // Só o conjunto de blocos que pedem ação re-renderiza o CanvasView; o resto
  // dos snapshots é lido do store na hora em que o efeito precisa.
  const selectActionable = useCallback(
    (snapshots: Record<string, SessionSnapshot>) => getActionRequiredNodeIds(nodes, snapshots),
    [nodes],
  )
  const actionableNotificationIds = useSessionSnapshotsSelector(selectActionable, sameIdSet)
  const [notificationHistory, setNotificationHistory] = useState<CanvasNotification[]>(
    () => readNotificationHistory(),
  )
  const [notificationSound, setNotificationSound] = useState<NotificationSound>(() => {
    const { volume, lastVolume } = readNotificationPreferences()
    return { volume, lastVolume }
  })
  const notificationVolume = notificationSound.volume
  const notificationSoundOn = notificationVolume > 0
  const [systemNotifications, setSystemNotifications] = useState<SystemNotificationPreferences>(
    () => readNotificationPreferences().system,
  )
  const systemNotificationsRef = useRef(systemNotifications)
  const nodesRef = useRef(nodes)
  const attentionQueueRef = useRef<DesktopAttentionItem[]>([])
  const attentionTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  // Restored ids carry their original sequence numbers; resume past the highest
  // one so a new notification can never reuse an id still in the history.
  const notificationSequenceRef = useRef(
    notificationHistory.reduce((highest, notification) => {
      const sequence = Number(notification.id.split(':').pop())
      return Number.isFinite(sequence) ? Math.max(highest, sequence + 1) : highest
    }, 0),
  )
  const notificationAudioRef = useRef<HTMLAudioElement | null>(null)
  const previousNotificationIdsRef = useRef<ReadonlySet<string>>(new Set())
  // O limite de avisos: um por agente, com o pedido do turno, até a pessoa ver ou
  // mandar outro. Seeded from the restored unread items so an agent that is still
  // idle after a reload doesn't produce a second notification for the same turn.
  const activeNotificationPromptsRef = useRef(
    new Map(
      notificationHistory
        .filter((notification) => notification.readAt === null)
        .map((notification) => [notification.nodeId, notification.snapshot.lastPrompt]),
    ),
  )
  const acknowledgedNotificationPromptsRef = useRef(new Map<string, string | undefined>())
  const notificationIdsInitializedRef = useRef(false)

  useEffect(() => {
    // Caminho relativo, não absoluto: o app empacotado carrega o renderer via
    // file://, onde um "/sounds/…" resolveria para a raiz do disco em vez da
    // pasta do app (mesmo motivo do `base: './'` em vite.config.ts) — o som
    // falhava silenciosamente porque o catch abaixo engole o erro de load.
    const audio = new Audio('./sounds/notification.mp3')
    audio.preload = 'auto'
    notificationAudioRef.current = audio
    return () => {
      audio.pause()
      audio.src = ''
      notificationAudioRef.current = null
    }
  }, [])

  const playNotificationSound = useCallback(() => {
    const audio = notificationAudioRef.current
    if (!audio) return
    audio.currentTime = 0
    void audio.play().catch(() => {
      // O Chromium bloqueia o áudio até a pessoa interagir com o app: sem aviso ela liga o som e não sabe por que não toca.
      reportActionFailure('som-notificacao', translate('agentes.avisos.somBloqueado'))
    })
  }, [])

  useEffect(
    () =>
      onNotificationPreferencesChanged(({ volume, lastVolume, system }) => {
        setNotificationSound({ volume, lastVolume })
        setSystemNotifications(system)
      }),
    [],
  )

  useEffect(() => {
    systemNotificationsRef.current = systemNotifications
    nodesRef.current = nodes
  })

  useEffect(
    () => () => {
      if (attentionTimerRef.current) clearTimeout(attentionTimerRef.current)
    },
    [],
  )

  // Reconciles history against the live canvas once on load: notifications
  // left over from a node deleted in a previous session (or restored from
  // storage before this node ever existed) would otherwise keep counting
  // toward the badge forever, since the panel already hides anything whose
  // node isn't a live terminal.
  const historyReconciledRef = useRef(false)
  useEffect(() => {
    if (!hydrated || loadFailed || historyReconciledRef.current) return
    historyReconciledRef.current = true

    const liveTerminalIds = new Set(
      nodes.filter((node) => node.type === 'terminal').map((node) => node.id),
    )
    setNotificationHistory((current) =>
      current.filter((notification) => liveTerminalIds.has(notification.nodeId)),
    )
  }, [hydrated, loadFailed, nodes])

  useEffect(() => {
    if (!hydrated) return

    const sessionSnapshots = store.getSnapshots()
    const acknowledgements = acknowledgedNotificationPromptsRef.current
    for (const [nodeId, promptAtAcknowledgement] of acknowledgements) {
      const snapshot = sessionSnapshots[nodeId]
      // A new submitted prompt starts a new agent turn. Terminal redraws and
      // opening the drawer keep lastPrompt unchanged, so they cannot recreate
      // a notification the user has already consumed. Com o estado anunciado
      // (OSC 7501) não há redesenho que engane: voltar a trabalhar é novidade.
      if (!snapshot || resumedWork(snapshot) || snapshot.lastPrompt !== promptAtAcknowledgement) {
        acknowledgements.delete(nodeId)
      }
    }
    // Aviso não lido não pode engolir o turno seguinte (ex.: a permissão pedida depois de "Terminou").
    const alerted = activeNotificationPromptsRef.current
    for (const [nodeId, promptAtAlert] of alerted) {
      const prompt = sessionSnapshots[nodeId]?.lastPrompt
      if (prompt !== undefined && prompt !== promptAtAlert) alerted.delete(nodeId)
    }

    const previousIds = previousNotificationIdsRef.current
    previousNotificationIdsRef.current = actionableNotificationIds
    if (!notificationIdsInitializedRef.current) {
      notificationIdsInitializedRef.current = true
      return
    }
    const newIds = findNewNotificationIds(previousIds, actionableNotificationIds).filter(
      (nodeId) =>
        !alerted.has(nodeId) && !acknowledgements.has(nodeId),
    )
    if (newIds.length === 0) return

    const sequenceStart = notificationSequenceRef.current
    notificationSequenceRef.current += newIds.length
    newIds.forEach((nodeId) => alerted.set(nodeId, sessionSnapshots[nodeId]?.lastPrompt))
    setNotificationHistory((current) =>
      appendCanvasNotifications(
        current,
        newIds,
        sessionSnapshots,
        sequenceStart,
      ).notifications,
    )

    // Aviso do sistema: junta quem avisou dentro da mesma janela curta e só
    // decide (foco, preferências) na hora de enviar.
    if (window.felixo?.desktopAttention && systemNotificationsRef.current.enabled) {
      for (const nodeId of newIds) {
        const snapshot = sessionSnapshots[nodeId]
        if (!snapshot) continue
        const data = nodesRef.current.find((node) => node.id === nodeId)?.data
        attentionQueueRef.current.push({
          nodeId,
          label: String(data?.label || data?.command || nodeId),
          category: notificationCategory(snapshot),
          workedMs: snapshot.workingSince === undefined ? undefined : Date.now() - snapshot.workingSince,
        })
      }
      attentionTimerRef.current ??= setTimeout(() => {
        attentionTimerRef.current = null
        const items = attentionQueueRef.current.splice(0)
        const plan = planDesktopAttention(items, systemNotificationsRef.current, document.hasFocus())
        if (plan) void window.felixo?.desktopAttention?.notify(plan).catch(() => {})
      }, DESKTOP_ATTENTION_BATCH_MS)
    }

    if (notificationSoundOn) playNotificationSound()
  }, [actionableNotificationIds, hydrated, notificationSoundOn, playNotificationSound, store])

  // Respondido no próprio terminal, o "precisa de resposta" já foi resolvido: não fica aceso esperando ser lido.
  useEffect(() => {
    const answered = () =>
      notificationHistory.filter(
        (notification) =>
          notification.readAt === null &&
          notificationCategory(notification.snapshot) === 'needs-response' &&
          resumedWork(store.getSnapshot(notification.nodeId)),
      )
    if (answered().length === 0) return undefined
    const timer = setTimeout(() => {
      for (const { id, nodeId } of answered()) {
        activeNotificationPromptsRef.current.delete(nodeId)
        setNotificationHistory((current) => markCanvasNotificationRead(current, id))
      }
    }, ANSWERED_SETTLE_MS)
    return () => clearTimeout(timer)
  }, [actionableNotificationIds, notificationHistory, store])

  useEffect(() => {
    if (notificationAudioRef.current) {
      notificationAudioRef.current.volume = notificationVolume
    }
    saveNotificationPreferences({
      ...notificationSound,
      system: systemNotifications,
    })
  }, [notificationSound, notificationVolume, systemNotifications])

  useEffect(() => {
    saveNotificationHistory(notificationHistory)
  }, [notificationHistory])

  // Consumir um agente é sempre a mesma coisa, venha de onde vier: o pedido
  // atual dele deixa de ser novidade. Guardar o `lastPrompt` do turno impede
  // que o mesmo pedido volte a notificar (um redesenho da tela não muda o
  // prompt), enquanto um prompt novo — turno novo — volta a notificar normal.
  //
  // Lê o snapshot do store, não do `sessionSnapshots` renderizado: assim o
  // callback fica estável e pode ser injetado nos dados dos nós sem que cada
  // batida de tecla de um agente invalide os blocos todos.
  const acknowledgeNodeNotifications = useCallback(
    (nodeId: string) => {
      const snapshot = store.getSnapshot(nodeId)
      // Abrir um agente ainda trabalhando não consome nada: a permissão ou o fim que vierem depois avisam.
      if (snapshot?.activity !== 'working') {
        acknowledgedNotificationPromptsRef.current.set(nodeId, snapshot?.lastPrompt)
      }
      activeNotificationPromptsRef.current.delete(nodeId)
    },
    [store],
  )

  // Ações do painel. Marcar como lida ou remover uma notificação não lida
  // também consome o pedido do agente, para ele não voltar a notificar.
  const markNotificationRead = useCallback(
    (notificationId: string) => {
      const target = notificationHistory.find(
        (notification) => notification.id === notificationId,
      )
      if (target) {
        acknowledgeNodeNotifications(target.nodeId)
      }
      setNotificationHistory((current) =>
        markCanvasNotificationRead(current, notificationId),
      )
    },
    [acknowledgeNodeNotifications, notificationHistory],
  )

  const markAllNotificationsRead = useCallback(() => {
    notificationHistory.forEach((notification) => {
      if (notification.readAt !== null) return
      acknowledgeNodeNotifications(notification.nodeId)
    })
    setNotificationHistory((current) => markAllCanvasNotificationsRead(current))
  }, [acknowledgeNodeNotifications, notificationHistory])

  const removeNotification = useCallback(
    (notificationId: string) => {
      const target = notificationHistory.find(
        (notification) => notification.id === notificationId,
      )
      if (target?.readAt === null) {
        acknowledgeNodeNotifications(target.nodeId)
      }
      setNotificationHistory((current) =>
        removeCanvasNotification(current, notificationId),
      )
    },
    [acknowledgeNodeNotifications, notificationHistory],
  )

  const clearReadNotifications = useCallback(
    () => setNotificationHistory((current) => clearReadCanvasNotifications(current)),
    [],
  )

  const toggleNotificationMuted = useCallback(() => setNotificationSound(toggleMuted), [])

  return {
    acknowledgeNodeNotifications,
    clearReadNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    removeNotification,
    notificationHistory,
    notificationVolume,
    setNotificationHistory,
    toggleNotificationMuted,
    systemNotifications,
  }
}
