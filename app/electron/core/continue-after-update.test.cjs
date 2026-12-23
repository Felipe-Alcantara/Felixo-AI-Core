'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { CONTINUE_AFTER_UPDATE_KEY, LAST_VERSION_KEY, createContinueAfterUpdate, registerContinueAfterUpdateIpc } = require('./continue-after-update.cjs')

const repositorio = (valores = {}) => {
  const mapa = new Map(Object.entries(valores))
  return { mapa, get: (chave) => mapa.get(chave), set: (chave, valor) => mapa.set(chave, valor) }
}
const RETOMADA = ['--resume', 'conversa-1', '--model', 'opus']

test('só a primeira abertura de uma versão nova continua sozinha', () => {
  const settingsRepository = repositorio({ [LAST_VERSION_KEY]: '0.1.724' })
  assert.equal(createContinueAfterUpdate({ settingsRepository, version: '0.1.725' }).active(), true)
  assert.equal(settingsRepository.mapa.get(LAST_VERSION_KEY), '0.1.725')
  assert.equal(createContinueAfterUpdate({ settingsRepository, version: '0.1.725' }).active(), false, 'numa queda, o app pergunta')
  assert.equal(createContinueAfterUpdate({ settingsRepository: repositorio(), version: '0.1.725' }).active(), true, 'veio de uma versão que não guardava')
})

test('desligada, ou sem conseguir gravar a versão, não continua', () => {
  assert.equal(createContinueAfterUpdate({ settingsRepository: repositorio({ [CONTINUE_AFTER_UPDATE_KEY]: false }), version: '2' }).active(), false)
  const quebrado = { get: () => '1', set: () => { throw new Error('disco cheio') } }
  assert.equal(createContinueAfterUpdate({ settingsRepository: quebrado, version: '2' }).active(), false)
})

test('o Claude retomado sobe com o Remote Control e sem a pergunta de retomada, uma vez por bloco', () => {
  const depois = createContinueAfterUpdate({ settingsRepository: repositorio(), version: '2' })
  depois.expect([['canvas:a', 'Revisor'], ['canvas:b', 'Escritor'], ['canvas:c', 'Por chave']])
  const abrir = (sessionId, args = RETOMADA, podeRemoto = true) => depois.claudeLaunch({ sessionId, args, remoteControl: () => podeRemoto })

  const env = { CLAUDE_CODE_RESUME_THRESHOLD_MINUTES: '525600' }
  assert.deepEqual(abrir('canvas:a'), { args: ['--remote-control', 'Revisor'], env })
  assert.equal(abrir('canvas:a'), null, 'o Reiniciar, depois, é da pessoa')
  assert.deepEqual(abrir('canvas:b', [...RETOMADA, '--remote-control', 'Nome da pessoa']), { args: [], env })
  assert.deepEqual(abrir('canvas:c', RETOMADA, false), { args: [], env }, 'conta por chave não tem Remote Control')
  assert.equal(abrir('canvas:novo'), null)
})

test('IPC: lê, grava e recusa valor inválido', () => {
  const canais = {}
  const settingsRepository = repositorio()
  registerContinueAfterUpdateIpc({ ipcMain: { handle: (nome, fn) => { canais[nome] = fn } }, continueAfterUpdate: createContinueAfterUpdate({ settingsRepository, version: '2' }) })
  assert.deepEqual(canais['agents-after-update:get'](), { ok: true, enabled: true, continueNow: true })
  assert.deepEqual(canais['agents-after-update:set'](null, false), { ok: true, enabled: false, continueNow: false })
  assert.equal(settingsRepository.mapa.get(CONTINUE_AFTER_UPDATE_KEY), false)
  assert.equal(canais['agents-after-update:set'](null, 'sim').ok, false)
})
