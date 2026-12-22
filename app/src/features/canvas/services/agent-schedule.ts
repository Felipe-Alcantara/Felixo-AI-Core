// Agendamento de agentes do lado do canvas. O main só avisa no horário
// (`agent-schedule-service.cjs`); quem envia o pedido é o renderer, no clique.
import type { SessionActivity } from '../terminal/terminal-session-api'
import { isDirectOpeniaLaunch, isKnownAgentCommand } from './agent-launch-options'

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
  if (!isSchedulableAgent(command, args)) return 'Este bloco não é de um agente.'
  // O Enter num pedido de permissão aprovaria a ação.
  if (activity === 'waiting_approval') {
    return 'O agente espera uma resposta sua. Responda no terminal e clique em Rodar de novo.'
  }
  if (activity === 'exited' || activity === 'error') {
    return 'O agente está encerrado. Reinicie o terminal e clique em Rodar de novo.'
  }
  if (activity !== 'idle' && activity !== 'working') {
    return 'O agente ainda não está pronto. Quando estiver, clique em Rodar de novo.'
  }
  return null
}

export function formatScheduleTime(timestamp: number) {
  return new Date(timestamp).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}
