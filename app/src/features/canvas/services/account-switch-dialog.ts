/**
 * Modelo de visão puro do diálogo translate('conta.acao.switchAccountTitulo') (§8.2) e da montagem do
 * bloco de continuação (§9.1).
 *
 * O componente só desenha o que sai daqui; toda frase, aviso e escolha de foco
 * é decidida nesta camada, testada sem navegador. Nada aqui decide a troca:
 * a lista de aptas, a ordem e o recomendado vêm do main.
 */
import { getLocale, translate } from '../../i18n/i18n-store'
import type {
  AccountChainProviderId,
  AccountFailureClass,
  AccountSwitchCandidate,
  AccountSwitchProposal,
} from '../../shared/types/account-chain'
import {
  explainCandidateRank,
  failureClassLabel,
  formatAgo,
  formatBilling,
  formatCapacity,
  formatClockTime,
  formatCooldown,
  formatLogin,
  formatMultiplier,
  ineligibilityText,
  isUsageBilling,
  providerLabel,
  type TimeOptions,
} from './account-chain-view'
import { buildAgentArgs, getAgent, type AgentId } from './agent-launch-options'
import { modelSwitchOffer, type AgentModelEntry } from './agent-model-overlay'
import type { ClaudeAutoContinueCancelResult } from '../terminal/terminal-session-api'

/**
 * O que o diálogo diz depois de "Cancelar a continuação automática": o
 * resultado vem da tela do terminal antigo, não da suposição de que o Esc
 * funcionou (com texto digitado na caixa, ele não cancela).
 */
export function autoContinueCancelMessage(result: ClaudeAutoContinueCancelResult): string {
  switch (result) {
    case 'cancelled':
      return translate('conta.dialogo.retomadaCancelada')
    case 'not-cancelled':
      return translate('conta.dialogo.naoCancelou')
    case 'not-armed':
      return translate('conta.dialogo.naoArmado')
    case 'no-session':
      return translate('conta.dialogo.semSessao')
  }
}

/** Saída do terminal antigo mais recente que isto conta como "ainda ativo" (§8.4). */
export const SOURCE_ACTIVE_WINDOW_MS = 5_000
/** A linha da CLI mostrada no diálogo nunca passa disto. */
const EVIDENCE_MAX_CHARS = 200

export type DialogOption = {
  accountId: string
  name: string
  recommended: boolean
  billing: string
  plan: string | null
  capacity: string
  login: string
  checkingLogin: boolean
  identity: string
  explanation: string
}

export type AccountSwitchDialogModel = {
  title: string
  /** Lido pelo leitor de tela (`aria-describedby`). */
  summary: string
  from: {
    name: string
    billing: string
    multiplier: string | null
    detected: string
    evidence: string | null
    cooldown: string
  }
  options: DialogOption[]
  /**
   * Destino marcado: o que a pessoa escolheu; sem escolha, o recomendado.
   * Recebe o foco ao abrir (nunca o botão primário). `null` = nada marcado.
   */
  initialFocusAccountId: string | null
  /**
   * A conta escolhida saiu da proposta ao vivo (por exemplo, a checagem de
   * login terminou deslogada). O destino NÃO cai na recomendada: fica sem
   * destino, com este aviso, até a pessoa escolher outra (decisão 1).
   */
  selectionLost: string | null
  excluded: Array<{ name: string; reason: string }>
  empty: boolean
  emptyText: string
  costNotice: string | null
  providerSwitchNotice: string | null
  /**
   * Outro provedor com agente nativo: o diálogo mostra a caixa "Yolo no bloco
   * novo", que começa marcada (decisão de 12/11/2026) e a pessoa pode desmarcar.
   */
  offersYoloChoice: boolean
  /** Mesmo provedor (repete o modo do bloco antigo) ou Openia (escolhe no próprio menu). */
  permissionNotice: string | null
  multipleSessionsNotice: string | null
  oldTerminal: {
    untouched: string
    activity: string
    sourceActive: boolean
    autoResume: string | null
  }
  confirmLabel: string
}

function accountName(label: string | null, accountId: string | null, providerId: string): string {
  if (!accountId) return translate('conta.loginSistemaDe', { provedor: providerLabel(providerId) })
  return `${label?.trim() || translate('conta.semNomeMinusculo')} (${providerLabel(providerId)})`
}

function shortBilling(declared: AccountSwitchCandidate['billingDeclared'], detected: AccountSwitchCandidate['billingDetected']): string {
  if (declared && detected && declared !== detected) return translate('conta.dialogo.cobrancaDesconhecida')
  const billing = declared ?? detected
  return translate(billing === 'assinatura' ? 'conta.cobranca.assinatura' : billing === 'uso' ? 'conta.cobranca.uso' : 'conta.cobranca.naoDeclarada')
}

function identityText(candidate: AccountSwitchCandidate): string {
  switch (candidate.login?.identityStatus) {
    case 'matched':
      return translate('conta.dialogo.vinculada')
    case 'unbound':
    case 'missing':
    case null:
    case undefined:
      return translate('conta.dialogo.naoVinculada')
    default:
      return translate('conta.dialogo.identidadeConferir')
  }
}

/** "3,2 KB, 48 linhas": fato do texto que vai, não estimativa de tokens. */
export function formatTranscriptSize(chars: number, lines: number): string {
  const kb = chars / 1024
  const size = kb < 0.1 ? translate('conta.dialogo.caracteres', { total: chars }) : `${kb.toLocaleString(getLocale(), { maximumFractionDigits: 1 })} KB`
  return `${size}, ${translate(lines === 1 ? 'conta.dialogo.linha.um' : 'conta.dialogo.linha.varios', { total: lines })}`
}

export function countLines(text: string): number {
  if (!text) return 0
  return text.split('\n').length
}

function truncateEvidence(evidence: string | null): string | null {
  const value = evidence?.trim()
  if (!value) return null
  return value.length > EVIDENCE_MAX_CHARS ? `${value.slice(0, EVIDENCE_MAX_CHARS - 1)}…` : value
}

export function buildAccountSwitchDialogModel(params: {
  proposal: AccountSwitchProposal
  selectedAccountId: string | null
  /** O bloco antigo abriu com Yolo (`hasYoloFlag` nos argumentos dele). */
  sourceYolo: boolean
  /**
   * Preço do modelo que o bloco antigo do Openia usava (`--model`). Só vale de
   * Openia para Openia, em que os argumentos se repetem (§8.2); de outro
   * provedor o Openia abre sem modelo e a pessoa escolhe no menu dele.
   */
  openiaModelPrice?: { model: string; completionPrice: number } | null
  transcriptChars: number
  transcriptLines: number
  nowMs: number
  timeOptions?: TimeOptions
}): AccountSwitchDialogModel {
  const { proposal, nowMs } = params
  const time = params.timeOptions ?? {}
  const from = proposal.from
  const fromName = accountName(from.label, from.accountId, from.providerId)
  const fromBilling = shortBilling(from.billingDeclared, from.billingDetected)
  const reason = failureClassLabel(proposal.failureClass)
  const detectedClock = formatClockTime(proposal.detectedAt, time)

  const options: DialogOption[] = proposal.candidates.map((candidate, index) => ({
    accountId: candidate.accountId,
    name: accountName(candidate.label, candidate.accountId, candidate.providerId),
    recommended: candidate.accountId === proposal.recommendedAccountId,
    billing: formatBilling(candidate.billingDeclared, candidate.billingDetected),
    plan: candidate.planText,
    capacity: formatCapacity(candidate.capacity, candidate.multiplier, time),
    login: candidate.checkingLogin ? translate('conta.dialogo.conferindoLogin') : formatLogin(candidate.login, nowMs, candidate.providerId),
    checkingLogin: candidate.checkingLogin,
    identity: identityText(candidate),
    explanation: explainCandidateRank(proposal.strategy, candidate, index, time),
  }))

  const recommended = proposal.candidates.find(
    (candidate) => candidate.accountId === proposal.recommendedAccountId,
  )
  // A escolha da pessoa vale sozinha: se ela some da proposta, não há destino
  // (nunca "a recomendada no lugar"). Sem escolha, vale a recomendada.
  const selected =
    params.selectedAccountId !== null
      ? (proposal.candidates.find((candidate) => candidate.accountId === params.selectedAccountId) ?? null)
      : (recommended ?? proposal.candidates[0] ?? null)
  const selectionLost =
    params.selectedAccountId !== null && selected === null
      ? lostSelectionText(proposal, params.selectedAccountId)
      : null

  const fromDescribed = from.accountId
    ? `${from.label?.trim() || translate('conta.semNomeMinusculo')} (${providerLabel(from.providerId)}, ${fromBilling})`
    : fromName
  const summary = recommended
    ? translate('conta.dialogo.resumoRecomendada', { motivo: capitalize(reason), hora: detectedClock, origem: fromDescribed, conta: recommended.label.trim() || translate('conta.semNomeMinusculo'), provedor: providerLabel(recommended.providerId), cobranca: shortBilling(recommended.billingDeclared, recommended.billingDetected) })
    : translate('conta.dialogo.resumoSemApta', { motivo: capitalize(reason), hora: detectedClock, origem: fromDescribed })

  const size = formatTranscriptSize(params.transcriptChars, params.transcriptLines)
  const modelPrice = from.providerId === 'openia' ? (params.openiaModelPrice ?? null) : null
  const costNotice = selected ? buildCostNotice(selected, size, modelPrice) : null

  const crossProvider = selected !== null && selected.providerId !== from.providerId
  const providerSwitchNotice = crossProvider
    ? translate('conta.dialogo.outroProvedor', { tamanho: size, provedor: providerLabel(selected.providerId) })
    : null
  const destinationAgent = selected ? getAgent(selected.providerId as AgentId) : undefined
  const offersYoloChoice = crossProvider && Boolean(destinationAgent) && !destinationAgent?.isLauncher
  const permissionNotice = !selected
    ? null
    : destinationAgent?.isLauncher
      ? translate('conta.dialogo.permissoesMenu', { provedor: providerLabel(selected.providerId) })
      : crossProvider
        ? null
        : params.sourceYolo
          ? translate('conta.dialogo.comYolo')
          : translate('conta.dialogo.semYolo')

  const others = proposal.otherSessionsInIncident
  const multipleSessionsNotice =
    others > 0
      ? translate(others === 1 ? 'conta.dialogo.outros.um' : 'conta.dialogo.outros.varios', { total: others })
      : null

  const lastOutputMs = proposal.sourceLastOutputAt ? Date.parse(proposal.sourceLastOutputAt) : NaN
  const sourceActive = Number.isFinite(lastOutputMs) && nowMs - lastOutputMs < SOURCE_ACTIVE_WINDOW_MS
  const stoppedFor = Number.isFinite(lastOutputMs)
    ? translate('conta.dialogo.paradoHa', { segundos: Math.max(0, Math.round((nowMs - lastOutputMs) / 1000)) })
    : translate('conta.dialogo.semSaida')

  const autoResume = proposal.sourceAutoResumeAt
    ? translate('conta.dialogo.autoRetomada', { hora: formatClockTime(proposal.sourceAutoResumeAt, time) })
    : null

  return {
    title: translate('conta.acao.switchAccountTitulo'),
    summary,
    from: {
      name: fromName,
      billing: formatBilling(from.billingDeclared, from.billingDetected),
      multiplier:
        from.multiplier !== null && from.multiplierSource !== null
          ? formatMultiplier({
              multiplier: from.multiplier,
              source: from.multiplierSource,
              declared: null,
              detected: null,
            })
          : null,
      detected: proposal.detectedAt
        ? translate('conta.dialogo.detectadoAs', { hora: formatClockTime(proposal.detectedAt, time), quando: formatAgo(proposal.detectedAt, nowMs) })
        : translate('conta.dialogo.semHorario'),
      evidence: truncateEvidence(proposal.evidence),
      cooldown: formatCooldown(proposal.cooldown, time),
    },
    options,
    initialFocusAccountId: selected?.accountId ?? null,
    selectionLost,
    excluded: proposal.excluded.map((item) => ({
      name: accountName(item.label, item.accountId, item.providerId),
      reason: ineligibilityText(item.reason, item.reasonText),
    })),
    empty: options.length === 0,
    emptyText: translate('conta.dialogo.nenhumaApta'),
    costNotice,
    providerSwitchNotice,
    offersYoloChoice,
    permissionNotice,
    multipleSessionsNotice,
    oldTerminal: {
      untouched: translate('conta.dialogo.naoEncerrado'),
      activity: sourceActive
        ? translate('conta.confirmar.ativo')
        : stoppedFor,
      sourceActive,
      autoResume,
    },
    confirmLabel: selected
      ? translate('conta.dialogo.abrirEm', { conta: selected.label.trim() || translate('conta.semNomeMinusculo') })
      : translate('conta.dialogo.abrir'),
  }
}

/**
 * Destino marcado ao abrir o diálogo: o recomendado (ou o primeiro apto). O
 * diálogo guarda isto como a escolha da pessoa, para que o destino que ela
 * viu nunca mude em silêncio quando a proposta ao vivo muda.
 */
export function initialDialogSelection(proposal: AccountSwitchProposal): string | null {
  const recommended = proposal.candidates.find(
    (candidate) => candidate.accountId === proposal.recommendedAccountId,
  )
  return (recommended ?? proposal.candidates[0])?.accountId ?? null
}

/**
 * Esc vale "Agora não" — menos enquanto o confirm está em curso: recusar ali
 * fecharia o diálogo como recusado e o bloco novo abriria mesmo assim quando
 * o confirm voltasse.
 */
export function escapeDeclines(busy: boolean): boolean {
  return !busy
}

function lostSelectionText(proposal: AccountSwitchProposal, accountId: string): string {
  const excluded = proposal.excluded.find((item) => item.accountId === accountId)
  if (!excluded) return translate('conta.dialogo.saiuDaLista')
  const name = excluded.label.trim() || translate('conta.semNomeMinusculo')
  const reason = ineligibilityText(excluded.reason, excluded.reasonText)
  return translate('conta.dialogo.deixouDeSerApta', { nome: name, motivo: reason ? `: ${reason}` : '' })
}

function capitalize(text: string): string {
  return text ? `${text[0].toUpperCase()}${text.slice(1)}` : text
}

/** Modelo que o bloco do Openia recebeu (`openia run --model <id>`); `null` com `--no-model` ou sem argumentos. */
export function openiaModelArg(args: readonly string[] | undefined): string | null {
  const index = args?.indexOf('--model') ?? -1
  const value = index >= 0 ? args?.[index + 1] : undefined
  return value && !value.startsWith('-') ? value : null
}

function buildCostNotice(
  candidate: AccountSwitchCandidate,
  size: string,
  modelPrice: { model: string; completionPrice: number } | null,
): string {
  const name = candidate.label.trim() || translate('conta.semNomeMinusculo')
  // O mesmo formato do configurador do Openia (`AgentConfigFields`): preço por milhão de tokens de saída.
  const perMillion = modelPrice && modelPrice.completionPrice > 0
    ? translate('conta.dialogo.porMilhao', { valor: `$${(modelPrice.completionPrice * 1_000_000).toFixed(2)}` })
    : 'gratuito'
  const price = modelPrice ? translate('conta.dialogo.modeloPreco', { modelo: modelPrice.model, preco: perMillion }) : ''
  const consumption =
    candidate.providerId === 'openia'
      ? translate('conta.dialogo.consumo.openrouter', { nome: name, preco: price })
      : isUsageBilling(candidate.billingDeclared, candidate.billingDetected)
        ? translate('conta.dialogo.consumo.uso', { nome: name })
        : candidate.billingDeclared === 'assinatura' || candidate.billingDetected === 'assinatura'
          ? translate('conta.dialogo.consumo.assinatura', { nome: name })
          : translate('conta.dialogo.consumo.semDeclaracao', { nome: name })
  return translate('conta.dialogo.custo', { tamanho: size, consumo: consumption })
}

// ---------------------------------------------------------------------------
// Bloco de continuação
// ---------------------------------------------------------------------------

const YOLO_FLAGS = new Set([
  '--dangerously-skip-permissions',
  '--dangerously-bypass-approvals-and-sandbox',
  '--yolo',
])

/** O bloco abriu com o modo sem confirmações (Yolo) de algum agente. */
export function hasYoloFlag(args: readonly string[] | undefined): boolean {
  return (args ?? []).some((arg) => YOLO_FLAGS.has(arg))
}

export type ContinuationSource = {
  command?: string
  args?: string[]
  launchMode?: 'agent' | 'launcher'
  label?: string
}

export type ContinuationLaunch = {
  command: string
  args?: string[]
  launchMode?: 'agent' | 'launcher'
  label: string
}

/**
 * Como o bloco novo abre (§9.1). No mesmo provedor, repete comando e
 * argumentos do antigo (mesmo modelo, esforço e Yolo). Em outro provedor,
 * modelo e esforço voltam ao padrão do destino e o Yolo é o que a pessoa
 * deixou marcado no diálogo (`yolo`); o do bloco antigo não passa sozinho.
 * `null` = o destino não tem agente conhecido.
 */
export function buildContinuationLaunch(params: {
  source: ContinuationSource
  sourceProviderId: AccountChainProviderId
  destinationProviderId: AccountChainProviderId
  destinationLabel: string | null
  /** A caixa "Yolo no bloco novo" do diálogo; só vale para outro provedor. */
  yolo: boolean
  /** A lista de modelos da conta de destino (`null`/ausente = desconhecida: repete o modelo). */
  destinationEntry?: AgentModelEntry | null
}): ContinuationLaunch | null {
  const sourceLabel = params.source.label?.trim() || 'Terminal'
  const accountLabel = params.destinationLabel?.trim() || translate('conta.semNomeMinusculo')
  const label = translate('conta.dialogo.rotuloContinuacao', { origem: sourceLabel, conta: accountLabel })

  if (params.sourceProviderId === params.destinationProviderId && params.source.command) {
    // Contas do mesmo provedor veem modelos diferentes: repetir um `--model` que o destino não
    // oferece faria o bloco novo falhar logo na primeira mensagem, no meio de uma troca automática.
    const args = [...(params.source.args ?? [])]
    const posicao = args.indexOf('--model')
    const offer = posicao >= 0 ? modelSwitchOffer(params.destinationEntry, args[posicao + 1] ?? '') : null
    if (offer) {
      args.splice(posicao, 2, ...(offer.suggestion ? ['--model', offer.suggestion] : []))
    }
    return {
      command: params.source.command,
      ...(args.length ? { args } : {}),
      ...(params.source.launchMode ? { launchMode: params.source.launchMode } : {}),
      label: offer ? translate('conta.dialogo.noLugarDe', { rotulo: label, novo: offer.suggestion || translate('conta.dialogo.padrao'), antigo: offer.model }) : label,
    }
  }

  const agent = getAgent(params.destinationProviderId as AgentId)
  if (!agent) return null
  if (agent.isLauncher) {
    // O Openia pede interface e modelo que só o configurador sabe: abre o
    // menu do próprio Openia, sem inventar flags.
    return { command: agent.command, launchMode: 'launcher', label }
  }
  const args = buildAgentArgs({ agentId: agent.id, yolo: params.yolo }) ?? []
  return { command: agent.command, ...(args.length ? { args } : {}), label }
}

/** Motivo da continuação, para o prompt e para o registro manual. */
export type ContinuationReason = {
  failureClass: AccountFailureClass
  detectedAt: string | null
}
