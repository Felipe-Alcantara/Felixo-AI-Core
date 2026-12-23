// Modelo de visão das perguntas de troca de provedor do orquestrador. Funções
// puras: quem decide e executa é o runner no processo principal; aqui só se
// mantém a lista do que está pendente e se monta o texto do card.
import { decimalText, getLocale, translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import type {
  OrchestrationCliType,
  ProviderSwitchErrorCode,
  ProviderSwitchRequest,
  ProviderSwitchRequestStreamEvent,
  ProviderSwitchResolvedStreamEvent,
  ProviderSwitchRespondResult,
} from '../types'

const PROVIDER_LABELS: Record<OrchestrationCliType, string> = {
  claude: 'Claude',
  codex: 'Codex',
  'codex-app-server': 'Codex',
  gemini: 'Gemini',
  'gemini-acp': 'Gemini',
}

const RULE_LABELS: Record<string, MessageKey> = {
  'provider-fallback': 'chat.troca.regra.fallback',
  'last-resort': 'chat.troca.regra.ultimo',
  'best-available-model': 'chat.troca.regra.melhor',
  'preferred-model': 'chat.troca.regra.preferido',
  'account-chain': 'chat.troca.regra.cadeia',
  'cost-cap': 'chat.troca.regra.teto',
  'cli-permission': 'chat.troca.regra.permissao',
}

function formatUsd(value: number) {
  const digits = value > 0 && value < 0.01 ? 4 : 2
  return `US$ ${decimalText(value.toFixed(digits))}`
}

/** `agentId` da pergunta quando quem parou foi o próprio orquestrador (o main usa o mesmo valor). */
export const ORCHESTRATOR_AGENT_ID = 'orquestrador'

/** Título do card, por tipo de pergunta. */
export function formatProviderSwitchTitle(request: ProviderSwitchRequest) {
  if (request.kind === 'cost') return translate('chat.troca.acimaDoTeto')
  if (request.kind === 'permission') return translate('chat.troca.permitir', { motivo: request.reason ?? translate('chat.troca.pedePermissao') })
  return request.kind === 'account' ? translate('chat.troca.deConta') : translate('chat.troca.deProvedor')
}

/** Rótulos dos dois botões. */
export function formatProviderSwitchActions(request: ProviderSwitchRequest) {
  if (request.kind === 'cost') return { accept: translate('chat.troca.continuar'), refuse: translate('chat.troca.parar') }
  if (request.kind === 'permission') return { accept: translate('chat.troca.permitirBotao'), refuse: translate('chat.troca.negar') }
  return { accept: translate('chat.troca.para', { destino: formatProviderSwitchTarget(request) }), refuse: translate('chat.troca.naoTrocar') }
}

/** O terceiro botão da permissão; o mesmo texto no chat e no painel de aprovações. */
export const SESSION_APPROVAL_LABEL = 'Aprovar tudo desta sessão'
export const SESSION_APPROVAL_NOTICE =
  'Aprovar tudo: os próximos pedidos deste agente passam sem perguntar, inclusive apagar e enviar, até a sessão dele encerrar.'

/** Os dois textos acima no idioma ligado; as constantes ficam para quem ainda as importa (painel de aprovações do canvas). */
export const sessionApprovalLabel = () => translate('chat.troca.aprovarSessao')
export const sessionApprovalNotice = () => translate('chat.troca.aprovarSessaoAviso')

/** O que acontece sem resposta no prazo. */
export function formatProviderSwitchTimeoutNote(request: ProviderSwitchRequest) {
  if (request.kind === 'cost') return translate('chat.troca.prazo.custo')
  if (request.kind === 'permission') {
    return request.onTimeout === 'allow'
      ? translate('chat.troca.prazo.permitir')
      : translate('chat.troca.prazo.negar')
  }
  return translate('chat.troca.prazo.recusa')
}

/**
 * Linhas de contexto do card. No teto de custo, quanto se gastou e o que a
 * soma não cobre (só o Claude informa custo); no pedido de permissão, o que a
 * CLI quer fazer.
 */
export function formatProviderSwitchDetails(request: ProviderSwitchRequest): string[] {
  if (request.kind === 'cost') {
    const lines = [
      translate('chat.troca.gasto', { gasto: formatUsd(request.spentUsd ?? 0), teto: formatUsd(request.capUsd ?? 0) }),
      translate('chat.troca.continuarAjuda'),
    ]
    const unknown = request.unknownCostCount ?? 0
    if (unknown > 0) {
      lines.push(
        translate(unknown === 1 ? 'chat.troca.foraDaSoma.um' : 'chat.troca.foraDaSoma.varios', { total: unknown }),
      )
    }
    return lines
  }
  if (request.kind === 'permission') {
    return (request.permissionDetail ?? '').split('\n').filter(Boolean)
  }
  return []
}

const ERROR_MESSAGES: Record<ProviderSwitchErrorCode, MessageKey> = {
  DECISION_NOT_PENDING: 'chat.troca.erro.respondida',
  RUN_FINISHED: 'chat.troca.erro.terminou',
  RUN_FAILED: 'chat.troca.erro.falhou',
  INVALID_PARAMS: 'chat.troca.erro.invalida',
}

/** Custo da troca, sempre visível no card (decisão 1: confirmar sabendo o custo). */
export const providerSwitchCostNotice = () => translate('chat.troca.custoProvedor')
export const accountSwitchCostNotice = () => translate('chat.troca.custoConta')

export const PROVIDER_SWITCH_COST_NOTICE =
  'Muda de provedor e de conta de cobrança; o destino roda na conta escolhida no chat para ele, ou no Login do sistema.'

/** Troca de conta: o provedor e o modelo ficam; muda a conta (e a cota que ela gasta). */
export const ACCOUNT_SWITCH_COST_NOTICE = 'Mesmo provedor e modelo; muda a conta e a cota que ela gasta.'

export function isAccountSwitch(request: ProviderSwitchRequest) {
  return request.kind === 'account'
}

/** Para onde a troca leva: a conta, na troca de conta; o provedor, nas outras. */
export function formatProviderSwitchTarget(request: ProviderSwitchRequest) {
  return isAccountSwitch(request) ? (request.toAccountLabel ?? 'outra conta') : formatProviderLabel(request.toCliType)
}

export function formatProviderLabel(cliType: OrchestrationCliType | string) {
  return PROVIDER_LABELS[cliType as OrchestrationCliType] ?? cliType
}

export function formatProviderSwitchRoute(request: ProviderSwitchRequest) {
  if (request.kind === 'cost' || request.kind === 'permission') {
    return `(${formatProviderLabel(request.toCliType)})`
  }

  if (isAccountSwitch(request)) {
    const from = request.fromAccountLabel ?? translate('chat.troca.contaAtual')
    return `${from} → ${formatProviderSwitchTarget(request)} (${formatProviderLabel(request.toCliType)})`
  }

  const target = request.toModelName
    ? `${formatProviderLabel(request.toCliType)} (${request.toModelName})`
    : formatProviderLabel(request.toCliType)

  return `${formatProviderLabel(request.fromCliType)} → ${target}`
}

export function formatProviderSwitchRule(rule: string | null) {
  if (!rule) {
    return null
  }

  return RULE_LABELS[rule] ? translate(RULE_LABELS[rule]) : rule
}

export function formatProviderSwitchStage(request: ProviderSwitchRequest) {
  if (request.kind === 'cost') return translate('chat.troca.esperaAbrir', { id: request.agentId })
  if (request.kind === 'permission') {
    return request.agentId === 'conversa'
      ? translate('chat.troca.conversaParada')
      : translate('chat.troca.agenteParado', { id: request.agentId })
  }
  if (request.agentId === ORCHESTRATOR_AGENT_ID) {
    return translate('chat.troca.orquestradorParou')
  }
  return request.kind === 'initial'
    ? translate('chat.troca.naoComecou', { id: request.agentId })
    : translate('chat.troca.parouNoMeio', { id: request.agentId })
}

/** "até 14:32 (em 9 min)", no fuso da pessoa. */
export function formatProviderSwitchDeadline(expiresAt: string, now: number = Date.now()) {
  const expiresAtMs = Date.parse(expiresAt)

  if (!Number.isFinite(expiresAtMs)) {
    return null
  }

  const time = new Date(expiresAtMs).toLocaleTimeString(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
  })
  const minutesLeft = Math.max(0, Math.ceil((expiresAtMs - now) / 60_000))
  const remaining = minutesLeft === 0 ? translate('chat.troca.vencida') : translate('chat.troca.emMin', { total: minutesLeft })

  return translate('chat.troca.ate', { hora: time, restante: remaining })
}

/**
 * O prazo da pergunta passou: o main já trata a resposta como recusa, então
 * o card não oferece mais "Trocar" (vale mesmo antes de a varredura fechar
 * a decisão). Data inválida não vence: quem decide é o main.
 */
export function isProviderSwitchExpired(expiresAt: string, now: number = Date.now()) {
  const expiresAtMs = Date.parse(expiresAt)
  return Number.isFinite(expiresAtMs) && now >= expiresAtMs
}

/** Texto da linha de status do chat enquanto há pergunta pendente. */
export function formatProviderSwitchWaitingStatus(requests: ProviderSwitchRequest[]) {
  const [first] = requests

  if (!first) {
    return null
  }

  const route = `${formatProviderLabel(first.fromCliType)} → ${formatProviderLabel(first.toCliType)}`
  const extra = requests.length > 1 ? ` (+${requests.length - 1})` : ''

  return translate('chat.troca.aguardando', { rota: route, extra })
}

export function describeProviderSwitchError(result: ProviderSwitchRespondResult | null | undefined) {
  if (result?.code && ERROR_MESSAGES[result.code]) {
    return translate(ERROR_MESSAGES[result.code])
  }

  return result?.message ?? translate('chat.troca.falhaResponder')
}

/** Aplica um evento do stream à lista pendente, sem duplicar nem reordenar. */
export function applyProviderSwitchEvent(
  requests: ProviderSwitchRequest[],
  event: ProviderSwitchRequestStreamEvent | ProviderSwitchResolvedStreamEvent,
): ProviderSwitchRequest[] {
  if (event.type === 'provider_switch_resolved') {
    return requests.some((request) => request.decisionId === event.decisionId)
      ? requests.filter((request) => request.decisionId !== event.decisionId)
      : requests
  }

  if (requests.some((request) => request.decisionId === event.decisionId)) {
    return requests
  }

  return [...requests, toProviderSwitchRequest(event)]
}

/**
 * Junta a lista recuperada do main (ao montar) com o que chegou pelo stream
 * enquanto a chamada estava em voo: a lista do main é a fonte da verdade.
 */
export function mergeProviderSwitchList(
  current: ProviderSwitchRequest[],
  fromMain: ProviderSwitchRequest[],
) {
  const known = new Set(fromMain.map((request) => request.decisionId))

  return [...fromMain, ...current.filter((request) => !known.has(request.decisionId))]
}

function toProviderSwitchRequest(event: ProviderSwitchRequestStreamEvent): ProviderSwitchRequest {
  return {
    decisionId: event.decisionId,
    kind: event.kind,
    runId: event.runId,
    agentId: event.agentId,
    parentThreadId: event.parentThreadId,
    sessionId: event.sessionId,
    fromCliType: event.fromCliType,
    toCliType: event.toCliType,
    toModelId: event.toModelId,
    toModelName: event.toModelName,
    // Campos de cada tipo: sem eles o card de conta, de teto ou de permissão sai vazio.
    fromAccountLabel: event.fromAccountLabel ?? null,
    toAccountLabel: event.toAccountLabel ?? null,
    spentUsd: event.spentUsd ?? null,
    capUsd: event.capUsd ?? null,
    unknownCostCount: event.unknownCostCount ?? null,
    permissionDetail: event.permissionDetail ?? null,
    onTimeout: event.onTimeout,
    allowsSession: event.allowsSession,
    rule: event.rule,
    reason: event.reason,
    requestedAt: event.requestedAt,
    expiresAt: event.expiresAt,
  }
}

/**
 * Uma resposta por decisão: clique duplo, Enter repetido ou os dois botões
 * apertados em sequência geram uma única chamada ao main enquanto a primeira
 * está em voo ou depois que ela deu certo. Se falhar, a pessoa pode tentar de
 * novo.
 */
export function createProviderSwitchResponder(
  send: (params: { decisionId: string; accept: boolean; forSession?: boolean }) => Promise<ProviderSwitchRespondResult>,
) {
  const inFlight = new Map<string, Promise<ProviderSwitchRespondResult>>()
  const settled = new Set<string>()

  return function respond(decisionId: string, accept: boolean, forSession = false) {
    if (settled.has(decisionId)) {
      return Promise.resolve<ProviderSwitchRespondResult>({
        ok: false,
        code: 'DECISION_NOT_PENDING',
      })
    }

    const pending = inFlight.get(decisionId)
    if (pending) {
      return pending
    }

    const call = send({ decisionId, accept, ...(forSession ? { forSession } : {}) })
      .then((result) => {
        if (result.ok || result.code === 'DECISION_NOT_PENDING' || result.code === 'RUN_FINISHED') {
          settled.add(decisionId)
        }
        return result
      })
      .catch((): ProviderSwitchRespondResult => ({
        ok: false,
        message: translate('chat.troca.falhaResponder'),
      }))
      .finally(() => {
        inFlight.delete(decisionId)
      })

    inFlight.set(decisionId, call)
    return call
  }
}
