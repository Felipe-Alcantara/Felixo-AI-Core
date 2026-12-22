'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')

const { registerAppRelaunchIpcHandlers } = require('./app-relaunch-ipc-handlers.cjs')

function setup({ live = 0, outcome = { ok: true, method: 'app-relaunch', detail: null, pid: null } } = {}) {
  const handlers = new Map()
  const calls = []
  const app = {
    releaseSingleInstanceLock: () => calls.push('release-lock'),
    requestSingleInstanceLock: () => calls.push('request-lock'),
  }
  registerAppRelaunchIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app,
    countLiveSessions: () => live,
    quit: () => calls.push('quit'),
    relaunch: (options) => {
      assert.equal(options.app, app, 'o relaunchApp recebe o app do processo principal')
      assert.equal(options.dropOpenedFile, true, 'o reinício não reabre o arquivo do sistema')
      calls.push('relaunch')
      return outcome
    },
  })
  return { invoke: (request) => handlers.get('app:relaunch')({}, request), calls }
}

test('sem terminal vivo reinicia direto, sem pedir confirmação', () => {
  const { invoke, calls } = setup({ live: 0 })
  assert.deepEqual(invoke(), { ok: true, liveTerminals: 0 })
  assert.deepEqual(calls, ['release-lock', 'relaunch', 'quit'])
})

test('com terminal vivo devolve a contagem e não reinicia até a pessoa confirmar', () => {
  const { invoke, calls } = setup({ live: 3 })
  assert.deepEqual(invoke(), { ok: false, needsConfirmation: true, liveTerminals: 3 })
  assert.deepEqual(invoke({ confirmed: 'sim' }), { ok: false, needsConfirmation: true, liveTerminals: 3 })
  assert.deepEqual(calls, [])

  assert.equal(invoke({ confirmed: true }).ok, true)
  assert.deepEqual(calls, ['release-lock', 'relaunch', 'quit'])
})

test('se o relançamento falha o app continua aberto e retoma a trava de instância', () => {
  const { invoke, calls } = setup({ outcome: { ok: false, method: 'app-relaunch', detail: 'boom', pid: null } })
  const result = invoke()
  assert.equal(result.ok, false)
  assert.match(result.message, /Não foi possível reiniciar/)
  assert.deepEqual(calls, ['release-lock', 'relaunch', 'request-lock'])
})
