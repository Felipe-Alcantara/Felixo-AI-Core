import { AlarmClock } from 'lucide-react'
import type { Node } from '@xyflow/react'
import { useEffect, useRef, useState } from 'react'

import { NoticeToast } from '../../shared/hardware/HardwareNotices'
import {
  AGENT_SCHEDULE_CHANGED,
  announceAgentScheduleChange,
  formatScheduleTime,
  removeAgentSchedule,
  scheduleRunBlocker,
  type AgentScheduleNotice as Notice,
} from '../services/agent-schedule'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import { useTerminalSessions } from '../terminal/terminal-session-context'
import type { CanvasNodeData, TerminalNodeData } from '../types'
import { useI18n } from '../../i18n/useI18n'

const MAX_PROMPT_PREVIEW = 160

function preview(prompt: string) {
  return prompt.length > MAX_PROMPT_PREVIEW ? `${prompt.slice(0, MAX_PROMPT_PREVIEW)}…` : prompt
}

/**
 * Aviso de que chegou (ou passou, com o app fechado) o horário de um agente
 * marcado. Mostra um de cada vez e nunca envia nada sem o clique em Rodar.
 */
export function AgentScheduleNotice({
  ready,
  nodes,
  onOpenTerminal,
}: {
  /** Canvas carregado: antes disso não dá para dizer que o bloco não existe. */
  ready: boolean
  nodes: Node<CanvasNodeData>[]
  onOpenTerminal: (nodeId: string) => void
}) {
  const { t } = useI18n()
  const store = useTerminalSessions()
  const [notices, setNotices] = useState<Notice[]>([])
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null)
  const busy = useRef(false)
  // Confirmado no main mas ainda não entregue: o "Rodar" seguinte só reenvia.
  const confirmed = useRef(new Map<string, string>())

  useEffect(() => {
    const bridge = window.felixo?.agentSchedule
    if (!bridge) return
    let cancelled = false
    const off = bridge.onDue((notice) => {
      setNotices((current) => [...current.filter((item) => item.nodeId !== notice.nodeId), notice])
    })
    // O que venceu antes de o canvas montar (app fechado) só está na lista.
    void bridge.pending().then((result) => {
      if (cancelled || !result.ok) return
      setNotices((current) => [
        ...(result.notices ?? []).filter((notice) => !current.some((item) => item.nodeId === notice.nodeId)),
        ...current,
      ])
    })
    const refresh = (event: Event) => {
      const nodeId = (event as CustomEvent<string>).detail
      void bridge.pending().then((result) => {
        if (cancelled || !result.ok) return
        setNotices((current) => [
          ...current.filter((item) => item.nodeId !== nodeId),
          ...(result.notices ?? []).filter((item) => item.nodeId === nodeId),
        ])
      })
    }
    window.addEventListener(AGENT_SCHEDULE_CHANGED, refresh)
    return () => {
      cancelled = true
      off()
      window.removeEventListener(AGENT_SCHEDULE_CHANGED, refresh)
    }
  }, [])

  const notice = [...notices].sort((a, b) => a.slotAt - b.slotAt)[0]
  if (!ready || !notice) return null

  const node = nodes.find((item) => item.id === notice.nodeId && item.type === 'terminal')
  const data = node?.data as TerminalNodeData | undefined
  const drop = () => setNotices((current) => current.filter((item) => item.id !== notice.id))
  const fail = (message: string) => setProblem({ id: notice.id, message })

  const run = async () => {
    const bridge = window.felixo?.agentSchedule
    if (!bridge || !node || busy.current) return
    busy.current = true
    try {
      // Abre o terminal antes: o envio é visível, e um bloco fora da tela monta e sobe a sessão.
      onOpenTerminal(node.id)
      const blocker = scheduleRunBlocker(data?.command, data?.args, store.getSnapshot(node.id)?.activity)
      if (blocker) return fail(blocker)
      let prompt = confirmed.current.get(notice.id)
      if (prompt === undefined) {
        const result = await bridge.confirm(notice.id)
        if (!result.ok) return fail(result.message ?? t('agentes.aviso.falhaConfirmar'))
        // O main não tem mais este aviso (agendamento removido ou horário mais novo).
        if (!result.run) return drop()
        prompt = result.run.prompt
        confirmed.current.set(notice.id, prompt)
      }
      const sent = await store.sendText(node.id, toSubmittedTerminalText(prompt), { kind: 'manual-prompt' })
      if (!sent.delivered) return fail(t('agentes.aviso.naoRecebeu'))
      drop()
      announceAgentScheduleChange(notice.nodeId)
    } catch (error) {
      fail(error instanceof Error ? error.message : t('agentes.aviso.falhaEnviar'))
    } finally {
      busy.current = false
    }
  }

  const dismiss = () => {
    // O painel de aprovações mostra o mesmo aviso e relê a lista depois da resposta.
    void window.felixo?.agentSchedule?.dismiss(notice.id).then(() => announceAgentScheduleChange(notice.nodeId))
    drop()
  }

  const when = formatScheduleTime(notice.slotAt)
  const others = notices.length - 1
  const description = [
    t(notice.missed ? 'agentes.aviso.perdido' : 'agentes.aviso.chegou', { hora: when }),
    node ? null : t('agentes.aviso.semBloco'),
    t('agentes.aviso.pedido', { pedido: preview(notice.prompt) }),
    others > 0 ? t(others === 1 ? 'agentes.aviso.mais.um' : 'agentes.aviso.mais.varios', { total: others }) : null,
    problem?.id === notice.id ? problem.message : null,
  ]
    .filter(Boolean)
    .join(' ')

  return (
    <NoticeToast
      icon={<AlarmClock size={18} aria-hidden="true" />}
      title={t('agentes.aviso.titulo', { nome: data?.label || data?.command || t('agentes.aviso.removido') })}
      description={description}
      primaryLabel={node ? t('agentes.aviso.rodar') : t('agentes.aviso.removerAgendamento')}
      onPrimary={() => {
        if (node) return void run()
        void removeAgentSchedule(notice.nodeId)
        drop()
      }}
      secondaryLabel={t('agentes.aviso.dispensar')}
      onSecondary={dismiss}
      dismissLabel={t('agentes.aviso.dispensarRotulo')}
    />
  )
}
