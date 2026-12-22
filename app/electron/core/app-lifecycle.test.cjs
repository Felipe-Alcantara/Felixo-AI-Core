'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')

const { shouldQuitWhenAllWindowsClosed } = require('./app-lifecycle.cjs')

test('fechar a última janela encerra o app, inclusive no macOS instalado (nada fica no Dock)', () => {
  assert.equal(shouldQuitWhenAllWindowsClosed(), true)
})

test('no --release-smoke quem encerra é o smoke: fechar a janela oculta da CSP não derruba o PTY', () => {
  assert.equal(shouldQuitWhenAllWindowsClosed({ isReleaseSmoke: true }), false)
})

test('antes da janela principal existir, fechar as janelas ocultas do início (migração de origem) não encerra o app', () => {
  assert.equal(shouldQuitWhenAllWindowsClosed({ mainWindowCreated: false }), false)
  assert.equal(shouldQuitWhenAllWindowsClosed({ mainWindowCreated: true }), true)
})
