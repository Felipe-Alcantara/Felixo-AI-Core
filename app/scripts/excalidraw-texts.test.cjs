'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const { EMBED_REFUSED_TEXT, translateExcalidrawEmbedWarning } = require('./excalidraw-texts.cjs')

const PROD = path.join(__dirname, '..', 'node_modules', '@excalidraw', 'excalidraw', 'dist', 'prod')

test('o aviso em inglês do embed recusado está uma única vez no pacote e sai na troca', () => {
  const trocados = fs
    .readdirSync(PROD, { recursive: true })
    .filter((file) => file.endsWith('.js'))
    .map((file) => translateExcalidrawEmbedWarning(fs.readFileSync(path.join(PROD, file), 'utf8')))
    .filter(({ replaced }) => replaced > 0)

  assert.equal(trocados.length, 1, 'a frase mudou de lugar (ou de texto) no pacote')
  assert.equal(trocados[0].replaced, 1)
  assert.ok(trocados[0].code.includes(`unableToEmbed:"${EMBED_REFUSED_TEXT}"`))
  assert.doesNotMatch(trocados[0].code, /Raise an issue on GitHub/)
  // Entra entre aspas num código já pronto: aspas, barra ou quebra de linha o quebrariam.
  assert.equal(JSON.stringify(EMBED_REFUSED_TEXT), `"${EMBED_REFUSED_TEXT}"`)
})
