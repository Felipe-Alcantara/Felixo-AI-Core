'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { wantsQuickQuestion, ensureQuickQuestionFolder } = require('./quick-question.cjs')

test('--pergunta na linha de comando pede a caixa; nada mais pede', () => {
  assert.equal(wantsQuickQuestion(['felixo.exe', '--pergunta']), true)
  assert.equal(wantsQuickQuestion(['felixo.exe', '--allow-file-access-from-files', '--pergunta']), true)
  assert.equal(wantsQuickQuestion(['felixo.exe', 'pergunta']), true)
  assert.equal(wantsQuickQuestion(['felixo.exe', '--perguntas', 'arquivo.fxai']), false)
  assert.equal(wantsQuickQuestion(undefined), false)
})

test('a pasta da pergunta rápida fica dentro da pasta de dados do app', () => {
  const criadas = []
  const pasta = ensureQuickQuestionFolder('/dados/felixo', { mkdirSync: (p, o) => criadas.push([p, o]) })
  assert.equal(pasta, path.join('/dados/felixo', 'pergunta-rapida'))
  assert.deepEqual(criadas, [[pasta, { recursive: true }]])
})
