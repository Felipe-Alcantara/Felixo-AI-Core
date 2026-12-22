'use strict'

// Os padrões moram em `secret-redaction.cjs`; o Git só acrescenta o que é dele.
const { isSensitiveKeyName, redactSecrets: redactSensitiveText } = require('./secret-redaction.cjs')

const MAX_DIAGNOSTIC_LENGTH = 1200
const GIT_COMMAND_LINE_PATTERN = /^\s*(?:Command failed:\s*)?git(?:\.exe)?(?:\s|$).*/i

/**
 * Retira linhas de erro geradas pelo Node que repetem o comando `git` inteiro.
 * O stderr continua sendo usado como diagnóstico, mas a linha de comando não
 * é uma informação necessária para quem usa o painel.
 *
 * @param {unknown} text
 * @returns {string}
 */
function stripGitCommandLines(text) {
  return String(text ?? '')
    .split(/\r?\n/)
    .filter((line) => !GIT_COMMAND_LINE_PATTERN.test(line))
    .join('\n')
}

/**
 * Redige e compacta texto antes de colocá-lo em uma configuração ou log.
 *
 * @param {unknown} text
 * @returns {string}
 */
function sanitizeGitErrorText(text) {
  const compact = stripGitCommandLines(redactSensitiveText(text))
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .join(' ')
    .trim()

  return compact.length > MAX_DIAGNOSTIC_LENGTH
    ? `${compact.slice(0, MAX_DIAGNOSTIC_LENGTH - 1)}…`
    : compact
}

/**
 * Remove credenciais da URL que será armazenada ou entregue ao Git.
 *
 * Repositórios privados continuam funcionando por meio do credential helper
 * do Git, keychain/credential manager do sistema ou outra autenticação
 * configurada fora da URL. Embutir segredo na URL não é uma forma suportada.
 *
 * @param {unknown} value
 * @returns {string}
 */
function sanitizeGitRemoteUrl(value) {
  const source = String(value ?? '').trim()
  if (!source) {
    return ''
  }

  try {
    const parsed = new URL(source)
    parsed.username = ''
    parsed.password = ''
    parsed.hash = ''

    for (const key of [...parsed.searchParams.keys()]) {
      if (isSensitiveKeyName(key)) {
        parsed.searchParams.delete(key)
      }
    }

    return redactSensitiveText(parsed.toString())
  } catch {
    // URLs não HTTP (por exemplo, uma referência local) não precisam ser
    // normalizadas pela classe URL, mas ainda devem passar pela redação geral.
    return redactSensitiveText(source)
  }
}

/**
 * Monta um diagnóstico útil sem repetir a linha de comando ou o segredo.
 *
 * @param {unknown} error
 * @param {{ stage?: string, repoUrl?: unknown, branch?: unknown }} context
 * @returns {string}
 */
function formatGitError(error, context = {}) {
  const target = sanitizeGitRemoteUrl(context.repoUrl) || 'repositório configurado'
  const stage = sanitizeMetadata(context.stage, 'sincronização')
  const branch = sanitizeMetadata(context.branch, '')
  const code = normalizeErrorCode(error?.code)
  const detail = sanitizeGitErrorText(error?.stderr || error?.message)
  const parts = [
    `Falha no Git durante ${stage}.`,
    `Repositório: ${sanitizeMetadata(target, 'repositório configurado')}.`,
    `Código: ${code}.`,
  ]

  if (branch) {
    parts.push(`Branch: ${branch}.`)
  }
  if (detail) {
    parts.push(`Detalhe: ${detail}`)
  }

  return parts.join(' ')
}

/**
 * Cria um Error que carrega somente a mensagem segura e metadados não
 * sensíveis. O erro original não é anexado ao objeto para evitar que um log
 * futuro serialize stderr/message crus por acidente.
 *
 * @param {unknown} error
 * @param {{ stage?: string, repoUrl?: unknown, branch?: unknown }} context
 * @returns {Error & { code: string, stage: string, isRedactedGitError: true }}
 */
function createRedactedGitError(error, context = {}) {
  const wrapped = new Error(formatGitError(error, context))
  wrapped.name = 'GitSyncError'
  wrapped.code = normalizeErrorCode(error?.code)
  wrapped.stage = sanitizeMetadata(context.stage, 'sincronização')
  wrapped.isRedactedGitError = true
  return wrapped
}

function normalizeErrorCode(value) {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(Math.trunc(value))
  }
  if (typeof value === 'string' && /^[A-Za-z0-9_.-]{1,40}$/.test(value)) {
    return value
  }
  return 'GIT_ERROR'
}

function sanitizeMetadata(value, fallback) {
  const normalized = sanitizeGitErrorText(value)
    .replace(/\s+/g, ' ')
    .trim()
  return normalized || fallback
}

module.exports = {
  createRedactedGitError,
  formatGitError,
  isSensitiveKeyName,
  redactSensitiveText,
  sanitizeGitErrorText,
  sanitizeGitRemoteUrl,
  stripGitCommandLines,
}
