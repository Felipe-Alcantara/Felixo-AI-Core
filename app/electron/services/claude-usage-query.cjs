'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { classifyFailureReason } = require('./agent-usage-model.cjs')
const { createAccountCliEnv } = require('./cli-process-manager.cjs')
const { redactSecrets } = require('./official-cli-account-status.cjs')
const { runBufferedCommand } = require('./official-cli-service.cjs')
const { parseClaudeReset } = require('./accounts/reset-time.cjs')
const { appText } = require('../core/app-locale.cjs')

const DEFAULT_TIMEOUT_MS = 30_000
// O executor corta o começo acima de 12 mil caracteres, e a saída em lista de
// eventos (`"verbose": true`) passa disso: medido 12.013.
const OUTPUT_LIMIT = 2 * 1024 * 1024
const noLimitsThisTime = () =>
  appText(
    'O Claude respondeu sem os limites desta vez. Atualize em alguns minutos; se continuar, entre de novo nesta conta.',
    'Claude replied without the limits this time. Refresh in a few minutes; if it continues, sign in to this account again.',
  )
const noLimitsAccount = () =>
  appText('O Claude não informou os limites de uso desta conta. Confira se ela está conectada.', "Claude didn't report this account's usage limits. Check that it's signed in.")

const ISOLAMENTO = [
  '--safe-mode',
  '--tools',
  '',
  '--setting-sources',
  'user',
  // A consulta não pode virar uma conversa retomável.
  '--no-session-persistence',
]
const CLAUDE_USAGE_ARGS = Object.freeze(['-p', '/usage', ...ISOLAMENTO, '--output-format', 'json'])

// O `/usage` lê todo o histórico local para montar o "o que está pesando no uso": medido na 2.1.356
// com 4 GB de histórico, 70 a 230 s e 3,5 GB lidos, além do prazo daqui. O pedido `get_usage` do
// protocolo de controle, com `skip_behaviors`, devolve só os limites. A CLI o marca como
// experimental: quem não o atende cai no `/usage`.
const CLAUDE_LIMITS_ARGS = Object.freeze([
  '-p', ...ISOLAMENTO, '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
])
const LIMITS_REQUEST_ID = 'felixo-limites'
const LIMITS_REQUEST = `${JSON.stringify({
  type: 'control_request',
  request_id: LIMITS_REQUEST_ID,
  request: { subtype: 'get_usage', skip_behaviors: true },
})}\n`

// Sem rede (ou com 401 e 429) a CLI sai com sucesso, sem as janelas ou com as do cache dela: a falha da
// busca aparece apenas no log de depuração (medido na 2.1.356: "Failed to load usage data: ...").
const FETCH_ERROR_PATTERN = /Failed to load usage data: ([^\r\n]{1,200})/

// "Current week (all models): 46% used · day 3 of 7 · resets Dec 2, 2am (America/Sao_Paulo)".
// Sem uso na janela, a CLI omite o trecho do reset. O que ela puser entre o uso e o
// reset (a 2.1.355 põe "day 3 of 7") é ignorado: linha não reconhecida some do painel.
const WINDOW_LINE_PATTERN =
  /^Current (session|week \(all models\)):\s*(\d+(?:[.,]\d+)?)\s*% used(?:\s*·(?!\s*resets\s)[^·]*)*(?:\s*·\s*(resets\s+([^(]+?)(?:\s*\(([^)]+)\))?))?$/i

const WINDOWS = Object.freeze({
  session: { detail: 'currentSession', key: 'rate_limits.five_hour', label: 'Janela de 5 horas' },
  'week (all models)': { detail: 'currentWeek', key: 'rate_limits.seven_day', label: 'Janela de 7 dias' },
})

/**
 * Consulta os limites de uso do Claude: o pedido `get_usage` e, na CLI que não o atende,
 * `claude -p /usage`.
 *
 * Os dois são respondidos pela própria CLI, sem pedido ao modelo e sem terminal
 * interativo. Isso importa: a sessão interativa pergunta "confia nesta pasta?"
 * antes de aceitar qualquer comando, e o Enter do `/status` respondia "não".
 *
 * @param {object} [dependencies]
 * @param {typeof runBufferedCommand} [dependencies.runCommand]
 * @param {() => number} [dependencies.now]
 * @returns {(options?: object) => Promise<object>}
 */
function createClaudeUsageQuery({ runCommand = runBufferedCommand, now = () => Date.now() } = {}) {
  return async function queryClaudeUsage({
    env: accountEnv = {},
    cwd = os.tmpdir(),
    timeoutMs = DEFAULT_TIMEOUT_MS,
    // Cancelamento de fora (teto da rodada ou "Reconectar" no painel).
    signal,
  } = {}) {
    const env = createAccountCliEnv({ providerId: 'claude', profileEnv: accountEnv })
    env.CLAUDE_CODE_SKIP_PROMPT_HISTORY = '1'

    async function consultar(args, input) {
      let debugDir = null
      try {
        // Pasta só desta consulta (0700), apagada em seguida: o log de depuração tem dados da conta.
        debugDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-claude-uso-'))
        const debugFile = path.join(debugDir, 'debug.log')
        const result = await runCommand({
          command: 'claude',
          args: [...args, '--debug-file', debugFile],
          cwd,
          env,
          input,
          timeoutMs,
          signal: signal ?? undefined,
          outputLimit: OUTPUT_LIMIT,
        })
        if (result?.cancelled) return { failed: failure('A consulta de uso do Claude foi cancelada.') }
        if (result?.timedOut) return { failed: failure('A consulta de uso do Claude excedeu o tempo limite.') }
        return { result, fetchError: readFetchError(debugFile) }
      } catch {
        return { failed: failure(appText('Não foi possível iniciar a consulta de uso do Claude.', "Couldn't start the Claude usage query.")) }
      } finally {
        if (debugDir) removeDebugDir(debugDir)
      }
    }

    function measured(parsed) {
      const measuredAt = toIso(now())
      return { ok: true, collectedAt: measuredAt, measuredAt, ...parsed, message: null }
    }

    const limits = await consultar(CLAUDE_LIMITS_ARGS, LIMITS_REQUEST)
    if (limits.failed) return limits.failed

    const answer = readLimitsReply(limits.result?.stdout)
    if (answer) {
      // Busca que falhou não é medição, mesmo com janelas na resposta: o painel fica com o último valor, datado.
      if (limits.fetchError) return failure(fetchErrorMessage(limits.fetchError))
      const parsed = parseClaudeUsageLimits(answer)
      if (parsed.metrics.length) return measured(parsed)
      return failure(answer.rate_limits_available ? noLimitsThisTime() : noLimitsAccount())
    }

    const { failed, result, fetchError } = await consultar(CLAUDE_USAGE_ARGS)
    if (failed) return failed

    const reply = readJsonReply(result?.stdout)
    if (!reply) {
      return failure('O Claude não respondeu à consulta de uso. Confira se ele está atualizado.')
    }
    // Uma CLI que não conheça o comando o mandaria ao modelo: a resposta dele
    // não é leitura de limite, mesmo que pareça uma.
    if (reply.num_turns !== 0) {
      return failure('Esta versão do Claude não informa o uso sem abrir uma conversa. Atualize o Claude.')
    }

    const parsed = parseClaudeUsageText(reply.result, { now })
    if (fetchError) return failure(fetchErrorMessage(fetchError))
    if (result.ok !== true || reply.is_error || !parsed.metrics.length) {
      return failure(missingLimitsMessage(reply, result))
    }

    return measured(parsed)
  }
}

const queryClaudeUsage = createClaudeUsageQuery()

function readFetchError(debugFile) {
  try {
    return FETCH_ERROR_PATTERN.exec(fs.readFileSync(debugFile, 'utf8'))?.[1] ?? null
  } catch {
    // CLI que não gravou o log: fica a mensagem genérica.
    return null
  }
}

function removeDebugDir(debugDir) {
  // `unlinkSync`, não `rmSync`: o do Node 25 não apaga em caminho com acento.
  try {
    fs.unlinkSync(path.join(debugDir, 'debug.log'))
  } catch {
    // Sem log, ou ainda preso por uma CLI encerrada à força.
  }
  try {
    fs.rmdirSync(debugDir)
  } catch {
    // Sobra na pasta temporária do sistema.
  }
}

function fetchErrorMessage(fetchError) {
  if (classifyFailureReason({ text: fetchError }) === 'network-disabled') {
    return appText(`Sem rede para ler o uso do Claude (${fetchError}).`, `No network to read Claude's usage (${fetchError}).`)
  }
  return appText(
    `O Claude não conseguiu buscar o uso agora (${fetchError}). Atualize em alguns minutos; se continuar, entre de novo nesta conta.`,
    `Claude couldn't fetch the usage now (${fetchError}). Refresh in a few minutes; if it continues, sign in to this account again.`,
  )
}

/**
 * Por que veio sem limites. É o que o painel mostra e o que o log de QA guarda.
 * Aqui chega o que veio sem a linha de falha no log: um 500, por exemplo, não
 * vira erro na CLI, que sai com sucesso só sem as janelas (medido na 2.1.356).
 */
function missingLimitsMessage(reply, result) {
  if (result.ok === true && !reply.is_error) {
    if (/^Current /m.test(reply.result)) {
      return appText('O Claude informou o uso num formato que o app não reconhece. Atualize o app.', "Claude reported usage in a format the app doesn't recognize. Update the app.")
    }
    if (/^You are currently using your /m.test(reply.result)) {
      return noLimitsThisTime()
    }
  }
  return noLimitsAccount()
}

/** A resposta do pedido `get_usage`, ou `null` quando a CLI não o atendeu. */
function readLimitsReply(stdout) {
  for (const line of String(stdout ?? '').split('\n')) {
    if (!line.includes('"control_response"')) continue
    try {
      const { response } = JSON.parse(line)
      if (response?.request_id === LIMITS_REQUEST_ID && response.subtype === 'success') {
        return response.response ?? null
      }
    } catch {
      // Linha cortada: segue procurando.
    }
  }
  return null
}

function parseClaudeUsageLimits({ rate_limits: limits }) {
  const metrics = []
  const usage = {}

  for (const [field, window] of [['five_hour', WINDOWS.session], ['seven_day', WINDOWS['week (all models)']]]) {
    const used = limits?.[field]?.utilization
    if (!Number.isFinite(used)) continue
    const reset = Date.parse(limits[field].resets_at)
    const resetAt = Number.isFinite(reset) ? new Date(reset).toISOString() : null
    metrics.push(toMetric(window, used, resetAt))
    usage[window.detail] = { used, ...(resetAt ? { resetAt } : {}) }
  }

  const byModel = [limits?.model_scoped]
    .flat()
    .filter((item) => typeof item?.display_name === 'string' && Number.isFinite(item.utilization))
    .map((item) => appText(`${item.display_name}: ${item.utilization}% da janela de 7 dias`, `${item.display_name}: ${item.utilization}% of the 7-day window`))
  if (byModel.length) usage.usageByModel = byModel

  return { metrics, details: metrics.length ? { usage } : null }
}

function toMetric(window, used, resetAt) {
  return {
    key: window.key,
    label: window.label,
    used,
    limit: 100,
    remaining: Math.max(0, 100 - used),
    unit: '%',
    precision: 'percentage',
    resetAt,
  }
}

/**
 * A saída é uma linha de JSON, e avisos da CLI podem vir antes dela. A linha é o
 * evento `result` ou, com `"verbose": true` nas configurações da pessoa, a lista
 * de todos os eventos.
 */
function readJsonReply(stdout) {
  for (const line of String(stdout ?? '').split('\n').reverse()) {
    if (!/^\s*[[{]/.test(line)) continue
    try {
      const reply = [JSON.parse(line)].flat().find((event) => typeof event?.result === 'string')
      if (reply) return reply
    } catch {
      // Linha cortada ou aviso que começa com chave: segue procurando.
    }
  }
  return null
}

function parseClaudeUsageText(output, { now = () => Date.now() } = {}) {
  // A saída vai até o banco e o renderer: redigir antes de extrair qualquer campo.
  const lines = redactSecrets(String(output ?? ''))
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .map((line) => line.slice(0, 500))
  const metrics = []
  const usage = {}

  for (const line of lines) {
    const match = line.match(WINDOW_LINE_PATTERN)
    if (!match) continue
    const [, name, rawPercent, resetText, resetValue, timeZone] = match
    const window = WINDOWS[name.toLowerCase()]
    const used = Number(rawPercent.replace(',', '.'))
    const resetAt = resetValue ? parseClaudeReset(resetValue, now(), timeZone ?? null) : null

    metrics.push(toMetric(window, used, resetAt))
    usage[window.detail] = {
      used,
      ...(resetAt ? { resetAt } : {}),
      ...(resetText ? { resetText } : {}),
    }
  }

  if (lines.length) usage.lines = lines.slice(0, 64)

  return { metrics, details: lines.length ? { usage } : null }
}

function failure(message) {
  return { ok: false, collectedAt: null, measuredAt: null, metrics: [], details: null, message }
}

function toIso(value) {
  const timestamp = Number(value)
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : new Date().toISOString()
}

module.exports = {
  CLAUDE_USAGE_ARGS,
  createClaudeUsageQuery,
  parseClaudeReset,
  parseClaudeUsageText,
  queryClaudeUsage,
}
