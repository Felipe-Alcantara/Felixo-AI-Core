import { translate } from '../../i18n/i18n-store'
import type { SkillActivationResult } from '../components/tools/SkillsPanel'
import type { SendTextResult } from '../terminal/terminal-session-api'

export type PromptDeliveryFeedback = {
  text: string
  isError: boolean
}

/**
 * Turns a real `SkillActivationResult` into the message PromptsPanel shows,
 * pulled out as a pure function so the outcomes (sent/sent-inline/copied/failed)
 * are covered by a plain unit test instead of only by eyeballing the JSX.
 *
 * `failed` must never read like a success — that was exactly the bug this
 * whole task chain exists to fix (a false "enviado"/"combinados" message
 * when the PTY never actually confirmed the write).
 */
/**
 * O fallback inline chegou ao terminal, mas sem o arquivo temporário: o texto
 * foi direto, e o bloco mostra o aviso. É entrega, não erro — só não pode ler
 * igual ao caminho normal.
 */
const inlineSuffix = () => translate('prompts.entrega.direto')
/**
 * O painel só digita (decisão de 30/09/2026): o texto fica na linha de
 * entrada, e quem envia é a pessoa. O retorno diz isso, para ninguém esperar
 * o agente responder sozinho.
 */
const reviewHint = () => translate('prompts.entrega.revise')
const failedText = () => translate('prompts.entrega.falha')

export function describeSingleInsertFeedback(result: SkillActivationResult): PromptDeliveryFeedback {
  if (result === 'sent') {
    return { text: translate('prompts.entrega.digitado', { dica: reviewHint() }), isError: false }
  }
  if (result === 'sent-inline') {
    return { text: translate('prompts.entrega.digitadoDireto', { direto: inlineSuffix(), dica: reviewHint() }), isError: false }
  }
  if (result === 'copied') {
    return { text: translate('prompts.entrega.copiado'), isError: false }
  }
  return { text: failedText(), isError: true }
}

/**
 * Same idea, for the "combine and send N prompts" action. `count` é quantos
 * prompts entraram no texto (`combinedNames`), não quantos estavam marcados:
 * um prompt vazio fica fora da combinação e não pode entrar na conta.
 */
export function describeCombinedInsertFeedback(
  result: SkillActivationResult,
  count: number,
): PromptDeliveryFeedback {
  if (result === 'sent') {
    return { text: translate('prompts.entrega.combinados', { total: count, dica: reviewHint() }), isError: false }
  }
  if (result === 'sent-inline') {
    return { text: translate('prompts.entrega.combinadosDireto', { total: count, direto: inlineSuffix(), dica: reviewHint() }), isError: false }
  }
  if (result === 'copied') {
    return { text: translate('prompts.entrega.combinadosCopiados', { total: count }), isError: false }
  }
  return { text: failedText(), isError: true }
}

/** O mesmo para a ativação de uma skill no painel de skills. */
export function describeSkillActivationFeedback(result: SkillActivationResult): PromptDeliveryFeedback {
  if (result === 'sent') {
    return { text: translate('prompts.entrega.digitada', { dica: reviewHint() }), isError: false }
  }
  if (result === 'sent-inline') {
    return { text: translate('prompts.entrega.digitadaDireto', { direto: inlineSuffix(), dica: reviewHint() }), isError: false }
  }
  if (result === 'copied') {
    return { text: translate('prompts.entrega.copiada'), isError: false }
  }
  return { text: failedText(), isError: true }
}

/** O que o painel mostra para uma entrega no terminal aberto. */
export function toActivationResult(result: SendTextResult): SkillActivationResult {
  if (!result.delivered) return 'failed'
  return result.inline ? 'sent-inline' : 'sent'
}
