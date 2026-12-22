require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createGithubMcp, argsDeEdicao, comConfirmacao, COM_CONFIRMACAO, FORA_NA_EDICAO, SEMPRE_FORA } = require('./github-mcp.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpInjection, claudeInjection, codexInjection } = require('./mcp-injection.cjs')
const { geminiServers } = require('./gemini-home.cjs')
const { validarEntrada } = require('./mcp-catalog-validator.cjs')

const catalogo = path.join(__dirname, '..', '..', '..', 'resources', 'mcp-catalogo')
const entrada = JSON.parse(fs.readFileSync(path.join(catalogo, 'github.json'), 'utf8'))

const TOKEN_REAL = 'gho_ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'
const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

/** O que `catalog.concluir` grava para o `github`: a definição da entrada mais o acesso. */
function definicaoDoCatalogo() {
  const { felixo } = entrada
  return {
    id: 'github',
    nome: felixo.nome,
    origem: 'catalogo:github',
    transporte: 'stdio',
    execucao: 'por-agente',
    segredos: felixo.segredos.map((segredo) => segredo.nome),
    ferramentasQueAgemFora: felixo.ferramentasQueAgemFora,
    versao: entrada.version,
    comando: '/app/mcp/servidores/github/2.4.1-abc/github-mcp-server',
    args: felixo.instalacao.args,
    env: {},
  }
}

function montar({ gh = { ok: true, saida: `${TOKEN_REAL}\n` }, ghPath = '/usr/bin/gh', sessao = { ok: true, patch: { GH_CONFIG_DIR: '/perfil' } } } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-github-mcp-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const chamadas = []
  const github = createGithubMcp({
    registry,
    githubSessions: { buildEnvForChoice: () => sessao },
    resolveGhPath: () => ghPath,
    runGh: async (pedido) => (chamadas.push(pedido), gh),
    getEnv: () => ({ PATH: '/usr/bin', GH_TOKEN: 'do-ambiente' }),
  })
  const concluir = () => registry.save(definicaoDoCatalogo(), { GITHUB_PERSONAL_ACCESS_TOKEN: TOKEN_REAL })
  return { registry, github, chamadas, concluir }
}

test('a entrada do catálogo é válida e fixa o programa oficial, um arquivo por sistema e processador', () => {
  assert.deepEqual(validarEntrada(entrada, { id: 'github', pasta: catalogo }), [])
  const { instalacao, origem } = entrada.felixo
  assert.equal(origem.oficial, true)
  assert.deepEqual(Object.keys(instalacao.porSistema).sort(), ['darwin-arm64', 'darwin-x64', 'linux-arm64', 'linux-x64', 'win32-arm64', 'win32-x64'])
  for (const alvo of Object.values(instalacao.porSistema)) {
    assert.match(alvo.pacote, new RegExp(`^https://github\\.com/github/github-mcp-server/releases/download/v${entrada.version}/github-mcp-server_(Windows|Darwin|Linux)_(x86_64|arm64)\\.(zip|tar\\.gz)$`))
    assert.match(alvo.sha256, /^[a-f0-9]{64}$/)
  }
  assert.equal(new Set(Object.values(instalacao.porSistema).map((alvo) => alvo.sha256)).size, 6, 'um hash por arquivo')
})

test('o cadastro de leitura nasce só leitura, no conjunto curto, com a proteção do GitHub ligada e sem apagar', () => {
  const { args } = entrada.felixo.instalacao
  assert.deepEqual(args.slice(0, 1), ['stdio'])
  assert.ok(args.includes('--read-only'))
  assert.ok(args.includes('--lockdown-mode'))
  assert.equal(args[args.indexOf('--toolsets') + 1], 'context,repos,issues,pull_requests')
  assert.equal(args[args.indexOf('--exclude-tools') + 1], SEMPRE_FORA.join(','))
  // O que a tela lista como "age fora" cobre tudo que a edição também deixa de fora.
  for (const nome of FORA_NA_EDICAO) assert.ok(entrada.felixo.ferramentasQueAgemFora.includes(nome), nome)
})

test('conta conectada: o acesso vem do gh da sessão do app, sem token do ambiente nem nada para colar', async () => {
  const { github, chamadas } = montar()
  assert.deepEqual(await github.completarSegredos('github', {}), { GITHUB_PERSONAL_ACCESS_TOKEN: TOKEN_REAL })
  assert.equal(chamadas[0].ghPath, '/usr/bin/gh')
  assert.equal(chamadas[0].env.GH_CONFIG_DIR, '/perfil')
  assert.equal('GH_TOKEN' in chamadas[0].env, false, 'GH_TOKEN do ambiente venceria a sessão escolhida')
})

test('o que não é do GitHub, ou já traz o acesso, passa como veio', async () => {
  const { github, chamadas } = montar()
  assert.deepEqual(await github.completarSegredos('obs', { OBS_PASSWORD: 'x' }), { OBS_PASSWORD: 'x' })
  assert.deepEqual(await github.completarSegredos('github', { GITHUB_PERSONAL_ACCESS_TOKEN: 'ja-veio' }), { GITHUB_PERSONAL_ACCESS_TOKEN: 'ja-veio' })
  assert.equal(chamadas.length, 0)
})

test('sem conta, sem gh ou com a sessão recusada: a pessoa lê o que fazer e nenhum acesso é inventado', async () => {
  await assert.rejects(montar({ gh: { ok: false } }).github.completarSegredos('github', {}), /Entre em Configurações > GitHub/)
  await assert.rejects(montar({ gh: { ok: true, saida: 'not logged in\n' } }).github.completarSegredos('github', {}), /Entre em Configurações > GitHub/)
  await assert.rejects(montar({ ghPath: null }).github.completarSegredos('github', {}), /não está instalado/)
  await assert.rejects(montar({ sessao: { ok: false, message: 'A conta global do GitHub (ana) saiu; entre de novo ou escolha outra.' } }).github.completarSegredos('github', {}), /saiu/)
})

test('depois de concluir, delete_repository e delete_file ficam fora da sessão e o MCP não vai para as CLIs', async () => {
  const { registry, github, concluir } = montar()
  await concluir()
  await github.sincronizar('github')
  const salvo = registry.list().find((server) => server.id === 'github')
  assert.deepEqual(salvo.ferramentasForaDaSessao, SEMPRE_FORA)
  assert.equal(salvo.gravarNasClis, false, 'o token não pode ir em texto para a configuração das CLIs')
  assert.deepEqual(salvo.segredosConfigurados, ['GITHUB_PERSONAL_ACCESS_TOKEN'], 'o acesso continua guardado')
  assert.deepEqual(github.status(), { conectado: true, escrita: false })
})

test('liberar a escrita cria o cadastro à parte, sem --read-only e com mesclar, enviar e apagar de fora', async () => {
  const { registry, github, concluir } = montar()
  await concluir()
  await github.sincronizar('github')
  assert.deepEqual(await github.permitirEscrita(true), { conectado: true, escrita: true })

  const edicao = registry.resolve(['github-edicao']).find((server) => server.id === 'github-edicao')
  assert.equal(edicao.origem, 'adicao:github')
  assert.equal(edicao.comando, definicaoDoCatalogo().comando, 'mesmo programa já instalado')
  assert.ok(!edicao.args.includes('--read-only'))
  assert.ok(edicao.args.includes('--lockdown-mode'))
  assert.equal(edicao.args[edicao.args.indexOf('--exclude-tools') + 1], FORA_NA_EDICAO.join(','))
  assert.deepEqual(edicao.ferramentasForaDaSessao, FORA_NA_EDICAO)
  assert.deepEqual(edicao.secretValues, { GITHUB_PERSONAL_ACCESS_TOKEN: TOKEN_REAL })
  assert.equal(edicao.gravarNasClis, false)
  for (const nome of ['merge_pull_request', 'push_files', 'create_or_update_file', 'delete_file', 'delete_repository']) {
    assert.ok(edicao.ferramentasForaDaSessao.includes(nome), nome)
  }
  // O padrão segue só leitura ao lado dela.
  assert.ok(registry.list().find((server) => server.id === 'github').args.includes('--read-only'))

  assert.deepEqual(await github.permitirEscrita(false), { conectado: true, escrita: false })
  assert.equal(registry.list().some((server) => server.id === 'github-edicao'), false)
})

test('reinstalar o programa leva a edição junto; desinstalar a tira; sem o GitHub conectado não há o que liberar', async () => {
  const { registry, github, concluir } = montar()
  await assert.rejects(() => github.permitirEscrita(true), /Conecte o GitHub antes/)
  await concluir()
  await github.sincronizar('github')
  await github.permitirEscrita(true)

  await registry.save({ ...definicaoDoCatalogo(), comando: '/app/mcp/servidores/github/2.5.0-xyz/github-mcp-server' }, {})
  await github.sincronizar('github')
  assert.equal(registry.list().find((server) => server.id === 'github-edicao').comando, '/app/mcp/servidores/github/2.5.0-xyz/github-mcp-server')
  assert.deepEqual(registry.list().find((server) => server.id === 'github').ferramentasForaDaSessao, SEMPRE_FORA)

  await github.aoDesinstalar('obs')
  assert.equal(github.status().escrita, true)
  await github.aoDesinstalar('github')
  assert.equal(registry.list().some((server) => server.id === 'github-edicao'), false)
})

test('um MCP "github-edicao" cadastrado à mão não é sobrescrito', async () => {
  const { registry, github, concluir } = montar()
  await concluir()
  await registry.save({ id: 'github-edicao', transporte: 'stdio', comando: 'meu-github', origem: 'manual' })
  await assert.rejects(() => github.permitirEscrita(true), /cadastrado à mão/)
})

test('argsDeEdicao troca só o que a edição muda', () => {
  assert.deepEqual(argsDeEdicao(['stdio', '--read-only', '--toolsets', 'repos', '--lockdown-mode', '--exclude-tools', 'delete_file']), [
    'stdio', '--toolsets', 'repos', '--lockdown-mode', '--exclude-tools', FORA_NA_EDICAO.join(','),
  ])
})

test('o prazo de ferramenta vai ao Codex como número, tanto o do cadastro quanto o da ponte de confirmação', () => {
  const remoto = (id, prazo) => ({ id, transporte: 'http', url: 'https://exemplo.test/mcp', cabecalhos: {}, secretValues: {}, ...(prazo ? { prazoFerramentaSeg: prazo } : {}) })
  const edicao = { id: 'github-edicao', origem: 'adicao:github', transporte: 'stdio', comando: 'github-mcp-server', args: [], env: {}, secretValues: {}, ferramentasForaDaSessao: [...FORA_NA_EDICAO] }
  const linhas = codexInjection([remoto('gera-design', 90), remoto('sem-prazo'), comConfirmacao(edicao, { userData: 'dados' })]).args
  assert.deepEqual(
    linhas.filter((linha) => linha.includes('tool_timeout_sec')),
    ['mcp_servers.gera-design.tool_timeout_sec=90', 'mcp_servers.github-edicao.tool_timeout_sec=360'],
  )
})

test('só na sessão do agente a edição ganha mesclar e enviar arquivos, sempre atrás da ponte de confirmação', async () => {
  const { registry, github, concluir } = montar()
  await concluir()
  await github.sincronizar('github')
  await github.permitirEscrita(true)
  const [leitura, edicao] = registry.resolve(['github', 'github-edicao'])
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-github-sessao-'))

  assert.equal(comConfirmacao(leitura, { userData }), leitura)
  const naSessao = createMcpInjection({ registry, userData })({ ids: ['github-edicao'], providerId: 'codex', sessionId: 's1' })
  const linha = naSessao.args.join(' ')
  assert.match(linha, /github-mcp-confirm\.cjs/)
  assert.match(linha, /ELECTRON_RUN_AS_NODE/)
  assert.match(linha, /mcp_servers\.github-edicao\.tool_timeout_sec=360/)

  const sessao = comConfirmacao(edicao, { userData, execPath: '/app/felixo' })
  assert.equal(sessao.comando, '/app/felixo')
  assert.deepEqual(sessao.args.slice(1, 4), [path.join(userData, 'agent-requests'), COM_CONFIRMACAO.join(','), edicao.comando])
  const semConfirmacao = sessao.args[sessao.args.indexOf('--exclude-tools') + 1].split(',')
  for (const nome of COM_CONFIRMACAO) assert.ok(!semConfirmacao.includes(nome) && !sessao.ferramentasForaDaSessao.includes(nome), nome)
  for (const nome of [...SEMPRE_FORA, 'create_repository']) assert.ok(semConfirmacao.includes(nome) && sessao.ferramentasForaDaSessao.includes(nome), nome)
  // O cadastro gravado não muda: fora da sessão (Testar, outro caminho) elas seguem bloqueadas.
  assert.deepEqual(registry.resolve(['github-edicao'])[0].ferramentasForaDaSessao, FORA_NA_EDICAO)
})

test('as três CLIs recebem a lista de ferramentas negadas e o acesso nunca vai na linha de comando nem em arquivo', async () => {
  const { registry, github, concluir } = montar()
  await concluir()
  await github.sincronizar('github')
  await github.permitirEscrita(true)
  const servidores = registry.resolve(['github', 'github-edicao'])

  const claude = claudeInjection(servidores, '/sessao/claude.json')
  const negadas = claude.args.find((arg) => arg.startsWith('--disallowedTools=')).slice('--disallowedTools='.length).split(',')
  for (const nome of SEMPRE_FORA) assert.ok(negadas.includes(`mcp__github__${nome}`) && negadas.includes(`mcp__github-edicao__${nome}`), nome)
  for (const nome of FORA_NA_EDICAO) assert.ok(negadas.includes(`mcp__github-edicao__${nome}`), nome)

  const codex = codexInjection(servidores)
  assert.match(codex.args.join(' '), /mcp_servers\.github\.disabled_tools=\["delete_repository","delete_file"\]/)
  assert.match(codex.args.join(' '), /mcp_servers\.github-edicao\.disabled_tools=\[.*"merge_pull_request".*\]/)

  const gemini = geminiServers(servidores)
  assert.deepEqual(gemini.mcpServers.github.excludeTools, SEMPRE_FORA)
  assert.deepEqual(gemini.mcpServers['github-edicao'].excludeTools, FORA_NA_EDICAO)

  // O acesso só existe no ambiente do terminal.
  const linhaDeComando = [...claude.args, ...codex.args].join('\n')
  const arquivos = claude.files.map((arquivo) => arquivo.content).join('\n')
  const arquivoDoGemini = JSON.stringify(gemini.mcpServers)
  for (const lugar of [linhaDeComando, arquivos, arquivoDoGemini]) assert.ok(!lugar.includes(TOKEN_REAL))
  assert.ok(Object.values({ ...claude.env, ...codex.env, ...gemini.env }).includes(TOKEN_REAL))
})
