import { getAgent, supportsFastMode, type AgentDefinition } from '../../canvas/services/agent-launch-options'
import type { Model } from '../types'

const CODEX_CLI_TYPES = new Set(['codex', 'codex-app-server'])

/**
 * True quando o modelo de chat aceita o modo fast: só Codex, e só um modelo
 * (ou o padrão) que o catálogo do Codex lista com o tier. Mesma regra do
 * formulário de criar agente no canvas — uma fonte só (`supportsFastMode`).
 * `codexAgent`: o Codex com a lista descoberta da conta; sem ele, a fixa.
 */
export function modelSupportsFastMode(
  model: Pick<Model, 'cliType' | 'providerModel'> | null | undefined,
  codexAgent?: AgentDefinition,
): boolean {
  if (!model || !CODEX_CLI_TYPES.has(model.cliType)) return false
  return supportsFastMode(codexAgent ?? getAgent('codex'), model.providerModel ?? '')
}

/** O fastMode que pode ser guardado: `true` só onde suporta; senão ausente. */
export function resolveFastMode(
  model: Pick<Model, 'cliType' | 'providerModel'>,
  wanted: boolean | undefined,
  codexAgent?: AgentDefinition,
): true | undefined {
  return wanted === true && modelSupportsFastMode(model, codexAgent) ? true : undefined
}
