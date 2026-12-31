require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { once } = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')

const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { createMcpInjection } = require('./mcp-injection.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')
const { createOpeniaMcp } = require('./openia-mcp.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')

const CHAVE = 'sk-or-v1-chave-de-mentira-0123456789'
const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

/** Servidor de mentira no lugar do `openia mcp`: diz o que recebeu no ambiente e espera o stdin fechar. */
const FALSO = `console.log(JSON.stringify({ chave: process.env.OPENROUTER_API_KEY, saida: process.env.OPENIA_MCP_SAIDA, bilhete: process.env.FELIXO_OPENIA_BILHETE ?? null })); process.stdin.resume()`

/** O Openia instalado pelo catálogo, com a chave no cofre e a injeção como o app a monta. */
async function instalado(t) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-openia-mcp-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: { wheel: async ({ plano }) => ({ comando: process.execPath, args: ['-e', FALSO, ...plano.args], env: {} }) },
    health: async () => ({ ok: true, message: 'ok' }),
  })
  assert.deepEqual(await catalog.preparar('openia'), { ok: true })
  await assert.rejects(catalog.concluir('openia'), /Preencha: Chave do OpenRouter/)
  await catalog.concluir('openia', { segredos: { OPENROUTER_API_KEY: CHAVE } })
  const openia = createOpeniaMcp({ pastaDoBloco: (sessionId) => path.join(userData, 'generated-media', sessionId.replace('canvas:', '')) })
  t.after(() => openia.encerrar())
  const build = createMcpInjection({ registry, userData, entregar: openia.entregar })
  const abrir = (providerId, args = []) =>
    build({ ids: ['openia'], providerId, sessionId: 'canvas:terminal-1', args, env: { CLAUDE_CONFIG_DIR: userData, CODEX_HOME: userData, GEMINI_CLI_HOME: userData } })
  return { userData, registry, abrir }
}

/** Abre a ponte como o Claude abriria, pelo arquivo da sessão. */
function abrirServidor(t, injection) {
  const { command, args, env } = JSON.parse(fs.readFileSync(injection.args[1], 'utf8')).mcpServers.openia
  const processo = spawn(command, args, { env: { ...process.env, ...injection.env, ...env }, stdio: 'pipe' })
  t.after(() => processo.kill())
  let erro = ''
  processo.stderr.on('data', (parte) => (erro += parte))
  return { processo, args, erro: () => erro }
}

test('gerar imagem pede o sim no Claude, também no yolo, e o resto roda sem pergunta', async (t) => {
  const { abrir, registry } = await instalado(t)
  for (const args of [[], ['--dangerously-skip-permissions']]) {
    const injection = abrir('claude', args)
    const [regra] = injection.confirmar
    assert.ok(regra.ferramentas.includes('mcp__openia__gerar_imagem'))
    assert.match(regra.aviso, /custo_estimado_usd/)
    assert.deepEqual(regra.fechada.livres, ['listar_modelos_de_imagem', 'preco_do_modelo', 'consultar_saldo'])
    injection.dispose()
  }
  // O registro corta o aviso em 600: cortado, a pessoa leria meia frase na hora de aprovar.
  const { felixo } = require('../../../resources/mcp-catalogo/openia.json')
  assert.equal(registry.list()[0].confirmacao.aviso, felixo.confirmacao.aviso)
  assert.equal(registry.list()[0].gravarNasClis, false)
})

test('Codex e Gemini não recebem o Openia; e, se um dia receberem, vão sem gerar imagem e sem a chave', async (t) => {
  const { abrir, registry } = await instalado(t)
  for (const providerId of ['codex', 'gemini']) {
    const injection = abrir(providerId)
    assert.deepEqual([injection.args, injection.env], [[], {}])
    assert.match(injection.aviso, /Openia/)
  }
  const { segredosConfigurados: _nomes, ...server } = registry.list()[0]
  await registry.save({ ...server, agentesSemSuporte: [] })
  const codex = abrir('codex')
  assert.ok(codex.args.some((arg) => /^mcp_servers\.openia\.enabled_tools=/.test(arg) && !arg.includes('gerar_imagem')))
  assert.ok(codex.args.some((arg) => /^mcp_servers\.openia\.disabled_tools=.*"gerar_imagem"/.test(arg)))
  assert.equal(JSON.stringify([codex.args, codex.env]).includes(CHAVE), false)
  codex.dispose()
})

test('a chave chega ao servidor sem passar pelo ambiente, pelo arquivo nem pela linha de comando do agente', { timeout: 60_000 }, async (t) => {
  const { abrir, userData } = await instalado(t)
  const injection = abrir('claude')
  assert.equal(JSON.stringify([injection.args, injection.env]).includes(CHAVE), false)
  assert.equal(fs.readFileSync(injection.args[1], 'utf8').includes(CHAVE), false)

  const { processo, args } = abrirServidor(t, injection)
  assert.equal(args.join(' ').includes(CHAVE), false)
  const [recebido] = await once(processo.stdout, 'data')
  assert.deepEqual(JSON.parse(recebido), { chave: CHAVE, saida: path.join(userData, 'generated-media', 'terminal-1'), bilhete: null })

  // Com o servidor no ar, o bilhete que o agente enxerga não vale para mais ninguém.
  const segundo = abrirServidor(t, injection)
  assert.deepEqual(await once(segundo.processo, 'close'), [1, null])
  assert.match(segundo.erro(), /não entregou a chave/)
  assert.equal(segundo.erro().includes(CHAVE), false)

  // Reconectar no /mcp do Claude funciona: o anterior já saiu.
  processo.stdin.end()
  await once(processo, 'close')
  const terceiro = abrirServidor(t, injection)
  assert.equal(JSON.parse((await once(terceiro.processo.stdout, 'data'))[0]).chave, CHAVE)
  terceiro.processo.stdin.end()
  await once(terceiro.processo, 'close')

  // Terminal fechado: o bilhete morre com ele.
  const arquivo = fs.readFileSync(injection.args[1], 'utf8')
  injection.dispose()
  fs.writeFileSync(injection.args[1], arquivo)
  assert.deepEqual(await once(abrirServidor(t, injection).processo, 'close'), [1, null])
})

test('o sistema limpou o temporário com o app aberto: o próximo agente ainda recebe a chave', { timeout: 60_000, skip: process.platform === 'win32' && 'no Windows o canal não é arquivo' }, async (t) => {
  const { abrir } = await instalado(t)
  const canal = abrirServidor(t, abrir('claude')).args[1]
  fs.rmSync(canal)
  const { processo } = abrirServidor(t, abrir('claude'))
  assert.equal(JSON.parse((await once(processo.stdout, 'data'))[0]).chave, CHAVE)
})

// Diz o que recebeu e espera o stdin fechar, como um servidor de verdade.
const ECO = `console.log(JSON.stringify({ chave: process.env.MINHA_CHAVE, comoNode: process.env.ELECTRON_RUN_AS_NODE ?? null, bilhete: process.env.FELIXO_OPENIA_BILHETE ?? null })); process.stdin.resume()`

/** MCPs cadastrados pela pessoa, com a mesma chave, e a injeção como o app a monta. */
async function cadastrados(t, servidores) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-chave-mcp-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  for (const servidor of servidores) await registry.save(servidor, Object.fromEntries(servidor.segredos.map((nome) => [nome, CHAVE])))
  const app = createOpeniaMcp({ pastaDoBloco: () => '' })
  t.after(() => app.encerrar())
  await app.pronto
  fs.mkdirSync(path.join(userData, '.gemini'))
  fs.writeFileSync(path.join(userData, '.gemini', 'settings.json'), '{}')
  const build = createMcpInjection({ registry, userData, entregar: app.entregar })
  const abrir = (providerId, env = {}) => {
    const injection = build({ ids: servidores.map(({ id }) => id), providerId, sessionId: `canvas:${providerId}`, env: { CLAUDE_CONFIG_DIR: userData, CODEX_HOME: userData, GEMINI_CLI_HOME: userData, ...env } })
    const arquivo = { claude: () => injection.args[1], gemini: () => path.join(injection.env.GEMINI_CLI_HOME, '.gemini', 'settings.json') }[providerId]?.()
    return { ...injection, config: arquivo ? fs.readFileSync(arquivo, 'utf8') : '' }
  }
  return { abrir }
}

/** A entrada do servidor como o Claude a lê: com `${VAR}` trocado pelo ambiente do terminal. */
const lida = ({ config, env }, id) => JSON.parse(config.replace(/\$\{(\w+)\}/g, (_tudo, nome) => env[nome])).mcpServers[id]

test('MCP de programa com chave, do catálogo ou da pessoa: nenhuma CLI a recebe, e cada cópia do servidor sim', { timeout: 60_000 }, async (t) => {
  const { abrir } = await cadastrados(t, [
    { id: 'meu', transporte: 'stdio', comando: process.execPath, args: ['-e', ECO], segredos: ['MINHA_CHAVE'] },
    { id: 'no-node-do-app', transporte: 'stdio', comando: process.execPath, args: ['-e', ECO], env: { ELECTRON_RUN_AS_NODE: '1' }, segredos: ['MINHA_CHAVE'] },
    { id: 'com-variavel', transporte: 'stdio', comando: process.execPath, args: ['${CODIGO}'], segredos: ['MINHA_CHAVE'] },
  ])
  for (const providerId of ['codex', 'gemini', 'claude']) {
    const { args, env, config } = abrir(providerId)
    assert.equal(JSON.stringify([args, env, config]).includes(CHAVE), false, providerId)
    assert.match(`${args} ${config}`, /openia-mcp\.cjs/, providerId)
    // No Windows a linha do Codex passa pelo cmd.exe, que para em 8191 letras: o comando do servidor não vai nela.
    assert.equal(`${args} ${config}`.includes('MINHA_CHAVE'), false, providerId)
  }

  const codigo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-eco-')), 'eco.cjs').replaceAll('\\', '/')
  fs.writeFileSync(codigo, ECO)
  const sessao = abrir('claude')
  // `${CODIGO}` está no terminal da pessoa, e quem o troca é a CLI.
  sessao.env.CODIGO = codigo
  const servidor = async (id) => {
    const { command, args, env } = lida(sessao, id)
    const processo = spawn(command, args, { env: { ...process.env, ...env }, stdio: 'pipe' })
    t.after(() => processo.kill())
    const [recebido] = await Promise.race([once(processo.stdout, 'data'), once(processo, 'close')])
    return { processo, recebido: JSON.parse(recebido) }
  }
  // Duas cópias ao mesmo tempo, como num sub-agente do Codex.
  const abertos = [await servidor('meu'), await servidor('meu'), await servidor('no-node-do-app'), await servidor('com-variavel')]
  assert.deepEqual(abertos.map(({ recebido }) => recebido), [null, null, '1', null].map((comoNode) => ({ chave: CHAVE, comoNode, bilhete: null })))
  for (const { processo } of abertos) {
    processo.stdin.end()
    await once(processo, 'close')
  }
})

test('MCP de endereço com chave: a CLI fala com o app, e só o servidor recebe a chave', { timeout: 60_000 }, async (t) => {
  const pedidos = []
  const servico = http.createServer((pedido, resposta) => {
    pedidos.push({ metodo: pedido.method, url: pedido.url, chave: pedido.headers['x-api-key'], bilhete: pedido.headers['x-felixo-bilhete'], sessao: pedido.headers['mcp-session-id'] })
    resposta.writeHead(pedido.method === 'GET' ? 200 : 404, { 'content-type': 'text/event-stream', 'mcp-session-id': 's1' })
    // O canal de eventos fica aberto, como nos servidores de verdade.
    if (pedido.method === 'GET') return resposta.flushHeaders()
    pedido.on('data', (parte) => resposta.write(parte)).on('end', () => resposta.end())
  })
  await new Promise((resolve) => servico.listen(0, '127.0.0.1', resolve))
  const fechar = () => (servico.closeAllConnections(), servico.close())
  t.after(fechar)
  const { abrir } = await cadastrados(t, [
    { id: 'remoto', transporte: 'http', url: `http://127.0.0.1:${servico.address().port}/mcp?projeto=1`, cabecalhos: { 'X-Regiao': 'br' }, segredos: ['X-Api-Key'] },
  ])
  for (const providerId of ['codex', 'gemini', 'claude']) {
    const { args, env, config, dispose } = abrir(providerId)
    assert.equal(JSON.stringify([args, env, config]).includes(CHAVE), false, providerId)
    const [bilhete] = Object.entries(env).filter(([nome]) => nome.startsWith('FELIXO_MCP_REMOTO_')).map(([, valor]) => valor)
    const endereco = /http:\/\/127\.0\.0\.1:\d+\/remoto/.exec(`${args} ${config}`)[0]
    const pedir = () => fetch(endereco, { method: 'POST', body: 'oi', headers: { 'x-felixo-bilhete': bilhete, 'mcp-session-id': 's0' } })
    const resposta = await pedir()
    assert.deepEqual([resposta.status, resposta.headers.get('mcp-session-id'), await resposta.text()], [404, 's1', 'oi'], providerId)
    assert.deepEqual(pedidos.at(-1), { metodo: 'POST', url: '/mcp?projeto=1', chave: CHAVE, bilhete: undefined, sessao: 's0' })
    // Terminal fechado: o bilhete morre com ele.
    dispose()
    assert.equal((await pedir()).status, 403, providerId)
  }

  const { url, headers } = lida(abrir('claude'), 'remoto')
  assert.equal(headers['X-Regiao'], 'br')
  const eventos = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) })
  assert.equal(eventos.status, 200)
  await eventos.body.cancel()
  const antes = pedidos.length
  assert.equal((await fetch(url)).status, 403)
  assert.equal(pedidos.length, antes)

  fechar()
  const fora = await fetch(url, { headers })
  assert.deepEqual([fora.status, (await fora.text()).includes(CHAVE)], [502, false])

  // Letra que não cabe em cabeçalho HTTP: o erro volta à CLI, sem derrubar o app.
  const app = createOpeniaMcp({ pastaDoBloco: () => '' })
  t.after(() => app.encerrar())
  await app.pronto
  const torta = app.entregar({ id: 'torta', transporte: 'http', url, secretValues: { 'X-Api-Key': 'chave ✓' } }, 's')
  assert.equal((await fetch(torta.url, { headers: torta.secretValues })).status, 502)
})

test('com proxy no ambiente, a CLI não manda a ele o que é para o app', async (t) => {
  const { abrir } = await cadastrados(t, [{ id: 'remoto', transporte: 'http', url: 'https://exemplo.test/mcp', segredos: ['Authorization'] }])
  for (const providerId of ['claude', 'codex', 'gemini']) {
    assert.equal(abrir(providerId).env.NO_PROXY, undefined)
    assert.equal(abrir(providerId, { HTTP_PROXY: 'http://proxy.test:8080', NO_PROXY: 'interno.test' }).env.NO_PROXY, 'interno.test,127.0.0.1')
  }
})
