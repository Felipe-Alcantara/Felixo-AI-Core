'use strict'
const test = require('node:test')
const assert = require('node:assert')
const fs = require('node:fs')
const path = require('node:path')
const { setAppLocale } = require('../../core/app-locale.cjs')
const { TEXTOS, emIdioma } = require('./mcp-catalog-idioma.cjs')

const pasta = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo')
const entradas = fs.readdirSync(pasta).filter((name) => name.endsWith('.json'))
  .map((name) => JSON.parse(fs.readFileSync(path.join(pasta, name), 'utf8')))

function semIngles(pt, en, partes, onde, faltas) {
  if (pt === undefined || pt === null) return
  if (partes.length === 0) {
    if (typeof pt === 'string' && !(typeof en === 'string' && en.trim())) faltas.push(onde)
    return
  }
  const [parte, ...resto] = partes
  if (parte !== '*') return semIngles(pt[parte], en?.[parte], resto, `${onde}/${parte}`, faltas)
  for (const key of Object.keys(pt)) semIngles(pt[key], en?.[key], resto, `${onde}/${key}`, faltas)
}

test('todo texto de tela do catálogo tem o inglês ao lado', () => {
  assert.ok(entradas.length > 0)
  const faltas = []
  for (const { description, felixo } of entradas) {
    for (const caminho of TEXTOS) {
      const pt = caminho === 'description' ? { description } : felixo
      semIngles(pt, felixo.en, caminho.split('/'), felixo.id, faltas)
    }
  }
  assert.deepStrictEqual(faltas, [])
})

test('a tela recebe o idioma do app e nunca o bloco en', (t) => {
  t.after(() => setAppLocale('pt-BR'))
  const entrada = { description: 'Ler.', felixo: { id: 'x', riscos: ['Risco.'], en: { description: 'Read.', riscos: ['Risk.'] } } }
  assert.deepStrictEqual(emIdioma(entrada), { description: 'Ler.', felixo: { id: 'x', riscos: ['Risco.'] } })
  setAppLocale('en')
  assert.deepStrictEqual(emIdioma(entrada), { description: 'Read.', felixo: { id: 'x', riscos: ['Risk.'] } })
})
