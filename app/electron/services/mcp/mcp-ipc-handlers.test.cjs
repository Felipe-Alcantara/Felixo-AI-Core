require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { registerMcpIpcHandlers } = require('./mcp-ipc-handlers.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

function montar() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-ipc-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const canais = new Map()
  registerMcpIpcHandlers({ ipcMain: { handle: (canal, fn) => canais.set(canal, fn) }, registry })
  const chamar = (canal, params) => canais.get(canal)(null, params)
  return { userData, registry, chamar }
}

const OBS = { id: 'obs', nome: 'OBS', transporte: 'stdio', comando: 'obs-mcp', segredos: ['OBS_PASSWORD'] }

test('salvar, listar e remover pela interface nunca devolve o valor do segredo', async () => {
  const { chamar } = montar()
  const salvo = await chamar('mcp:save', { server: OBS, secrets: { OBS_PASSWORD: 'SEGREDO-OBS' } })
  assert.equal(salvo.ok, true)
  assert.deepEqual(salvo.server.segredosConfigurados, ['OBS_PASSWORD'])
  const lista = await chamar('mcp:list')
  assert.deepEqual(lista.servers.map((server) => server.id), ['obs'])
  assert.equal(JSON.stringify([salvo, lista]).includes('SEGREDO'), false)
  assert.deepEqual(await chamar('mcp:remove', 'obs'), { ok: true, removed: true })
  assert.deepEqual((await chamar('mcp:list')).servers, [])
})

test('entrada inválida volta como erro legível, sem lançar', async () => {
  const { chamar } = montar()
  const resposta = await chamar('mcp:save', { server: { ...OBS, id: 'com_sublinhado' } })
  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /Id de MCP inválido/)
  assert.equal((await chamar('mcp:save')).ok, false)
})

test('"em todo agente" chega ao terminal sem o preset citar, de qualquer conta', async () => {
  const { userData, chamar, registry } = montar()
  await chamar('mcp:save', { server: { ...OBS, segredos: [], emTodoAgente: true } })
  await chamar('mcp:save', { server: { id: 'so-quem-pede', transporte: 'http', url: 'http://127.0.0.1:1/mcp' } })
  const build = createMcpInjection({ registry, userData })
  // Conta criada depois do cadastro: pasta própria e vazia, nenhum id vindo do terminal.
  const conta = { CODEX_HOME: path.join(userData, 'conta-nova') }
  const injecao = build({ ids: [], providerId: 'codex', sessionId: 's', env: conta, cwd: userData })
  assert.ok(injecao.args.some((arg) => arg.startsWith('mcp_servers.obs.')))
  assert.equal(injecao.args.some((arg) => arg.includes('so-quem-pede')), false)

  await chamar('mcp:save', { server: { ...OBS, segredos: [], emTodoAgente: false } })
  assert.equal(build({ ids: [], providerId: 'codex', sessionId: 's', env: conta, cwd: userData }), null)
})

test('o catálogo pela interface leva o id e os segredos ao serviço e o andamento só a quem pediu', async () => {
  const canais = new Map()
  const chamadas = []
  const catalog = {
    list: () => [],
    preparar: async (id, { onLog }) => (onLog('baixando'), { ok: false, cancelled: true, message: 'A instalação foi cancelada.' }),
    testar: async (...args) => (chamadas.push(args), { ok: true, message: 'ok' }),
    concluir: async (...args) => (chamadas.push(args), { id: 'obs' }),
    descartar: async () => ({ ok: true }),
    desinstalar: async () => Promise.reject(new Error('Este MCP não foi instalado pelo catálogo.')),
    escolherPasta: async (id, abrirSeletor) => abrirSeletor('Qual pasta?'),
  }
  const pickFolder = async () => '/pasta/do/seletor'
  registerMcpIpcHandlers({ ipcMain: { handle: (canal, fn) => canais.set(canal, fn) }, registry: {}, catalog, pickFolder })
  const enviados = []
  const event = { sender: { isDestroyed: () => false, send: (...args) => enviados.push(args) } }

  assert.deepEqual(await canais.get('mcp-catalog:prepare')(event, { id: 'obs' }), { ok: false, cancelled: true, message: 'A instalação foi cancelada.' })
  assert.deepEqual(enviados, [['mcp-catalog:log', { id: 'obs', text: 'baixando' }]])
  await canais.get('mcp-catalog:test')(event, { id: 'obs', secrets: { A: '1' } })
  await canais.get('mcp-catalog:finish')(event, { id: 'obs', secrets: { A: '1' }, emTodoAgente: 'sim' })
  assert.deepEqual(chamadas, [
    ['obs', { segredos: { A: '1' }, ambiente: undefined, somenteLeitura: false }],
    ['obs', { segredos: { A: '1' }, ambiente: undefined, emTodoAgente: false, somenteLeitura: false }],
  ])
  // Entrada presa a um projeto: o link e a escolha chegam ao catálogo, e `alterar` só vale como true.
  chamadas.length = 0
  await canais.get('mcp-catalog:test')(event, { id: 'supabase', projeto: 'ref', alterar: 'sim' })
  await canais.get('mcp-catalog:finish')(event, { id: 'supabase', projeto: 'ref', alterar: true })
  assert.deepEqual(chamadas.map(([, { projeto, alterar }]) => [projeto, alterar]), [['ref', false], ['ref', true]])
  // O caminho vem do seletor do processo principal; o que a tela mandar além do id é ignorado.
  assert.deepEqual(await canais.get('mcp-catalog:pick-folder')(event, 'excel'), { ok: true, pasta: '/pasta/do/seletor' })
  assert.deepEqual(await canais.get('mcp-catalog:uninstall')(event, 'x'), { ok: false, message: 'Este MCP não foi instalado pelo catálogo.' })
})

test('uso do Context7 pela interface: devolve os números e a falha vira mensagem', async () => {
  let falha = null
  const canais = new Map()
  const context7Cota = {
    uso: async () => {
      if (falha) throw new Error(falha)
      return { instalado: true, temChave: true, usadas: 3 }
    },
  }
  registerMcpIpcHandlers({ ipcMain: { handle: (canal, fn) => canais.set(canal, fn) }, registry: {}, context7Cota })
  assert.deepEqual(await canais.get('mcp:context7-uso')({}), { ok: true, instalado: true, temChave: true, usadas: 3 })
  falha = 'O Context7 recusou a chave guardada.'
  assert.deepEqual(await canais.get('mcp:context7-uso')({}), { ok: false, message: falha })
})

test('importar, login do Codex e o estado nas CLIs pela interface', async () => {
  const canais = new Map()
  const chamadas = []
  registerMcpIpcHandlers({
    ipcMain: { handle: (canal, fn) => canais.set(canal, fn) },
    registry: { list: () => [] },
    cliSync: { status: () => ({ zap: { codex: 'gravado' } }) },
    importer: { scan: () => ({ candidatos: [], falhas: [], lidos: 0 }), importar: (chave) => (chamadas.push(chave), { id: 'zap' }) },
    codexLogin: {
      entrar: async (id, conta, { onUrl }) => (chamadas.push([id, conta]), onUrl('https://exemplo.test/a'), { ok: false, message: 'não deu' }),
      cancelar: (id) => (chamadas.push(['cancelar', id]), { ok: true }),
    },
  })
  const enviados = []
  const event = { sender: { isDestroyed: () => false, send: (...args) => enviados.push(args) } }
  assert.deepEqual(await canais.get('mcp:list')(event), { ok: true, servers: [], nasClis: { zap: { codex: 'gravado' } } })
  assert.deepEqual(await canais.get('mcp:import-scan')(event), { ok: true, candidatos: [], falhas: [], lidos: 0 })
  assert.deepEqual(await canais.get('mcp:import')(event, 'abc'), { ok: true, server: { id: 'zap' } })
  assert.deepEqual(await canais.get('mcp:codex-login')(event, { id: 'zap', accountId: 'c1' }), { ok: false, message: 'não deu' })
  await canais.get('mcp:codex-login-cancel')(event, 'zap')
  assert.deepEqual(enviados, [['mcp:codex-login-url', { id: 'zap', url: 'https://exemplo.test/a' }]])
  assert.deepEqual(chamadas, ['abc', ['zap', 'c1'], ['cancelar', 'zap']])
})

test('GitHub MCP: o acesso entra no teste e na conclusão sem vir da tela, e a edição acompanha desinstalar', async () => {
  const canais = new Map()
  const chamadas = []
  registerMcpIpcHandlers({
    ipcMain: { handle: (canal, fn) => canais.set(canal, fn) },
    registry: { list: () => [] },
    catalog: {
      testar: async (id, opcoes) => (chamadas.push(['testar', id, opcoes.segredos]), { ok: true, message: 'ok' }),
      concluir: async (id, opcoes) => (chamadas.push(['concluir', id, opcoes.segredos]), { id }),
      desinstalar: async (id) => (chamadas.push(['desinstalar', id]), { ok: true, foraDoApp: [] }),
    },
    githubMcp: {
      completarSegredos: async (id, segredos) => (id === 'github' ? { ...segredos, GITHUB_PERSONAL_ACCESS_TOKEN: 'do-gh' } : segredos),
      sincronizar: (id) => chamadas.push(['sincronizar', id]),
      aoDesinstalar: (id) => chamadas.push(['aoDesinstalar', id]),
      status: () => ({ conectado: true, escrita: false }),
      permitirEscrita: (ligar) => ({ conectado: true, escrita: ligar }),
    },
  })
  const event = { sender: { isDestroyed: () => false, send: () => {} } }
  await canais.get('mcp-catalog:test')(event, { id: 'github', secrets: {} })
  await canais.get('mcp-catalog:finish')(event, { id: 'github', secrets: {} })
  await canais.get('mcp-catalog:finish')(event, { id: 'obs', secrets: { OBS_PASSWORD: 'x' } })
  await canais.get('mcp-catalog:uninstall')(event, 'github')
  assert.deepEqual(chamadas, [
    ['testar', 'github', { GITHUB_PERSONAL_ACCESS_TOKEN: 'do-gh' }],
    ['concluir', 'github', { GITHUB_PERSONAL_ACCESS_TOKEN: 'do-gh' }],
    ['sincronizar', 'github'],
    ['concluir', 'obs', { OBS_PASSWORD: 'x' }],
    ['sincronizar', 'obs'],
    ['desinstalar', 'github'],
    ['aoDesinstalar', 'github'],
  ])
  assert.deepEqual(await canais.get('github-mcp:status')(event), { ok: true, conectado: true, escrita: false })
  assert.deepEqual(await canais.get('github-mcp:write')(event, { ligar: true }), { ok: true, conectado: true, escrita: true })
  assert.deepEqual(await canais.get('github-mcp:write')(event, { ligar: 'sim' }), { ok: true, conectado: true, escrita: false }, 'só `true` liga')
})

test('OBS MCP: a senha e a porta entram no processo principal e o teste volta explicado', async () => {
  const canais = new Map()
  const chamadas = []
  registerMcpIpcHandlers({
    ipcMain: { handle: (canal, fn) => canais.set(canal, fn) },
    registry: { list: () => [] },
    catalog: {
      testar: async (id, opcoes) => (chamadas.push(['testar', opcoes.segredos, opcoes.ambiente]), { ok: false, message: 'cru' }),
      concluir: async (id, opcoes) => (chamadas.push(['concluir', opcoes.segredos, opcoes.ambiente]), { id }),
    },
    obsMcp: {
      completar: (id, segredos, permitido) => ({ segredos: { OBS_PASSWORD: permitido ? 'do-obs' : 'digitada' }, ambiente: { OBS_PORT: '4460' }, permitido }),
      explicar: async (id, health, acesso) => ({ ok: false, message: `explicado (${health.message}, ${acesso.permitido})` }),
      conexao: async (lerSenha) => ({ ok: true, message: `conexão ${lerSenha}` }),
    },
  })
  const teste = await canais.get('mcp-catalog:test')({}, { id: 'obs', secrets: {}, usarSenhaDoObs: true })
  assert.deepEqual(teste, { ok: true, health: { ok: false, message: 'explicado (cru, true)' } })
  const fim = await canais.get('mcp-catalog:finish')({}, { id: 'obs', secrets: {}, usarSenhaDoObs: 'sim' })
  assert.deepEqual(chamadas, [
    ['testar', { OBS_PASSWORD: 'do-obs' }, { OBS_PORT: '4460' }],
    ['concluir', { OBS_PASSWORD: 'digitada' }, { OBS_PORT: '4460' }],
  ], 'só `true` é permissão')
  assert.equal(JSON.stringify([teste, fim]).includes('do-obs'), false)
  assert.deepEqual(await canais.get('obs-mcp:check')({}, { lerSenha: 'sim' }), { ok: true, health: { ok: true, message: 'conexão false' } })
})

test('sem o GitHub MCP o teste e a conclusão seguem como sempre', async () => {
  const canais = new Map()
  const chamadas = []
  registerMcpIpcHandlers({
    ipcMain: { handle: (canal, fn) => canais.set(canal, fn) },
    registry: { list: () => [] },
    catalog: { testar: async (id, opcoes) => (chamadas.push(opcoes.segredos), { ok: true }) },
  })
  await canais.get('mcp-catalog:test')({}, { id: 'obs', secrets: { A: '1' } })
  assert.deepEqual(chamadas, [{ A: '1' }])
  assert.equal(canais.has('github-mcp:status'), false)
})
