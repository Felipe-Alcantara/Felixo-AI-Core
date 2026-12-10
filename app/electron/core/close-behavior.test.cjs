'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  CLOSE_BEHAVIOR_KEY,
  readCloseBehavior,
  registerCloseBehaviorIpc,
} = require('./close-behavior.cjs')

const repositorio = (inicial = {}) => {
  const valores = new Map(Object.entries(inicial))
  return { valores, get: (chave) => valores.get(chave) ?? null, set: (chave, valor) => valores.set(chave, valor) }
}

function registrar(settingsRepository, bandeja = true) {
  const handlers = {}
  registerCloseBehaviorIpc({
    ipcMain: { handle: (canal, fn) => { handlers[canal] = fn } },
    settingsRepository,
    isTrayAvailable: () => bandeja,
  })
  return handlers
}

test('sem escolha válida o X continua indo para a bandeja', () => {
  assert.equal(readCloseBehavior(repositorio()), 'tray')
  assert.equal(readCloseBehavior(repositorio({ [CLOSE_BEHAVIOR_KEY]: 'quit' })), 'quit')
  assert.equal(readCloseBehavior(repositorio({ [CLOSE_BEHAVIOR_KEY]: 'outro' })), 'tray')
  assert.equal(readCloseBehavior(undefined), 'tray')
  assert.equal(readCloseBehavior({ get() { throw new Error('banco fechado') } }), 'tray')
})

test('o IPC lê e grava só "tray" ou "quit" e diz se há bandeja neste sistema', async () => {
  const repo = repositorio()
  const handlers = registrar(repo)

  assert.deepEqual(await handlers['app:get-close-behavior'](), { ok: true, behavior: 'tray', supported: true })
  assert.deepEqual(await handlers['app:set-close-behavior']({}, 'quit'), { ok: true, behavior: 'quit', supported: true })
  assert.equal(repo.valores.get(CLOSE_BEHAVIOR_KEY), 'quit')
  assert.equal((await handlers['app:get-close-behavior']()).behavior, 'quit')

  assert.equal(registrar(repositorio(), false)['app:get-close-behavior']().supported, false)
})

test('valor inválido é recusado com aviso e não vira escolha em silêncio', async () => {
  const repo = repositorio({ [CLOSE_BEHAVIOR_KEY]: 'quit' })
  const handlers = registrar(repo)

  for (const invalido of ['', 'sair', 'TRAY', null, undefined, true, { behavior: 'quit' }, ['quit']]) {
    const resposta = await handlers['app:set-close-behavior']({}, invalido)
    assert.equal(resposta.ok, false)
    assert.match(resposta.message, /inválida/)
  }
  assert.equal(repo.valores.get(CLOSE_BEHAVIOR_KEY), 'quit')
})

test('contrato: o preload expõe os dois canais e o main liga o IPC e entrega a escolha à bandeja', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8')
  assert.match(preload, /ipcRenderer\.invoke\('app:get-close-behavior'\)/)
  assert.match(preload, /ipcRenderer\.invoke\('app:set-close-behavior', behavior\)/)
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8')
  assert.match(main, /registerCloseBehaviorIpc\(\{ ipcMain, settingsRepository/)
  assert.match(main, /getCloseBehavior: \(\) => readCloseBehavior\(settingsRepository\)/)
})

test('falha ao gravar devolve erro em vez de fingir que salvou', async () => {
  const handlers = registrar({ get: () => null, set: () => { throw new Error('disco cheio') } })
  const resposta = await handlers['app:set-close-behavior']({}, 'quit')
  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /Não foi possível salvar/)
})
