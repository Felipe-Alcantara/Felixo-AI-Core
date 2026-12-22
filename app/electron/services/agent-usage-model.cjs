'use strict'

const crypto = require('node:crypto')

const VALID_SAMPLE_STATUSES = new Set([
  'current',
  'stale',
  'unavailable',
  'error',
])
const VALID_SOURCE_KINDS = new Set([
  'cli-command',
  'assisted-event',
  'live-query',
  'local-execution',
  'manual',
  'unsupported',
])
const SAFE_METADATA_KEYS = new Set([
  'authStatus',
  'method',
  'plan',
  'organization',
  // `true` quando a CLI tem uma chave de API de onde cobrar por uso; nunca o nome nem a chave.
  'apiKeySource',
  // Quando o número foi medido pela CLI, que não é quando o app o leu.
  'measuredAt',
  'limitation',
  'window',
  'precision',
  'providerVersion',
  // Por que a rodada não trouxe número (um dos `FAILURE_REASONS`).
  'failureReason',
  // Sinais numéricos seguros para aplicar backoff do provedor sem guardar a resposta crua.
  'rateLimited',
  'retryAfterMs',
  // Dados seguros e estruturados que a consulta interativa do Claude publica
  // no `/status` (Status + Usage). O normalizador abaixo mantém a allowlist
  // também dentro deste objeto, sem deixar a saída crua chegar ao renderer.
  'statusDetails',
])
// Razões da falha de uma rodada, as mesmas que `describeAvailability` devolve
// como estado e que `AVAILABILITY_MESSAGES` explica em português.
const FAILURE_REASONS = new Set([
  'auth-required',
  'network-disabled',
  'cli-missing',
  'timeout',
  'query-failed',
])
const AVAILABILITY_MESSAGES = {
  'auth-required': 'Esta conta não está logada: entre nela para voltar a ver os limites.',
  'network-disabled': 'Sem rede, ou rede bloqueada: não foi possível consultar os limites agora.',
  'cli-missing': 'A CLI não foi encontrada neste computador: instale-a ou ajuste o PATH.',
  timeout: 'A consulta passou do tempo limite e foi encerrada; tente atualizar de novo.',
  'query-failed': 'A consulta da CLI falhou nesta rodada; tente atualizar de novo.',
}
// Assinaturas de rede nas mensagens de erro de Node (`ENOTFOUND`...) e do cliente
// HTTP da CLI. Heurística de texto, sem quantificador aninhado: o que não casar
// fica `query-failed`, nunca `network-disabled` por chute.
const NETWORK_FAILURE_PATTERN =
  /ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ENETUNREACH|EHOSTUNREACH|ETIMEDOUT|getaddrinfo|dns error|error sending request|fetch failed|unable to connect|could not resolve|network is unreachable|connection (?:refused|reset|timed out)|sem conex[ãa]o|sem rede|offline/i
const TIMEOUT_TEXT_PATTERN = /tempo limite|timed out|timeout/i

// Inclui o formato de um JWT (`eyJ...`, o `{"alg":...}` em base64url) — sem
// isto, um token bancado nesse formato passava como texto comum porque não
// contém nenhuma das palavras-chave (api_key, bearer, secret...) que o resto
// do padrão procura. Achado ao fuzzar `normalizeSample` com valores desse
// formato (ver agent-usage-model.test.cjs) durante a task "Limites — validar
// carga, privacidade, relógio e schema /status em múltiplas contas".
//
// É a camada de reserva: `redactSecrets` (official-cli-account-status.cjs) mascara a
// saída de CLI na fronteira, e aqui o valor suspeito inteiro é descartado, para o
// caso de um adaptador entregar texto livre sem ter passado por lá. Além das
// palavras-chave, só prefixos de alto sinal (Google, GitHub, GitLab, Slack, AWS,
// PEM, credencial em URL): "token" sozinho derrubaria "200.000 tokens".
const SECRET_PATTERN =
  /(api[_ -]?key|access[_ -]?token|auth[_ -]?token|\brefresh[_ -]?token|\bid[_ -]?token|bearer|cookie|password|secret|sk-[a-z0-9]|pk-[a-z0-9]|eyJ[a-z0-9_-]{8,}|ya29\.|(?<![a-z0-9/])1\/\/[a-z0-9_-]{20}|AIza[0-9a-z_-]{20}|gh[pousr]_[a-z0-9]{20}|github_pat_|glpat-|npm_[a-z0-9]{36}|xox[abprs]-|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY|[a-z][a-z0-9+.-]{0,15}:\/\/[^/?#\s@]+@|--(?:(?:access|auth|refresh)-)?token\b|--passw(?:or)?d\b|--secret\b|--api[-_]?key\b)/i
// Atribuição de variável de ambiente (`GITHUB_TOKEN=…`): só em maiúsculas, para
// não pegar "hotkey: Ctrl" ou "monkey: banana".
const ENV_SECRET_ASSIGNMENT_PATTERN = /\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)\s*[:=]/

function looksLikeSecret(value) {
  return SECRET_PATTERN.test(value) || ENV_SECRET_ASSIGNMENT_PATTERN.test(value)
}

function normalizeAccountInput(account, { requireId = true } = {}) {
  if (!account || typeof account !== 'object') {
    throw new Error('Conta de agente invalida.')
  }

  const id = cleanString(account.id, 120)
  const providerId = cleanString(account.providerId, 40)
  const label = cleanString(account.label, 80)

  if (requireId && !id) {
    throw new Error('ID da conta de agente invalido.')
  }

  if (!providerId) {
    throw new Error('Provider da conta de agente invalido.')
  }

  if (!label) {
    throw new Error('Nome da conta de agente invalido.')
  }

  return {
    ...(id ? { id } : {}),
    providerId,
    label,
    identityKey: normalizeIdentityKey(account.identityKey),
    identityDisplay: cleanString(account.identityDisplay, 120) || null,
    identitySource: normalizeIdentitySource(account.identitySource),
    createdAt: normalizeIso(account.createdAt),
    updatedAt: normalizeIso(account.updatedAt),
  }
}

function normalizeUsageSample(sample) {
  if (!sample || typeof sample !== 'object') {
    throw new Error('Amostra de uso invalida.')
  }

  const id = cleanString(sample.id, 120)
  const accountId = cleanString(sample.accountId, 120)
  const status = cleanString(sample.status, 20)
  const sourceKind = cleanString(sample.sourceKind, 30)
  const sourceLabel = cleanString(sample.sourceLabel, 160)
  const collectedAt = normalizeIso(sample.collectedAt)

  if (!id || !accountId) {
    throw new Error('Amostra de uso sem identificador.')
  }

  if (!VALID_SAMPLE_STATUSES.has(status)) {
    throw new Error('Status da amostra de uso invalido.')
  }

  if (!VALID_SOURCE_KINDS.has(sourceKind) || !sourceLabel || !collectedAt) {
    throw new Error('Fonte da amostra de uso invalida.')
  }

  return {
    id,
    accountId,
    status,
    sourceKind,
    sourceLabel,
    sourceCommand: cleanString(sample.sourceCommand, 160) || null,
    sourceUrl: normalizeUrl(sample.sourceUrl),
    collectedAt,
    metrics: normalizeMetrics(sample.metrics),
    observedIdentityKey: normalizeIdentityKey(sample.observedIdentityKey),
    observedIdentityDisplay: cleanString(sample.observedIdentityDisplay, 120) || null,
    errorMessage: cleanSafeMessage(sample.errorMessage),
    metadata: normalizeMetadata(sample.metadata),
  }
}

const METRIC_SCOPES = new Set(['account', 'model'])

function normalizeMetrics(metrics) {
  if (!Array.isArray(metrics)) {
    return []
  }

  const normalized = []
  const seenKeys = new Set()

  for (const metric of metrics) {
    if (!metric || typeof metric !== 'object') {
      continue
    }

    const key = cleanString(metric.key, 60)
    const label = cleanString(metric.label, 100)

    if (!key || !label || seenKeys.has(key)) {
      continue
    }

    const normalizedMetric = {
      key,
      label,
      used: normalizeNumber(metric.used),
      limit: normalizeNumber(metric.limit),
      // Saldo em dinheiro pode ser devedor (gastou mais do que comprou); janela e contagem não.
      remaining: normalizeNumber(metric.remaining, metric.unit === 'US$' ? -Infinity : 0),
      unit: cleanString(metric.unit, 30) || null,
      precision: cleanString(metric.precision, 30) || 'unknown',
      resetAt: normalizeTimestamp(metric.resetAt),
      // `model`: a janela vale só para um modelo (ex.: a reserva semanal do
      // Codex). Sem o campo, a métrica é da conta inteira.
      ...(METRIC_SCOPES.has(metric.scope) ? { scope: metric.scope } : {}),
    }

    if (
      normalizedMetric.used === null &&
      normalizedMetric.limit === null &&
      normalizedMetric.remaining === null
    ) {
      continue
    }

    seenKeys.add(key)
    normalized.push(normalizedMetric)
  }

  return normalized.slice(0, 24)
}

function normalizeMetadata(metadata) {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
    return {}
  }

  const normalized = {}

  for (const [key, value] of Object.entries(metadata)) {
    if (!SAFE_METADATA_KEYS.has(key)) {
      continue
    }

    if (typeof value === 'string') {
      if (looksLikeSecret(value) || (key === 'failureReason' && !FAILURE_REASONS.has(value))) {
        continue
      }
      normalized[key] = value.slice(0, 240)
      continue
    }

    if (key === 'statusDetails') {
      const details = normalizeStatusDetails(value)
      if (details) {
        normalized[key] = details
      }
      continue
    }

    if (typeof value === 'boolean') {
      normalized[key] = value
      continue
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      normalized[key] = value
    }
  }

  return normalized
}

const STATUS_DETAIL_KEYS = new Set([
  'status',
  'usage',
  'version',
  'sessionName',
  'sessionId',
  'sessionKind',
  'peerAddress',
  'cwd',
  'loginMethod',
  'organization',
  'email',
  'web',
  'model',
  'settingSources',
  'lines',
  'sessionStats',
  'totalCost',
  'totalDurationApi',
  'totalDurationWall',
  'totalCodeChanges',
  'usageByModel',
  'currentSession',
  'currentWeek',
  'used',
  'resetAt',
  'resetText',
  'promotion',
  'explanation',
  'attribution',
  'activity',
  'usageCredits',
  // Campos da resposta somente leitura `account/rateLimits/read` do Codex.
  // Ficam na mesma árvore segura do `/status` para o renderer não receber a
  // resposta JSON crua do app-server.
  'availableCount',
  'credits',
  'id',
  'resetType',
  'title',
  'description',
  'grantedAt',
  'expiresAt',
  // Detalhes do `/status` do Codex (codex-status-details.cjs): o que o
  // app-server publica sobre a conta e o texto exato da tela do `/status`.
  'usagePage',
  'account',
  'authMode',
  'plan',
  'configuration',
  'reasoningEffort',
  'reasoningSummary',
  'verbosity',
  'modelProvider',
  'serviceTier',
  'approvalPolicy',
  'sandboxMode',
  'contextWindow',
  'autoCompactLimit',
  'webSearch',
  'profile',
  'accountState',
  'ordinaryUsage',
  'limitReached',
  'spendControl',
  'individualLimit',
  'extraCredits',
  'models',
  'tokenUsage',
  'lifetimeTokens',
  'peakDailyTokens',
  'longestTurn',
  'currentStreak',
  'longestStreak',
  'recentDays',
  'screen',
  'unavailable',
  'blockingWarning',
])

/**
 * Normaliza o subconjunto estruturado do `/status` sem aceitar chaves
 * arbitrárias ou valores que pareçam segredo. Arrays são mantidos porque a
 * CLI publica linhas de contribuição e estatísticas por modelo como texto.
 */
function normalizeStatusDetails(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 3) {
    return null
  }

  if (Array.isArray(value)) {
    const items = value
      .map((item) => normalizeStatusDetailValue(item, depth + 1))
      .filter((item) => item !== null)
      .slice(0, 64)
    return items.length ? items : null
  }

  const normalized = {}
  for (const [key, item] of Object.entries(value)) {
    if (!STATUS_DETAIL_KEYS.has(key) || looksLikeSecret(key)) {
      continue
    }

    const safe = normalizeStatusDetailValue(item, depth + 1)
    if (safe !== null) {
      normalized[key] = safe
    }
  }

  return Object.keys(normalized).length ? normalized : null
}

function normalizeStatusDetailValue(value, depth) {
  if (typeof value === 'string') {
    if (looksLikeSecret(value)) {
      return null
    }
    return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 500) || null
  }

  if (typeof value === 'boolean') {
    return value
  }

  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null
  }

  return normalizeStatusDetails(value, depth)
}

function normalizeNumber(value, minimum = 0) {
  if (value === null || value === undefined || value === '') {
    return null
  }

  const number = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(number) && number >= minimum ? number : null
}

function normalizeIso(value) {
  const timestamp = normalizeTimestamp(value)
  return timestamp
}

function normalizeTimestamp(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString()
  }

  if (typeof value === 'number' && Number.isFinite(value)) {
    const milliseconds = value > 1e12 ? value : value * 1000
    const date = new Date(milliseconds)
    return Number.isNaN(date.getTime()) ? null : date.toISOString()
  }

  if (typeof value !== 'string' || !value.trim()) {
    return null
  }

  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function normalizeUrl(value) {
  const url = cleanString(value, 500)

  if (!url) {
    return null
  }

  try {
    const parsed = new URL(url)
    return parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

function normalizeIdentityKey(value) {
  if (typeof value !== 'string') {
    return null
  }

  const identityKey = value.trim().toLowerCase()
  return /^[a-f0-9]{64}$/.test(identityKey) ? identityKey : null
}

function normalizeIdentitySource(value) {
  return value === 'cli' || value === 'manual' ? value : null
}

function cleanString(value, maxLength) {
  if (typeof value !== 'string') {
    return ''
  }

  return value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength)
}

function cleanSafeMessage(value) {
  const message = cleanString(value, 500)
  return message && !looksLikeSecret(message) ? message : message ? 'Falha sem detalhes seguros.' : null
}

function createIdentityFingerprint(providerId, identity) {
  const normalizedIdentity = normalizeIdentity(identity)

  if (!normalizedIdentity) {
    return null
  }

  return {
    identityKey: crypto
      .createHash('sha256')
      .update(`${providerId}:${normalizedIdentity}`, 'utf8')
      .digest('hex'),
    // O identificador aparece inteiro: com duas contas do mesmo provedor no
    // mesmo domínio, a forma mascarada saía igual para as duas
    // (`f***@gmail.com` e `f***@gmail.com`) e não respondia a única pergunta
    // que o painel precisa responder — qual linha é qual conta. Quem separa
    // as contas por dentro continua sendo o fingerprint, não este texto.
    identityDisplay: cleanString(identity, 160),
  }
}

function normalizeIdentity(identity) {
  return typeof identity === 'string' ? identity.trim().toLowerCase() : ''
}

/**
 * Forma abreviada do identificador. Deixou de ser o que o painel mostra — ver
 * `createIdentityFingerprint` — e fica disponível para onde a identidade
 * precise aparecer encurtada sem virar ambígua.
 */
function maskIdentity(identity) {
  const value = cleanString(identity, 160)

  if (!value) {
    return null
  }

  const emailMatch = /^(.)([^@]*)@([^@]+)$/.exec(value)
  if (emailMatch) {
    const local = emailMatch[1]
    const domain = emailMatch[3]
    return `${local}***@${domain}`
  }

  if (value.length > 12) {
    return `${value.slice(0, 6)}…${value.slice(-4)}`
  }

  if (value.length > 4) {
    return `${value.slice(0, 2)}…${value.slice(-2)}`
  }

  return 'identidade informada pela CLI'
}

/**
 * Por que um provider pode não ter número, antes de qualquer tentativa de
 * consulta — não confundir com o `status` da amostra (`unavailable`/`error`),
 * que é o resultado de uma rodada real. Isto classifica a FONTE declarada em
 * `agent-usage-sources.cjs`, sempre a mesma para o mesmo provider:
 *
 * - `unsupported`: não há fonte nenhuma (provider desconhecido/sem entrada).
 * - `interactive-only`: a quota só existe dentro de uma sessão interativa
 *   real e a fonte não tem consulta ao vivo nem arquivo local para ler —
 *   caso do Gemini, cujo `/stats model` não responde em modo não interativo.
 * - `available`: existe algum caminho para obter o número (consulta ao vivo,
 *   comando de autenticação com quota embutida, ou leitura local de arquivo).
 *
 * Não cobre `network-disabled` nem `auth-required`: esses dependem do
 * resultado de uma rodada (rede bloqueada agora, sessão deslogada agora), não
 * da fonte em si. Eles vêm de `classifyFailureReason` e entram na conta por
 * `describeAvailability`, a segunda camada em cima desta.
 */
function classifyUsageCapability(source) {
  if (!source || typeof source !== 'object' || !source.usage) {
    return 'unsupported'
  }

  if (source.usage.kind === 'unsupported') {
    return 'unsupported'
  }

  const hasLiveOrLocalPath =
    source.usage.kind === 'live-query' ||
    Boolean(source.localProbe) ||
    Boolean(source.liveQuery)

  if (!source.auth && !hasLiveOrLocalPath) {
    return 'interactive-only'
  }

  return 'available'
}

/**
 * Razão pela qual uma rodada não trouxe número, a partir de sinais estruturados
 * (código do spawn, tempo esgotado, cancelamento, login) e do texto já redigido
 * da saída ou da mensagem do adaptador. Ordem: sessão ausente, CLI ausente,
 * assinatura explícita de rede (ganha da inferência por tempo esgotado: um
 * `ETIMEDOUT` é rede), tempo esgotado, e por fim o genérico `query-failed`.
 * Cancelar a rodada conta como `timeout`: o Reconectar descarta a rodada
 * antes de gravar, então o que chega aqui cancelado foi o teto de 90 s.
 */
function classifyFailureReason({ authStatus, errorCode, timedOut, aborted, text } = {}) {
  if (authStatus === 'logged_out') return 'auth-required'
  if (errorCode === 'ENOENT') return 'cli-missing'
  const hasText = typeof text === 'string'
  if (hasText && NETWORK_FAILURE_PATTERN.test(text)) return 'network-disabled'
  if (timedOut || aborted || (hasText && TIMEOUT_TEXT_PATTERN.test(text))) return 'timeout'
  return 'query-failed'
}

/**
 * Disponibilidade em runtime de uma conta: a capability estática da fonte
 * (`classifyUsageCapability`) e, quando a fonte pode entregar, a razão que a
 * última rodada gravou na amostra. `available` sem mensagem quer dizer que não
 * há impedimento conhecido; um erro sem razão (identidade ambígua, por exemplo)
 * continua explicado pela `errorMessage` da própria amostra.
 */
function describeAvailability({ capability, limitation, latestSample } = {}) {
  if (capability === 'unsupported' || capability === 'interactive-only') {
    return { state: capability, message: limitation ?? null }
  }

  const reason = latestSample?.metadata?.failureReason
  const semNumero = latestSample?.status === 'error' || latestSample?.status === 'unavailable'
  if (semNumero && FAILURE_REASONS.has(reason)) {
    return { state: reason, message: AVAILABILITY_MESSAGES[reason] }
  }

  return { state: 'available', message: null }
}

function sampleHasMetrics(sample) {
  return Array.isArray(sample?.metrics) && sample.metrics.length > 0
}

function cloneValue(value) {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

module.exports = {
  AVAILABILITY_MESSAGES,
  FAILURE_REASONS,
  VALID_SAMPLE_STATUSES,
  VALID_SOURCE_KINDS,
  classifyFailureReason,
  classifyUsageCapability,
  cloneValue,
  createIdentityFingerprint,
  describeAvailability,
  maskIdentity,
  normalizeAccountInput,
  normalizeIdentity,
  normalizeMetrics,
  normalizeNumber,
  normalizeSample: normalizeUsageSample,
  normalizeTimestamp,
  sampleHasMetrics,
}
