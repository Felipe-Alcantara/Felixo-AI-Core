'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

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

const chaveFalsa = (chave = null) => {
  const estado = { chave, apagadas: 0 }
  return { estado, ler: () => estado.chave, apagar: () => (estado.apagadas += 1, (estado.chave = null)) }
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
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => janela, profiles: perfis, service: { editorUrl: () => 'http://127.0.0.1:5678' } })

  assert.deepEqual(await ipcMain.chamar('n8n:open-editor'), { ok: true })
  await ipcMain.chamar('n8n:open-editor')
  assert.deepEqual(perfis.perfis.map((p) => p.id), [N8N_PROFILE_ID])
  assert.deepEqual(enviados[0], ['agent-browser:open-webpage', { url: 'http://127.0.0.1:5678', profileId: N8N_PROFILE_ID, reuse: true }])
})

test('um perfil que a pessoa já chamou de "n8n" é reaproveitado', async () => {
  const ipcMain = ipcFalso()
  const perfis = perfisFalsos([{ id: 'meu-n8n-1234', name: 'N8N' }])
  const { janela, enviados } = janelaFalsa()
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => janela, profiles: perfis, service: { editorUrl: () => 'https://n8n.exemplo.com' } })
  await ipcMain.chamar('n8n:open-editor')
  assert.equal(perfis.perfis.length, 1)
  assert.equal(enviados[0][1].profileId, 'meu-n8n-1234')
})

test('a checagem ligada pela tela manda as falhas à janela', async () => {
  const ipcMain = ipcFalso()
  const { janela, enviados } = janelaFalsa()
  const executions = { falhas: async () => [{ id: '1' }] }
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => janela, profiles: perfisFalsos(), service: {}, executions })

  assert.deepEqual(await ipcMain.chamar('n8n:watch-failures', true), { ok: true })
  await new Promise(setImmediate)
  await ipcMain.chamar('n8n:watch-failures', false) // sem isto o temporizador segura o processo do teste
  assert.deepEqual(enviados, [['n8n:failures', [{ id: '1' }]]])
})

test('uma ação de cada vez: um segundo clique durante a instalação é recusado', async () => {
  const ipcMain = ipcFalso()
  let liberar
  const service = { install: () => new Promise((resolve) => (liberar = resolve)), start: async () => ({ ok: true }) }
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => null, profiles: perfisFalsos(), service })
  const primeira = ipcMain.chamar('n8n:install', { confirmed: true })
  const segunda = await ipcMain.chamar('n8n:start')
  assert.equal(segunda.ok, false)
  assert.match(segunda.message, /andamento/)
  liberar({ ok: true })
  assert.deepEqual(await primeira, { ok: true })
  assert.deepEqual(await ipcMain.chamar('n8n:start'), { ok: true })
})

test('instalar repassa o progresso à tela e limpa a barra no fim, mesmo quando falha', async () => {
  const ipcMain = ipcFalso()
  const { janela, enviados } = janelaFalsa()
  const service = {
    install: async (_pedido, aoProgredir) => {
      aoProgredir({ baixadoMb: 10, totalMb: 567 })
      throw new Error('rede caiu')
    },
  }
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => janela, profiles: perfisFalsos(), service })
  assert.equal((await ipcMain.chamar('n8n:install', { confirmed: true })).ok, false)
  assert.deepEqual(enviados, [['n8n:progress', { baixadoMb: 10, totalMb: 567 }], ['n8n:progress', null]])
})

test('abrir uma execução monta o endereço dela; id estranho cai na raiz', async () => {
  const ipcMain = ipcFalso()
  const { janela, enviados } = janelaFalsa()
  registerN8nIpcHandlers({ keys: chaveFalsa(), ipcMain, getMainWindow: () => janela, profiles: perfisFalsos(), service: { editorUrl: () => 'http://127.0.0.1:5678' } })
  await ipcMain.chamar('n8n:open-editor', { workflowId: 'abc123', executionId: '42' })
  await ipcMain.chamar('n8n:open-editor', { workflowId: '../x', executionId: '42' })
  assert.equal(enviados[0][1].url, 'http://127.0.0.1:5678/workflow/abc123/executions/42')
  assert.equal(enviados[1][1].url, 'http://127.0.0.1:5678')
})

test('o estado diz só se há chave; desconectar e apagar os dados a esquecem', async () => {
  const ipcMain = ipcFalso()
  const keys = chaveFalsa('segredo')
  const service = {
    status: async () => ({ url: 'http://127.0.0.1:5678', estado: 'rodando' }),
    disconnect: () => ({ ok: true }),
    deleteData: async (r) => ({ ok: r.confirmed === true }),
  }
  registerN8nIpcHandlers({ keys, ipcMain, getMainWindow: () => null, profiles: perfisFalsos(), service })

  const lido = await ipcMain.chamar('n8n:status')
  assert.equal(lido.status.temChave, true)
  assert.doesNotMatch(JSON.stringify(lido), /segredo/)

  await ipcMain.chamar('n8n:delete-data', {})
  assert.equal(keys.estado.apagadas, 0)
  await ipcMain.chamar('n8n:disconnect')
  assert.equal(keys.estado.apagadas, 1)
  await ipcMain.chamar('n8n:delete-data', { confirmed: true })
  assert.equal(keys.estado.apagadas, 2)
})

test('MCP dos agentes: o estado diz se há token, salvar e remover passam pelo serviço, e tirar o n8n tira o MCP', async () => {
  const ipcMain = ipcFalso()
  const chamadas = []
  const n8nMcp = {
    status: async () => ({ configurado: true, edicao: false }),
    salvarToken: async (token) => (chamadas.push(['salvar', token]), { ok: true }),
    sincronizar: async () => chamadas.push(['sincronizar']),
    remover: () => chamadas.push(['remover']),
  }
  const service = {
    status: async () => ({ url: 'http://127.0.0.1:5678', estado: 'rodando' }),
    uninstall: async () => ({ ok: true }),
    deleteData: async (r) => ({ ok: r.confirmed === true }),
    disconnect: () => ({ ok: true }),
    enableExternalRunners: async (r) => ({ ok: r.confirmed === true }),
    update: async (r) => (r.confirmed ? { ok: false } : { ok: false, needsConfirmation: true }),
  }
  registerN8nIpcHandlers({ keys: chaveFalsa(), n8nMcp, ipcMain, getMainWindow: () => null, profiles: perfisFalsos(), service })

  assert.deepEqual((await ipcMain.chamar('n8n:status')).status.mcp, { configurado: true, edicao: false })
  await ipcMain.chamar('n8n:set-mcp-token', 'token-colado')
  await ipcMain.chamar('n8n:clear-mcp-token')
  assert.deepEqual(chamadas.splice(0), [['salvar', 'token-colado'], ['remover']])

  await ipcMain.chamar('n8n:delete-data', {})
  assert.deepEqual(chamadas.splice(0), [])
  await ipcMain.chamar('n8n:enable-runners', { confirmed: true })
  assert.deepEqual(chamadas.splice(0), [['sincronizar']])
  // Atualização que não respondeu a tempo também relê a trava do MCP; sem confirmação, nada.
  await ipcMain.chamar('n8n:update', {})
  assert.deepEqual(chamadas.splice(0), [])
  await ipcMain.chamar('n8n:update', { confirmed: true })
  assert.deepEqual(chamadas.splice(0), [['sincronizar']])
  await ipcMain.chamar('n8n:uninstall')
  await ipcMain.chamar('n8n:delete-data', { confirmed: true })
  await ipcMain.chamar('n8n:disconnect')
  assert.deepEqual(chamadas.splice(0), [['remover'], ['remover'], ['remover']])
})
