'use strict'

/**
 * @module registro-br-rdap
 * Consulta, só de leitura, de um domínio .br no RDAP público do Registro.br.
 *
 * A resposta traz dado pessoal (`entities`: titular, documento, e-mail) e o IP
 * de quem perguntou (`notices`), e a política de uso proíbe redistribuir. Por
 * isso daqui só sai a lista fechada de campos montada em `resumir`, e cada
 * texto passa por um formato antes (a saída é lida por agentes).
 */

const RDAP = 'https://rdap.registro.br/domain/'

/** Regra do nome (CGI.br/RES/2008/008): vale só a parte antes da categoria. */
const CARACTERES_DO_NOME = /^[a-z0-9àáâãéêíóôõúüç-]+$/
const DATA_ISO = /^\d{4}-\d{2}-\d{2}T[\d:.]+(Z|[+-]\d{2}:\d{2})$/
const SERVIDOR = /^[a-z0-9.-]{1,253}$/
const ESTADOS = { active: 'ativo', inactive: 'inativo' }
const EVENTOS = { registration: 'registradoEm', 'last changed': 'alteradoEm', expiration: 'venceEm' }

const recusa = (message) => ({ ok: false, invalido: true, message })

/**
 * Aceita o nome ou um endereço colado e devolve `{ ok, dominio }`, sem `www` nem
 * outro subdomínio; ou `{ ok: false, message }`.
 *
 * @param {unknown} entrada
 */
function validarNome(entrada) {
  const partes = String(entrada ?? '')
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/^[a-z]+:\/\//, '')
    .split(/[/?#:]/)[0]
    .replace(/\.$/, '')
    .split('.')
  const [nome, ...resto] = partes.slice(-3)
  if (resto.at(-1) !== 'br' || !resto.slice(0, -1).every((parte) => /^[a-z0-9]+$/.test(parte))) {
    return recusa('Informe o domínio completo, terminado em .br (por exemplo, nome.com.br).')
  }
  if (nome.length < 2 || nome.length > 26) {
    const letras = nome.length === 1 ? 'caractere' : 'caracteres'
    return recusa(`O nome "${nome.slice(0, 40)}" tem ${nome.length} ${letras}: o Registro.br aceita de 2 a 26, sem contar o .com.br.`)
  }
  if (!CARACTERES_DO_NOME.test(nome)) return recusa('O nome só aceita letras (com ou sem acento), números e hífen.')
  if (/^\d+$/.test(nome)) return recusa('O nome não pode ter só números.')
  if (nome.startsWith('-') || nome.endsWith('-')) return recusa('O nome não pode começar nem terminar com hífen.')
  return { ok: true, dominio: [nome, ...resto].join('.') }
}

/** Quem cuida do DNS, pelos nomes dos servidores; `null` sem servidor nenhum. */
function classificarZona(servidores) {
  if (!servidores.length) return null
  // `sec` e `auto` são os dois modos do DNS gratuito do Registro.br (medido em 22/12/2026).
  if (servidores.every((servidor) => /^[a-z](\.sec|\.auto)?\.dns\.br$/.test(servidor))) return 'Registro.br'
  if (servidores.every((servidor) => /\.vercel-dns[a-z0-9-]*\.com$/.test(servidor))) return 'Vercel'
  return 'outro provedor'
}

function resumir(corpo) {
  const dominio = String(corpo.ldhName).toLowerCase()
  const reservado = JSON.stringify(corpo.remarks ?? []).includes('reserved')
  if (reservado && !corpo.status) return { ok: true, dominio, situacao: 'reservado' }
  const servidores = (corpo.nameservers ?? [])
    .map((item) => String(item?.ldhName).toLowerCase().replace(/\.$/, ''))
    .filter((servidor) => SERVIDOR.test(servidor))
  const datas = {}
  for (const evento of corpo.events ?? []) {
    const campo = EVENTOS[evento?.eventAction]
    if (campo && DATA_ISO.test(evento.eventDate)) datas[campo] = evento.eventDate
  }
  return {
    ok: true,
    dominio,
    situacao: 'registrado',
    estado: (corpo.status ?? []).filter((item) => /^[a-z ]{1,20}$/.test(item)).map((item) => ESTADOS[item] ?? item),
    ...datas,
    servidores,
    dnssec: corpo.secureDNS?.delegationSigned === true,
    zona: classificarZona(servidores),
  }
}

/**
 * @param {object} [opcoes]
 * @returns {(nome: unknown) => Promise<object>} consulta um domínio; falha vira `{ ok: false, message }`.
 */
function criarConsulta({ fetch = globalThis.fetch, agora = Date.now, tempoLimiteMs = 10_000, validadeMs = 5 * 60_000 } = {}) {
  const cache = new Map()

  async function buscar(dominio) {
    const falha = (message) => ({ ok: false, message })
    let resposta
    try {
      resposta = await fetch(RDAP + encodeURIComponent(dominio), {
        headers: { accept: 'application/rdap+json' },
        signal: AbortSignal.timeout(tempoLimiteMs),
      })
    } catch {
      return falha('Não foi possível falar com o Registro.br (sem internet ou ele demorou demais).')
    }
    // 404 só diz que ninguém registrou: não diz se o nome está livre para registro.
    if (resposta.status === 404) return { ok: true, dominio, situacao: 'nao-registrado' }
    if (resposta.status === 400) return recusa('O Registro.br recusou esse nome como inválido.')
    if (resposta.status === 429) return falha('O Registro.br recusou por consultas demais. Tente daqui a alguns minutos.')
    if (!resposta.ok) return falha(`O Registro.br respondeu com erro (HTTP ${resposta.status}). Tente mais tarde.`)
    const corpo = await resposta.json().catch(() => null)
    if (corpo?.objectClassName !== 'domain' || !SERVIDOR.test(String(corpo.ldhName).toLowerCase())) {
      return falha('O Registro.br respondeu algo que não deu para ler. Tente mais tarde.')
    }
    return resumir(corpo)
  }

  return async function consultarDominio(nome) {
    const valido = validarNome(nome)
    if (!valido.ok) return valido
    const guardado = cache.get(valido.dominio)
    if (guardado && agora() < guardado.ate) return guardado.resultado
    const resultado = await buscar(valido.dominio)
    if (resultado.ok) cache.set(valido.dominio, { resultado, ate: agora() + validadeMs })
    return resultado
  }
}

module.exports = { classificarZona, consultarDominio: criarConsulta(), criarConsulta, validarNome }
