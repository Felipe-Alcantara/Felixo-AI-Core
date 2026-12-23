'use strict'

/** Os textos da interface, lidos do catálogo do app: o roteiro acha cada botão pelo rótulo do idioma em que grava. */

const { registerHooks } = require('node:module')

// Os catálogos importam os da pasta `areas/` sem extensão, como o Vite aceita e o Node não.
registerHooks({ resolve: (nome, contexto, proximo) => proximo(nome.startsWith('./areas/') ? `${nome}.ts` : nome, contexto) })
const { PT_BR } = require('../../src/features/i18n/messages.pt-BR.ts')
const { EN } = require('../../src/features/i18n/messages.en.ts')

const CATALOGOS = { 'pt-BR': PT_BR, en: EN }

/** `t('agentes.cartao.abrirNome', { nome: 'Site' })`. Chave que sumiu do catálogo para o roteiro na hora. */
function rotulos(idioma) {
  const catalogo = CATALOGOS[idioma]
  if (!catalogo) throw new Error(`[midia] idioma sem catálogo: ${idioma}`)
  return (chave, valores = {}) => {
    if (!catalogo[chave]) throw new Error(`[midia] rótulo ausente no catálogo ${idioma}: ${chave}`)
    return catalogo[chave].replace(/\{(\w+)\}/g, (inteiro, nome) => valores[nome] ?? inteiro)
  }
}

const escapar = (texto) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const exato = (texto) => new RegExp(`^${escapar(texto)}$`)
const comeca = (texto) => new RegExp(`^${escapar(texto)}`)

module.exports = { CATALOGOS, comeca, exato, rotulos }
