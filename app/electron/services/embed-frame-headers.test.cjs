'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const test = require('node:test')
const { appId } = require('../../package.json').build
const { YOUTUBE_REFERER, registerEmbedFrameHeaders, withAppAncestor } = require('./embed-frame-headers.cjs')

/** Os ouvintes que o módulo registra, chamados como o Electron chama. */
function ouvintes() {
  const registrados = {}
  const guardar = (nome) => (filtro, ouvinte) => { registrados[nome] = { urls: filtro.urls, ouvinte } }
  registerEmbedFrameHeaders({ onBeforeSendHeaders: guardar('pedido'), onHeadersReceived: guardar('resposta') })
  const chamar = (nome, detalhes) => {
    let resposta
    registrados[nome].ouvinte(detalhes, (valor) => { resposta = valor })
    return resposta
  }
  return { registrados, chamar }
}

test('o YouTube recebe o Referer do app só no frame que chega sem nenhum', () => {
  const { registrados, chamar } = ouvintes()
  assert.deepEqual(registrados.pedido.urls, ['https://www.youtube.com/embed/*'])
  assert.equal(YOUTUBE_REFERER, `https://${appId}`)
  const pedido = (resourceType, requestHeaders) => chamar('pedido', { resourceType, requestHeaders }).requestHeaders
  assert.equal(pedido('subFrame', { Accept: '*/*' }).Referer, YOUTUBE_REFERER)
  assert.deepEqual(pedido('subFrame', { referer: 'http://127.0.0.1:5173/' }), { referer: 'http://127.0.0.1:5173/' })
  assert.deepEqual(pedido('mainFrame', { Accept: '*/*' }), { Accept: '*/*' })
})

test('app: entra no frame-ancestors só onde o site já libera qualquer página', () => {
  const csp = (valor) => withAppAncestor({ 'Content-Security-Policy': [valor] })['Content-Security-Policy'][0]
  assert.equal(csp("default-src 'none'; frame-ancestors *"), "default-src 'none'; frame-ancestors * app:")
  assert.equal(csp('frame-ancestors * chrome-extension://*; img-src *'), 'frame-ancestors * app: chrome-extension://*; img-src *')
  for (const intacta of ["frame-ancestors 'self'", 'frame-ancestors https://*.github.com', "default-src *; frame-ancestors 'none'; img-src *"]) {
    assert.equal(csp(intacta), intacta)
  }
})

test('a resposta só muda em subframe de Gist e Reddit, e os outros cabeçalhos ficam', () => {
  const { registrados, chamar } = ouvintes()
  assert.deepEqual(registrados.resposta.urls, ['https://gist.github.com/*', 'https://embed.reddit.com/*'])
  const responseHeaders = { 'content-security-policy': ['frame-ancestors *'], 'x-frame-options': ['ALLOWALL'] }
  assert.deepEqual(chamar('resposta', { resourceType: 'subFrame', responseHeaders }).responseHeaders, {
    'content-security-policy': ['frame-ancestors * app:'],
    'x-frame-options': ['ALLOWALL'],
  })
  assert.deepEqual(chamar('resposta', { resourceType: 'mainFrame', responseHeaders }), {})
})
