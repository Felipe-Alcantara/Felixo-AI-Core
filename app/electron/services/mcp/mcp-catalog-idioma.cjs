'use strict'

/**
 * Inglês do catálogo de MCPs. Cada entrada traz em `felixo.en` o mesmo desenho dos textos que a tela mostra;
 * o que o agente lê continua vindo dos campos de sempre.
 */
const { appText } = require('../../core/app-locale.cjs')

/** Caminhos dos textos de tela; `description` é do server.json, o resto do bloco `felixo`. `*` = cada item. */
const TEXTOS = [
  'description', 'nome', 'autorizacao/passos/*', 'autorizacao/quemPrecisaDoCelular', 'segredos/*/rotulo',
  'segredos/*/comoObter', 'segredos/*/formato', 'preRequisitos/*', 'agentes/*/observacao', 'riscos/*',
  'confirmacao/aviso', 'confirmacao/padroes/*', 'desinstalacao/foraDoApp/*', 'naoOferecidos/*', 'pasta/pergunta',
  'motivo', 'funcao/descricao', 'saude/ajuda', 'variantes/*/nome', 'variantes/*/descricao',
  'variantes/*/autorizacao/passos/*', 'variantes/*/segredos/*/rotulo', 'variantes/*/segredos/*/comoObter',
  'variantes/*/saude/ajuda', 'aceiteDeTermos/regras/*', 'aceiteDeTermos/texto', 'conteudo/*', 'projeto/pergunta',
  'projeto/exemplo', 'projeto/aoAlterar/pergunta', 'projeto/aoAlterar/aviso', 'jobLongo/descricao',
]

function sobrepor(base, en) {
  if (en === undefined || en === null) return base
  if (typeof base === 'string') return typeof en === 'string' ? en : base
  if (Array.isArray(base)) return base.map((item, index) => sobrepor(item, en[index]))
  if (!base || typeof base !== 'object') return base
  return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, sobrepor(value, en[key])]))
}

/** A entrada como a tela a mostra: no idioma do app e sem o bloco `en`. */
function emIdioma(entrada) {
  if (!entrada?.felixo?.en) return entrada
  const { en, ...felixo } = entrada.felixo
  if (!appText(false, true)) return { ...entrada, felixo }
  return { ...entrada, ...(en.description && { description: en.description }), felixo: sobrepor(felixo, en) }
}

module.exports = { TEXTOS, emIdioma }
