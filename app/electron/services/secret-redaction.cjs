/**
 * @module secret-redaction
 * O único lugar que sabe reconhecer segredo em texto: formato novo de token ou
 * rótulo novo entra aqui, e só aqui. Usam este módulo a saída das CLIs (Limites
 * e cadeia de contas), o Git, o diagnóstico das CLIs, o QA Logger, a leitura do
 * canvas pelos agentes, a URL exportada e o normalizador de uso.
 *
 * O texto não é confiável (saída de CLI, stderr, página web): todo trecho que
 * pode recomeçar a cada posição tem teto, para 1 MB hostil não congelar o app.
 *
 * Fica de fora, por escolha: valor opaco sem rótulo nem prefixo (um hex longo).
 * Mascará-lo esconderia também hashes de commit e ids de sessão.
 */

'use strict'

const REDACTED = '[oculto]'

// Rótulos cujo valor é segredo: no texto (`api_key: …`) e no nome de propriedade de um objeto.
const LABELS =
  'api[-_ ]?key|access[-_ ]?token|auth[-_ ]?token|oauth[-_ ]?token|refresh[-_ ]?token|id[-_ ]?token|private[-_ ]?token|client[-_ ]?secret|secret|token|password|passwd|pass|senha|pat|signature|sig|cookie|authorization|_auth'

const SENSITIVE_NAME_PATTERN = new RegExp(`^(?:${LABELS})$`, 'i')

// `esquema://usuário:senha@host`: usuário e senha saem, o resto da URL fica. Roda antes do
// rótulo, senão `https://x-access-token:…@host` perderia o host junto.
const URL_USERINFO_PATTERN = /(\b[a-z][a-z0-9+.-]{0,15}:\/\/)[^/?#\s@]+@/gi

// `?token=x&page=2` e `'…?token=x': motivo`: numa URL o valor acaba no separador, e o resto fica.
const QUERY_SECRET_PATTERN = new RegExp(
  `([?&](?:[A-Za-z0-9_.-]{0,40}[_.-])?(?:${LABELS})=)[^&?\\s"'<>]+(?=[&"'<>])`,
  'gi',
)

/**
 * `rótulo: valor` e `rótulo=valor`. O valor é o resto da linha: em
 * `Authorization: Bearer x` o segredo vem depois de um prefixo. O limite à
 * esquerda é "não é letra nem dígito", e não `\b`, que trataria o `_` de
 * `OPENAI_API_KEY` como parte da palavra. O rótulo pode vir entre aspas (JSON).
 * O lookahead pula só o `=[oculto]` que o padrão de query acabou de deixar.
 */
const LABELED_SECRET_PATTERN = new RegExp(
  `(?<![A-Za-z0-9])(${LABELS})\\b(["']?\\s*[:=]\\s*)(?!(?<==)\\[oculto\\][&"'<>])[^\\n]+`,
  'gi',
)

/** `--token xyz`, `--password=xyz`: o valor de um argumento de linha de comando. */
const CLI_ARGUMENT_SECRET_PATTERN =
  /(--(?:access[-_]?token|auth[-_]?token|oauth[-_]?token|refresh[-_]?token|token|password|passwd|pass|secret|api[-_]?key|apikey|pat))(=|\s+)\S+/gi

/** Formatos que se reconhecem sozinhos, sem rótulo. */
const TOKEN_PATTERNS = [
  /\bBearer\s+\S+/gi,
  // `Basic x` e `Token x` só quando o valor tem cara de credencial (dígito, `+`, `=` ou
  // maiúscula no meio): "Basic plan" e "token expired" são texto comum.
  /\b(?:[Bb]asic|BASIC|[Tt]oken|TOKEN)\s+(?=[A-Za-z0-9._~+/=-]{0,64}?(?:[0-9+=]|[a-z][A-Z]))[A-Za-z0-9._~+/=-]{8,}/g,
  /\bsk-[A-Za-z0-9_-]{8,}/g,
  // JWT com ou sem assinatura (`alg: none`). O começo de um trecho vale em qualquer tamanho;
  // colado depois de um `-`, só com cabeçalho de até 256, senão `eyJ-eyJ-…` é quadrático.
  /(?:(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{8,}|\beyJ[A-Za-z0-9_-]{8,256})\.[A-Za-z0-9_-]{8,}(?:\.[A-Za-z0-9_-]*)?/g,
  // Chave de API do Google (Gemini) e OAuth do Google: acesso `ya29.` e renovação `1//`.
  /\bAIza[0-9A-Za-z_-]{35}(?![0-9A-Za-z_-])/g,
  /\bya29\.[A-Za-z0-9_-]{20,}/g,
  /(?<![A-Za-z0-9/])1\/\/[A-Za-z0-9_-]{20,}/g,
  // GitHub, GitLab, PyPI, npm (sem `_`, para não comer `npm_config_cache`), Slack e AWS.
  /\b(?:gh[pousr]_|github_pat_|glpat-|pypi-)[A-Za-z0-9_-]{12,}/g,
  /\bnpm_[A-Za-z0-9]{12,}/g,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  // Chave privada em PEM: o bloco inteiro, ou até o fim se o END foi cortado.
  /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g,
]

// Camada de reserva do normalizador de uso, que descarta o valor suspeito inteiro: aqui basta a
// palavra ou um prefixo (um token cortado não casa com o formato completo). Sem "token" sozinho,
// que derrubaria "200.000 tokens".
const DISCARD_PATTERN =
  /(api[_ -]?key|access[_ -]?token|auth[_ -]?token|\brefresh[_ -]?token|\bid[_ -]?token|bearer|cookie|password|secret|sk-[a-z0-9]|pk-[a-z0-9]|eyJ[a-z0-9_-]{8,}|ya29\.|(?<![a-z0-9/])1\/\/[a-z0-9_-]{20}|AIza[0-9a-z_-]{20}|gh[pousr]_[a-z0-9]{20}|github_pat_|glpat-|npm_[a-z0-9]{36}|xox[abprs]-|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z ]{0,40}PRIVATE KEY|[a-z][a-z0-9+.-]{0,15}:\/\/[^/?#\s@]+@|--(?:(?:access|auth|refresh)-)?token\b|--passw(?:or)?d\b|--secret\b|--api[-_]?key\b)/i
// Atribuição de variável de ambiente (`GITHUB_TOKEN=…`): só em maiúsculas, para
// não pegar "hotkey: Ctrl" ou "monkey: banana".
const ENV_SECRET_ASSIGNMENT_PATTERN = /\b[A-Z][A-Z0-9_]*(?:KEY|TOKEN|SECRET|PASSWORD|PASSWD)\s*[:=]/

/**
 * Mascara segredos preservando o resto da mensagem (e o rótulo, para a pessoa
 * entender o erro sem ver o valor).
 *
 * @param {unknown} text
 * @returns {string}
 */
function redactSecrets(text) {
  let redacted = String(text ?? '')
    .replace(URL_USERINFO_PATTERN, `$1${REDACTED}@`)
    .replace(QUERY_SECRET_PATTERN, `$1${REDACTED}`)
    .replace(LABELED_SECRET_PATTERN, `$1$2${REDACTED}`)
    .replace(CLI_ARGUMENT_SECRET_PATTERN, `$1$2${REDACTED}`)

  for (const pattern of TOKEN_PATTERNS) {
    redacted = redacted.replace(pattern, REDACTED)
  }

  return redacted
}

// Só uma palavra que não cabe na linha é cortada pela CLI: abaixo disto não há o que emendar.
const MIN_WRAPPED_LENGTH = 32
// Teto de linhas emendadas de uma vez (um JWT de 2 KB em 40 colunas).
const MAX_WRAPPED_LINES = 64
// Continuação de uma linha: recuo curto e a primeira palavra.
const CONTINUATION_PATTERN = /^( {0,8})(\S+)/

/**
 * `redactSecrets` para texto de terminal em que a própria CLI quebrou a linha no
 * meio de um segredo (quebra de verdade, às vezes com recuo): emenda a última
 * palavra da linha com o começo das seguintes. O texto só é emendado quando a
 * emenda revela um segredo que linha a linha passava; sem isso, nada muda.
 *
 * @param {unknown} text
 * @returns {string}
 */
function redactWrappedSecrets(text) {
  const original = String(text ?? '').split('\n')
  const lines = [...original]

  for (let first = 0; first < lines.length - 1; first += 1) {
    // O tamanho é o original: a linha que já cedeu o começo continua tendo chegado à margem.
    const width = original[first].length
    if (lines[first] === null || width < MIN_WRAPPED_LENGTH || /\s$/.test(lines[first])) continue

    const heads = []
    for (let next = first + 1; next < lines.length && heads.length < MAX_WRAPPED_LINES; next += 1) {
      const match = CONTINUATION_PATTERN.exec(lines[next])
      if (!match) break
      const [whole, indent, word] = match
      heads.push({ index: next, word, rest: indent + lines[next].slice(whole.length).trimStart() })
      // A palavra só segue para outra linha se ocupou esta até a mesma margem (folga de 2 colunas).
      if (whole.length !== lines[next].length || Math.abs(whole.length - width) > 2) break
    }
    if (!heads.length) continue

    // Desta linha e, num bloco de várias, também da seguinte: ali o segredo pode começar
    // colado à palavra de cima, e o padrão não aceita isso como começo.
    if (!joinIfSecret(lines, first, heads) && heads.length > 1) {
      joinIfSecret(lines, heads[0].index, heads.slice(1))
    }
    // O bloco já foi visto inteiro: o próximo começo é a última linha dele (custo linear).
    first = heads.at(-1).index - 1
  }

  return redactSecrets(lines.filter((line) => line !== null).join('\n'))
}

// Emenda `lines[first]` com as palavras de continuação, se isso revelar um segredo.
function joinIfSecret(lines, first, heads) {
  const line = lines[first]
  const continuation = heads.map((head) => head.word).join('')
  // `lastIndexOf`, não `/\S*$/`: numa linha hostil de 1 MB o regex é quadrático.
  if (line.length - line.lastIndexOf(' ') - 1 + continuation.length < MIN_WRAPPED_LENGTH) return false

  const joined = redactSecrets(line + continuation)
  const alone = redactSecrets(line)
  if (joined === alone + continuation) return false
  if (joined === alone + heads.map((head) => redactSecrets(head.word)).join('')) return false

  lines[first] = joined
  // `null` marca a linha que foi inteira para a de cima.
  for (const head of heads) lines[head.index] = head.rest.trim() ? head.rest : null
  return true
}

/**
 * Diz se um texto deve ser descartado inteiro em vez de mascarado.
 *
 * @param {string} value
 * @returns {boolean}
 */
function looksLikeSecret(value) {
  return DISCARD_PATTERN.test(value) || ENV_SECRET_ASSIGNMENT_PATTERN.test(value) || redactSecrets(value) !== value
}

/**
 * Diz se um NOME de chave (não o conteúdo) indica um valor sensível — para quem
 * redige objeto estruturado (`{"password": "segredo123"}`), onde o rótulo mora
 * no nome da propriedade, não dentro da string.
 *
 * @param {unknown} key
 * @returns {boolean}
 */
function isSensitiveKeyName(key) {
  return typeof key === 'string' && SENSITIVE_NAME_PATTERN.test(key.trim())
}

module.exports = {
  REDACTED,
  isSensitiveKeyName,
  looksLikeSecret,
  redactSecrets,
  redactWrappedSecrets,
}
