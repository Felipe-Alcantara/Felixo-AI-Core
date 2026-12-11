'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { createN8nConfigStore, registerN8nIpcHandlers, N8N_PROFILE_ID } = require('./n8n-ipc-handlers.cjs')

function ipcFalso() {
  const handlers = new Map()
  return { handle: (canal, fn) => handlers.set(canal, fn), chamar: (canal, ...args) => handlers.get(canal)({}, ...args), handlers }
}

function perfisFalsos(iniciais = []) {
  const perfis = [...iniciais]
  return {
    perfis,
    get: (id) => perfis.find((p) => p.id === id) ?? null,
    findByName: (nome) => perfis.find((p) => p.name.toLowerCase() === nome.toLowerCase()) ?? null,
    save: (p) => (perfis.push(p), p),
  }
}

function janelaFalsa() {
  const enviados = []
  return { enviados, janela: { isDestroyed: () => false, webContents: { send: (canal, dados) => enviados.push([canal, dados]) } } }
}

test('a configuração fica em <userData>/addons/n8n e começa sem instância', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-store-'))
  const store = createN8nConfigStore({ userData })
  assert.deepEqual(store.read(), { modo: 'nenhum' })
  store.write({ modo: 'remoto', url: 'https://n8n.exemplo.com' })
  assert.deepEqual(createN8nConfigStore({ userData }).read(), { modo: 'remoto', url: 'https://n8n.exemplo.com' })
  assert.ok(fs.existsSync(path.join(userData, 'addons', 'n8n', 'config.json')))
})

test('arquivo corrompido volta a "sem instância" em vez de derrubar a tela', () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'n8n-store-'))
  fs.mkdirSync(path.join(userData, 'addons', 'n8n'), { recursive: true })
  fs.writeFileSync(path.join(userData, 'addons', 'n8n', 'config.json'), '{quebrado')
  assert.deepEqual(createN8nConfigStore({ userData }).read(), { modo: 'nenhum' })
})

test('abrir o editor cria o perfil "n8n" uma vez e pede a Página Web nele, na URL da instância', async () => {
  const ipcMain = ipcFalso()
  const perfis = perfisFalsos()
  const { janela, enviados } = janelaFalsa()
  registerN8nIpcHandlers({ ipcMain, getMainWindow: () => janela, profiles: perfis, service: { editorUrl: () => 'http://127.0.0.1:5678' } })

  assert.deepEqual(await ipcMain.chamar('n8n:open-editor'), { ok: true })
  await ipcMain.chamar('n8n:open-editor')
  assert.deepEqual(perfis.perfis.map((p) => p.id), [N8N_PROFILE_ID])
  assert.deepEqual(enviados[0], ['agent-browser:open-webpage', { url: 'http://127.0.0.1:5678', profileId: N8N_PROFILE_ID }])
})

test('um perfil que a pessoa já chamou de "n8n" é reaproveitado', async () => {
  const ipcMain = ipcFalso()
  const perfis = perfisFalsos([{ id: 'meu-n8n-1234', name: 'N8N' }])
  const { janela, enviados } = janelaFalsa()
  registerN8nIpcHandlers({ ipcMain, getMainWindow: () => janela, profiles: perfis, service: { editorUrl: () => 'https://n8n.exemplo.com' } })
  await ipcMain.chamar('n8n:open-editor')
  assert.equal(perfis.perfis.length, 1)
  assert.equal(enviados[0][1].profileId, 'meu-n8n-1234')
})

test('uma ação de cada vez: um segundo clique durante a instalação é recusado', async () => {
  const ipcMain = ipcFalso()
  let liberar
  const service = { install: () => new Promise((resolve) => (liberar = resolve)), start: async () => ({ ok: true }) }
  registerN8nIpcHandlers({ ipcMain, getMainWindow: () => null, profiles: perfisFalsos(), service })
  const primeira = ipcMain.chamar('n8n:install', { confirmed: true })
  const segunda = await ipcMain.chamar('n8n:start')
  assert.equal(segunda.ok, false)
  assert.match(segunda.message, /andamento/)
  liberar({ ok: true })
  assert.deepEqual(await primeira, { ok: true })
  assert.deepEqual(await ipcMain.chamar('n8n:start'), { ok: true })
})
