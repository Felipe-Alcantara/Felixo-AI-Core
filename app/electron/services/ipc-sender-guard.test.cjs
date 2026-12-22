'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const Module = require('node:module')
const path = require('node:path')
const test = require('node:test')

const { guardIpcSender } = require('./ipc-sender-guard.cjs')

function fakeIpcMain() {
  const ipcMain = new EventEmitter()
  ipcMain.handlers = new Map()
  ipcMain.handle = (channel, listener) => ipcMain.handlers.set(channel, listener)
  return ipcMain
}

const mainContents = { id: 1 }
const getMainWindow = () => ({ webContents: mainContents })
const fromMain = { sender: mainContents, senderFrame: { parent: null } }

test('handler que grava segredo recusa remetente desconhecido e não grava nada', async () => {
  const ipcMain = fakeIpcMain()
  guardIpcSender(ipcMain, getMainWindow)

  // O registro real do canal que guarda chave de API, sobre o ipcMain guardado.
  const originalLoad = Module._load
  Module._load = (request, ...rest) => (request === 'electron' ? { ipcMain } : originalLoad(request, ...rest))
  const saved = []
  try {
    const { registerCliAccountIpcHandlers } = require('./cli-account-ipc-handlers.cjs')
    registerCliAccountIpcHandlers({ store: { setSecret: (...args) => saved.push(args) } })
  } finally {
    Module._load = originalLoad
  }
  const setSecret = ipcMain.handlers.get('cli-accounts:set-secret')
  const params = { accountId: 'conta-1', secret: 'chave-falsa' }

  for (const event of [
    { sender: { id: 2 }, senderFrame: { parent: null } }, // outra janela ou webview
    { sender: mainContents, senderFrame: { parent: {} } }, // subquadro da principal
  ]) {
    assert.throws(() => setSecret(event, params), /Pedido recusado/)
  }
  assert.deepEqual(saved, [])

  assert.deepEqual(await setSecret(fromMain, params), { ok: true })
  assert.deepEqual(saved, [['conta-1', 'chave-falsa']])
})

test('sem janela principal ninguém é atendido', () => {
  const ipcMain = fakeIpcMain()
  guardIpcSender(ipcMain, () => null)
  ipcMain.handle('pty:spawn', () => assert.fail('não deveria rodar'))

  assert.throws(() => ipcMain.handlers.get('pty:spawn')({ sender: undefined }), /Pedido recusado/)
})

test('canal de envio sem resposta: ignora o remetente desconhecido, registra e ainda dá para remover', () => {
  const ipcMain = fakeIpcMain()
  const logged = []
  const received = []
  guardIpcSender(ipcMain, getMainWindow, (entry) => logged.push(entry))
  const listener = (_event, value) => received.push(value)
  ipcMain.on('canal', listener)

  ipcMain.emit('canal', { sender: { id: 2 } }, 'intruso')
  ipcMain.emit('canal', fromMain, 'principal')
  assert.deepEqual(received, ['principal'])
  assert.equal(logged.length, 1)

  ipcMain.removeListener('canal', listener)
  assert.equal(ipcMain.listenerCount('canal'), 0)
})

test('contrato do main: a conferência é instalada antes do primeiro canal registrado', () => {
  const source = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8')
  const install = source.indexOf('guardIpcSender(ipcMain, mainWindowLifecycle.current, logQaEvent)')
  assert.ok(install > 0, 'main.cjs instala a conferência do remetente')
  assert.ok(install < source.indexOf('ipcMain.handle('))
  assert.ok(install < source.indexOf('installIpcInvokeProbe(ipcMain)'))
})
