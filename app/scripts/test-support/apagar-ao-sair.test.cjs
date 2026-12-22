'use strict'
require('./pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

const AJUDANTE = path.join(__dirname, 'apagar-ao-sair.cjs')

test('apaga ao sair, mesmo com erro no meio, pasta com acento e arquivo somente leitura', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-apagar-teste-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))

  const r = spawnSync(process.execPath, ['-e', `
    const fs = require('node:fs'), path = require('node:path')
    const { apagarAoSair } = require(${JSON.stringify(AJUDANTE)})
    const pasta = apagarAoSair(fs.mkdtempSync(path.join(${JSON.stringify(base)}, 'saída-')))
    fs.writeFileSync(path.join(pasta, 'objeto'), 'x', { mode: 0o444 })
    apagarAoSair(path.join(${JSON.stringify(base)}, 'nunca-criada'))
    throw new Error('falha no meio')
  `], { encoding: 'utf8' })

  assert.match(r.stderr, /falha no meio/)
  assert.doesNotMatch(r.stderr, /não deu para apagar/)
  assert.deepEqual(fs.readdirSync(base), [])
})
