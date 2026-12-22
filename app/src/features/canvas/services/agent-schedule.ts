// Agendamento de agentes do lado do canvas. O main só avisa no horário
// (`agent-schedule-service.cjs`); quem envia o pedido é o renderer, no clique.
import type { SessionActivity } from '../terminal/terminal-session-api'
import { isDirectOpeniaLaunch, isKnownAgentCommand } from './agent-launch-options'
import { getLocale, translate } from '../../i18n/i18n-store'

export type AgentScheduleRun = {
  slotAt: number
  at: number
  outcome: 'confirmed' | 'dismissed'
  missed: boolean
}

export type AgentSchedule = {
  nodeId: string
  prompt: string
  times: string[]
  timeZone: string
  weekdays: number[]
  runs?: AgentScheduleRun[]
}

export type AgentScheduleNotice = {
  id: string
  nodeId: string
  prompt: string
  slotAt: number
  missed: boolean
}

/** Evento da janela: o agendamento do bloco em `detail` mudou. */
export const AGENT_SCHEDULE_CHANGED = 'felixo:agent-schedule-changed'

export function announceAgentScheduleChange(nodeId: string) {
  window.dispatchEvent(new CustomEvent(AGENT_SCHEDULE_CHANGED, { detail: nodeId }))
}

export async function removeAgentSchedule(nodeId: string) {
  await window.felixo?.agentSchedule?.remove(nodeId)
  announceAgentScheduleChange(nodeId)
}

export function isSchedulableAgent(command?: string, args?: readonly string[]) {
  return isKnownAgentCommand(command) || isDirectOpeniaLaunch(command, args)
}

/** Por que o pedido não pode ser enviado agora; `null` = pode. */
export function scheduleRunBlocker(
  command: string | undefined,
  args: readonly string[] | undefined,
  activity: SessionActivity | undefined,
): string | null {
  // Num shell o texto seria executado como comando.
  if (!isSchedulableAgent(command, args)) return translate('agentes.horario.naoAgente')
  // O Enter num pedido de permissão aprovaria a ação.
  if (activity === 'waiting_approval') {
    return translate('agentes.horario.esperaResposta')
  }
  if (activity === 'exited' || activity === 'error') {
    return translate('agentes.horario.encerrado')
  }
  if (activity !== 'idle' && activity !== 'working') {
    return translate('agentes.horario.naoPronto')
  }
  return null
}

export function formatScheduleTime(timestamp: number) {
  return new Date(timestamp).toLocaleString(getLocale(), {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
