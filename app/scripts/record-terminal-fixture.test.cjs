'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const path = require('node:path')
const { anonymize, programStatusTexts } = require('./record-terminal-fixture.cjs')

test('o msg do OSC 7501, que vai em base64, também sai anonimizado', () => {
  const workdir = path.join(os.homedir(), 'gravacao')
  const msg = Buffer.from(`approve Write: ${path.join(workdir, 'nota.txt')}`).toString('base64')
  const osc = `\x1b]7501;state=blocked:app=claude-code:kind=permission:msg=${msg}\x07`

  const [text] = programStatusTexts(anonymize(osc, workdir))

  // A pasta vira `/tmp/<algo>-fixture` (o nome da máquina também é trocado, e pode fazer parte dele).
  assert.match(text, /^approve Write: \/tmp\/\w+-fixture.nota\.txt$/)
  // O resto da sequência fica como a CLI escreveu.
  assert.match(anonymize(osc, workdir), /^\x1b\]7501;state=blocked:app=claude-code:kind=permission:msg=[A-Za-z0-9+/=]+\x07$/)
})
