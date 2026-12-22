'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { LIMITE, REDE_MAX, lerLogs, lerRede, observarPagina } = require('./agent-webpage-log.cjs')
const { inspecionarPagina } = require('./agent-webpage-inspect.cjs')
const { normalizarPedido } = require('./fetch-all/agent-requests.cjs')

function paginaFalsa(url = 'https://exemplo.test/') {
  const wc = new EventEmitter()
  wc.getURL = () => url
  return wc
}

test('guarda console, navegação e falha de carga na ordem em que acontecem', () => {
  const wc = paginaFalsa()
  observarPagina(wc)
  wc.emit('console-message', { level: 3, message: 'quebrou', lineNumber: 7, sourceId: 'https://exemplo.test/app.js' })
  wc.emit('did-navigate', {}, 'https://exemplo.test/b')
  wc.emit('did-fail-load', {}, -105, 'ERR_NAME_NOT_RESOLVED', 'https://nao-existe.test/')

  const { entradas, total } = lerLogs(wc)
  assert.equal(total, 3)
  assert.deepEqual(
    entradas.map((entrada) => [entrada.tipo, entrada.nivel, entrada.texto, entrada.url]),
    [
      ['console', 'error', 'quebrou', undefined],
      ['navegacao', undefined, undefined, 'https://exemplo.test/b'],
      ['erro-de-carga', undefined, 'ERR_NAME_NOT_RESOLVED', 'https://nao-existe.test/'],
    ],
  )
})

test('aceita também o formato antigo do evento de console (argumentos soltos)', () => {
  const wc = paginaFalsa()
  observarPagina(wc)
  wc.emit('console-message', {}, 1, 'olá', 3, 'https://exemplo.test/x.js')

  assert.deepEqual(lerLogs(wc).entradas.map((entrada) => [entrada.nivel, entrada.texto]), [['info', 'olá']])
})

test('guarda só as últimas entradas e conta o total', () => {
  const wc = paginaFalsa()
  observarPagina(wc)
  for (let i = 0; i < LIMITE + 30; i += 1) wc.emit('did-navigate', {}, `https://exemplo.test/${i}`)

  const { entradas, total } = lerLogs(wc)
  assert.equal(entradas.length, LIMITE)
  assert.equal(total, LIMITE + 30)
  assert.equal(entradas.at(-1).url, `https://exemplo.test/${LIMITE + 29}`)
})

test('redige segredo no texto e na query dos endereços antes de entregar', () => {
  const wc = paginaFalsa()
  observarPagina(wc)
  wc.emit('console-message', { level: 1, message: 'Authorization: Bearer abcdefghijklmnopqrstuvwxyz0123456789', lineNumber: 1, sourceId: '' })
  wc.emit('did-navigate', {}, 'https://exemplo.test/cb?code=segredo123456&ok=1')

  const texto = JSON.stringify(lerLogs(wc))
  assert.doesNotMatch(texto, /abcdefghijklmnopqrstuvwxyz0123456789/)
  assert.doesNotMatch(texto, /segredo123456/)
  assert.match(texto, /ok=1/)
})

/** Bloco com o depurador falso: `rede(metodo, params)` entrega um evento do CDP. */
function paginaComDepurador(corpos = {}) {
  const wc = paginaFalsa()
  const dbg = new EventEmitter()
  dbg.attach = () => {}
  dbg.sendCommand = async (comando, params) => {
    if (comando !== 'Network.getResponseBody') return {}
    if (!(params.requestId in corpos)) throw new Error('No resource with given identifier found')
    return { body: corpos[params.requestId], base64Encoded: false }
  }
  wc.debugger = dbg
  observarPagina(wc)
  const rede = (metodo, params) => dbg.emit('message', {}, `Network.${metodo}`, params)
  return { wc, rede }
}

test('browser network: cabeçalhos e corpos saem redigidos, com filtro por endereço, método e status', async () => {
  const { wc, rede } = paginaComDepurador({ 1: '{"token":"SEGREDO1","nome":"ana"}' })
  rede('requestWillBeSent', {
    requestId: '1',
    type: 'XHR',
    request: {
      method: 'POST',
      url: 'https://exemplo.test/api/login?access_token=SEGREDO2',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer SEGREDO3' },
      postData: '{"password":"SEGREDO4"}',
      hasPostData: true,
    },
  })
  rede('responseReceived', { requestId: '1', response: { status: 200, mimeType: 'application/json', headers: { 'Set-Cookie': 'sid=SEGREDO5' } } })
  rede('loadingFinished', { requestId: '1' })
  // Redirecionamento: mesmo requestId, o salto anterior vira uma linha própria, sem corpo.
  rede('requestWillBeSent', { requestId: '2', request: { method: 'GET', url: 'https://exemplo.test/entrar', headers: {} } })
  rede('requestWillBeSent', {
    requestId: '2',
    request: { method: 'GET', url: 'https://exemplo.test/painel', headers: {} },
    redirectResponse: { status: 302, headers: { Location: '/painel?code=SEGREDO6' }, mimeType: '' },
  })
  rede('loadingFailed', { requestId: '2', errorText: 'net::ERR_ABORTED' })

  const tudo = await lerRede(wc)
  assert.doesNotMatch(JSON.stringify(tudo), /SEGREDO/)
  assert.deepEqual(tudo.entradas.map((e) => [e.metodo, e.status]), [['POST', 200], ['GET', 302], ['GET', 0]])
  assert.equal(tudo.entradas[0].corpoPedido, '{"password":"[oculto]"}')
  assert.equal(tudo.entradas[0].corpoResposta, '{"token":"[oculto]","nome":"ana"}')
  assert.equal(tudo.entradas[1].corpoResposta, undefined)

  const quantas = async (filtro) => (await lerRede(wc, filtro)).encontradas
  assert.equal(await quantas({ url: '/API/' }), 1)
  assert.equal(await quantas({ metodo: 'get' }), 2)
  assert.equal(await quantas({ status: '3xx' }), 1)
  assert.equal(await quantas({ status: '0' }), 1)
  // O filtro olha o endereço redigido: não serve para adivinhar o token.
  assert.equal(await quantas({ url: 'SEGREDO2' }), 0)
})

test('browser network: corpo que o depurador já descartou e devolve só as mais novas', async () => {
  const { wc, rede } = paginaComDepurador()
  for (let i = 0; i < REDE_MAX + 5; i += 1) {
    rede('requestWillBeSent', { requestId: String(i), request: { method: 'GET', url: `https://exemplo.test/${i}`, headers: {} } })
    rede('responseReceived', { requestId: String(i), response: { status: 200, mimeType: 'application/json', headers: {} } })
    rede('loadingFinished', { requestId: String(i) })
  }

  const { entradas, encontradas, capturando } = await lerRede(wc)
  assert.equal(capturando, true)
  assert.equal(encontradas, REDE_MAX + 5)
  assert.equal(entradas.length, REDE_MAX)
  assert.equal(entradas[0].url, 'https://exemplo.test/5')
  assert.match(entradas[0].corpoResposta, /indisponível/)
})

test('inspecionarPagina com tipo rede grava o arquivo e devolve só o resumo', async () => {
  const { wc, rede } = paginaComDepurador()
  rede('requestWillBeSent', { requestId: '1', request: { method: 'GET', url: 'https://exemplo.test/a', headers: { Cookie: 'x=SEGREDO' } } })
  const pastaCapturas = path.join(os.tmpdir(), 'rede')

  const resultado = await inspecionarPagina({ guest: wc, tipo: 'rede', pastaCapturas, idDoPedido: 'p1' })
  assert.equal(resultado.ok, true)
  assert.equal(resultado.linhas.length, 1)
  assert.equal(resultado.linhas[0].cabecalhosPedido, undefined)
  const gravado = fs.readFileSync(resultado.arquivo, 'utf8')
  assert.match(gravado, /"Cookie": "\[oculto\]"/)
  assert.doesNotMatch(gravado, /SEGREDO/)
})

test('página que nunca foi observada devolve lista vazia, e observar duas vezes não duplica ouvintes', () => {
  assert.deepEqual(lerLogs(paginaFalsa()).entradas, [])
  const wc = paginaFalsa()
  observarPagina(wc)
  observarPagina(wc)
  wc.emit('did-navigate', {}, 'https://exemplo.test/')
  assert.equal(lerLogs(wc).entradas.length, 1)
})

test('inspecionarPagina com tipo logs devolve as entradas redigidas e o endereço sem segredo', async () => {
  const wc = paginaFalsa('https://exemplo.test/p?token=abcdef1234567890')
  observarPagina(wc)
  wc.emit('console-message', { level: 2, message: 'aviso', lineNumber: 2, sourceId: '' })

  const resultado = await inspecionarPagina({ guest: wc, tipo: 'logs', pastaCapturas: '', idDoPedido: 'x' })
  assert.equal(resultado.ok, true)
  assert.equal(resultado.tipo, 'logs')
  assert.doesNotMatch(resultado.url, /abcdef1234567890/)
  assert.equal(resultado.entradas[0].nivel, 'warning')
})

test('o repositório de pedidos aceita o tipo logs e recusa o que não é inspeção', () => {
  assert.equal(normalizarPedido('pagina-inspecionar', { idDoElemento: 'web-1', tipo: 'logs' }).tipo, 'logs')
  assert.throws(() => normalizarPedido('pagina-inspecionar', { idDoElemento: 'web-1', tipo: 'cookies' }), /não reconhecido/)
})
