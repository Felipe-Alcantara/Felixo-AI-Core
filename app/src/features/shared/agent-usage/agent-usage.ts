import { getLocale, translate } from '../../i18n/i18n-store'
import type { MessageKey } from '../../i18n/messages.pt-BR'
export type AgentUsageMetric = {
  key: string
  label: string
  used: number | null
  limit: number | null
  remaining: number | null
  unit: string | null
  precision: string
  resetAt: string | null
  /**
   * `model`: a janela vale só para um modelo (a reserva semanal do Codex, por
   * exemplo) e não diz se a conta inteira acabou. Ausente = conta inteira.
   */
  scope?: 'account' | 'model'
}

/**
 * Consumo de um terminal de agente vivo, lido do que a CLI grava (Claude, Codex e Gemini). A janela
 * da conta (`accountWindows`) é a da conta do terminal; o resto é só da sessão.
 */
export type AgentUsageSessionReading = {
  ptySessionId: string
  providerId: string
  accountId: string | null
  agentSessionId: string | null
  source: 'claude-statusline' | 'codex-rollout' | 'gemini-session'
  measuredAt: string
  session: {
    tokens: {
      input: number | null
      output: number | null
      cacheRead: number | null
      cacheWrite: number | null
      reasoning: number | null
      total: number | null
    } | null
    /** Tokens no contexto agora. O percentual do Claude é da janela de compactação automática, não da total. */
    contextTokens?: number | null
    contextUsedPercent: number | null
    contextWindowTokens: number | null
    costUsdEquivalent: number | null
    model: string | null
    effort: string | null
    fastMode: boolean
    /** Ações do Zapier que deram certo neste terminal (só Claude, com o MCP do app). */
    zapierAcoes?: number | null
  }
  accountWindows: AgentUsageMetric[]
}

/** Sessão do Claude aberta fora do app: gasta a conta, mas o app não mede o consumo dela. */
export type ExternalClaudeSession = {
  pid: number
  /** `null` no login do sistema. */
  accountId: string | null
  name: string
  idle: boolean
}

export type AgentUsageSessionBatch = {
  changed: AgentUsageSessionReading[]
  removed: string[]
}

export type AgentUsageStatusDetailValue =
  | string
  | number
  | boolean
  | AgentUsageStatusDetailValue[]
  | { [key: string]: AgentUsageStatusDetailValue }

export type AgentUsageStatusDetails = {
  [key: string]: AgentUsageStatusDetailValue
}

export type AgentUsageResetCredit = {
  id: string | null
  resetType: string | null
  title: string | null
  description: string | null
  status: string
  grantedAt: string | null
  expiresAt: string | null
}

export type AgentUsageResetCredits = {
  availableCount: number
  credits: AgentUsageResetCredit[]
}

export type AgentUsageMetadata = {
  [key: string]: string | number | boolean | AgentUsageStatusDetails
}

export type AgentUsageSample = {
  id: string
  accountId: string
  status: 'current' | 'stale' | 'unavailable' | 'error'
  sourceKind:
    | 'cli-command'
    | 'assisted-event'
    | 'live-query'
    | 'local-execution'
    | 'manual'
    | 'unsupported'
  sourceLabel: string
  sourceCommand: string | null
  sourceUrl: string | null
  collectedAt: string
  metrics: AgentUsageMetric[]
  observedIdentityKey: string | null
  observedIdentityDisplay: string | null
  errorMessage: string | null
  metadata: AgentUsageMetadata
}

export type AgentUsageProvider = {
  id: string
  name: string
  provider: string
  command: string
  /** `null`: a detecção ainda não respondeu nesta execução do app. */
  detected: boolean | null
  version: string | null
  usageSource: {
    kind: AgentUsageSample['sourceKind']
    label: string
    docsUrl: string | null
    limitation: string
    // Por que a fonte pode não ter número, independente de qualquer rodada:
    // `unsupported` (sem fonte), `interactive-only` (só existe dentro de
    // sessão interativa, ex.: Gemini) ou `available` (existe algum caminho —
    // consulta ao vivo, comando ou arquivo local).
    capability: 'unsupported' | 'interactive-only' | 'available'
    /** Fonte que o scheduler central pode usar sem abrir telas interativas caras. */
    scheduledRefresh?: 'app-server' | 'command' | 'slow-command' | 'interactive' | 'none'
  }
}

/**
 * Disponibilidade em runtime de uma conta (`describeAvailability`, no backend):
 * a capability estática da fonte somada ao resultado da última rodada. Os cinco
 * últimos estados são razões de falha; `available` sem mensagem é "nada a avisar".
 */
export type AgentUsageAvailabilityState =
  | 'available'
  | 'unsupported'
  | 'interactive-only'
  | 'auth-required'
  | 'network-disabled'
  | 'cli-missing'
  | 'timeout'
  | 'query-failed'

export type AgentUsageAvailability = {
  state: AgentUsageAvailabilityState
  message: string | null
}

/** Um login da conta: a pasta de um perfil do app ou o login do sistema da CLI. */
export type AgentUsageLogin = {
  id: string
  label: string
  /** Pasta de login própria (perfil); `false` é o login do sistema. */
  ownLogin: boolean
  loggedOut: boolean
}

/** Uma conta real, com todos os logins dela. O `id` é o do login principal. */
export type AgentUsageAccount = {
  id: string
  providerId: string
  label: string
  identityKey: string | null
  identityDisplay: string | null
  identitySource: 'cli' | 'manual' | null
  createdAt: string
  updatedAt: string
  /** O login principal é de um perfil do app; `false` é o login do sistema. */
  ownLogin: boolean
  /** Vazio: a conta não está em login nenhum deste computador. */
  logins: AgentUsageLogin[]
  availability: AgentUsageAvailability
  latestSample: AgentUsageSample | null
  lastKnownSample: AgentUsageSample | null
}

/** O que a pessoa pediu para atualizar: quantas contas já responderam e os logins que faltam. */
export type AgentUsageProgress = { done: number; total: number; pending: string[] }

export type AgentUsageDashboard = {
  ok: boolean
  progress?: AgentUsageProgress
  providers?: AgentUsageProvider[]
  accounts?: AgentUsageAccount[]
  refreshedAt?: string | null
  message?: string
  /** A rodada estourou o teto: o painel volta com o que já sabia e o motivo. */
  refreshError?: string
}

export type AgentUsageMutationResult = AgentUsageDashboard & {
  account?: AgentUsageAccount
  removed?: boolean
  dashboard?: AgentUsageDashboard
}

/**
 * Aviso de uma conta só: ela entra no lugar das entradas que têm algum login dela, e o resto fica. São duas
 * quando a rodada acabou de descobrir que dois logins são a mesma conta.
 */
export function replaceAgentUsageAccount(
  dashboard: AgentUsageDashboard,
  account: AgentUsageAccount,
): AgentUsageDashboard {
  const ids = new Set([account.id, ...account.logins.map((login) => login.id)])
  const accounts = dashboard.accounts ?? []
  const isSame = (item: AgentUsageAccount) => ids.has(item.id) || item.logins.some((login) => ids.has(login.id))
  const first = accounts.find(isSame)
  return {
    ...dashboard,
    accounts: first ? accounts.flatMap((item) => (item === first ? [account] : isSame(item) ? [] : [item])) : [...accounts, account],
  }
}

/**
 * Idade máxima da última coleta completa para o painel abrir com ela, sem
 * reconsultar. Decisão do Felipe (15/10/2026): abrir e fechar os Limites
 * várias vezes não pode custar uma coleta de ~15 s a cada vez; o botão
 * Atualizar continua forçando uma coleta nova.
 */
export const AGENT_USAGE_OPEN_REUSE_MS = 5 * 60_000

/**
 * Decide se abrir o painel dispara a coleta ao vivo (`refresh()`). Sem coleta
 * nesta execução do app, com data ilegível ou "do futuro" (relógio do sistema
 * voltou), reconsulta: na dúvida, o número fresco vale mais que a pressa.
 */
export function shouldRefreshAgentUsageOnOpen(
  refreshedAt: string | null | undefined,
  now: number,
  reuseMs: number = AGENT_USAGE_OPEN_REUSE_MS,
): boolean {
  const collectedAt = refreshedAt ? Date.parse(refreshedAt) : Number.NaN
  if (!Number.isFinite(collectedAt)) {
    return true
  }

  const age = now - collectedAt
  return age < 0 || age >= reuseMs
}

export function formatAgentUsageNumber(
  value: number | null | undefined,
  unit: string | null | undefined = null,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return '—'
  }

  const formatted = new Intl.NumberFormat(getLocale(), {
    maximumFractionDigits: 2,
  }).format(value)

  return unit ? `${formatted} ${unit}` : formatted
}

export function formatAgentUsageDate(
  value: string | null | undefined,
  fallback = translate('uso.naoInformado'),
): string {
  if (!value) {
    return fallback
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return fallback
  }

  return new Intl.DateTimeFormat(getLocale(), {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(date)
}

/**
 * Amostra que o painel mostra para a conta. Com a fonte fora do ar, o painel
 * não apaga o que já sabia: mostra o último valor conhecido, marcado como
 * antigo pelo próprio selo de status.
 */
export function getDisplayedAgentUsageSample(
  account: AgentUsageAccount,
): AgentUsageSample | null {
  return account.latestSample?.metrics.length
    ? account.latestSample
    : account.lastKnownSample ?? account.latestSample
}

/**
 * Idade de um instante em português curto ("há 5 min"). Instante no futuro
 * (relógio que voltou) vira "agora há pouco", nunca "há -5 min"; data ausente
 * ou ilegível devolve `null` em vez de inventar uma idade.
 */
export function formatAgentUsageAge(
  value: string | null | undefined,
  now: number = Date.now(),
): string | null {
  const timestamp = value ? Date.parse(value) : Number.NaN
  if (!Number.isFinite(timestamp)) {
    return null
  }

  const minutes = Math.floor((now - timestamp) / 60_000)
  if (minutes < 1) {
    return translate('uso.agora')
  }
  if (minutes < 60) {
    return translate('uso.haMin', { total: minutes })
  }

  const hours = Math.floor(minutes / 60)
  return hours < 24 ? translate('uso.haH', { total: hours }) : translate('uso.haD', { total: Math.floor(hours / 24) })
}

// Subcomandos de login confirmados nas CLIs instaladas (claude 2.1.310, codex-cli
// 0.165). Gemini e Openia ficam de fora: não há login por subcomando para abrir.
const AGENT_LOGIN_COMMANDS: ReadonlyMap<string, { command: string; args: string[] }> = new Map([
  ['claude', { command: 'claude', args: ['auth', 'login'] }],
  ['codex', { command: 'codex', args: ['login'] }],
])

export type AgentUsageLoginTerminal = {
  command: string
  args: string[]
  label: string
  providerId: string
  /** Só em login de perfil: o processo principal não tem perfil para o login do sistema. */
  accountId?: string
  /** Modo opaco: o contexto do canvas não é digitado dentro do fluxo de login. */
  launchMode: 'launcher'
}

/**
 * Terminal que faz o login numa conta, ou `null` quando a CLI não tem subcomando para isso. Quem entra é
 * a pessoa, no terminal; o app não automatiza o login.
 */
export function getAgentUsageLoginTerminal(
  account: AgentUsageAccount,
  login: AgentUsageLogin | undefined = account.logins.find((item) => item.id === account.id),
): AgentUsageLoginTerminal | null {
  const command = AGENT_LOGIN_COMMANDS.get(account.providerId)
  if (!command || !login) return null

  return {
    command: command.command,
    args: [...command.args],
    label: translate('uso.entrar', { conta: String(login.ownLogin ? login.label : account.identityDisplay ?? login.label) }),
    providerId: account.providerId,
    ...(login.ownLogin ? { accountId: login.id } : {}),
    launchMode: 'launcher',
  }
}

/** Aviso de bloqueio que a consulta publicou nos detalhes do /status. */
export function getAgentUsageBlockingWarning(sample: AgentUsageSample | null): string | null {
  const warning = getAgentUsageStatusDetails(sample)?.blockingWarning
  return typeof warning === 'string' && warning.trim() ? warning.trim() : null
}

/**
 * Percentual preenchido da barra, ou `null` quando a métrica não é uma escala
 * fechada. Sem limite conhecido não existe barra honesta a desenhar — o painel
 * cai no número puro em vez de inventar uma proporção.
 */
export function agentUsagePercent(metric: AgentUsageMetric): number | null {
  if (metric.used === null || metric.limit === null || metric.limit <= 0) {
    return null
  }

  return Math.min(100, Math.max(0, (metric.used / metric.limit) * 100))
}

/**
 * Momento em que o número foi medido pela CLI, que só é igual ao da leitura
 * quando a fonte responde na hora. O painel mostra os dois para nunca
 * apresentar um valor antigo como se fosse recém-colhido.
 */
export function getAgentUsageMeasuredAt(
  sample: AgentUsageSample | null,
): string | null {
  const measuredAt = sample?.metadata?.measuredAt
  return typeof measuredAt === 'string' ? measuredAt : null
}

/** Plano informado pela própria CLI (`plus`, `pro`…), quando ela informa. */
export function getAgentUsagePlan(sample: AgentUsageSample | null): string | null {
  const plan = sample?.metadata?.plan
  return typeof plan === 'string' && plan.trim() ? plan.trim() : null
}

export function getAgentUsageStatusDetails(
  sample: AgentUsageSample | null,
): AgentUsageStatusDetails | null {
  const details = sample?.metadata?.statusDetails

  return details && typeof details === 'object' && !Array.isArray(details)
    ? details
    : null
}

/**
 * Extrai o resumo de resets bancados sem expor ao componente a árvore
 * genérica de detalhes. A lista pode ser menor que `availableCount`: a CLI
 * documenta que o backend pode limitar a quantidade de linhas retornadas.
 */
export function getAgentUsageResetCredits(
  sample: AgentUsageSample | null,
): AgentUsageResetCredits | null {
  const details = getAgentUsageStatusDetails(sample)
  const usageCredits = details?.usageCredits

  if (!isStatusDetailRecord(usageCredits)) {
    return null
  }

  const availableCount =
    typeof usageCredits.availableCount === 'number' &&
    Number.isFinite(usageCredits.availableCount)
      ? Math.max(0, Math.floor(usageCredits.availableCount))
      : 0
  const credits = Array.isArray(usageCredits.credits)
    ? usageCredits.credits
        .filter(isStatusDetailRecord)
        .map((credit) => ({
          id: optionalDetailString(credit.id),
          resetType: optionalDetailString(credit.resetType),
          title: optionalDetailString(credit.title),
          description: optionalDetailString(credit.description),
          status:
            optionalDetailString(credit.status) ?? 'unknown',
          grantedAt: optionalDetailString(credit.grantedAt),
          expiresAt: optionalDetailString(credit.expiresAt),
        }))
    : []

  return { availableCount, credits }
}

export function formatAgentUsageResetCreditStatus(status: string): string {
  const chaves: Record<string, MessageKey> = {
    available: 'uso.credito.disponivel',
    redeeming: 'uso.credito.processando',
    redeemed: 'uso.credito.usado',
    unknown: 'uso.credito.desconhecido',
  }
  return chaves[status] ? translate(chaves[status]) : status
}

export function formatAgentUsageResetCreditType(resetType: string | null): string {
  return resetType === 'codexRateLimits' ? translate('uso.credito.codex') : resetType ?? translate('uso.credito.semTipo')
}

function isStatusDetailRecord(
  value: AgentUsageStatusDetailValue | undefined,
): value is { [key: string]: AgentUsageStatusDetailValue } {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value))
}

function optionalDetailString(value: AgentUsageStatusDetailValue | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/**
 * Estado da coleta de rate limit do Claude Code.
 *
 * Ligar a coleta registra um script de status line em `~/.claude/settings.json`
 * — configuração da pessoa, não do app —, então a interface precisa saber
 * distinguir "desligado" de "existe outra status line configurada".
 */
export type ClaudeStatuslineState = {
  ok?: boolean
  installed: boolean
  settingsReadable: boolean
  conflictingStatusLine: boolean
  message?: string
}
