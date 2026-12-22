'use strict'

/**
 * @module network-log-redaction
 * O que sai do log de rede para um agente (`felixo browser network`): endereço,
 * cabeçalhos e corpo sem cookie, Authorization, token nem senha. Puro, sem Electron.
 *
 * Corpo só sai se for JSON ou formulário, onde o nome do campo diz o que é
 * segredo. HTML, script e texto solto podem levar token sem rótulo nenhum (campo
 * oculto, variável inline) e ficam de fora.
 */

const { REDACTED, redactSecrets } = require('./secret-redaction.cjs')
const { isSensitiveParameter, redactUrlSecrets } = require('./url-secret-redaction.cjs')

/** O que sai de cada corpo. */
const CORPO_MAX = 20000
/** Acima disto o corpo nem é redigido: não sai nada dele. */
const CORPO_BRUTO_MAX = 1_000_000
const VALOR_MAX = 2000
const PROFUNDIDADE_MAX = 30

const NOME_SENSIVEL = /password|passwd|passphrase|passcode|senha|secret|token|authoriz|authentic|assertion|cookie|credential|signature|apikey|privatekey|accesskey|sessionid|sessid|samlresponse|mnemonic|csrf|xsrf|jwt|cardnumber|creditcard/
const PALAVRAS_SENSIVEIS = new Set(['pass', 'pwd', 'auth', 'sid', 'sig', 'key', 'keys', 'pin', 'otp', 'totp', 'cvv', 'cvc', 'session', 'sessions', 'bearer', 'pat'])
const CABECALHOS_INOFENSIVOS = new Set(['www-authenticate', 'proxy-authenticate', 'access-control-allow-credentials', ':authority'])

// `a=1&token=x`, `?code=x#id_token=y`: em endereço, cabeçalho ou dentro de um texto.
const PAR = /(^|[?&#;])([\w.%[\]-]{1,100})=([^&#;\s<>"']+)/g
// `userToken: "x"`, `senha='y'`: literal de GraphQL, script e XML. Trechos com teto para texto hostil.
const ATRIBUICAO = /\b([A-Za-z_][\w-]{0,60})(["']?\s{0,5}[:=]\s{0,5})("(?:[^"\\\n]|\\.){0,1000}"|'(?:[^'\\\n]|\\.){0,1000}')/g

function palavrasDe(nome) {
  return String(nome).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
}

function nomeSensivel(nome) {
  const palavras = palavrasDe(nome)
  return palavras.some((palavra) => PALAVRAS_SENSIVEIS.has(palavra)) || NOME_SENSIVEL.test(palavras.join(''))
}

/**
 * `code` é o código de login, 2FA e OAuth, mas também o código de erro que ajuda
 * a depurar: só fica o que não tem cara de segredo (`200`, `invalid_grant`).
 */
function codigoSecreto(nome, valor) {
  if (!palavrasDe(nome).some((palavra) => palavra === 'code' || palavra === 'codes' || palavra === 'codigo')) return false
  if (typeof valor === 'number') return valor >= 1000
  return !(typeof valor === 'string' && /^[A-Za-z_.-]{0,60}$/.test(valor))
}

function redigirTexto(texto) {
  const semPares = texto.replace(PAR, (par, separador, nome, valor) =>
    nomeSensivel(nome) || isSensitiveParameter(nome, valor) ? `${separador}${nome}=${REDACTED}` : par,
  )
  return redactSecrets(
    semPares.replace(ATRIBUICAO, (trecho, nome, meio, valor) => (nomeSensivel(nome) ? `${nome}${meio}${valor[0]}${REDACTED}${valor[0]}` : trecho)),
  )
}

function lerJson(texto) {
  if (!/^\s*[[{]/.test(texto)) return undefined
  try {
    return JSON.parse(texto)
  } catch {
    return undefined
  }
}

function redigirValor(valor, nome, nivel = 0) {
  if (valor === null || typeof valor === 'boolean') return valor
  if (nome !== undefined && (nomeSensivel(nome) || codigoSecreto(nome, valor))) return REDACTED
  if (typeof valor === 'string') {
    // JSON dentro de texto (`{"data":"{\"password\":…}"}`) é aberto e redigido pelo nome também.
    const json = nivel < PROFUNDIDADE_MAX ? lerJson(valor) : undefined
    return json === undefined ? redigirTexto(valor) : JSON.stringify(redigirValor(json, undefined, nivel + 1))
  }
  if (typeof valor !== 'object') return valor
  if (nivel >= PROFUNDIDADE_MAX) return '[aninhado demais]'
  // O nome do campo também vem como valor: `["password","x"]` e `{"name":"password","value":"x"}`.
  const ehRotulo = (item) => typeof item === 'string' && item.length <= 60 && nomeSensivel(item)
  if (Array.isArray(valor)) {
    if (valor.length === 2 && ehRotulo(valor[0])) return [redigirTexto(valor[0]), REDACTED]
    return valor.map((item) => redigirValor(item, undefined, nivel + 1))
  }
  const rotulado = Object.values(valor).some(ehRotulo)
  return Object.fromEntries(
    Object.entries(valor).map(([chave, item]) => [
      redigirTexto(chave),
      rotulado && /^(value|valor)$/i.test(chave) ? REDACTED : redigirValor(item, chave, nivel + 1),
    ]),
  )
}

function redigirEndereco(url) {
  return redigirTexto(redactUrlSecrets(url)).slice(0, VALOR_MAX)
}

function redigirCabecalhos(cabecalhos) {
  return Object.fromEntries(
    Object.entries(cabecalhos ?? {}).map(([nome, valor]) => {
      const minusculo = nome.toLowerCase()
      const segredo = !CABECALHOS_INOFENSIVOS.has(minusculo) && (nomeSensivel(nome) || /cookie|auth|key/.test(minusculo))
      return [nome, segredo ? REDACTED : redigirTexto(String(valor)).slice(0, VALOR_MAX)]
    }),
  )
}

/**
 * Redige o corpo inteiro e só depois corta: cortar antes quebraria o JSON e
 * deixaria passar o segredo do começo.
 */
function redigirCorpo(texto, mime) {
  const tipo = String(mime ?? '').split(';')[0].trim().toLowerCase()
  if (texto.length > CORPO_BRUTO_MAX) return `[omitido: ${texto.length} caracteres, grande demais]`
  const json = lerJson(texto)
  // Sem nenhum valor não é formulário: pode ser um token solto com o tipo errado.
  const pares = tipo === 'application/x-www-form-urlencoded' ? [...new URLSearchParams(texto)] : []
  let limpo
  if (json !== undefined) {
    limpo = JSON.stringify(redigirValor(json))
  } else if (pares.some(([, valor]) => !/^=*$/.test(valor))) {
    limpo = pares.map(([nome, valor]) => `${redigirTexto(nome)}=${redigirValor(valor, nome)}`).join('&')
  } else {
    return `[omitido: ${tipo || 'tipo não informado'}, ${texto.length} caracteres (só sai corpo JSON ou de formulário)]`
  }
  return limpo.length > CORPO_MAX ? `${limpo.slice(0, CORPO_MAX)}… [cortado: ${CORPO_MAX} de ${limpo.length} caracteres]` : limpo
}

module.exports = { CORPO_BRUTO_MAX, CORPO_MAX, redigirCabecalhos, redigirCorpo, redigirEndereco }
