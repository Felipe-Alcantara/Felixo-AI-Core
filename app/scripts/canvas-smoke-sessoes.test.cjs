const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const ler = (arquivo) => fs.readFileSync(path.join(__dirname, arquivo), 'utf8')

// A CI e a noturna dividem o smoke em dois runners. Sessão nova fora das duas listas não rodaria, e ninguém veria.
for (const workflow of ['ci.yml', 'nightly.yml']) test(`toda sessão do smoke do canvas está em uma, e só uma, parte do ${workflow}`, () => {
  const todas = /FELIXO_SMOKE_SESSOES \|\| '([A-Z,]+)'/.exec(ler('canvas-smoke.cjs'))?.[1].split(',')
  const partes = [...ler(`../../.github/workflows/${workflow}`).matchAll(/^ +sessoes: ([A-Z,]+)\r?$/gm)].flatMap((parte) => parte[1].split(','))
  assert.ok(todas?.length, 'não achei a lista de sessões em canvas-smoke.cjs')
  assert.deepEqual([...partes].sort(), [...todas].sort())
})
