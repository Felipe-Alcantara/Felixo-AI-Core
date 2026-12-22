'use strict'

/**
 * @module orchestration/provider-switch-record
 * Converte uma decisão de troca de provedor do orquestrador do chat numa linha
 * do registro de trocas (`account_switch_events`, kind `provider_switch`,
 * migration 017). Função pura: quem grava é o repositório da cadeia.
 *
 * O registro é o mesmo das trocas de conta, para que "toda troca tem motivo e
 * horário" valha também para o orquestrador. Só entram provedor, rótulo do
 * modelo, motivo já redigido pelo runner e horários: nunca prompt, saída do
 * agente, env ou segredo. O motivo que a pessoa escreve ao recusar também entra,
 * mascarado aqui.
 *
 * Recusa de permissão de CLI e de teto de custo não é troca: a linha sai sem
 * destino, e é por isso que o histórico a chama de "pedido no chat".
 */

const {
  SWITCH_LABEL_MAX_CHARS,
  SWITCH_REASON_MAX_CHARS,
} = require('../accounts/account-chain-constants.cjs')
const { redactSecrets } = require('../secret-redaction.cjs')

// Motivo que a pessoa escreve ao recusar. O registro aceita 400 caracteres (CHECK da
// migration 017): 300 cabem inteiros junto da frase que abre a linha.
const REFUSAL_REASON_MAX_CHARS = 300

// O registro guarda o provedor (como as trocas de conta), não o transporte:
// codex-app-server e gemini-acp são o mesmo provedor da CLI de origem.
const CLI_TYPE_PROVIDER_ID = Object.freeze({
  claude: 'claude',
  codex: 'codex',
  'codex-app-server': 'codex',
  gemini: 'gemini',
  'gemini-acp': 'gemini',
})

/** Quem pediu a troca, para o motivo do registro; a conversa não precisa de nome. */
function describeRequester(agentId) {
  if (!agentId || agentId === 'conversa') return null
  return agentId === 'orquestrador' ? 'Turno do orquestrador.' : `Sub-agente ${agentId}.`
}

/**
 * @param {unknown} cliType
 * @returns {string | null}
 */
function getProviderIdForCliType(cliType) {
  if (typeof cliType !== 'string' || !cliType) {
    return null
  }

  return Object.hasOwn(CLI_TYPE_PROVIDER_ID, cliType) ? CLI_TYPE_PROVIDER_ID[cliType] : cliType
}

function clip(text, maxChars) {
  const value = String(text ?? '').trim()
  if (!value) {
    return null
  }

  return value.length > maxChars ? `${value.slice(0, maxChars - 1)}…` : value
}

function describeDecision(decision) {
  if (decision.note) {
    return decision.note
  }

  const what =
    {
      account: 'Troca de conta',
      permission: 'Permissão',
      cost: 'Continuação acima do teto de custo',
    }[decision.kind] ?? 'Troca de provedor'
  return decision.state === 'accepted'
    ? `${what} aceita pela pessoa.`
    : `${what} recusada pela pessoa.`
}

/**
 * @param {{
 *   decisionId: string, state: 'accepted' | 'refused', runId?: string,
 *   agentId?: string, fromCliType: string, toCliType: string,
 *   toModelName?: string | null, reason?: string | null, note?: string | null,
 *   requestedAt: string, decidedAt: string, expiresAt: string,
 *   kind?: string, refusalReason?: string,
 * }} decision - O que o runner entrega em `recordSwitchDecision`.
 * @returns {object} Evento no formato de `insertSwitchEvent`.
 */
function buildProviderSwitchEventRecord(decision) {
  const state = decision?.state === 'accepted' ? 'accepted' : 'refused'
  const isSwitch = decision.kind !== 'permission' && decision.kind !== 'cost'
  const refusalReason = redactSecrets(String(decision.refusalReason ?? '')).replace(/\s+/g, ' ').trim()
  // O motivo da pessoa vem logo depois da frase: se algo for cortado, não é ele.
  const parts = [
    describeDecision({ ...decision, state }),
    refusalReason ? `Motivo da recusa: ${refusalReason}` : null,
    describeRequester(decision.agentId),
    decision.reason ? `${isSwitch ? 'Motivo' : 'Pedido'}: ${redactSecrets(decision.reason)}` : null,
  ].filter(Boolean)

  return {
    id: decision.decisionId,
    kind: 'provider_switch',
    state,
    // A linhagem de uma decisão do orquestrador é o run que a pediu.
    lineageId: decision.runId || null,
    fromProviderId: getProviderIdForCliType(decision.fromCliType) ?? 'desconhecido',
    // Troca de conta: o rótulo é o da conta (mesmo provedor nas duas pontas).
    fromLabel: clip(
      decision.fromAccountLabel ?? (isSwitch ? null : decision.toModelName) ?? decision.fromCliType,
      SWITCH_LABEL_MAX_CHARS,
    ),
    toProviderId: isSwitch ? getProviderIdForCliType(decision.toCliType) : null,
    toLabel: isSwitch
      ? clip(decision.toAccountLabel ?? decision.toModelName ?? decision.toCliType, SWITCH_LABEL_MAX_CHARS)
      : null,
    reason: clip(parts.join(' '), SWITCH_REASON_MAX_CHARS),
    proposedAt: decision.requestedAt,
    decidedAt: decision.decidedAt,
    expiresAt: decision.expiresAt,
  }
}

module.exports = {
  REFUSAL_REASON_MAX_CHARS,
  buildProviderSwitchEventRecord,
  getProviderIdForCliType,
}
