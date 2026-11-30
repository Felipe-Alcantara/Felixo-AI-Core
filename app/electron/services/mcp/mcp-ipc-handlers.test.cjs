require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { registerMcpIpcHandlers } = require('./mcp-ipc-handlers.cjs')

const safeStorage = {
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
}

function montar() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-ipc-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const canais = new Map()
  registerMcpIpcHandlers({ ipcMain: { handle: (canal, fn) => canais.set(canal, fn) }, registry })
  const chamar = (canal, params) => canais.get(canal)(null, params)
  return { userData, registry, chamar }
}

const OBS = { id: 'obs', nome: 'OBS', transporte: 'stdio', comando: 'obs-mcp', segredos: ['OBS_PASSWORD'] }

test('salvar, listar e remover pela interface nunca devolve o valor do segredo', () => {
  const { chamar } = montar()
  const salvo = chamar('mcp:save', { server: OBS, secrets: { OBS_PASSWORD: 'SEGREDO-OBS' } })
  assert.equal(salvo.ok, true)
  assert.deepEqual(salvo.server.segredosConfigurados, ['OBS_PASSWORD'])
  const lista = chamar('mcp:list')
  assert.deepEqual(lista.servers.map((server) => server.id), ['obs'])
  assert.equal(JSON.stringify([salvo, lista]).includes('SEGREDO'), false)
  assert.deepEqual(chamar('mcp:remove', 'obs'), { ok: true, removed: true })
  assert.deepEqual(chamar('mcp:list').servers, [])
})

test('entrada inválida volta como erro legível, sem lançar', () => {
  const { chamar } = montar()
  const resposta = chamar('mcp:save', { server: { ...OBS, id: 'com_sublinhado' } })
  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /Id de MCP inválido/)
  assert.equal(chamar('mcp:save').ok, false)
})

test('"em todo agente" chega ao terminal sem o preset citar, de qualquer conta', () => {
  const { userData, chamar, registry } = montar()
  chamar('mcp:save', { server: { ...OBS, segredos: [], emTodoAgente: true } })
  chamar('mcp:save', { server: { id: 'so-quem-pede', transporte: 'http', url: 'http://127.0.0.1:1/mcp' } })
  const build = createMcpInjection({ registry, userData })
  // Conta criada depois do cadastro: pasta própria e vazia, nenhum id vindo do terminal.
  const conta = { CODEX_HOME: path.join(userData, 'conta-nova') }
  const injecao = build({ ids: [], providerId: 'codex', sessionId: 's', env: conta, cwd: userData })
  assert.ok(injecao.args.some((arg) => arg.startsWith('mcp_servers.obs.')))
  assert.equal(injecao.args.some((arg) => arg.includes('so-quem-pede')), false)

  chamar('mcp:save', { server: { ...OBS, segredos: [], emTodoAgente: false } })
  assert.equal(build({ ids: [], providerId: 'codex', sessionId: 's', env: conta, cwd: userData }), null)
})
