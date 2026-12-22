require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpInjection, codexInjection } = require('./mcp-injection.cjs')
const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { PtyProcessManager } = require('../pty-process-manager.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const OBS = { id: 'obs', transporte: 'stdio', comando: 'C:\\Programas\\x y\\obs-mcp.exe', args: ['--porta', '4455'], env: { OBS_HOST: 'localhost' }, segredos: ['OBS_PASSWORD'] }
const ZAP = { id: 'whats-app', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', segredos: ['X-Token'] }

async function fixture(run) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-injection-'))
  try {
    const registry = createMcpRegistry({ userData, safeStorage })
    await registry.save(OBS, { OBS_PASSWORD: 'SEGREDO-OBS' })
    await registry.save(ZAP, { 'X-Token': 'SEGREDO-ZAP' })
    await run({ registry, userData, build: createMcpInjection({ registry, userData }) })
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

test('Claude: --mcp-config so com ${VAR}, segredo no ambiente (nunca no disco nem em argv); dispose apaga', async () => {
  await fixture(({ build }) => {
    const injection = build({ ids: ['obs', 'whats-app'], providerId: 'claude', sessionId: 'canvas:1' })
    assert.equal(injection.args[0], '--mcp-config')
    assert.equal(injection.args.join(' ').includes('SEGREDO'), false)
    const texto = fs.readFileSync(injection.args[1], 'utf8')
    assert.equal(texto.includes('SEGREDO'), false)
    const config = JSON.parse(texto).mcpServers
    assert.deepEqual(config.obs, { type: 'stdio', command: OBS.comando, args: OBS.args, env: { OBS_HOST: 'localhost', OBS_PASSWORD: '${FELIXO_MCP_OBS_OBS_PASSWORD}' } })
    assert.deepEqual(config['whats-app'], { type: 'http', url: ZAP.url, headers: { 'X-Token': '${FELIXO_MCP_WHATS_APP_X_TOKEN}' } })
    assert.deepEqual(injection.env, { FELIXO_MCP_OBS_OBS_PASSWORD: 'SEGREDO-OBS', FELIXO_MCP_WHATS_APP_X_TOKEN: 'SEGREDO-ZAP' })
    injection.dispose()
    assert.equal(fs.existsSync(injection.args[1]), false)
  })
})

test('ao criar a injecao, arquivo de sessao deixado por um app que caiu e apagado', async () => {
  await fixture(({ registry, userData }) => {
    const velho = path.join(userData, 'mcp', 'sessions', 'canvas_velho.claude.json')
    fs.mkdirSync(path.dirname(velho), { recursive: true })
    fs.writeFileSync(velho, '{}')
    createMcpInjection({ registry, userData })
    assert.equal(fs.existsSync(velho), false)
  })
})

test('com agente que continuou vivo, a limpeza espera saber quais e poupa o arquivo dele', async () => {
  await fixture(async ({ registry, userData }) => {
    const sessions = path.join(userData, 'mcp', 'sessions')
    const vivo = path.join(sessions, 'canvas_vivo.claude.json')
    const velho = path.join(sessions, 'canvas_velho.claude.json')
    fs.mkdirSync(sessions, { recursive: true })
    fs.writeFileSync(vivo, '{}')
    fs.writeFileSync(velho, '{}')

    const build = createMcpInjection({ registry, userData, deferCleanup: true })
    assert.deepEqual([fs.existsSync(vivo), fs.existsSync(velho)], [true, true])
    build.limparSobras(['canvas:vivo'])
    assert.deepEqual([fs.existsSync(vivo), fs.existsSync(velho)], [true, false])
    build.liberarSessao('canvas:vivo')
    assert.equal(fs.existsSync(vivo), false, 'o fim do terminal adotado apaga o dele')
  })
})

// A entrada de verdade que acompanha o app, cadastrada pelo mesmo caminho da tela.
async function comContext7(run) {
  await fixture(async ({ registry, userData }) => {
    const casa = path.join(userData, 'casa')
    const env = { USERPROFILE: casa, HOME: casa }
    const catalog = createMcpCatalog({ catalogDir: getBundledMcpCatalogDir(), userData, registry, installers: {}, health: async () => ({ ok: true }), env })
    await catalog.preparar('context7')
    await run({ catalog, env, casa, build: createMcpInjection({ registry, userData }) })
  })
}

test('Context7: os três agentes recebem o endereço, e a chave só vai pelo ambiente do terminal', async () => {
  await comContext7(async ({ catalog, env, casa, build }) => {
    await catalog.concluir('context7', { segredos: { Authorization: 'ctx7sk-SEGREDO' } })
    const variavel = 'FELIXO_MCP_CONTEXT7_AUTHORIZATION'
    const url = 'https://mcp.context7.com/mcp'
    const referencia = { Authorization: `\${${variavel}}` }
    const gemini = () => path.join(build({ ids: ['context7'], providerId: 'gemini', sessionId: 'g', env }).env.GEMINI_CLI_HOME, '.gemini', 'settings.json')

    const claude = build({ ids: ['context7'], providerId: 'claude', sessionId: 'c', env })
    const doClaude = fs.readFileSync(claude.args[1], 'utf8')
    assert.deepEqual(JSON.parse(doClaude).mcpServers.context7, { type: 'http', url, headers: referencia })
    const codex = build({ ids: ['context7'], providerId: 'codex', sessionId: 'x', env })
    assert.ok(codex.args.includes(`mcp_servers.context7.url="${url}"`))
    assert.ok(codex.args.includes(`mcp_servers.context7.env_http_headers={Authorization="${variavel}"}`))
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const doGemini = fs.readFileSync(gemini(), 'utf8')
    assert.deepEqual(JSON.parse(doGemini).mcpServers.context7, { url, type: 'http', headers: referencia })

    for (const texto of [doClaude, doGemini, claude.args.join(' '), codex.args.join(' ')]) assert.equal(texto.includes('SEGREDO'), false)
    assert.equal(claude.env[variavel], 'ctx7sk-SEGREDO')
    assert.equal(codex.env[variavel], 'ctx7sk-SEGREDO')
  })
})

test('Context7: sem chave não vai cabeçalho; com o plugin ou a extensão já ligados, o app não liga um segundo', async () => {
  await comContext7(async ({ catalog, env, casa, build }) => {
    await catalog.concluir('context7')
    const pedir = (providerId, cwd) => build({ ids: ['context7'], providerId, sessionId: providerId, env, cwd })
    const semChave = pedir('claude')
    assert.deepEqual(JSON.parse(fs.readFileSync(semChave.args[1], 'utf8')).mcpServers.context7, { type: 'http', url: 'https://mcp.context7.com/mcp', headers: {} })
    assert.deepEqual(semChave.env, {})

    const escrever = (arquivo, texto) => {
      fs.mkdirSync(path.dirname(arquivo), { recursive: true })
      fs.writeFileSync(arquivo, texto)
    }
    const cwd = path.join(casa, 'projeto')
    escrever(path.join(casa, '.claude', 'settings.json'), JSON.stringify({ enabledPlugins: { 'context7@claude-plugins-official': true } }))
    escrever(path.join(casa, '.codex', 'config.toml'), '[plugins."context7@context7-marketplace"]\nenabled = true\n')
    escrever(path.join(casa, '.gemini', 'extensions', 'context7', 'gemini-extension.json'), '{}')
    for (const providerId of ['claude', 'codex', 'gemini']) {
      const pronto = pedir(providerId)
      assert.deepEqual([pronto.args, pronto.env, pronto.ignorados], [[], {}, ['context7']], providerId)
    }

    const naVitrine = catalog.list().find((item) => item.entrada.felixo.id === 'context7')
    assert.deepEqual(naVitrine.peloPlugin, ['Claude', 'Codex', 'Gemini'])

    // Desligado no projeto ou na conta, o app volta a entregar o dele.
    escrever(path.join(cwd, '.claude', 'settings.local.json'), JSON.stringify({ enabledPlugins: { 'context7@claude-plugins-official': false } }))
    assert.deepEqual(pedir('claude', cwd).ignorados, [])
    escrever(path.join(casa, '.codex', 'config.toml'), '[plugins."context7@context7-marketplace"]\nenabled = false\n')
    assert.deepEqual(pedir('codex').ignorados, [])
  })
})

test('Codex: nome que a pessoa já tem na configuração não é injetado, e o terminal é avisado', async () => {
  // Medido no Codex 0.174: o `-c` mescla com a entrada existente; transporte diferente impede o
  // Codex de abrir, e no mesmo transporte o token da pessoa iria para a url do app.
  await fixture(({ build, userData }) => {
    const casa = path.join(userData, 'codex-home')
    const cwd = path.join(userData, 'projeto')
    fs.mkdirSync(path.join(cwd, '.codex'), { recursive: true })
    fs.mkdirSync(casa, { recursive: true })
    fs.writeFileSync(path.join(casa, 'config.toml'), '# [mcp_servers.comentado]\n[mcp_servers."obs".env]\nA = "1"\n')
    const env = { CODEX_HOME: casa }

    const parcial = build({ ids: ['obs', 'whats-app'], providerId: 'codex', sessionId: 's', env, cwd })
    assert.deepEqual(parcial.ignorados, ['obs'])
    assert.equal(parcial.args.some((arg) => arg.startsWith('mcp_servers.obs.')), false)
    assert.ok(parcial.args.some((arg) => arg.startsWith('mcp_servers.whats-app.')))
    assert.equal(JSON.stringify(parcial.env).includes('SEGREDO-OBS'), false)

    // A config do projeto também conta, assim como chave pontilhada e tabela `[mcp_servers]`.
    fs.writeFileSync(path.join(cwd, '.codex', 'config.toml'), '[mcp_servers]\nwhats-app = { url = "http://x" }\n')
    const nada = build({ ids: ['obs', 'whats-app'], providerId: 'codex', sessionId: 's', env, cwd })
    assert.deepEqual([nada.args, nada.ignorados.sort()], [[], ['obs', 'whats-app']])

    fs.writeFileSync(path.join(casa, 'config.toml'), 'mcp_servers.obs.command = "x"\n')
    assert.deepEqual(build({ ids: ['obs'], providerId: 'codex', sessionId: 's', env, cwd: casa }).ignorados, ['obs'])

    // O Claude substitui a entrada inteira (medido na 2.1.332): nada é ignorado.
    assert.deepEqual(build({ ids: ['obs'], providerId: 'claude', sessionId: 's', env, cwd }).ignorados, [])
  })
})

test('Codex: nenhum caractere que o cmd.exe interpreta chega ao argv, e o TOML devolve o valor original', () => {
  // No Windows o Codex abre por `cmd.exe /c`: medido que `&`, `%VAR%` e `^` no valor quebram o
  // lançamento (ou executam o que vem depois).
  const dificil = 'x&calc|a<b>c^d %USERNAME% (par) !exc! "aspas" barra\\&fim'
  const servers = [
    { id: 'a', transporte: 'stdio', comando: dificil, args: [dificil], env: { K: dificil }, secretValues: {} },
    { id: 'b', transporte: 'http', url: 'http://h/mcp?a=1&b=%41', cabecalhos: { 'X-Um': dificil }, secretValues: {} },
  ]
  const { args } = codexInjection(servers)
  const valores = new Map(
    args.filter((_, i) => i % 2 === 1).map((setting) => {
      const corte = setting.indexOf('=')
      return [setting.slice(0, corte), setting.slice(corte + 1)]
    }),
  )
  for (const valor of valores.values()) assert.doesNotMatch(valor, /[&|<>^%()!]/)
  // String e lista de strings em TOML básico são JSON válido, com os mesmos escapes \uXXXX.
  assert.equal(JSON.parse(valores.get('mcp_servers.a.command')), dificil)
  assert.deepEqual(JSON.parse(valores.get('mcp_servers.a.args')), [dificil])
  assert.equal(JSON.parse(valores.get('mcp_servers.b.url')), 'http://h/mcp?a=1&b=%41')
  for (const tabela of ['mcp_servers.a.env', 'mcp_servers.b.http_headers']) {
    const par = valores.get(tabela).slice(1, -1)
    assert.equal(JSON.parse(par.slice(par.indexOf('=') + 1)), dificil, tabela)
  }
})

test('Codex: -c por campo, segredo so no ambiente (nome em env_vars/env_http_headers), nenhum em argv', async () => {
  await fixture(({ build }) => {
    const { args, env } = build({ ids: ['obs', 'whats-app'], providerId: 'codex', sessionId: 's' })
    assert.equal(args.join(' ').includes('SEGREDO'), false)
    assert.deepEqual(args.filter((_, i) => i % 2 === 0), Array(args.length / 2).fill('-c'))
    const settings = args.filter((_, i) => i % 2 === 1)
    assert.ok(settings.includes('mcp_servers.obs.command="C:\\\\Programas\\\\x y\\\\obs-mcp.exe"'))
    assert.ok(settings.includes('mcp_servers.obs.args=["--porta","4455"]'))
    assert.ok(settings.includes('mcp_servers.obs.env={OBS_HOST="localhost"}'))
    assert.ok(settings.includes('mcp_servers.obs.env_vars=["OBS_PASSWORD"]'))
    assert.ok(settings.includes('mcp_servers.whats-app.url="http://127.0.0.1:8000/mcp"'))
    assert.ok(settings.includes('mcp_servers.whats-app.env_http_headers={X-Token="FELIXO_MCP_WHATS_APP_X_TOKEN"}'))
    assert.deepEqual(env, { OBS_PASSWORD: 'SEGREDO-OBS', FELIXO_MCP_WHATS_APP_X_TOKEN: 'SEGREDO-ZAP' })
  })
})

test('Codex recusa o mesmo segredo com valores diferentes em dois servidores', async () => {
  await fixture(async ({ registry, build }) => {
    await registry.save({ ...OBS, id: 'obs2' }, { OBS_PASSWORD: 'OUTRO' })
    assert.throws(() => build({ ids: ['obs', 'obs2'], providerId: 'codex', sessionId: 's' }), /valores diferentes/)
  })
})

test('sem ids, sem servidor conhecido ou para CLI sem adaptador no spawn: nada a injetar', async () => {
  await fixture(({ build }) => {
    assert.equal(build({ ids: [], providerId: 'claude', sessionId: 's' }), null)
    assert.equal(build({ ids: ['sumiu'], providerId: 'claude', sessionId: 's' }), null)
    assert.equal(build({ ids: ['obs'], providerId: 'antigravity', sessionId: 's' }), null)
  })
})

test('Gemini: pasta própria dentro dos dados do app, sem argumento extra; dispose e a abertura seguinte a recolhem', async () => {
  await fixture(({ registry, userData, build }) => {
    const casa = path.join(userData, 'pessoa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const abrir = () => build({ ids: ['obs'], providerId: 'gemini', sessionId: 'canvas:1', env: { GEMINI_CLI_HOME: casa } })
    const injection = abrir()
    const sombras = path.join(userData, 'mcp', 'gemini-homes')
    assert.deepEqual(injection.args, [])
    assert.equal(path.dirname(injection.env.GEMINI_CLI_HOME), sombras)
    assert.equal(injection.env.FELIXO_MCP_OBS_OBS_PASSWORD, 'SEGREDO-OBS')
    injection.dispose()
    assert.deepEqual(fs.readdirSync(sombras), [])
    abrir()
    createMcpInjection({ registry, userData })
    assert.deepEqual(fs.readdirSync(sombras), [])
  })
})

const DESCRIPT = {
  id: 'descript', nome: 'Descript', transporte: 'http', url: 'https://api.descript.com/v2/mcp', conectorClaude: 'claude.ai Descript',
  confirmacao: { ferramentas: ['publish_project'], padroes: { access_level: 'private' }, aviso: 'Publicar cria um link.' },
}
const PEDEM_SIM = ['mcp__descript__publish_project', 'mcp__claude_ai_Descript__publish_project', 'mcp__plugin_descript_descript__publish_project']

test('o que pede confirmação: no Claude vai com a regra; no Codex e no Gemini sai da sessão', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(DESCRIPT)
    const casa = path.join(userData, 'pessoa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const pedir = (providerId) => build({ ids: ['descript'], providerId, sessionId: providerId, env: { CLAUDE_CONFIG_DIR: casa, CODEX_HOME: casa, GEMINI_CLI_HOME: casa } })

    const claude = pedir('claude')
    assert.deepEqual(claude.confirmar, [{ ferramentas: PEDEM_SIM, padroes: { access_level: 'private' }, aviso: 'Publicar cria um link.' }])
    assert.equal(claude.args.join(' ').includes('disallowedTools'), false)
    claude.dispose()

    const codex = pedir('codex')
    assert.ok(codex.args.includes('mcp_servers.descript.disabled_tools=["publish_project"]'))
    assert.equal(codex.confirmar, undefined)

    const gemini = pedir('gemini')
    const settings = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
    assert.deepEqual(settings.mcpServers.descript.excludeTools, ['publish_project'])
    gemini.dispose()
  })
})

const FECHADA = {
  id: 'pago', nome: 'Pago', transporte: 'http', url: 'https://exemplo.test/mcp', conectorClaude: 'claude.ai Pago',
  confirmacao: { ferramentas: ['gerar'], aviso: 'Gasta créditos.' },
  ferramentasForaDaSessao: ['shell'], ferramentasLivres: ['saldo'],
}

test('lista fechada: o que não é livre nem pede o sim fica de fora, também no Codex, no Gemini e sem as regras', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(FECHADA)
    // Editar pela tela genérica, que não conhece a lista, não pode abri-la.
    const { ferramentasLivres, ...daTela } = registry.list().find((server) => server.id === 'pago')
    assert.deepEqual((await registry.save(daTela)).ferramentasLivres, ferramentasLivres)
    const casa = path.join(userData, 'pessoa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const pedir = (providerId) => build({ ids: ['pago'], providerId, sessionId: providerId, env: { CLAUDE_CONFIG_DIR: casa, CODEX_HOME: casa, GEMINI_CLI_HOME: casa } })

    assert.deepEqual(pedir('claude').confirmar[0].fechada, { servidores: ['mcp__pago', 'mcp__claude_ai_Pago', 'mcp__plugin_pago_pago'], livres: ['saldo'] })

    const codex = pedir('codex').args
    assert.ok(codex.includes('mcp_servers.pago.enabled_tools=["saldo"]'))
    assert.ok(codex.includes('mcp_servers.pago.disabled_tools=["shell","gerar"]'))

    const gemini = pedir('gemini')
    const { pago } = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8')).mcpServers
    assert.deepEqual([pago.includeTools, pago.excludeTools], [['saldo'], ['shell', 'gerar']])
    gemini.dispose()
  })
})

test('o prazo de ferramenta do MCP vai para o Codex, e só quando existe', async () => {
  await fixture(async ({ registry, userData, build }) => {
    const env = { CODEX_HOME: path.join(userData, 'pessoa') }
    await registry.save({ id: 'canva', nome: 'Canva', transporte: 'http', url: 'https://mcp.canva.com/mcp', prazoFerramentaSeg: 90 })
    await registry.save({ id: 'outro', nome: 'Outro', transporte: 'http', url: 'https://example.com/mcp', prazoFerramentaSeg: -1 })
    const { args } = build({ ids: ['canva', 'outro'], providerId: 'codex', sessionId: 's', env })
    assert.ok(args.includes('mcp_servers.canva.tool_timeout_sec=90'))
    assert.equal(args.join(' ').includes('mcp_servers.outro.tool_timeout_sec'), false)
  })
})

test('Claude que já tem o conector do claude.ai não recebe outra cópia, até o conector ser desligado na pasta', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(DESCRIPT)
    const conta = path.join(userData, 'conta')
    fs.mkdirSync(conta)
    const gravar = (extra) => fs.writeFileSync(path.join(conta, '.claude.json'), JSON.stringify({ claudeAiMcpEverConnected: ['claude.ai Descript'], ...extra }))
    const pedir = (env) => build({ ids: ['descript'], providerId: 'claude', sessionId: 's', env: { CLAUDE_CONFIG_DIR: conta, ...env }, cwd: 'C:\\proj\\sub' })

    gravar({})
    const com = pedir()
    assert.deepEqual(com.args, [])
    assert.match(com.aviso, /Descript: este Claude já usa o conector/)
    // A confirmação continua valendo para o conector que ficou no lugar.
    assert.deepEqual(com.confirmar[0].ferramentas, PEDEM_SIM)
    assert.equal(pedir({ ENABLE_CLAUDEAI_MCP_SERVERS: 'false' }).args[0], '--mcp-config')

    gravar({ projects: { 'C:/proj': { disabledMcpServers: ['claude.ai Descript'] } } })
    const desligado = pedir()
    assert.equal(desligado.args[0], '--mcp-config')
    assert.equal(desligado.aviso, undefined)
  })
})

test('sem como gravar as regras da sessão, o que pede confirmação fica fora do terminal, com aviso', async () => {
  const calls = []
  const contextos = []
  const escrito = []
  const confirmar = [{ ferramentas: PEDEM_SIM, padroes: {}, aviso: 'x' }, { ferramentas: ['mcp__pago__gerar'], fechada: { servidores: ['mcp__pago'], livres: ['saldo'] } }]
  let settingsPath = '/app/session-settings-risco-aaaaaaaaaaaa.json'
  const manager = new PtyProcessManager({
    spawnPty: (file, args) => (calls.push(args), { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
    platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
    buildMcpInjection: () => ({ args: [], env: {}, ignorados: [], confirmar, dispose: () => {} }),
    claudeSessionLaunch: (contexto) => (contextos.push(contexto), settingsPath ? { settingsPath } : null),
  })
  const abrir = (id) => manager.spawn(id, { command: 'claude', args: [], cwd: process.cwd(), onData: (texto) => escrito.push(texto) })
  try {
    abrir('canvas:com')
    assert.deepEqual(contextos[0].confirmar, confirmar)
    assert.equal(calls[0].join(' ').includes('disallowedTools'), false)
    assert.deepEqual(escrito, [])

    settingsPath = null
    abrir('canvas:sem')
    // Da lista fechada sai o servidor inteiro: sem o hook, o desconhecido não teria quem barrasse.
    // Numa opção só, junto com as regras do Google que este terminal também perde.
    const negadas = calls[1].filter((arg) => arg.startsWith('--disallowedTools='))
    assert.equal(negadas.length, 1)
    assert.ok(negadas[0].startsWith(`--disallowedTools=${[...PEDEM_SIM, 'mcp__pago__gerar', 'mcp__pago'].join(',')},`))
    assert.match(escrito.join(''), /pedem confirmação ficaram desligadas/)
  } finally {
    manager.killAll({ force: true })
  }
})

test('Gemini sem primeiro login: o terminal abre sem os MCPs e diz por quê', async () => {
  await fixture(({ build, userData }) => {
    const injection = build({ ids: ['obs'], providerId: 'gemini', sessionId: 's', env: { GEMINI_CLI_HOME: path.join(userData, 'vazia') } })
    assert.match(injection.aviso, /primeiro login/)
    assert.deepEqual(injection.env, {})
    const escrito = []
    const manager = new PtyProcessManager({
      spawnPty: () => ({ pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
      platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
      buildMcpInjection: () => injection,
    })
    try {
      manager.spawn('canvas:g', { command: 'gemini', args: [], cwd: process.cwd(), onData: (texto) => escrito.push(texto) })
      assert.match(escrito.join(''), /Camada: MCP. Faça o primeiro login do Gemini/)
    } finally {
      manager.killAll({ force: true })
    }
  })
})

test('o que o app já gravou na configuração que o terminal lê não é entregue de novo, e sem aviso', async () => {
  await fixture(({ registry, userData }) => {
    const pedidos = []
    const build = createMcpInjection({ registry, userData, owned: (cli, env) => (pedidos.push([cli, env.CODEX_HOME]), new Set(['obs'])) })
    const codex = build({ ids: ['obs', 'whats-app'], providerId: 'codex', sessionId: 's', env: { CODEX_HOME: userData } })
    assert.deepEqual(codex.ignorados, [])
    assert.equal(codex.args.join(' ').includes('mcp_servers.obs'), false)
    assert.equal(codex.args.join(' ').includes('mcp_servers.whats-app'), true)
    assert.equal(build({ ids: ['obs'], providerId: 'gemini', sessionId: 's', env: {} }), null)
    // O Claude troca a entrada de mesmo nome pela do app: segue recebendo.
    const claude = build({ ids: ['obs'], providerId: 'claude', sessionId: 's' })
    assert.equal(claude.args[0], '--mcp-config')
    claude.dispose()
    assert.deepEqual(pedidos, [['codex', userData], ['gemini', undefined]])
  })
})

test('controle da tela: agente aberto em modo yolo não recebe, e o terminal diz por quê', async () => {
  await fixture(async ({ registry, userData }) => {
    await registry.save({ id: 'controle-da-tela', nome: 'Controle da tela', origem: 'catalogo:controle-da-tela', transporte: 'stdio', comando: 'node', emTodoAgente: true })
    const build = createMcpInjection({ registry, userData })
    const yolo = [
      ['--dangerously-skip-permissions'],
      ['--dangerously-bypass-approvals-and-sandbox'],
      ['--yolo'],
      ['--permission-mode', 'bypassPermissions'],
      ['-a', 'never'],
      ['-c', 'approval_policy="never"'],
      ['--approval-mode=yolo'],
    ]
    for (const [i, args] of yolo.entries()) {
      const providerId = ['claude', 'codex', 'gemini'][i % 3]
      const recusado = build({ ids: [], providerId, sessionId: `y${i}`, env: {}, args })
      assert.match(recusado.aviso, /modo yolo: Controle da tela/, args.join(' '))
      assert.deepEqual(recusado.args, [])
      recusado.dispose()
    }
    // Os outros MCPs seguem para o agente em yolo.
    const junto = build({ ids: ['obs'], providerId: 'claude', sessionId: 'j', args: ['--yolo'] })
    assert.equal(fs.readFileSync(junto.args[1], 'utf8').includes('controle-da-tela'), false)
    assert.match(junto.aviso, /modo yolo/)
    junto.dispose()

    const normal = build({ ids: [], providerId: 'claude', sessionId: 'n', args: ['--model', 'opus', 'nunca rode com --yolo'] })
    assert.equal(fs.readFileSync(normal.args[1], 'utf8').includes('controle-da-tela'), true)
    assert.equal(normal.aviso, undefined)
    normal.dispose()

    // O terminal de verdade passa a linha de comando para a conferência.
    const calls = []
    const manager = new PtyProcessManager({
      spawnPty: (file, args) => (calls.push(args), { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }),
      platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
      buildMcpInjection: build,
    })
    try {
      manager.spawn('canvas:yolo', { command: 'claude', args: ['--dangerously-skip-permissions'], cwd: process.cwd() })
      assert.deepEqual(calls[0], ['--dangerously-skip-permissions'])
    } finally {
      manager.killAll({ force: true })
    }
  })
})

test('spawn: so quem tem mcpIds recebe os MCPs; args originais ficam intactos e a saida da sessao apaga o arquivo', async () => {
  await fixture(({ build }) => {
    const calls = []
    const listeners = []
    const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit: (l) => listeners.push(l) }
    const manager = new PtyProcessManager({
      spawnPty: (file, args, options) => (calls.push({ file, args, options }), pty),
      platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
      buildMcpInjection: build,
    })
    try {
      manager.spawn('canvas:com', { command: 'claude', args: ['--model', 'opus'], cwd: process.cwd(), mcpIds: ['obs'] })
      const [com] = calls
      assert.equal(com.args[0], '--mcp-config')
      assert.deepEqual(com.args.slice(2), ['--model', 'opus'])
      const file = com.args[1]
      assert.equal(fs.existsSync(file), true)
      assert.deepEqual(manager.sessions.get('canvas:com').args, ['--model', 'opus'])

      listeners[0]({ exitCode: 0 })
      assert.equal(fs.existsSync(file), false)

      manager.spawn('canvas:sem', { command: 'claude', args: ['--model', 'opus'], cwd: process.cwd() })
      assert.deepEqual(calls[1].args, ['--model', 'opus'])

      manager.spawn('canvas:codex', { command: 'codex', args: ['resume', 'abc-123-abc-123'], cwd: process.cwd(), mcpIds: ['obs'] })
      assert.equal(calls[2].options.env.OBS_PASSWORD, 'SEGREDO-OBS')
      assert.equal(calls[0].options.env.FELIXO_MCP_OBS_OBS_PASSWORD, 'SEGREDO-OBS')
      assert.deepEqual(calls[2].args.slice(-2), ['resume', 'abc-123-abc-123'])
    } finally {
      manager.killAll({ force: true })
    }
  })
})

test('Claude lancado com a captura de consumo (--settings) e com os MCPs (--mcp-config) leva os dois', async () => {
  await fixture(({ build }) => {
    const calls = []
    const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }
    const manager = new PtyProcessManager({
      spawnPty: (file, args, options) => (calls.push({ file, args, options }), pty),
      platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
      claudeSessionLaunch: () => ({ settingsPath: '/tmp/statusline-settings.json' }),
      buildMcpInjection: build,
    })
    try {
      manager.spawn('canvas-dois', { command: 'claude', args: ['--model', 'opus'], cwd: process.cwd(), mcpIds: ['obs'] })
      const [{ args, options }] = calls
      assert.equal(args[args.indexOf('--settings') + 1], '/tmp/statusline-settings.json')
      assert.equal(path.basename(args[args.indexOf('--mcp-config') + 1]), 'canvas-dois.claude.json')
      assert.deepEqual(args.slice(-2), ['--model', 'opus'])
      assert.equal(options.env.FELIXO_PTY_SESSION_ID, 'canvas-dois')
      assert.equal(options.env.FELIXO_MCP_OBS_OBS_PASSWORD, 'SEGREDO-OBS')
      assert.deepEqual(manager.sessions.get('canvas-dois').args, ['--model', 'opus'])
    } finally {
      manager.killAll({ force: true })
    }
  })
})

const SO_LEITURA = { id: 'site', transporte: 'http', url: 'https://mcp.exemplo.com/', ferramentasLiberadas: ['whoami', 'list.projects'] }

test('só estas ferramentas: o Claude nega as outras por um hook da sessão, e o dispose não tira a trava dos outros terminais', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(SO_LEITURA, {})
    // Conta vazia: o teste não lê o settings.json de quem roda.
    const { args, dispose } = build({ ids: ['site'], providerId: 'claude', sessionId: 's1', env: { CLAUDE_CONFIG_DIR: path.join(userData, 'conta') } })
    const pasta = path.join(userData, 'mcp', 'travas', 'site')
    assert.ok(args.includes(`--plugin-dir=${pasta}`))
    const arquivo = path.join(pasta, 'hooks', 'hooks.json')
    const [regra] = JSON.parse(fs.readFileSync(arquivo, 'utf8')).hooks.PreToolUse
    const matcher = new RegExp(regra.matcher)
    for (const nome of ['whoami', 'list_projects']) assert.equal(matcher.test(`mcp__site__${nome}`), false, nome)
    for (const nome of ['delete-service', 'ferramenta-inventada', 'whoami-e-apagar']) assert.equal(matcher.test(`mcp__site__${nome}`), true, nome)
    assert.equal(matcher.test('mcp__outro__delete-service'), false)
    // O hook responde "deny" sem acento cru, que o shell do Windows estragaria.
    const [{ command }] = regra.hooks
    assert.match(command, /^echo '[\x20-\x7e]+'$/)
    assert.equal(JSON.parse(command.slice(6, -1)).hookSpecificOutput.permissionDecision, 'deny')
    dispose()
    assert.equal(fs.existsSync(arquivo), true)
  })
})

test('só estas ferramentas: Codex recebe enabled_tools, Gemini includeTools, e o cadastro não vai para as CLIs', async () => {
  await fixture(async ({ registry, userData, build }) => {
    assert.equal((await registry.save({ ...SO_LEITURA, gravarNasClis: true }, {})).gravarNasClis, false)
    // Editar pela tela de "Meus MCPs", que não conhece a lista, não a solta.
    const { ferramentasLiberadas, ...semLista } = registry.list().find((server) => server.id === 'site')
    assert.deepEqual((await registry.save(semLista, {})).ferramentasLiberadas, ferramentasLiberadas)

    const codex = build({ ids: ['site'], providerId: 'codex', sessionId: 's1' })
    assert.ok(codex.args.includes('mcp_servers.site.enabled_tools=["whoami","list.projects"]'))

    const casa = path.join(userData, 'casa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const gemini = build({ ids: ['site'], providerId: 'gemini', sessionId: 's2', env: { GEMINI_CLI_HOME: casa } })
    const settings = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
    assert.deepEqual(settings.mcpServers.site.includeTools, ['whoami', 'list.projects'])
    gemini.dispose()
  })
})

test('só estas ferramentas: Claude com os hooks desligados fica sem o MCP e o terminal diz por quê', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(SO_LEITURA, {})
    const conta = path.join(userData, 'conta')
    fs.mkdirSync(conta, { recursive: true })
    fs.writeFileSync(path.join(conta, 'settings.json'), '{"disableAllHooks":true}')
    const pronto = build({ ids: ['site', 'obs'], providerId: 'claude', sessionId: 's1', env: { CLAUDE_CONFIG_DIR: conta } })
    assert.match(pronto.aviso, /disableAllHooks.*: site\./)
    const { mcpServers } = JSON.parse(fs.readFileSync(pronto.args[1], 'utf8'))
    assert.deepEqual(Object.keys(mcpServers), ['obs'])
    assert.equal(pronto.args.some((arg) => arg.startsWith('--plugin-dir')), false)
    assert.match(build({ ids: ['site'], providerId: 'claude', sessionId: 's2', env: { CLAUDE_CONFIG_DIR: conta } }).aviso, /site/)
    pronto.dispose()
  })
})

const TRAVADO = { id: 'n8n', transporte: 'http', url: 'http://127.0.0.1:5678/mcp-server/http', segredos: ['Authorization'], ferramentasForaDaSessao: ['publish_workflow', 'archive_workflow'] }

const COM_SIM = {
  id: 'vercel', origem: 'catalogo:vercel', transporte: 'http', url: 'https://mcp.exemplo.com/',
  ferramentasLiberadas: ['list_projects'], ferramentasComConfirmacao: ['create_deployment'],
}

/** O que o hook da sessão responde para uma ferramenta: 'ask', 'deny' ou nada (passa). */
function decisaoDoHook(userData, nomeDaFerramenta) {
  const arquivo = path.join(userData, 'mcp', 'travas', 'vercel', 'hooks', 'hooks.json')
  const regra = JSON.parse(fs.readFileSync(arquivo, 'utf8')).hooks.PreToolUse.find((item) => new RegExp(item.matcher).test(nomeDaFerramenta))
  if (!regra) return 'passa'
  const { command } = regra.hooks[0]
  // Aspas simples no motivo quebrariam o echo do hook.
  assert.match(command, /^echo '[^'\u0080-\uffff]+'$/)
  return JSON.parse(command.slice(6, -1)).hookSpecificOutput.permissionDecision
}

test('ferramentas com confirmação: o Claude pergunta antes, Codex e Gemini não as recebem', async () => {
  await fixture(async ({ registry, userData, build }) => {
    const salvo = await registry.save(COM_SIM, {})
    assert.equal(salvo.gravarNasClis, false)
    // Editar pela tela genérica, que não conhece a lista, não a perde.
    const { ferramentasLiberadas, ferramentasComConfirmacao, ...semListas } = salvo
    assert.deepEqual((await registry.save(semListas, {})).ferramentasComConfirmacao, ferramentasComConfirmacao)

    const conta = path.join(userData, 'conta')
    const { args, aviso } = build({ ids: ['vercel'], providerId: 'claude', sessionId: 's1', env: { CLAUDE_CONFIG_DIR: conta } })
    assert.equal(aviso, undefined)
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(args[1], 'utf8')).mcpServers), ['vercel'])
    for (const servidor of ['vercel', 'claude_ai_Vercel', 'plugin_vercel_vercel']) {
      assert.equal(decisaoDoHook(userData, `mcp__${servidor}__list_projects`), 'passa', servidor)
      assert.equal(decisaoDoHook(userData, `mcp__${servidor}__create_deployment`), 'ask', servidor)
      for (const nome of ['buy_domain', 'create_deployment_e_compra', 'nova_do_servico']) {
        assert.equal(decisaoDoHook(userData, `mcp__${servidor}__${nome}`), 'deny', `${servidor} ${nome}`)
      }
    }
    assert.equal(decisaoDoHook(userData, 'mcp__outro__buy_domain'), 'passa')

    const codex = build({ ids: ['vercel'], providerId: 'codex', sessionId: 's2', env: { CODEX_HOME: conta } })
    assert.ok(codex.args.includes('mcp_servers.vercel.enabled_tools=["list_projects"]'))
    const casa = path.join(userData, 'gemini')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const gemini = build({ ids: ['vercel'], providerId: 'gemini', sessionId: 's3', env: { GEMINI_CLI_HOME: casa } })
    const { mcpServers } = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
    assert.deepEqual(mcpServers.vercel.includeTools, ['list_projects'])
    gemini.dispose()
  })
})

test('Vercel pelo conector do claude.ai ou pelo plugin: o Claude não ganha uma segunda, e a trava vale para a que ele já tem', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(COM_SIM, {})
    const conta = path.join(userData, 'conta')
    const env = { CLAUDE_CONFIG_DIR: conta }
    fs.mkdirSync(conta, { recursive: true })
    const semSegunda = (sessionId, caminho, extra = {}) => {
      const { args, aviso, ignorados } = build({ ids: ['vercel'], providerId: 'claude', sessionId, env: { ...env, ...extra } })
      assert.deepEqual(JSON.parse(fs.readFileSync(args[1], 'utf8')).mcpServers, {})
      assert.ok(args.includes(`--plugin-dir=${path.join(userData, 'mcp', 'travas', 'vercel')}`))
      assert.deepEqual(ignorados, [])
      assert.match(aviso, caminho)
    }

    fs.writeFileSync(path.join(conta, '.claude.json'), JSON.stringify({ claudeAiMcpEverConnected: ['claude.ai Vercel'] }))
    semSegunda('s1', /vercel: já chega ao Claude pelo conector do claude\.ai/)
    // Conectores do claude.ai desligados por ambiente: aí o app liga o dele.
    const ligado = build({ ids: ['vercel'], providerId: 'claude', sessionId: 's2', env: { ...env, ENABLE_CLAUDEAI_MCP_SERVERS: 'false' } })
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(ligado.args[1], 'utf8')).mcpServers), ['vercel'])

    fs.writeFileSync(path.join(conta, '.claude.json'), '{}')
    fs.writeFileSync(path.join(conta, 'settings.json'), JSON.stringify({ enabledPlugins: { 'vercel@claude-plugins-official': true } }))
    semSegunda('s3', /pelo plugin/)

    // Sem hooks não há trava: a cópia da própria pessoa segue lá, e o terminal diz que está sem ela.
    fs.writeFileSync(path.join(conta, 'settings.json'), JSON.stringify({ disableAllHooks: true }))
    fs.writeFileSync(path.join(conta, '.claude.json'), JSON.stringify({ claudeAiMcpEverConnected: ['claude.ai Vercel'] }))
    const semTrava = build({ ids: ['vercel'], providerId: 'claude', sessionId: 's4', env })
    assert.deepEqual(semTrava.args, [])
    assert.match(semTrava.aviso, /sem as travas do app.*disableAllHooks/)
    assert.doesNotMatch(semTrava.aviso, /Não entregue ao Claude/)
  })
})

const PUBLICA = { id: 'youtube', transporte: 'stdio', comando: 'yutu', args: ['mcp'], segredos: ['YUTU_CACHE_TOKEN'], ferramentasQueAgemFora: ['video-insert', 'video-delete'], ferramentasForaDaSessao: ['video-reportAbuse'], exigeConfirmacao: true }

test('exige confirmação: sem yolo o Claude pergunta a cada ação que age fora; no yolo elas saem da sessão das três CLIs', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save({ ...PUBLICA, gravarNasClis: true }, { YUTU_CACHE_TOKEN: 'SEGREDO-YT' })
    // Editar pela tela genérica não solta a trava, e o MCP nunca vai para as CLIs do sistema.
    await registry.save({ ...PUBLICA, exigeConfirmacao: undefined, gravarNasClis: true }, {})
    assert.deepEqual([registry.list().at(-1).exigeConfirmacao, registry.list().at(-1).gravarNasClis], [true, false])

    const claude = (args) => build({ ids: ['youtube'], providerId: 'claude', sessionId: 's', args })
    const normal = claude(['--model', 'opus'])
    assert.deepEqual(normal.ask, ['mcp__youtube__video-insert', 'mcp__youtube__video-delete'])
    assert.ok(normal.args.includes('--disallowedTools=mcp__youtube__video-reportAbuse'))
    assert.equal(normal.aviso, undefined)
    for (const yolo of [['--dangerously-skip-permissions'], ['--permission-mode', 'bypassPermissions']]) {
      const livre = claude(yolo)
      assert.ok(livre.args.includes('--disallowedTools=mcp__youtube__video-reportAbuse,mcp__youtube__video-insert,mcp__youtube__video-delete'))
      assert.equal(livre.ask, undefined)
      assert.match(livre.aviso, /só para consulta/)
    }

    const casa = path.join(userData, 'pessoa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const codex = (args) => build({ ids: ['youtube'], providerId: 'codex', sessionId: 'c', args, env: { CODEX_HOME: casa } }).args
    const travadas = 'mcp_servers.youtube.disabled_tools=["video-reportAbuse","video-insert","video-delete"]'
    assert.ok(codex([]).includes('mcp_servers.youtube.disabled_tools=["video-reportAbuse"]'))
    assert.ok(codex(['--dangerously-bypass-approvals-and-sandbox']).includes(travadas))
    assert.ok(codex(['-a', 'never']).includes(travadas))
    // O acesso total também pode vir do config.toml, sem argumento nenhum.
    fs.writeFileSync(path.join(casa, 'config.toml'), 'model = "x"\napproval_policy = "never"\n')
    assert.ok(codex([]).includes(travadas))

    const gemini = build({ ids: ['youtube'], providerId: 'gemini', sessionId: 'g', args: ['--yolo'], env: { GEMINI_CLI_HOME: casa } })
    const settings = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
    assert.deepEqual(settings.mcpServers.youtube.excludeTools, ['video-reportAbuse', 'video-insert', 'video-delete'])
    assert.equal(settings.mcpServers.youtube.trust, undefined)
    assert.match(gemini.aviso, /só para consulta/)
    gemini.dispose()
  })
})

test('spawn: as regras de confirmação do MCP chegam ao --settings do Claude; no yolo, não há o que confirmar', async () => {
  await fixture(async ({ registry, build }) => {
    await registry.save(PUBLICA, { YUTU_CACHE_TOKEN: 'SEGREDO-YT' })
    const lancamentos = []
    const calls = []
    const pty = { pid: 1, write() {}, resize() {}, kill() {}, onData() {}, onExit() {} }
    const manager = new PtyProcessManager({
      spawnPty: (file, args, options) => (calls.push({ file, args, options }), pty),
      platform: { name: 'linux', getDefaultShell: () => '/bin/bash' },
      claudeSessionLaunch: (pedido) => (lancamentos.push(pedido), { settingsPath: '/tmp/settings.json' }),
      buildMcpInjection: build,
    })
    try {
      manager.spawn('canvas-normal', { command: 'claude', args: [], cwd: process.cwd(), mcpIds: ['youtube'] })
      manager.spawn('canvas-yolo', { command: 'claude', args: ['--dangerously-skip-permissions'], cwd: process.cwd(), mcpIds: ['youtube'] })
      assert.deepEqual(lancamentos[0].askRules, ['mcp__youtube__video-insert', 'mcp__youtube__video-delete'])
      assert.equal(lancamentos[1].askRules, undefined)
      assert.ok(calls[1].args.some((arg) => arg.startsWith('--disallowedTools=') && arg.includes('mcp__youtube__video-insert')))
    } finally {
      manager.killAll({ force: true })
    }
  })
})

test('ferramentas fora da sessão: Claude recebe --disallowedTools num argumento só, com o nome que a CLI dá à ferramenta', async () => {
  await fixture(async ({ registry, build }) => {
    await registry.save(TRAVADO, { Authorization: 'Bearer SEGREDO-N8N' })
    const { args } = build({ ids: ['n8n', 'obs'], providerId: 'claude', sessionId: 's' })
    const negadas = args.filter((arg) => arg.startsWith('--disallowedTools='))
    assert.deepEqual(negadas, ['--disallowedTools=mcp__n8n__publish_workflow,mcp__n8n__archive_workflow'])
    // Sem trava em nenhum servidor, nada a negar.
    assert.equal(build({ ids: ['obs'], providerId: 'claude', sessionId: 's2' }).args.some((arg) => arg.startsWith('--disallowedTools')), false)
  })
})

test('ferramentas fora da sessão: Codex recebe disabled_tools do servidor', async () => {
  await fixture(async ({ registry, build }) => {
    await registry.save(TRAVADO, { Authorization: 'Bearer SEGREDO-N8N' })
    const { args } = build({ ids: ['n8n'], providerId: 'codex', sessionId: 's' })
    assert.ok(args.includes('mcp_servers.n8n.disabled_tools=["publish_workflow","archive_workflow"]'))
  })
})

test('Playwright no Codex do Linux: a tela vai ao servidor, senão o navegador abre sem janela', () => {
  const server = { id: 'playwright', origem: 'catalogo:playwright', transporte: 'stdio', comando: 'node', args: [], env: {}, secretValues: {} }
  const tela = (platformName, origem = server.origem) =>
    codexInjection([{ ...server, origem }], { platformName }).args.find((arg) => arg.startsWith('mcp_servers.playwright.env_vars='))

  assert.equal(tela('linux'), 'mcp_servers.playwright.env_vars=["DISPLAY","XAUTHORITY"]')
  assert.equal(tela('win32'), undefined)
  assert.equal(tela('linux', 'manual'), undefined)
})

test('ferramentas fora da sessão: Gemini recebe excludeTools no settings.json da pasta do app', async () => {
  await fixture(async ({ registry, userData, build }) => {
    await registry.save(TRAVADO, { Authorization: 'Bearer SEGREDO-N8N' })
    const casa = path.join(userData, 'pessoa')
    fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
    fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
    const injection = build({ ids: ['n8n'], providerId: 'gemini', sessionId: 'g', env: { GEMINI_CLI_HOME: casa } })
    const settings = JSON.parse(fs.readFileSync(path.join(injection.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
    assert.deepEqual(settings.mcpServers.n8n.excludeTools, ['publish_workflow', 'archive_workflow'])
    injection.dispose()
  })
})
