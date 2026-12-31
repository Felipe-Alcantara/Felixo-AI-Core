'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const Module = require('node:module')
const test = require('node:test')

const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      ipcMain: {
        handle(channel, listener) {
          handlers.set(channel, listener)
        },
      },
    }
  }

  return originalLoad.call(this, request, parent, isMain)
}

const {
  registerCliAccountIpcHandlers,
} = require('./cli-account-ipc-handlers.cjs')
Module._load = originalLoad

test('remoção de perfil retorna falha segura ao IPC', async () => {
  handlers.clear()
  const store = {
    remove() {
      const error = new Error(
        'Não foi possível apagar a pasta de login da conta. A conta e a credencial foram preservadas; corrija o bloqueio e tente novamente.',
      )
      error.code = 'CLI_ACCOUNT_PROFILE_REMOVE_FAILED'
      throw error
    },
  }

  registerCliAccountIpcHandlers({ store })

  const result = await handlers.get('cli-accounts:remove')(null, 'conta-1')

  assert.deepEqual(result, {
    ok: false,
    message:
      'Não foi possível apagar a pasta de login da conta. A conta e a credencial foram preservadas; corrija o bloqueio e tente novamente.',
  })
})

test('conta em uso pelas sessões do celular não é removida: a pasta de login sumiria com o servidor no ar', async () => {
  handlers.clear()
  const store = { remove: () => assert.fail('não pode apagar') }
  registerCliAccountIpcHandlers({ store, removalProblem: (accountId) => (accountId === 'conta-1' ? 'Em uso pelo celular.' : null) })
  assert.deepEqual(await handlers.get('cli-accounts:remove')(null, 'conta-1', { confirmed: true }), { ok: false, message: 'Em uso pelo celular.' })
})

test('remover sem confirmação devolve os terminais vivos e só repassa `true` estrito à loja', async () => {
  handlers.clear()
  const pedidos = []
  const sessoes = [{ sessionId: 'canvas:terminal-a', cwd: '/projetos/felixo', startedAt: 1_000 }]
  const store = {
    remove(accountId, options) {
      pedidos.push({ accountId, options })
      return options.confirmed
        ? { removed: true, sessions: sessoes, chainCleaned: true }
        : { removed: false, requiresConfirmation: true, sessions: sessoes }
    },
  }

  registerCliAccountIpcHandlers({ store, logEvent: () => assert.fail('nada a registrar') })
  const remover = handlers.get('cli-accounts:remove')

  assert.deepEqual(await remover(null, 'conta-1'), {
    ok: false,
    requiresConfirmation: true,
    sessions: sessoes,
    message: 'Remover a conta exige confirmação explícita.',
  })
  assert.equal((await remover(null, 'conta-1', { confirmed: 'true' })).requiresConfirmation, true)

  assert.deepEqual(
    await remover(null, 'conta-1', {
      confirmed: true,
      acknowledgedSessionIds: ['canvas:terminal-a', 7, '', null],
    }),
    { ok: true, removed: true, sessions: sessoes },
  )

  assert.deepEqual(
    pedidos.map((pedido) => pedido.options),
    [
      { confirmed: false, acknowledgedSessionIds: [] },
      { confirmed: false, acknowledgedSessionIds: [] },
      { confirmed: true, acknowledgedSessionIds: ['canvas:terminal-a'] },
    ],
  )
})

test('conta removida com a limpeza da cadeia falhando vira aviso no log, sem desfazer a remoção', async () => {
  handlers.clear()
  const avisos = []
  const store = {
    remove: () => ({ removed: true, sessions: [], chainCleaned: false }),
  }

  registerCliAccountIpcHandlers({ store, logEvent: (entry) => avisos.push(entry) })

  const result = await handlers.get('cli-accounts:remove')(null, 'conta-1', { confirmed: true })

  assert.deepEqual(result, { ok: true, removed: true, sessions: [] })
  assert.equal(avisos.length, 1)
  assert.equal(avisos[0].level, 'warn')
  assert.equal(avisos[0].scope, 'cli-accounts:remove')
  assert.doesNotMatch(JSON.stringify(avisos), /conta-1/)
})

test('criar, renomear, remover e guardar a chave avisam quem mostra as contas; uma falha não avisa', async () => {
  handlers.clear()
  const avisos = []
  let falhar = false
  const store = {
    create: () => ({ id: 'nova' }),
    rename: () => {
      if (falhar) throw new Error('nome repetido')
      return { id: 'nova' }
    },
    remove: (_id, { confirmed }) => (confirmed ? { removed: true, sessions: [] } : { requiresConfirmation: true, sessions: [] }),
    setSecret: () => {},
  }
  registerCliAccountIpcHandlers({ store, onChanged: (accountId) => avisos.push(accountId ?? 'lista') })

  await handlers.get('cli-accounts:create')(null, { providerId: 'codex', label: 'Nova' })
  await handlers.get('cli-accounts:rename')(null, { accountId: 'nova', label: 'Outra' })
  await handlers.get('cli-accounts:set-secret')(null, { accountId: 'nova', secret: 'x' })
  await handlers.get('cli-accounts:remove')(null, 'nova')
  assert.deepEqual(avisos, ['lista', 'lista', 'nova'], 'remover sem confirmação só pergunta')
  await handlers.get('cli-accounts:remove')(null, 'nova', { confirmed: true })
  falhar = true
  assert.equal((await handlers.get('cli-accounts:rename')(null, { accountId: 'nova', label: 'Outra' })).ok, false)
  assert.deepEqual(avisos, ['lista', 'lista', 'nova', 'lista'])
})
