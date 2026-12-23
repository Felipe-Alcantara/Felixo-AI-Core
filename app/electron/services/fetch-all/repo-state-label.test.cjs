'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { setAppLocale } = require('../../core/app-locale.cjs')
const { repoStateLabel, REPO_STATE_LABELS } = require('./repo-analyzer.cjs')

test('o rótulo do estado segue o idioma do app; o do agente e do relatório fica em português', () => {
  try {
    setAppLocale('en')
    for (const state of Object.keys(REPO_STATE_LABELS)) {
      const label = repoStateLabel(state)
      assert.ok(label && label !== state, state)
    }
    assert.equal(repoStateLabel('DIRTY'), 'Uncommitted changes')
    assert.equal(REPO_STATE_LABELS.DIRTY, 'Mudanças não commitadas')
  } finally {
    setAppLocale('pt-BR')
  }
  assert.equal(repoStateLabel('DIRTY'), 'Mudanças não commitadas')
})
