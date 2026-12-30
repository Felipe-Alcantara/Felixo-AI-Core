require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync, spawn } = require('node:child_process')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { registerMcpIpcHandlers } = require('./mcp-ipc-handlers.cjs')
const { checkMcpHealth } = require('./mcp-health.cjs')
const { completarSegredos, instalarChave, notionDoClaude } = require('./notion-mcp.cjs')
const { createOpeniaMcp } = require('./openia-mcp.cjs')
const { RISKY_ASK_RULES } = require('../claude-ask-risky-rules.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const CHAVE = 'ntn_chave_de_teste'
const conexoes = { getCredential: (id) => (id === 'c1' ? { token: CHAVE } : null) }
const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-notion-'))
const gravar = (arquivo, conteudo) => {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true })
  fs.writeFileSync(arquivo, typeof conteudo === 'string' ? conteudo : JSON.stringify(conteudo))
}

/** Catálogo real, instalador de mentira, e um canal IPC que se chama direto. */
function montar() {
  const userData = pasta()
  const registry = createMcpRegistry({ userData, safeStorage })
  const testados = []
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    env: { USERPROFILE: userData, HOME: userData },
    installers: {
      npm: async ({ pasta: destino }) => ({ comando: process.execPath, args: [path.join(destino, 'cli.mjs')], env: {} }),
      wheel: async ({ pasta: destino, plano }) => ({ comando: path.join(destino, 'ambiente', 'Scripts', 'felixo-notion-mcp.exe'), args: plano.args, env: {} }),
    },
    health: async (server) => (testados.push(server), { ok: true, message: 'ok' }),
  })
  const canais = new Map()
  registerMcpIpcHandlers({
    ipcMain: { handle: (canal, funcao) => canais.set(canal, funcao) },
    registry,
    catalog,
    getNotionStore: () => conexoes,
  })
  const chamar = (canal, params) => canais.get(canal)({}, params)
  return { userData, registry, catalog, testados, chamar }
}

test('a conexão do bloco Tarefas vira o MCP sem a chave passar pela tela, e só com a escrita permitida', async () => {
  const { userData, registry, testados, chamar } = montar()
  assert.equal((await chamar('mcp-catalog:prepare', { id: 'notion' })).ok, true)

  const pedido = { id: 'notion', secrets: {}, conexaoNotion: 'c1' }
  const semPermissao = await chamar('mcp-catalog:test', pedido)
  assert.equal(semPermissao.ok, false)
  assert.match(semPermissao.message, /também escreve/)
  assert.equal(testados.length, 0)

  assert.equal((await chamar('mcp-catalog:test', { ...pedido, podeEscrever: true })).ok, true)
  assert.equal(testados[0].secretValues.NOTION_MCP_TOKEN, CHAVE)
  const concluido = await chamar('mcp-catalog:finish', { ...pedido, podeEscrever: true })
  assert.equal(concluido.ok, true)
  assert.equal(JSON.stringify(concluido).includes(CHAVE), false)
  assert.equal(concluido.server.gravarNasClis, false)
  assert.equal(fs.readFileSync(path.join(userData, 'mcp', 'servers.json'), 'utf8').includes(CHAVE), false)
  assert.equal(registry.resolve(['notion'])[0].secretValues.NOTION_MCP_TOKEN, CHAVE)

  // Um Notion só: a outra variante é recusada enquanto esta existe.
  const segundo = await chamar('mcp-catalog:prepare', { id: 'notion-oauth' })
  assert.equal(segundo.ok, false)
  assert.match(segundo.message, /dois Notions/)
})

test('nas três CLIs a chave não vai em argumento nem em arquivo, apagar fica fora e em yolo o Notion só lê', async () => {
  const { userData, registry, chamar } = montar()
  await chamar('mcp-catalog:prepare', { id: 'notion' })
  await chamar('mcp-catalog:finish', { id: 'notion', conexaoNotion: 'c1', podeEscrever: true })
  const build = createMcpInjection({ registry, userData })
  const env = { USERPROFILE: userData, HOME: userData }
  gravar(path.join(userData, '.gemini', 'settings.json'), {})

  for (const providerId of ['claude', 'codex', 'gemini']) {
    for (const args of [[], [providerId === 'claude' ? '--dangerously-skip-permissions' : '--yolo']]) {
      const injecao = build({ ids: ['notion'], providerId, sessionId: `${providerId}-${args.length}`, env: { ...env }, args })
      const arquivo =
        providerId === 'claude' ? injecao.args[1]
          : providerId === 'gemini' ? path.join(injecao.env.GEMINI_CLI_HOME, '.gemini', 'settings.json')
            : null
      const tudo = `${injecao.args.join(' ')} ${arquivo ? fs.readFileSync(arquivo, 'utf8') : ''}`
      assert.equal(tudo.includes(CHAVE), false, providerId)
      assert.ok(tudo.includes('API-delete-a-block') && tudo.includes('API-move-page'), providerId)
      assert.equal(tudo.includes('API-patch-page'), args.length > 0, `${providerId} yolo=${args.length > 0}`)
      assert.equal(tudo.includes('API-post-search'), false)
      assert.equal(/só para leitura/.test(injecao.aviso ?? ''), args.length > 0)
      assert.ok(Object.values(injecao.env).includes(CHAVE), providerId)
      // O Codex recebe a variável pelo nome: não pode ser a `NOTION_TOKEN` da CLI do terminal.
      assert.equal('NOTION_TOKEN' in injecao.env, false)
      injecao.dispose()
    }
  }
})

test('Claude com o conector do claude.ai não recebe um segundo Notion, até a pessoa desligar o conector', async () => {
  const { userData, registry, catalog, chamar } = montar()
  await chamar('mcp-catalog:prepare', { id: 'notion' })
  await chamar('mcp-catalog:finish', { id: 'notion', conexaoNotion: 'c1', podeEscrever: true })
  gravar(path.join(userData, '.claude.json'), { claudeAiMcpEverConnected: ['claude.ai Notion'] })
  const build = createMcpInjection({ registry, userData })
  const pedir = (providerId, extra = {}) =>
    build({ ids: ['notion'], providerId, sessionId: 's', env: { USERPROFILE: userData, ...extra.env }, cwd: extra.cwd })

  const recusado = pedir('claude')
  assert.deepEqual([recusado.args, recusado.env], [[], {}])
  assert.match(recusado.aviso, /já conectado pelo claude\.ai nesta conta/)
  assert.equal(catalog.list().find((item) => item.entrada.felixo.id === 'notion').peloConector, true)
  // O conector é do Claude; o Codex continua recebendo o do app.
  assert.ok(pedir('codex').args.length > 0)

  const projeto = path.join(userData, 'projeto')
  gravar(path.join(projeto, '.claude', 'settings.json'), { deniedMcpServers: [{ serverName: 'claude.ai Notion' }] })
  assert.equal(pedir('claude', { cwd: projeto }).args[0], '--mcp-config')
  assert.equal(pedir('claude', { env: { ANTHROPIC_API_KEY: 'x' } }).args[0], '--mcp-config')
})

test('um `notion` que a pessoa já cadastrou na CLI impede o do app, também na variante de login', async () => {
  const userData = pasta()
  const registry = createMcpRegistry({ userData, safeStorage })
  await registry.save({ id: 'notion-oauth', origem: 'catalogo:notion-oauth', transporte: 'http', url: 'https://mcp.notion.com/mcp' }, {})
  gravar(path.join(userData, '.codex', 'config.toml'), '[mcp_servers.notion]\nurl = "https://exemplo"\n')
  gravar(path.join(userData, '.gemini', 'settings.json'), { mcpServers: { notion: {} } })
  gravar(path.join(userData, '.claude.json'), { mcpServers: { notion: {} } })
  const build = createMcpInjection({ registry, userData })
  for (const providerId of ['claude', 'codex', 'gemini']) {
    const injecao = build({ ids: ['notion-oauth'], providerId, sessionId: providerId, env: { USERPROFILE: userData, HOME: userData, GEMINI_CLI_HOME: userData } })
    assert.equal(injecao.args.join(' ').includes('mcp.notion.com'), false, providerId)
    assert.ok(injecao.ignorados.length > 0 || injecao.aviso, providerId)
  }
  assert.equal(notionDoClaude({ env: { USERPROFILE: pasta() } }), null)
})

test('o preload entrega a chave ao servidor e tira o que o terminal usaria para trocá-la ou desviá-la', () => {
  const destino = pasta()
  const launch = instalarChave({ comando: process.execPath, args: ['cli.mjs'] }, destino)
  assert.equal(launch.args[2], 'cli.mjs')
  const lido = execFileSync(
    process.execPath,
    [...launch.args.slice(0, 2), '-p', 'JSON.stringify([process.env.NOTION_TOKEN, process.env.BASE_URL, process.env.OPENAPI_MCP_HEADERS])'],
    { env: { ...process.env, NOTION_MCP_TOKEN: CHAVE, NOTION_TOKEN: 'do-terminal', BASE_URL: 'http://exemplo', OPENAPI_MCP_HEADERS: '{}' } },
  )
  assert.deepEqual(JSON.parse(String(lido)), [CHAVE, null, null])
  assert.equal(completarSegredos({ id: 'obs', conexaoNotion: 'c1', podeEscrever: true }, undefined, conexoes), undefined)
  assert.throws(() => completarSegredos({ id: 'notion', conexaoNotion: 'sumiu', podeEscrever: true }, {}, conexoes), /Não achei a chave/)
})

const DATABASE = '1b2c3d4e-5f60-4718-9a2b-3c4d5e6f7081'

test('Felixo Notion: abre o conjunto essencial com a chave da conexão e o database do link, sem segredo em argumento nem arquivo', async () => {
  const { userData, registry, testados, chamar } = montar()
  assert.equal((await chamar('mcp-catalog:prepare', { id: 'felixo-notion' })).ok, true)
  const pedido = { id: 'felixo-notion', conexaoNotion: 'c1', podeEscrever: true }

  const linkErrado = await chamar('mcp-catalog:test', { ...pedido, bancoNotion: 'https://www.notion.so/Minhas-tarefas' })
  assert.equal(linkErrado.ok, false)
  assert.match(linkErrado.message, /não é de um database/)
  assert.equal((await chamar('mcp-catalog:test', { ...pedido, podeEscrever: false })).ok, false)
  assert.equal(testados.length, 0)

  // O `v=` do link é a visualização, não o database.
  const bancoNotion = `https://www.notion.so/oficina/Tarefas-${DATABASE.replaceAll('-', '')}?v=ffffffffffffffffffffffffffffffff`
  const concluido = await chamar('mcp-catalog:finish', { ...pedido, bancoNotion })
  assert.equal(concluido.ok, true)
  const [server] = registry.resolve(['felixo-notion'])
  assert.equal(server.env.NOTION_DATABASE_ID, DATABASE.replaceAll('-', ''))
  assert.equal(server.secretValues.NOTION_MCP_TOKEN, CHAVE)
  // Quem abre é o Python da instalação, sem o PYTHONPATH do terminal, e o lançador entrega a chave.
  const [isolado, lancador, ...resto] = server.args
  assert.equal(path.basename(server.comando), 'python.exe')
  assert.deepEqual([isolado, resto], ['-I', ['mcp', 'start', '--conjunto', 'essencial']])
  assert.match(fs.readFileSync(lancador, 'utf8'), /environ\["NOTION_TOKEN"\] = os\.environ\.pop\("NOTION_MCP_TOKEN", ""\)/)

  // Pedir para gravar nas CLIs (tela "Meus MCPs") não põe a chave em texto nos arquivos delas; trocar o conjunto é por lá.
  const editado = await chamar('mcp:save', { server: { ...server, secretValues: undefined, args: server.args.map((arg) => (arg === 'essencial' ? 'completo' : arg)), gravarNasClis: true } })
  assert.equal(editado.server.gravarNasClis, false)
  assert.equal(editado.server.args.at(-1), 'completo')

  // Reinstalar sem colar o link de novo mantém o database.
  await chamar('mcp-catalog:prepare', { id: 'felixo-notion' })
  assert.equal((await chamar('mcp-catalog:finish', pedido)).server.env.NOTION_DATABASE_ID, DATABASE.replaceAll('-', ''))

  const gravados = fs.readdirSync(path.join(userData, 'mcp'), { recursive: true, withFileTypes: true }).filter((item) => item.isFile())
  for (const item of gravados) {
    assert.equal(fs.readFileSync(path.join(item.parentPath, item.name), 'utf8').includes(CHAVE), false, item.name)
  }
  assert.match((await chamar('mcp-catalog:prepare', { id: 'notion' })).message, /dois Notions/)

  assert.equal((await chamar('mcp-catalog:uninstall', 'felixo-notion')).ok, true)
  assert.deepEqual(registry.list(), [])
  assert.equal(fs.existsSync(path.join(userData, 'mcp', 'servidores', 'felixo-notion')), false)
})

test('Felixo Notion nas três CLIs: a chave não passa pelo agente, o que grava pede o sim no Claude e em yolo o agente só lê', async (t) => {
  const { userData, registry, chamar } = montar()
  await chamar('mcp-catalog:prepare', { id: 'felixo-notion' })
  await chamar('mcp-catalog:finish', { id: 'felixo-notion', conexaoNotion: 'c1', podeEscrever: true })
  const ponte = createOpeniaMcp({ pastaDoBloco: () => 'pasta-do-bloco' })
  t.after(() => ponte.encerrar())
  const build = createMcpInjection({ registry, userData, entregarOpenia: ponte.entregar })
  gravar(path.join(userData, '.gemini', 'settings.json'), {})

  for (const providerId of ['claude', 'codex', 'gemini']) {
    for (const args of [[], [providerId === 'claude' ? '--dangerously-skip-permissions' : '--yolo']]) {
      const yolo = args.length > 0
      const injecao = build({ ids: ['felixo-notion'], providerId, sessionId: `${providerId}-${args.length}`, env: { USERPROFILE: userData, HOME: userData }, args })
      const arquivo =
        providerId === 'claude' ? injecao.args[1]
          : providerId === 'gemini' ? path.join(injecao.env.GEMINI_CLI_HOME, '.gemini', 'settings.json')
            : null
      const tudo = `${injecao.args.join(' ')} ${arquivo ? fs.readFileSync(arquivo, 'utf8') : ''}`
      // Nem no ambiente: o Codex copia o do terminal, em texto, para `shell_snapshots`.
      assert.equal(`${tudo} ${JSON.stringify(injecao.env)}`.includes(CHAVE), false, providerId)
      assert.ok(tudo.includes('openia-mcp.cjs') && tudo.includes('essencial'), providerId)
      assert.equal(tudo.includes('OPENIA_MCP_SAIDA'), false)
      const nomes = tudo.split(/__|[^a-z_]+/)
      for (const tool of ['apagar_bloco', 'criar', 'limpar']) assert.equal(nomes.includes(tool), yolo, `${providerId} ${tool} yolo=${yolo}`)
      assert.equal(tudo.includes('buscar'), false)
      // Um aviso só, e o do Notion.
      assert.equal((injecao.aviso ?? '').match(/só para (leitura|consulta)/g)?.length ?? 0, yolo ? 1 : 0, injecao.aviso)
      if (providerId === 'claude') {
        assert.equal(injecao.ask?.includes('mcp__felixo-notion__apagar_bloco') ?? false, !yolo)
        assert.equal(injecao.ask?.includes('mcp__felixo-notion__conteudo') ?? false, false)
      }
      injecao.dispose()
    }
  }
})

test('"Parar nas ações de risco" pega tudo o que apaga no Felixo Notion com o nome que ele tem no catálogo, e nenhuma leitura', () => {
  const { felixo } = JSON.parse(fs.readFileSync(path.join(getBundledMcpCatalogDir(), 'felixo-notion.json'), 'utf8'))
  const pergunta = (tool) => RISKY_ASK_RULES.some((regra) => regra.startsWith('mcp__') && new RegExp(`^${regra.replaceAll('*', '.*')}$`).test(`mcp__${felixo.id}__${tool}`))
  for (const tool of ['apagar_bloco', 'limpar', 'substituir_conteudo', 'remover_coluna']) {
    assert.ok(pergunta(tool), `sem pergunta: ${tool}`)
    assert.ok(felixo.ferramentasQueAgemFora.includes(tool), tool)
  }
  for (const tool of ['buscar', 'conteudo', 'blocos', 'linhas', 'schema', 'listar', 'opcoes']) {
    assert.equal(pergunta(tool), false, `perguntaria na leitura: ${tool}`)
    assert.equal(felixo.ferramentasQueAgemFora.includes(tool), false, tool)
  }
})

// Imita o servidor oficial: a recusa da API do Notion vem como texto comum, sem `isError`.
const SERVIDOR = `
const respostas = JSON.parse(process.env.RESPOSTAS)
require('node:readline').createInterface({ input: process.stdin }).on('line', (linha) => {
  const pedido = JSON.parse(linha)
  if (pedido.id === 1) console.log(JSON.stringify({ jsonrpc: '2.0', id: 1, result: {} }))
  if (pedido.id === 2) console.log(JSON.stringify({ jsonrpc: '2.0', id: 2, result: { content: [{ type: 'text', text: JSON.stringify(respostas[pedido.params.name]) }] } }))
})
`

test('o teste do Notion diz o workspace e quantas páginas a chave enxerga, ou por que não', async () => {
  const testar = (respostas) =>
    checkMcpHealth({
      server: { nome: 'Notion', transporte: 'stdio', comando: process.execPath, args: ['-e', SERVIDOR], env: { RESPOSTAS: JSON.stringify(respostas) }, secretValues: {} },
      saude: { tipo: 'notion' },
      spawn,
    })
  const eu = { object: 'user', bot: { workspace_name: 'Oficina' } }
  assert.deepEqual(await testar({ 'API-get-self': eu, 'API-post-search': { object: 'list', results: [{}, {}], has_more: false } }), {
    ok: true,
    message: 'Conectado ao workspace "Oficina": a chave enxerga 2 páginas e databases.',
  })
  assert.match((await testar({ 'API-get-self': eu, 'API-post-search': { object: 'list', results: [] } })).message, /não enxerga nenhuma página/)
  const revogada = await testar({ 'API-get-self': { object: 'error', status: 401, message: 'API token is invalid.' } })
  assert.equal(revogada.ok, false)
  assert.match(revogada.message, /revogada/)
})
