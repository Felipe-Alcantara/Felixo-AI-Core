'use strict'

/**
 * @module agent-webpage-log
 * Registro curto do que acontece num bloco Página Web (mensagens do console,
 * navegações e falhas de carga), para o agente ler com `felixo browser logs`
 * depois da permissão da pessoa. Vive só em memória, por webContents, e guarda
 * as últimas `LIMITE` entradas: nada vai a disco e nada sai daqui sem passar
 * pela redação de `redigirLogs`.
 *
 * Rede: vem do `webContents.debugger` (domínio `Network` do CDP), anexado só ao
 * webview e sem porta aberta, e não do `webRequest` da sessão, que é ouvinte
 * único e o app já usa. `browser logs` mostra método, endereço, status e tipo;
 * `browser network` (`lerRede`) soma cabeçalhos e corpo, redigidos por
 * `network-log-redaction.cjs`.
 */

const { redactSensitiveText } = require('./git-secret-redaction.cjs')
const { redactUrlSecrets } = require('./url-secret-redaction.cjs')
const { redigirCabecalhos, redigirCorpo, redigirEndereco } = require('./network-log-redaction.cjs')

const LIMITE = 200
const TEXTO_MAX = 500
const NIVEIS = ['verbose', 'info', 'warning', 'error']
/** Quantas requisições `browser network` devolve de uma vez: as mais novas que casam com o filtro. */
const REDE_MAX = 50
/** Corpo enviado maior que isto o depurador nem entrega: a memória por bloco fica com teto. */
const CORPO_ENVIADO_MAX = 65536
/** Só destes vale pedir o corpo ao depurador; `redigirCorpo` decide o que sai. */
const MIME_COM_CORPO = /json|x-www-form-urlencoded|^text\/plain/

/** @type {WeakMap<object, { entradas: object[], total: number, rede: object[], totalDeRede: number, capturandoRede: boolean }>} */
const registros = new WeakMap()

function registroDe(wc) {
  let registro = registros.get(wc)
  if (!registro) {
    registro = { entradas: [], total: 0, rede: [], totalDeRede: 0, capturandoRede: false }
    registros.set(wc, registro)
  }
  return registro
}

function anotar(wc, entrada) {
  const registro = registroDe(wc)
  registro.total += 1
  registro.entradas.push({ em: new Date().toISOString(), ...entrada })
  if (registro.entradas.length > LIMITE) registro.entradas.shift()
}

/** Anota que um script de usuário rodou (ou falhou ao injetar) nesta página; aparece em `browser logs`. */
function anotarScript(wc, script, erro) {
  anotar(wc, erro ? { tipo: 'script', nivel: 'error', texto: `script "${script.nome}" não rodou: ${erro instanceof Error ? erro.message : String(erro)}` } : { tipo: 'script', nivel: 'info', texto: `script "${script.nome}" rodou` })
}

/** Liga os ouvintes num webContents de bloco Página Web (chamado uma vez, na criação). */
function observarPagina(wc) {
  if (!wc || typeof wc.on !== 'function' || registros.has(wc)) return
  registroDe(wc)
  wc.on('console-message', (event, nivel, mensagem, linha, origem) => {
    // Electron novo entrega um objeto de evento; o antigo, os argumentos soltos.
    const dados = event && typeof event === 'object' && 'message' in event ? event : { level: nivel, message: mensagem, lineNumber: linha, sourceId: origem }
    const level = typeof dados.level === 'number' ? (NIVEIS[dados.level] ?? 'info') : String(dados.level ?? 'info')
    anotar(wc, { tipo: 'console', nivel: level, texto: String(dados.message ?? ''), origem: String(dados.sourceId ?? ''), linha: dados.lineNumber })
  })
  observarRede(wc)
  wc.on('did-navigate', (_event, url) => anotar(wc, { tipo: 'navegacao', url: String(url ?? '') }))
  wc.on('did-navigate-in-page', (_event, url) => anotar(wc, { tipo: 'navegacao', url: String(url ?? '') }))
  wc.on('did-fail-load', (_event, codigo, descricao, url) => anotar(wc, { tipo: 'erro-de-carga', codigo, texto: String(descricao ?? ''), url: String(url ?? '') }))
}

/**
 * Requisições do bloco pelo CDP. `attach` falha se outro debugger já estiver ligado (o DevTools do
 * próprio bloco, por exemplo): então o bloco só fica sem log de rede, o resto continua.
 */
function observarRede(wc) {
  const dbg = wc.debugger
  if (!dbg || typeof dbg.attach !== 'function') return
  const registro = registroDe(wc)
  /** @type {Map<string, object>} */
  const pendentes = new Map()
  try {
    dbg.attach('1.3')
    void Promise.resolve(dbg.sendCommand('Network.enable', { maxPostDataSize: CORPO_ENVIADO_MAX })).catch(() => {})
  } catch {
    return
  }
  registro.capturandoRede = true
  const responder = (pedido, resposta) => {
    pedido.status = resposta?.status
    pedido.cabecalhosResposta = resposta?.headers
    pedido.mime = String(resposta?.mimeType ?? '')
  }
  dbg.on('message', (_event, metodo, params) => {
    if (metodo === 'Network.requestWillBeSent') {
      const anterior = pendentes.get(params.requestId)
      // O redirecionamento reaproveita o requestId: fecha o salto anterior, que já não tem corpo.
      if (anterior && params.redirectResponse) {
        responder(anterior, params.redirectResponse)
        anterior.requestId = null
      }
      const url = String(params.request?.url ?? '')
      const pedido = {
        requestId: params.requestId,
        em: new Date().toISOString(),
        metodo: params.request?.method ?? 'GET',
        url: url.startsWith('data:') ? url.slice(0, 100) : url,
        recurso: String(params.type ?? ''),
        cabecalhosPedido: params.request?.headers,
        corpoPedido: params.request?.postData,
        temCorpoPedido: params.request?.hasPostData === true,
      }
      pendentes.set(params.requestId, pedido)
      registro.totalDeRede += 1
      registro.rede.push(pedido)
      if (registro.rede.length > LIMITE) registro.rede.shift()
    } else if (metodo === 'Network.responseReceived') {
      const base = pendentes.get(params.requestId)
      if (base) {
        responder(base, params.response)
        anotar(wc, { tipo: 'rede', metodo: base.metodo, url: base.url, status: base.status, recurso: base.recurso })
      }
    } else if (metodo === 'Network.loadingFinished') {
      const base = pendentes.get(params.requestId)
      pendentes.delete(params.requestId)
      if (base) base.terminou = true
    } else if (metodo === 'Network.loadingFailed') {
      const base = pendentes.get(params.requestId)
      pendentes.delete(params.requestId)
      // Sem a requisição de origem (cancelada antes de sair) não há o que contar.
      if (!base) return
      base.erro = String(params.errorText ?? 'falhou')
      if (base.status !== undefined) return
      base.status = 0
      anotar(wc, { tipo: 'rede', metodo: base.metodo, url: base.url, status: 0, recurso: base.recurso, texto: base.erro })
    }
    if (pendentes.size > LIMITE) pendentes.delete(pendentes.keys().next().value)
  })
}

/** O filtro olha o endereço já redigido: senão `--url=` serviria para adivinhar um segredo. */
function casaComFiltro(pedido, { url, metodo, status }) {
  if (url && !redigirEndereco(pedido.url).toLowerCase().includes(String(url).toLowerCase())) return false
  if (metodo && pedido.metodo.toUpperCase() !== String(metodo).toUpperCase()) return false
  if (!status) return true
  const pedidoStatus = String(pedido.status ?? '')
  return /^[1-5]xx$/i.test(status) ? pedidoStatus.length === 3 && pedidoStatus[0] === status[0] : pedidoStatus === status
}

/**
 * O corpo da resposta não fica guardado aqui: é pedido ao depurador na hora.
 * shortcut: o Chromium o descarta quando a página navega; guardar no ato do
 * carregamento se o agente precisar do corpo de páginas anteriores.
 */
async function corpoDaResposta(wc, pedido) {
  if (!pedido.requestId || !pedido.terminou) return undefined
  if (!MIME_COM_CORPO.test(pedido.mime ?? '')) return pedido.mime ? `[omitido: ${pedido.mime}]` : undefined
  try {
    const { body, base64Encoded } = await wc.debugger.sendCommand('Network.getResponseBody', { requestId: pedido.requestId })
    if (!body) return undefined
    return redigirCorpo(base64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body, pedido.mime)
  } catch {
    return '[indisponível: a página já mudou]'
  }
}

function corpoDoPedido(pedido) {
  if (!pedido.temCorpoPedido && !pedido.corpoPedido) return undefined
  if (!pedido.corpoPedido) return '[omitido: grande demais ou binário]'
  const tipo = Object.entries(pedido.cabecalhosPedido ?? {}).find(([nome]) => nome.toLowerCase() === 'content-type')?.[1]
  return redigirCorpo(pedido.corpoPedido, tipo)
}

/**
 * O log de rede completo que o agente recebe: as `REDE_MAX` requisições mais
 * novas que casam com o filtro, tudo redigido.
 *
 * @param {any} wc
 * @param {{ url?: string, metodo?: string, status?: string }} [filtro]
 */
async function lerRede(wc, filtro = {}) {
  const registro = registros.get(wc)
  const encontradas = (registro?.rede ?? []).filter((pedido) => casaComFiltro(pedido, filtro))
  const entradas = []
  for (const pedido of encontradas.slice(-REDE_MAX)) {
    entradas.push({
      em: pedido.em,
      metodo: pedido.metodo,
      url: redigirEndereco(pedido.url),
      status: pedido.status,
      recurso: pedido.recurso,
      ...(pedido.erro ? { erro: pedido.erro } : {}),
      cabecalhosPedido: redigirCabecalhos(pedido.cabecalhosPedido),
      corpoPedido: corpoDoPedido(pedido),
      cabecalhosResposta: redigirCabecalhos(pedido.cabecalhosResposta),
      corpoResposta: await corpoDaResposta(wc, pedido),
    })
  }
  return { entradas, encontradas: encontradas.length, total: registro?.totalDeRede ?? 0, capturando: registro?.capturandoRede === true }
}

/** Redação antes de entregar: segredo em texto e em endereço, texto cortado. */
function redigirLogs(entradas, redact = redactSensitiveText) {
  return entradas.map((entrada) => ({
    ...entrada,
    ...(entrada.texto !== undefined ? { texto: redact(String(entrada.texto)).slice(0, TEXTO_MAX) } : {}),
    ...(entrada.url !== undefined ? { url: redactUrlSecrets(entrada.url) } : {}),
    ...(entrada.origem !== undefined ? { origem: redactUrlSecrets(entrada.origem) } : {}),
  }))
}

/** O que o agente recebe: as últimas entradas, já redigidas, e quantas houve desde que o bloco abriu. */
function lerLogs(wc, redact) {
  const registro = registros.get(wc) ?? { entradas: [], total: 0 }
  return { entradas: redigirLogs(registro.entradas, redact), total: registro.total, limite: LIMITE }
}

module.exports = { LIMITE, REDE_MAX, anotarScript, lerLogs, lerRede, observarPagina, redigirLogs }
