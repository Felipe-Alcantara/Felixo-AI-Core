'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('../mcp/mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createN8nMcp, criarLeitorDeFerramentas, N8N_MCP_ID, N8N_MCP_EDICAO_ID, FERRAMENTAS_DE_EDICAO } = require('./n8n-mcp.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  getSelectedStorageBackend: () => 'os_crypt',
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0ZSJ9.assinatura-do-token'

const ferramenta = (name, readOnlyHint) => ({ name, annotations: { readOnlyHint } })
/** Amostra do `tools/list` do 2.49.9, mais uma ferramenta nova que muda dados. */
const FERRAMENTAS = [
  ferramenta('search_workflows', true),
  ferramenta('execute_workflow', false),
  ferramenta('test_workflow', false),
  ferramenta('call_agent', false),
  ferramenta('publish_workflow', false),
  ferramenta('create_data_table', false),
  ferramenta('ferramenta_nova_que_muda', false),
  { name: 'sem_anotacao' },
]

async function cenario({ estado = 'rodando', modo = 'local', runnersExternos = true, leitura = { ok: true, tools: FERRAMENTAS }, skillsFalham = false } = {}, run) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-n8n-mcp-'))
  try {
    const registry = createMcpRegistry({ userData, safeStorage })
    const status = { estado, modo, runnersExternos, url: modo === 'remoto' ? 'https://n8n.exemplo.com' : 'http://127.0.0.1:5678' }
    const testados = []
    const skills = []
    const n8nMcp = createN8nMcp({
      registry,
      n8n: { status: async () => status },
      lerFerramentas: async (pedido) => (testados.push(pedido), leitura),
      skills: {
        instalar: async () => (skills.push('instalar'), skillsFalham ? { ok: false, message: 'GitHub fora' } : { ok: true }),
        remover: async () => skills.push('remover'),
      },
    })
    // Espera o cenário assíncrono terminar antes de apagar a pasta.
    return await run({ registry, n8nMcp, status, testados, userData, skills })
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

test('salvar o token: testa no endpoint MCP, guarda cifrado e cria o cadastro travado e o de edição', () =>
  cenario({}, async ({ registry, n8nMcp, testados, userData }) => {
    const r = await n8nMcp.salvarToken(`  ${TOKEN}  `)
    assert.equal(r.ok, true, r.message)
    assert.deepEqual(testados[0], { url: 'http://127.0.0.1:5678/mcp-server/http', autorizacao: `Bearer ${TOKEN}` })

    const [n8n, edicao] = [N8N_MCP_ID, N8N_MCP_EDICAO_ID].map((id) => registry.list().find((server) => server.id === id))
    // Fica fora tudo que não se declara só de leitura, menos executar: inclusive a ferramenta nova e a sem anotação.
    assert.deepEqual(n8n.ferramentasForaDaSessao, ['publish_workflow', 'create_data_table', 'ferramenta_nova_que_muda', 'sem_anotacao'])
    assert.deepEqual(edicao.ferramentasForaDaSessao, [])
    for (const server of [n8n, edicao]) {
      assert.equal(server.url, 'http://127.0.0.1:5678/mcp-server/http')
      assert.deepEqual(server.segredosConfigurados, ['Authorization'])
      assert.equal(server.emTodoAgente, false)
      assert.equal(server.gravarNasClis, false)
    }
    // O token não fica em texto em nenhum arquivo do app.
    for (const nome of fs.readdirSync(path.join(userData, 'mcp'))) {
      const caminho = path.join(userData, 'mcp', nome)
      if (fs.statSync(caminho).isFile()) assert.equal(fs.readFileSync(caminho, 'utf8').includes(TOKEN), false, nome)
    }
    assert.deepEqual(await n8nMcp.status(), { configurado: true, edicao: true })
  }))

test('sem os nós Code à parte, só o cadastro travado existe; separar depois cria o de edição com o token guardado', () =>
  cenario({ runnersExternos: false }, async ({ registry, n8nMcp, status }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, true)
    assert.deepEqual(registry.list().map((server) => server.id), [N8N_MCP_ID])
    assert.deepEqual(await n8nMcp.status(), { configurado: true, edicao: false })

    status.runnersExternos = true
    await n8nMcp.sincronizar()
    const edicao = registry.resolve([N8N_MCP_EDICAO_ID]).find((server) => server.id === N8N_MCP_EDICAO_ID)
    assert.deepEqual(edicao.secretValues, { Authorization: `Bearer ${TOKEN}` })
  }))

test('depois de atualizar o n8n, a ferramenta nova que muda algo entra na lista travada e nada sai dela', () => {
  const leitura = { ok: true, tools: [{ name: 'publish_workflow' }] }
  return cenario({ leitura }, async ({ registry, n8nMcp }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, true)
    const travadas = () => registry.resolve([N8N_MCP_ID])[0].ferramentasForaDaSessao

    leitura.tools = [{ name: 'ferramenta_nova_da_linha_3' }]
    await n8nMcp.sincronizar()
    assert.deepEqual(travadas(), ['publish_workflow', 'ferramenta_nova_da_linha_3'])

    // Instância sem responder (ainda migrando): vale a anterior mais a reserva.
    leitura.ok = false
    await n8nMcp.sincronizar()
    assert.ok(['publish_workflow', 'ferramenta_nova_da_linha_3', 'update_workflow'].every((nome) => travadas().includes(nome)))
  })
})

test('instância por URL: o endpoint é o dela e a edição fica disponível (os runners são de quem a mantém)', () =>
  cenario({ modo: 'remoto', runnersExternos: undefined }, async ({ registry, n8nMcp }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, true)
    assert.deepEqual(registry.list().map((server) => [server.id, server.url]), [
      [N8N_MCP_ID, 'https://n8n.exemplo.com/mcp-server/http'],
      [N8N_MCP_EDICAO_ID, 'https://n8n.exemplo.com/mcp-server/http'],
    ])
  }))

test('sem a lista de ferramentas, vale a lista fixa do 2.49.9', () =>
  cenario({ leitura: { ok: true, tools: [] } }, async ({ registry, n8nMcp }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, true)
    assert.deepEqual(registry.list().find((server) => server.id === N8N_MCP_ID).ferramentasForaDaSessao, FERRAMENTAS_DE_EDICAO)
    assert.ok(FERRAMENTAS_DE_EDICAO.includes('publish_workflow') && FERRAMENTAS_DE_EDICAO.includes('create_workflow_from_code'))
    assert.ok(!FERRAMENTAS_DE_EDICAO.includes('execute_workflow'))
  }))

test('token recusado, n8n desligado ou token malformado: nada é guardado', async () => {
  await cenario({ leitura: { ok: false, precisaLogin: true, message: 'login' } }, async ({ registry, n8nMcp }) => {
    const r = await n8nMcp.salvarToken(TOKEN)
    assert.equal(r.ok, false)
    assert.match(r.message, /recusou o token/)
    assert.deepEqual(registry.list(), [])
  })
  await cenario({ estado: 'parado' }, async ({ registry, n8nMcp, testados }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, false)
    assert.deepEqual(testados, [])
    assert.deepEqual(registry.list(), [])
  })
  await cenario({}, async ({ n8nMcp, testados }) => {
    assert.equal((await n8nMcp.salvarToken('curto demais')).ok, false)
    assert.deepEqual(testados, [])
  })
})

test('um MCP "n8n" cadastrado à mão não é sobrescrito', () =>
  cenario({}, async ({ registry, n8nMcp }) => {
    await registry.save({ id: 'n8n', transporte: 'http', url: 'https://outro.exemplo.com/mcp', segredos: [] })
    const r = await n8nMcp.salvarToken(TOKEN)
    assert.equal(r.ok, false)
    assert.match(r.message, /cadastrado à mão/)
    assert.equal(registry.list().find((server) => server.id === 'n8n').url, 'https://outro.exemplo.com/mcp')
    // Remover o n8n do app também não toca no cadastro da pessoa.
    await n8nMcp.remover()
    assert.equal(registry.list().length, 1)
  }))

test('remover tira os dois cadastros e o token do cofre, e guarda a escolha "em todo agente" ao trocar o token', () =>
  cenario({}, async ({ registry, n8nMcp }) => {
    await n8nMcp.salvarToken(TOKEN)
    // Como a tela genérica de MCP salva: com a origem do cadastro original (mcp-servers.ts) e sem a trava.
    await registry.save({ id: N8N_MCP_ID, origem: 'adicao:n8n', transporte: 'http', url: 'http://127.0.0.1:5678/mcp-server/http', segredos: ['Authorization'], emTodoAgente: true })
    await n8nMcp.salvarToken(`${TOKEN}-novo`)
    const n8n = registry.resolve([N8N_MCP_ID]).find((server) => server.id === N8N_MCP_ID)
    assert.equal(n8n.emTodoAgente, true)
    assert.deepEqual(n8n.secretValues, { Authorization: `Bearer ${TOKEN}-novo` })

    await n8nMcp.remover()
    assert.deepEqual(registry.list(), [])
    assert.deepEqual(registry.resolve([N8N_MCP_ID, N8N_MCP_EDICAO_ID]), [])
    assert.deepEqual(await n8nMcp.status(), { configurado: false, edicao: false })
  }))

test('salvar o token instala as skills oficiais; falha nelas não desfaz o MCP; remover apaga as duas coisas', async () => {
  await cenario({}, async ({ n8nMcp, skills }) => {
    assert.equal((await n8nMcp.salvarToken(TOKEN)).ok, true)
    assert.deepEqual(skills.splice(0), ['instalar'])
    await n8nMcp.remover()
    assert.deepEqual(skills, ['remover'])
  })
  await cenario({ skillsFalham: true }, async ({ registry, n8nMcp }) => {
    const r = await n8nMcp.salvarToken(TOKEN)
    assert.equal(r.ok, true)
    assert.match(r.message, /skills oficiais não foram baixadas/)
    assert.equal(registry.list().length, 2)
  })
})

test('leitor de ferramentas: initialize, notificação e tools/list com o token; resposta em SSE; 401 vira token recusado', async () => {
  const pedidos = []
  const sse = (obj) => ({ ok: true, status: 200, headers: new Headers({ 'content-type': 'text/event-stream', 'mcp-session-id': 'sessao-1' }), text: async () => `event: message\ndata: ${JSON.stringify(obj)}\n\n` })
  const fetchImpl = async (url, opcoes) => {
    const corpo = JSON.parse(opcoes.body)
    pedidos.push({ url, metodo: corpo.method, autorizacao: opcoes.headers.authorization, sessao: opcoes.headers['mcp-session-id'] })
    if (corpo.method === 'initialize') return sse({ jsonrpc: '2.0', id: corpo.id, result: { serverInfo: { name: 'n8n MCP Server' } } })
    if (corpo.method === 'tools/list') return sse({ jsonrpc: '2.0', id: corpo.id, result: { tools: FERRAMENTAS } })
    return { ok: true, status: 202, headers: new Headers(), text: async () => '' }
  }
  const ler = criarLeitorDeFerramentas({ fetchImpl })
  const r = await ler({ url: 'http://127.0.0.1:5678/mcp-server/http', autorizacao: 'Bearer abc' })
  assert.equal(r.ok, true)
  assert.deepEqual(r.tools.map((t) => t.name), FERRAMENTAS.map((t) => t.name))
  assert.deepEqual(pedidos.map((p) => p.metodo), ['initialize', 'notifications/initialized', 'tools/list'])
  assert.ok(pedidos.every((p) => p.autorizacao === 'Bearer abc'))
  assert.deepEqual(pedidos.slice(1).map((p) => p.sessao), ['sessao-1', 'sessao-1'])

  const recusado = await criarLeitorDeFerramentas({ fetchImpl: async () => ({ ok: false, status: 401, headers: new Headers(), text: async () => '' }) })({ url: 'x', autorizacao: 'Bearer y' })
  assert.deepEqual([recusado.ok, recusado.precisaLogin], [false, true])
})
