require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')
const { toCliEntry } = require('./cli-configs.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpInstallers } = require('./mcp-installers.cjs')
const { claudeInjection, codexInjection, createMcpInjection } = require('./mcp-injection.cjs')
const { geminiServers } = require('./gemini-home.cjs')
const { checkMcpHealth } = require('./mcp-health.cjs')
const { createCliSync } = require('./cli-sync.cjs')
const { RISKY_ASK_RULES } = require('../claude-ask-risky-rules.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

function montar({ instalar, saude = async () => ({ ok: true, message: 'ok' }), platformName, arch, login } = {}) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-catálogo-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const chamadas = { instalar: [], saude: [] }
  const pypi = async (pedido) => {
    chamadas.instalar.push(pedido)
    if (instalar) return instalar(pedido)
    const comando = path.join(pedido.pasta, 'bin', 'obs-mcp')
    fs.mkdirSync(path.dirname(comando), { recursive: true })
    fs.writeFileSync(comando, 'programa')
    return { comando, args: [], env: {} }
  }
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: {
      pypi,
      binario: async (pedido) => (chamadas.instalar.push(pedido), { comando: path.join(pedido.pasta, 'programa'), args: pedido.plano.args, env: {} }),
      npm: async (pedido) => (chamadas.instalar.push(pedido), { comando: 'node-do-app', args: ['servidor.js', ...(pedido.plano.args ?? [])], env: { ELECTRON_RUN_AS_NODE: '1' } }),
    },
    login,
    ...(platformName ? { platformName } : {}),
    ...(arch ? { arch } : {}),
    health: async (server, regra) => (chamadas.saude.push({ server, regra }), saude(server, regra)),
  })
  const pastas = () => {
    const raiz = path.join(userData, 'mcp', 'servidores')
    return fs.existsSync(raiz) ? fs.readdirSync(raiz, { recursive: true }).map(String) : []
  }
  return { userData, registry, catalog, chamadas, pastas }
}

const SEGREDO = { OBS_PASSWORD: 'senha-da-live' }

test('lista as entradas que acompanham o app, ainda não instaladas', () => {
  const { catalog } = montar()
  // Pela pasta, e não por uma lista escrita aqui: cada MCP novo mudaria este teste.
  const arquivos = fs.readdirSync(getBundledMcpCatalogDir()).filter((nome) => nome.endsWith('.json')).map((nome) => nome.slice(0, -'.json'.length))
  assert.ok(arquivos.includes('obs'))
  assert.deepEqual(catalog.list().map((item) => item.entrada.felixo.id).sort(), arquivos.sort())
  assert.ok(catalog.list().every((item) => item.instalado === false))
})

test('o YouTube entra no registro exigindo confirmação, com o bloqueio e fora das CLIs', async () => {
  const { catalog, registry } = montar()
  assert.deepEqual(await catalog.preparar('youtube'), { ok: true })
  await catalog.concluir('youtube', {})
  const [server] = registry.list()
  assert.equal(server.exigeConfirmacao, true)
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual(server.ferramentasForaDaSessao, ['liveBroadcast-insertCuepoint', 'video-reportAbuse', 'abuseReport-insert'])
  assert.deepEqual(server.segredos, ['YUTU_CREDENTIAL', 'YUTU_CACHE_TOKEN'])
})

// Catálogo com o npm falso, para o que a entrada de navegador acrescenta depois de instalar.
function comNavegador(canal) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-navegador-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const baixados = []
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: {
      npm: async ({ pasta, plano }) => ({ comando: process.execPath, args: [path.join(pasta, 'cli.js'), ...plano.args], env: { ELECTRON_RUN_AS_NODE: '1' } }),
      chromium: async ({ pasta }) => (baixados.push(pasta), { PLAYWRIGHT_BROWSERS_PATH: path.join(pasta, 'navegadores') }),
    },
    navegador: () => canal,
    health: async () => ({ ok: true, message: 'ok' }),
  })
  return { userData, registry, catalog, baixados }
}

test('navegador: usa o que o computador tem, sem download; sem nenhum, baixa o Chromium', async () => {
  for (const canal of ['msedge', 'chrome', null]) {
    const { userData, catalog, baixados } = comNavegador(canal)
    assert.equal(catalog.list().find((item) => item.entrada.felixo.id === 'playwright').navegador, canal)
    assert.equal('navegador' in catalog.list().find((item) => item.entrada.felixo.id === 'obs'), false)
    assert.deepEqual(await catalog.preparar('playwright'), { ok: true })
    const salvo = await catalog.concluir('playwright')
    assert.deepEqual(salvo.args.slice(1), ['--isolated', '--no-webmcp', '--browser', canal ?? 'chromium', '--output-dir', path.join(userData, 'mcp', 'saidas', 'playwright')])
    assert.equal(baixados.length, canal ? 0 : 1)
    assert.equal(Boolean(salvo.env.PLAYWRIGHT_BROWSERS_PATH), !canal)
  }
})

test('navegador: os três agentes recebem o perfil isolado e nunca a ferramenta que executa código', async () => {
  const { registry, catalog } = comNavegador('msedge')
  await catalog.preparar('playwright')
  const salvo = await catalog.concluir('playwright', { emTodoAgente: true })
  assert.equal(salvo.versao, '0.0.88')
  assert.deepEqual(salvo.ferramentasForaDaSessao, ['browser_run_code_unsafe'])
  assert.equal(salvo.gravarNasClis, false, 'a configuração da CLI não sabe tirar ferramenta')

  const servidores = registry.resolve([])
  const claude = claudeInjection(servidores, 'sessao.json')
  assert.ok(claude.args.includes('--disallowedTools=mcp__playwright__browser_run_code_unsafe'))
  assert.ok(JSON.parse(claude.files[0].content).mcpServers.playwright.args.includes('--isolated'))
  const codex = codexInjection(servidores).args
  assert.ok(codex.includes('mcp_servers.playwright.disabled_tools=["browser_run_code_unsafe"]'))
  assert.ok(codex.some((arg) => arg.startsWith('mcp_servers.playwright.args=') && arg.includes('--isolated')))
  const gemini = geminiServers(servidores).mcpServers.playwright
  assert.deepEqual(gemini.excludeTools, ['browser_run_code_unsafe'])
  assert.ok(gemini.args.includes('--isolated'))
})

test('Chrome DevTools: exige o Chrome e nasce isolado, sem telemetria, sem o Chrome da pessoa e fora das CLIs', async () => {
  const sem = comNavegador(null)
  await assert.rejects(() => sem.catalog.preparar('chrome-devtools'), /Instale o Google Chrome/)
  assert.equal(fs.existsSync(path.join(sem.userData, 'mcp', 'servidores', 'chrome-devtools')), false)

  const { registry, catalog, baixados } = comNavegador('chrome')
  assert.deepEqual(await catalog.preparar('chrome-devtools'), { ok: true })
  const salvo = await catalog.concluir('chrome-devtools')
  assert.deepEqual(salvo.args.slice(1), ['--isolated', '--no-usage-statistics', '--no-performance-crux', '--redact-network-headers', '--no-file-navigations'])
  assert.equal(salvo.env.CHROME_DEVTOOLS_MCP_NO_CONFIG_DISCOVERY, '1')
  assert.equal(salvo.env.CHROME_DEVTOOLS_MCP_NO_UPDATE_CHECKS, '1')
  assert.equal(salvo.gravarNasClis, false)
  assert.equal(baixados.length, 0)
  // Desde a 1.17 o `take_screenshot` exige `pageId`; o teste da instalação chama sem, então desliga o roteamento.
  assert.ok(catalog.list().find((item) => item.entrada.felixo.id === 'chrome-devtools').entrada.felixo.saude.args.includes('--no-page-id-routing'))

  const servidores = registry.resolve(['chrome-devtools'])
  const codex = codexInjection(servidores, { platformName: 'win32' }).args
  assert.ok(codex.includes('mcp_servers.chrome-devtools.env_vars=["SystemRoot","PROGRAMFILES"]'))
  assert.ok(codex.includes('mcp_servers.chrome-devtools.startup_timeout_sec=20'))
  assert.equal(codexInjection(servidores, { platformName: 'linux' }).args.some((arg) => arg.includes('env_vars')), false)
  assert.ok(JSON.parse(claudeInjection(servidores, 'sessao.json').files[0].content).mcpServers['chrome-devtools'])
})

test('preparar, testar e concluir: só no fim o MCP entra no registro, com o segredo no cofre', async () => {
  const { catalog, registry, chamadas } = montar()
  assert.deepEqual(await catalog.preparar('obs'), { ok: true })
  assert.deepEqual(registry.list(), [], 'preparado não é cadastrado')
  const [{ plano }] = chamadas.instalar
  assert.deepEqual([plano.pacote, plano.versao, plano.python, plano.arvoreTravada], ['obs-mcp', '0.2.0', '3.12', 'obs.requisitos.txt'])

  // A porta que o app leu no arquivo do OBS vale no teste e no cadastro.
  const porta = { OBS_PORT: '4460' }
  await catalog.testar('obs', { segredos: { ...SEGREDO, INTRUSO: 'x' }, ambiente: porta })
  const [{ server, regra }] = chamadas.saude
  assert.deepEqual(server.secretValues, SEGREDO)
  assert.equal(server.env.OBS_PORT, '4460')
  assert.equal(regra.ferramenta, 'get_version')
  assert.equal(registry.list().length, 0)

  const salvo = await catalog.concluir('obs', { segredos: SEGREDO, ambiente: porta, emTodoAgente: true })
  assert.equal(salvo.origem, 'catalogo:obs')
  assert.deepEqual(salvo.env, { OBS_HOST: '127.0.0.1', OBS_PORT: '4460' })
  assert.deepEqual(salvo.segredosConfigurados, ['OBS_PASSWORD'])
  assert.equal(salvo.emTodoAgente, true)
  assert.ok(salvo.ferramentasQueAgemFora.includes('start_stream'))
  assert.equal(JSON.stringify(registry.list()).includes('senha-da-live'), false)
  assert.equal(catalog.list().find((item) => item.entrada.felixo.id === 'obs').instalado, true)
})

test('sem o segredo obrigatório nada é cadastrado', async () => {
  const { catalog, registry } = montar()
  await catalog.preparar('obs')
  await assert.rejects(catalog.concluir('obs'), /Preencha: Senha do WebSocket do OBS/)
  assert.deepEqual(registry.list(), [])
})

test('Excel só liga preso à pasta escolhida no seletor, e os três agentes a recebem com espaço e acento', async () => {
  const testados = []
  const { catalog, registry, userData } = montar({
    instalar: async ({ pasta, plano }) => ({ comando: path.join(pasta, 'excel-mcp-server'), args: plano.args, env: {} }),
    saude: async (server, regra) => (testados.push([server.args, regra.ferramenta]), { ok: true, message: 'ok' }),
  })
  const planilhas = path.join(userData, 'Planilhas do João (ção)')
  fs.mkdirSync(planilhas)

  await assert.rejects(catalog.escolherPasta('excel', async () => planilhas), /Prepare/)
  await catalog.preparar('excel')
  await assert.rejects(catalog.testar('excel'), /Escolha a pasta/)
  await assert.rejects(catalog.concluir('excel'), /Escolha a pasta/)
  for (const [escolha, motivo] of [
    ['//servidor/planilhas', /rede/],
    [path.parse(userData).root, /disco inteiro/],
    [path.join(userData, 'apagada'), /não pode ser aberta/],
    ['Planilhas', /deste computador/],
  ]) {
    await assert.rejects(catalog.escolherPasta('excel', async () => escolha), motivo)
  }
  assert.deepEqual(registry.list(), [])

  let pergunta
  assert.equal(await catalog.escolherPasta('excel', async (texto) => ((pergunta = texto), planilhas)), planilhas)
  assert.match(pergunta, /pasta estão as planilhas/)
  assert.equal(await catalog.escolherPasta('excel', async () => null), planilhas, 'fechar o seletor mantém a escolha')
  await catalog.testar('excel')
  await catalog.testar('excel', { somenteLeitura: true })
  assert.deepEqual(testados, [
    [['stdio', '--allow-dir', planilhas], 'list_workbooks'],
    [['stdio', '--allow-dir', planilhas, '--read-only'], 'list_workbooks'],
  ])

  const salvo = await catalog.concluir('excel', { somenteLeitura: true, emTodoAgente: true })
  const args = ['stdio', '--allow-dir', planilhas, '--read-only']
  assert.deepEqual(salvo.args, args)
  // Variável herdada do sistema não abre outra pasta nem liga a escrita de macro.
  assert.deepEqual(salvo.env, { EXCEL_FILES_PATH: '', EXCEL_MCP_ALLOW_VBA_WRITE: '0' })

  const build = createMcpInjection({ registry, userData })
  const claude = build({ ids: ['excel'], providerId: 'claude', sessionId: 'c' })
  assert.deepEqual(JSON.parse(fs.readFileSync(claude.args[1], 'utf8')).mcpServers.excel.args, args)
  const codex = build({ ids: ['excel'], providerId: 'codex', sessionId: 'x', env: { CODEX_HOME: path.join(userData, 'codex') } })
  const linha = codex.args.find((arg) => arg.startsWith('mcp_servers.excel.args='))
  assert.deepEqual(JSON.parse(linha.slice(linha.indexOf('=') + 1)), args)
  const casa = path.join(userData, 'pessoa')
  fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
  fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
  const gemini = build({ ids: ['excel'], providerId: 'gemini', sessionId: 'g', env: { GEMINI_CLI_HOME: casa } })
  const settings = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
  assert.deepEqual(settings.mcpServers.excel.args, args)
  for (const injecao of [claude, codex, gemini]) injecao.dispose()
})

test('Word e PowerPoint recebem a pasta por variável, nos três agentes, e leem a configuração só do próprio programa', async () => {
  const { catalog, userData, registry, chamadas } = montar({ platformName: 'linux', arch: 'arm64' })
  const documentos = path.join(userData, 'Documentos do agente é')
  fs.mkdirSync(documentos)

  assert.deepEqual(await catalog.preparar('office'), { ok: true })
  const [{ plano, pasta }] = chamadas.instalar
  assert.match(plano.pacote, /officeagent-mcp-linux-arm64\.tar\.gz$/)
  assert.equal(plano.comando, 'officeagent-mcp-linux-arm64/officeagent-mcp')
  await assert.rejects(catalog.concluir('office'), /Escolha a pasta/)
  await catalog.escolherPasta('office', async () => documentos)
  const salvo = await catalog.concluir('office')

  const RAIZ = 'OfficeAgent__FileSystemConnections__0__RootPath'
  assert.deepEqual(salvo.args, ['--stdio'])
  assert.equal(salvo.env[RAIZ], documentos)
  assert.equal(salvo.env.DOTNET_CONTENTROOT, pasta)
  assert.equal(salvo.env.OfficeAgent__AllowCreation, 'true')

  const build = createMcpInjection({ registry, userData })
  const claude = build({ ids: ['office'], providerId: 'claude', sessionId: 'c' })
  assert.equal(JSON.parse(fs.readFileSync(claude.args[1], 'utf8')).mcpServers.office.env[RAIZ], documentos)
  const codex = build({ ids: ['office'], providerId: 'codex', sessionId: 'x', env: { CODEX_HOME: path.join(userData, 'codex') } })
  assert.ok(codex.args.find((arg) => arg.startsWith('mcp_servers.office.env=')).includes(`${RAIZ}=${JSON.stringify(documentos)}`))
  const casa = path.join(userData, 'pessoa')
  fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
  fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
  const gemini = build({ ids: ['office'], providerId: 'gemini', sessionId: 'g', env: { GEMINI_CLI_HOME: casa } })
  const settings = JSON.parse(fs.readFileSync(path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8'))
  assert.equal(settings.mcpServers.office.env[RAIZ], documentos)
  for (const injecao of [claude, codex, gemini]) injecao.dispose()
})

test('Microsoft 365: só liga depois do login, com o acesso numa pasta do app para os três agentes, sem enviar nem apagar', async () => {
  const logins = []
  const { catalog, userData, registry, chamadas } = montar({
    login: async ({ server, onCodigo }) => {
      logins.push(server)
      fs.mkdirSync(path.dirname(server.env.MS365_MCP_TOKEN_CACHE_PATH), { recursive: true })
      fs.writeFileSync(server.env.MS365_MCP_TOKEN_CACHE_PATH, 'cifrado')
      onCodigo({ url: 'https://www.microsoft.com/link', codigo: 'ABCD-EFGH', mensagem: 'm' })
      return { ok: true, conta: 'pessoa@example.com', message: 'Conectado' }
    },
  })
  const dados = path.join(userData, 'mcp', 'dados', 'microsoft-365')

  assert.deepEqual(await catalog.preparar('microsoft-365'), { ok: true })
  await assert.rejects(catalog.testar('microsoft-365'), /Entre na sua conta/)
  await assert.rejects(catalog.concluir('microsoft-365'), /Entre na sua conta/)
  await assert.rejects(catalog.entrar('microsoft-365', 'outra'), /tipo de conta/)
  const codigos = []
  const entrou = await catalog.entrar('microsoft-365', 'pessoal', { onCodigo: ({ codigo }) => codigos.push(codigo) })
  assert.deepEqual([entrou.conta, codigos], ['pessoa@example.com', ['ABCD-EFGH']])

  const [{ env, args }] = logins
  assert.equal(env.MS365_MCP_TENANT_ID, 'consumers')
  assert.ok(path.normalize(env.MS365_MCP_TOKEN_CACHE_PATH).startsWith(dados + path.sep))
  assert.deepEqual(args.slice(1), ['--preset', 'mail,calendar,files', '--read-only'])

  // Cancelar depois de entrar não deixa o acesso para trás.
  await catalog.descartar('microsoft-365')
  assert.equal(fs.existsSync(dados), false)

  await catalog.preparar('microsoft-365')
  await catalog.entrar('microsoft-365', 'trabalho')
  await catalog.testar('microsoft-365')
  assert.equal(chamadas.saude.at(-1).server.env.MS365_MCP_TENANT_ID, 'common')
  assert.equal(chamadas.saude.at(-1).regra.ferramenta, 'list-mail-folders')
  await catalog.concluir('microsoft-365')

  const [server] = registry.resolve(['microsoft-365'])
  assert.equal(server.env.MS365_MCP_TOKEN_CACHE_PATH, logins.at(-1).env.MS365_MCP_TOKEN_CACHE_PATH)
  assert.equal(server.gravarNasClis, false)
  const claude = claudeInjection([server], 'sessao.json').args.join(' ')
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers['microsoft-365']
  for (const tool of ['send-mail', 'send-draft-message', 'delete-mail-message', 'delete-onedrive-file', 'create-mail-rule']) {
    assert.ok(claude.includes(`mcp__microsoft-365__${tool}`), `Claude ${tool}`)
    assert.match(codex, new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }
  assert.equal(excludeTools.includes('list-mail-messages'), false)

  // Desistir de uma reinstalação não mexe no login em uso, e a limpeza da abertura o preserva.
  const emUso = path.normalize(server.env.MS365_MCP_TOKEN_CACHE_PATH)
  await catalog.preparar('microsoft-365')
  await catalog.entrar('microsoft-365', 'pessoal')
  await catalog.descartar('microsoft-365')
  await catalog.limpar()
  assert.equal(fs.existsSync(emUso), true)
  assert.equal(fs.readdirSync(dados).length, 1)

  const resultado = await catalog.desinstalar('microsoft-365')
  assert.match(resultado.foraDoApp[0], /Revogar o acesso/)
  assert.equal(fs.existsSync(dados), false)
})

test('cancelar no meio da instalação não deixa pasta, cadastro nem segredo', async () => {
  let comecou
  const iniciado = new Promise((ok) => (comecou = ok))
  let encerrou = false
  const { catalog, registry, pastas, userData } = montar({
    instalar: ({ pasta, signal }) =>
      new Promise((_ok, erro) => {
        fs.writeFileSync(path.join(pasta, 'pela-metade'), 'x')
        // Como um instalador real: encerrar a árvore de processos leva um tempo depois do cancelamento.
        signal.addEventListener('abort', () =>
          setTimeout(() => {
            encerrou = true
            erro(new Error('interrompido'))
          }, 80),
        )
        comecou()
      }),
  })
  const preparo = catalog.preparar('obs')
  await iniciado
  await catalog.descartar('obs')
  assert.equal(encerrou, true, 'descartar só volta depois que o instalador parou')
  assert.deepEqual(pastas(), [])
  assert.deepEqual(await preparo, { ok: false, cancelled: true, message: 'A instalação foi cancelada.' })
  assert.deepEqual(registry.list(), [])
  assert.equal(fs.existsSync(path.join(userData, 'mcp', 'secrets.bin')), false)
})

test('falha de instalação e desistência depois do preparo não deixam resto', async () => {
  const falha = montar({ instalar: async () => Promise.reject(new Error('pip falhou')) })
  assert.deepEqual(await falha.catalog.preparar('obs'), { ok: false, cancelled: false, message: 'pip falhou' })
  assert.deepEqual(falha.pastas(), [])
  await assert.rejects(falha.catalog.testar('obs'), /Prepare/)

  const desistiu = montar()
  await desistiu.catalog.preparar('obs')
  await desistiu.catalog.descartar('obs')
  assert.deepEqual(desistiu.pastas(), [])
})

test('desinstalar apaga cadastro, segredos e arquivos, e diz o que revogar fora do app', async () => {
  const { catalog, registry, pastas } = montar()
  await catalog.preparar('obs')
  await catalog.concluir('obs', { segredos: SEGREDO })
  const resultado = await catalog.desinstalar('obs')
  assert.equal(resultado.ok, true)
  assert.match(resultado.foraDoApp[0], /Trocar a senha/)
  assert.deepEqual(registry.list(), [])
  assert.deepEqual(registry.resolve(['obs']), [])
  assert.deepEqual(pastas(), [])
  await assert.rejects(catalog.desinstalar('obs'), /não foi instalado pelo catálogo/)
})

test('um MCP cadastrado à mão com o mesmo id não é sobrescrito nem removido', async () => {
  const { catalog, registry } = montar()
  await registry.save({ id: 'obs', transporte: 'stdio', comando: 'meu-obs' })
  await assert.rejects(catalog.preparar('obs'), /cadastrado à mão/)
  await assert.rejects(catalog.desinstalar('obs'), /não foi instalado pelo catálogo/)
  assert.equal(registry.list()[0].comando, 'meu-obs')
})

test('entrada remota não instala nada e usa a url do server.json', async () => {
  const { catalog, chamadas, pastas } = montar()
  assert.deepEqual(await catalog.preparar('zernio'), { ok: true })
  const salvo = await catalog.concluir('zernio')
  assert.equal(salvo.url, 'https://mcp.zernio.com/v2/mcp')
  assert.equal(salvo.execucao, 'remoto')
  assert.deepEqual(salvo.segredos, [])
  assert.deepEqual(chamadas.instalar, [])
  assert.deepEqual(pastas(), [])
})

test('Descript: endereço genérico, sem chave, e a confirmação não se perde nem vai para as CLIs do sistema', async () => {
  const { catalog, registry, pastas } = montar()
  assert.deepEqual(await catalog.preparar('descript'), { ok: true })
  const salvo = await catalog.concluir('descript')
  assert.equal(salvo.url, 'https://api.descript.com/v2/mcp')
  assert.deepEqual([salvo.segredos, pastas()], [[], []])
  assert.deepEqual(salvo.confirmacao.ferramentas, ['publish_project'])
  assert.deepEqual(salvo.confirmacao.padroes, { access_level: 'private' })
  assert.equal(salvo.conectorClaude, 'claude.ai Descript')
  // A tela genérica não conhece os campos novos: editar por ela não solta a confirmação.
  const { confirmacao, conectorClaude, ...daTela } = salvo
  const editado = await registry.save({ ...daTela, gravarNasClis: true })
  assert.deepEqual([editado.confirmacao, editado.conectorClaude, editado.gravarNasClis], [confirmacao, conectorClaude, false])
})

test('Figma: login no navegador, sem chave; gravar no arquivo ou gastar crédito pede o sim, ler não', async () => {
  const { catalog, registry, pastas } = montar()
  assert.deepEqual(await catalog.preparar('figma'), { ok: true })
  const salvo = await catalog.concluir('figma')
  assert.equal(salvo.url, 'https://mcp.figma.com/mcp')
  assert.deepEqual([salvo.segredos, pastas(), salvo.gravarNasClis], [[], [], false])
  // O teste usa o whoami, que não conta no limite mensal de leituras do Figma.
  assert.deepEqual(salvo.saude, { tipo: 'ferramenta', ferramenta: 'whoami' })
  const pedemSim = salvo.confirmacao.ferramentas
  for (const tool of ['use_figma', 'create_new_file', 'upload_assets', 'send_code_to_figma', 'add_code_connect_map', 'update_shader', 'generate_image', 'generate_vector_illustration', 'weave_run_tool', 'weave_run_model']) {
    assert.ok(pedemSim.includes(tool), tool)
  }
  for (const tool of ['whoami', 'get_metadata', 'get_design_context', 'get_screenshot', 'get_variable_defs', 'search_design_system']) {
    assert.equal(pedemSim.includes(tool), false, tool)
  }
  assert.match(salvo.confirmacao.aviso, /créditos de IA/)
  assert.match(salvo.confirmacao.aviso, /créditos do Weave/)
  assert.equal(salvo.conectorClaude, 'claude.ai Figma')
})

test('Canva: login no navegador, sem chave, com prazo de ferramenta maior e o sim para o que os outros veem ou o que muda um design', async () => {
  const { catalog, registry, pastas } = montar()
  assert.deepEqual(await catalog.preparar('canva'), { ok: true })
  const salvo = await catalog.concluir('canva')
  assert.equal(salvo.url, 'https://mcp.canva.com/mcp')
  assert.deepEqual([salvo.segredos, pastas()], [[], []])
  for (const tool of ['comment-on-design', 'publish-brand-template', 'commit-editing-transaction', 'edit-design-v2']) {
    assert.ok(salvo.confirmacao.ferramentas.includes(tool), tool)
  }
  assert.equal(salvo.conectorClaude, 'claude.ai Canva')
  // O generate-design demora: os 60 s padrão do Codex ficam no limite.
  assert.equal(salvo.prazoFerramentaSeg, 90)
  // A tela genérica não conhece o prazo: editar por ela não o perde nem manda o MCP para as CLIs do sistema.
  const { prazoFerramentaSeg, ...daTela } = salvo
  const editado = await registry.save({ ...daTela, gravarNasClis: true })
  assert.deepEqual([editado.prazoFerramentaSeg, editado.gravarNasClis], [prazoFerramentaSeg, false])
})

test('ElevenLabs: o que apaga, publica voz para gente ou clona voz não entra na sessão nem nas CLIs', async () => {
  const { catalog, registry } = montar()
  assert.deepEqual(await catalog.preparar('elevenlabs'), { ok: true })
  const salvo = await catalog.concluir('elevenlabs')
  assert.equal(salvo.url, 'https://api.elevenlabs.io/v1/mcp')
  assert.deepEqual(salvo.segredos, [])
  const fora = ['agents_delete', 'agents_delete_tool', 'agents_delete_phone_number', 'agents_bulk_delete_knowledge_base', 'agents_create_deployment', 'agents_merge_branch', 'voices_clone_in_browser']
  assert.deepEqual(salvo.ferramentasForaDaSessao, fora)
  // Na configuração global da CLI ninguém aplicaria a trava.
  assert.equal((await registry.save({ ...salvo, gravarNasClis: true })).gravarNasClis, false)

  const servidores = registry.resolve(['elevenlabs'])
  const claude = claudeInjection(servidores, 'sessao.json').args.join(' ')
  const codex = codexInjection(servidores).args.join(' ')
  for (const nome of fora) {
    assert.match(claude, new RegExp(`mcp__elevenlabs__${nome}(,|$)`), `claude: ${nome}`)
    assert.ok(codex.includes(`"${nome}"`), `codex: ${nome}`)
  }
})

test('Higgsfield: o que gasta ou publica pede o sim, voz e influenciador ficam fora e nada novo entra sozinho', async () => {
  const { catalog, registry } = montar()
  assert.deepEqual(await catalog.preparar('higgsfield'), { ok: true })
  const salvo = await catalog.concluir('higgsfield')
  assert.equal(salvo.url, 'https://mcp.higgsfield.ai/mcp')
  assert.deepEqual([salvo.segredos, salvo.gravarNasClis, salvo.conectorClaude], [[], false, 'claude.ai Higgsfield'])
  const { ferramentas: pedemSim, aviso } = salvo.confirmacao
  for (const tool of ['generate_image', 'generate_video', 'generate_audio', 'generate_3d', 'generate_video_batch', 'upscale_video', 'execute_preset', 'media_upload', 'media_import_url', 'deploy_website', 'publish_website', 'tiktok_prepare_publish']) {
    assert.ok(pedemSim.includes(tool), tool)
  }
  for (const tool of ['cancel_trial_auto_renewal', 'participate_in_contest', 'sandbox_exec', 'create_voice', 'voice_change', 'ai_influencer_generate']) {
    assert.ok(salvo.ferramentasForaDaSessao.includes(tool), tool)
  }
  const livres = salvo.ferramentasLivres
  assert.ok(livres.includes('balance') && livres.includes('estimate_video_cost'))
  // Nada do que gasta, publica, grava ou está bloqueado pode rodar sem pergunta.
  assert.deepEqual(livres.filter((tool) => pedemSim.includes(tool) || salvo.ferramentasForaDaSessao.includes(tool)), [])
  assert.deepEqual(livres.filter((tool) => /^(generate|create|delete|publish|deploy|save|update|select)_/.test(tool)), [])
  assert.match(aviso, /créditos/)
  // O registro corta o aviso em 600: cortado, a pessoa leria meia frase na hora de aprovar.
  assert.equal(aviso, require('../../../resources/mcp-catalogo/higgsfield.json').felixo.confirmacao.aviso)
  assert.ok(registry.resolve(['higgsfield'])[0].ferramentasLivres.length > 0)
})

test('Stripe: nenhum dos três agentes recebe ferramenta que escreve, e o cadastro não vai para as CLIs', async () => {
  const { catalog, registry } = montar()
  await catalog.preparar('stripe')
  await catalog.concluir('stripe')
  // Nem a edição pela tela de "Meus MCPs" solta o bloqueio ou leva o MCP às CLIs.
  const { ferramentasForaDaSessao, ...semTrava } = registry.list()[0]
  await registry.save({ ...semTrava, gravarNasClis: true })
  const [server] = registry.resolve(['stripe'])
  assert.equal(server.url, 'https://mcp.stripe.com/')
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual(server.segredos, [])

  const claude = claudeInjection([server], 'sessao.json').args.join(' ')
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers.stripe
  for (const tool of ['stripe_api_write', 'atlas_company_formation', 'send_money', 'transfer_money']) {
    assert.ok(claude.includes(`mcp__stripe__${tool}`), `Claude ${tool}`)
    assert.match(codex, new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }
  assert.equal(ferramentasForaDaSessao.includes('stripe_api_read'), false)
})

test('Railway: OAuth sem segredo, e os três agentes recebem só a lista de leitura', async () => {
  const { catalog, registry } = montar()
  assert.deepEqual(await catalog.preparar('railway'), { ok: true })
  await catalog.concluir('railway')
  const [server] = registry.resolve(['railway'])
  assert.equal(server.url, 'https://mcp.railway.com/')
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual([server.segredos, server.cabecalhos], [[], {}])
  const lista = server.ferramentasLiberadas
  for (const nome of ['whoami', 'list-projects', 'get-deployment-diagnosis', 'railql-query', 'list-variables']) assert.ok(lista.includes(nome), nome)
  // Guarda para quem editar a lista: nada que comece com verbo de escrita.
  assert.deepEqual(lista.filter((nome) => /^(accept|cancel|connect|create|delete|deploy|disable|discard|drop|enable|generate|install|propose|purge|redeploy|rename|reply|reset|respond|restart|restore|retry|revert|run|set|test|uninstall|update|upgrade)\b/.test(nome)), [])

  const plugin = claudeInjection([server], path.join('s', 'sessao.json')).files.find((file) => file.path.endsWith('hooks.json'))
  const matcher = new RegExp(JSON.parse(plugin.content).hooks.PreToolUse[0].matcher)
  const escrevem = ['delete-service', 'create-tcp-proxy', 'generate-domain', 'set-variables', 'accept-deploy', 'redeploy', 'railway-agent', 'create-support-thread', 'sandbox-check', 'get-bucket-file', 'list-webhooks', 'ferramenta-que-ainda-nao-existe']
  for (const nome of escrevem) assert.equal(matcher.test(`mcp__railway__${nome}`), true, `Claude ${nome}`)
  for (const nome of lista) assert.equal(matcher.test(`mcp__railway__${nome}`), false, `Claude ${nome}`)
  assert.ok(codexInjection([server]).args.some((arg) => arg.startsWith('mcp_servers.railway.enabled_tools=["whoami",')))
  assert.deepEqual(geminiServers([server]).mcpServers.railway.includeTools, lista)
})

test('Vercel: lê sem perguntar, muda só no Claude e com o sim, e compra, proteção e chaves ficam de fora', async () => {
  const { catalog, registry } = montar()
  assert.deepEqual(await catalog.preparar('vercel'), { ok: true })
  await catalog.concluir('vercel')
  const [server] = registry.resolve(['vercel'])
  assert.equal(server.url, 'https://mcp.vercel.com/')
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual([server.segredos, server.cabecalhos], [[], {}])
  const { ferramentasLiberadas: leem, ferramentasComConfirmacao: pedemSim } = server
  for (const nome of ['list_teams', 'list_projects', 'get_runtime_errors', 'list_deployment_events']) assert.ok(leem.includes(nome), nome)
  for (const nome of ['create_deployment', 'request_promote', 'create_record', 'create_project_env', 'pause_project']) assert.ok(pedemSim.includes(nome), nome)
  // O que lê não pode ter verbo que escreve.
  assert.deepEqual(leem.filter((nome) => !/^(list|get|count|aggregate|search)_/.test(nome)), [])
  const nunca = ['buy_domain', 'buy_credits', 'create_or_transfer_domain', 'replace_domain_dns_records', 'patch_url_protection_bypass',
    'update_project_protection_bypass', 'revoke_kms_signing_key', 'get_access_to_vercel_url', 'get_project_env', 'get_shared_env_var']
  for (const nome of nunca) assert.equal([...leem, ...pedemSim].includes(nome), false, nome)
})

test('Firecrawl: sem conta por padrão; a variante troca endereço, login e teste, e a chave nunca vai em texto', async () => {
  const { userData, registry, catalog, chamadas } = montar()
  assert.deepEqual(await catalog.preparar('firecrawl'), { ok: true })
  await catalog.testar('firecrawl')
  // O teste é uma leitura de verdade, com os dois argumentos que a ferramenta exige.
  assert.equal(chamadas.saude[0].regra.ferramenta, 'firecrawl_scrape')
  assert.deepEqual(Object.keys(chamadas.saude[0].regra.argumentos), ['url', 'objective'])
  const semConta = await catalog.concluir('firecrawl')
  assert.deepEqual([semConta.url, semConta.segredos], ['https://mcp.firecrawl.dev/v2/mcp', []])
  // O botão Testar dos "Meus MCPs" repete a mesma chamada a partir do cadastro.
  assert.deepEqual(semConta.saude.argumentos, chamadas.saude[0].regra.argumentos)

  await catalog.preparar('firecrawl', { variante: 'minha-conta' })
  const conta = await catalog.concluir('firecrawl')
  assert.deepEqual([conta.url, conta.segredos, conta.cabecalhos], ['https://mcp.firecrawl.dev/v2/mcp-oauth', [], {}])

  await catalog.preparar('firecrawl', { variante: 'chave' })
  await catalog.testar('firecrawl', { 'x-firecrawl-api-key': 'fc-chave-secreta' })
  // Com chave, o teste consulta o saldo: confere a chave sem gastar crédito.
  assert.equal(chamadas.saude[1].regra.ferramenta, 'firecrawl_credit_usage')
  await assert.rejects(() => catalog.concluir('firecrawl'), /Preencha: Chave de API da Firecrawl/)
  const comChave = await catalog.concluir('firecrawl', { segredos: { 'x-firecrawl-api-key': 'fc-chave-secreta' }, emTodoAgente: true })
  assert.equal(comChave.gravarNasClis, false)

  const servidores = registry.resolve([])
  const claude = claudeInjection(servidores, 'sessao.json')
  const codex = codexInjection(servidores)
  const gemini = geminiServers(servidores)
  const gravado = fs.readFileSync(path.join(userData, 'mcp', 'servers.json'), 'utf8')
  for (const texto of [gravado, claude.args.join(' '), claude.files[0].content, codex.args.join(' '), JSON.stringify(gemini.mcpServers)]) {
    assert.equal(texto.includes('fc-chave-secreta'), false)
  }
  for (const { env } of [claude, codex, gemini]) assert.ok(Object.values(env).includes('fc-chave-secreta'))
  for (const tool of ['firecrawl_agent', 'firecrawl_job_run', 'firecrawl_feedback', 'firecrawl_alexandria_save']) {
    assert.ok(claude.args.join(' ').includes(`mcp__firecrawl__${tool}`), `Claude ${tool}`)
    assert.match(codex.args.join(' '), new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(gemini.mcpServers.firecrawl.excludeTools.includes(tool), `Gemini ${tool}`)
  }

  // Trocar para o login apaga a chave do cofre.
  await catalog.preparar('firecrawl', { variante: 'minha-conta' })
  await catalog.concluir('firecrawl')
  assert.deepEqual(registry.resolve(['firecrawl'])[0].secretValues, {})

  await assert.rejects(() => catalog.preparar('firecrawl', { variante: 'outra' }), /não tem essa opção/)
})

test('Porkbun: só o endereço sem compras, nada de compra nem segredo na sessão e toda mudança de DNS pergunta', async () => {
  const { catalog, registry, chamadas } = montar()
  await catalog.preparar('porkbun')
  await catalog.testar('porkbun')
  await catalog.concluir('porkbun')
  const [server] = registry.resolve(['porkbun'])
  // A variante completa (`/mcp`), a que a documentação deles ensina, compra com dinheiro de verdade.
  assert.equal(server.url, 'https://mcp.porkbun.com/mcp/no-purchases')
  assert.deepEqual([server.segredos, server.gravarNasClis], [[], false])
  assert.equal(chamadas.saude[0].regra.ferramenta, 'ping')

  // Nomes das tabelas do servidor 0.65.32.
  const nuncaNaSessao = ['register_domain', 'renew_domain', 'transfer_domain', 'buy_closeout', 'create_hosting', 'top_up_with_card_mpp', 'configure_auto_topup', 'retrieve_api_key', 'get_ssl_bundle', 'create_wp_credentials', 'create_webhook']
  const claude = claudeInjection([server], 'sessao.json').args.join(' ')
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers.porkbun
  for (const tool of nuncaNaSessao) {
    assert.match(claude, new RegExp(`mcp__porkbun__${tool}(,|$)`), `Claude ${tool}`)
    assert.ok(codex.includes(`"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }

  const pergunta = (tool) => RISKY_ASK_RULES.some((regra) => regra.startsWith('mcp__') && new RegExp(`^${regra.replaceAll('*', '.*')}$`).test(`mcp__porkbun__${tool}`))
  const mudaDns = ['create_dns_record', 'update_dns_record', 'delete_dns_record', 'import_dns_records', 'restore_dns_zone', 'update_nameservers', 'create_dnssec_record', 'connect_domains_to_cloudflare', 'edit_cloudflare_record', 'create_url_forward', 'deploy_site']
  for (const tool of mudaDns) assert.ok(pergunta(tool), `sem pergunta: ${tool}`)
  const leitura = ['ping', 'list_domains', 'list_dns_records', 'get_nameservers', 'preflight_domain', 'diff_dns_restore_point', 'list_dnssec_records', 'get_cloudflare_records', 'get_transfer_status', 'preview_cloudflare_move']
  for (const tool of leitura) {
    assert.equal(pergunta(tool), false, `perguntaria na leitura: ${tool}`)
    assert.equal(server.ferramentasForaDaSessao.includes(tool), false, `leitura bloqueada: ${tool}`)
  }
})

test('WhatsApp Business: entra sem segredo, a CLI confirma cada ação e em yolo o agente só consulta', async () => {
  const { catalog, registry, userData } = montar()
  assert.deepEqual(await catalog.preparar('whatsapp-business'), { ok: true })
  await catalog.concluir('whatsapp-business')
  const [server] = registry.resolve(['whatsapp-business'])
  assert.equal(server.url, 'https://mcp.facebook.com/whatsapp_business_tools')
  assert.deepEqual(server.segredos, [])

  const build = createMcpInjection({ registry, userData })
  const abrir = (providerId, args) => build({ ids: ['whatsapp-business'], providerId, sessionId: `${providerId}-${args.length}`, args })
  const AGEM = ['send_message', 'create_template', 'delete_template', 'configure_payments', 'system_user_token']
  for (const providerId of ['claude', 'codex']) {
    // Com confirmação da própria CLI: nada é cortado.
    const normal = abrir(providerId, [])
    assert.equal(normal.args.join(' ').includes('whatsapp_biz_'), false, providerId)
    assert.equal(normal.aviso, undefined)
    const yolo = abrir(providerId, [providerId === 'claude' ? '--dangerously-skip-permissions' : '--yolo'])
    const cortadas = yolo.args.join(' ')
    for (const nome of AGEM) assert.ok(cortadas.includes(`whatsapp_biz_${nome}`), `${providerId}: ${nome}`)
    assert.equal(/whatsapp_biz_(businesses|list_templates|get_template)/.test(cortadas), false)
    assert.match(yolo.aviso, /WhatsApp Business só para consulta/)
  }
})

test('GoDaddy: instala sem login, chega às três CLIs e sai sem tocar no login do sistema', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-godaddy-'))
  const home = path.join(userData, 'casa')
  const arquivos = ['.claude.json', '.codex/config.toml', '.gemini/settings.json'].map((nome) => path.join(home, nome))
  for (const [i, arquivo] of arquivos.entries()) {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    fs.writeFileSync(arquivo, i === 1 ? 'model = "x"\n' : '{"mcpServers":{}}\n')
  }
  const ler = () => arquivos.map((arquivo) => fs.readFileSync(arquivo, 'utf8'))
  const antes = ler()
  let sync
  const registry = createMcpRegistry({ userData, safeStorage, onChange: () => sync.sync() })
  sync = createCliSync({ registry, userData, home })
  const catalog = createMcpCatalog({ catalogDir: getBundledMcpCatalogDir(), userData, registry, installers: {}, health: async () => ({ ok: true }) })

  assert.deepEqual(await catalog.preparar('godaddy'), { ok: true })
  await catalog.concluir('godaddy', { emTodoAgente: true })
  const salvo = registry.list()[0]
  assert.equal(salvo.url, 'https://api.godaddy.com/v1/domains/mcp')
  assert.deepEqual([salvo.segredos, salvo.cabecalhos], [[], {}])

  const injetar = createMcpInjection({ registry, userData })
  const pedir = (providerId) => injetar({ ids: [], providerId, sessionId: providerId, env: { USERPROFILE: home, HOME: home } })
  const [claude, codex, gemini] = ['claude', 'codex', 'gemini'].map(pedir)
  assert.equal(JSON.parse(fs.readFileSync(claude.args[1], 'utf8')).mcpServers.godaddy.url, salvo.url)
  assert.ok(codex.args.some((arg) => arg.startsWith('mcp_servers.godaddy.url=')))
  const doGemini = path.join(gemini.env.GEMINI_CLI_HOME, '.gemini', 'settings.json')
  assert.equal(JSON.parse(fs.readFileSync(doGemini, 'utf8')).mcpServers.godaddy.url, salvo.url)
  for (const injecao of [claude, codex, gemini]) injecao.dispose()

  await catalog.desinstalar('godaddy')
  assert.deepEqual(registry.list(), [])
  assert.deepEqual(['claude', 'codex', 'gemini'].map(pedir), [null, null, null])
  assert.deepEqual(ler(), antes)
})

test('Shopify: a loja só lê, o Gemini não a recebe e é avisado, e o Dev MCP nasce sem telemetria', async () => {
  const { catalog, registry, userData } = montar()
  for (const id of ['shopify-loja', 'shopify-dev']) {
    await catalog.preparar(id)
    await catalog.concluir(id)
  }

  const [loja] = registry.resolve(['shopify-loja'])
  assert.equal(loja.url, 'https://setup.shopify.com/mcp')
  assert.equal(loja.gravarNasClis, false)
  const negadas = claudeInjection([loja], 'sessao.json').args.join(' ')
  for (const tool of ['graphql_mutation', 'theme_publish', 'create_store', 'switch-shop']) assert.ok(negadas.includes(`mcp__shopify-loja__${tool}`), tool)
  assert.equal(negadas.includes('graphql_query'), false)

  const build = createMcpInjection({ registry, userData })
  const gemini = build({ ids: ['shopify-loja'], providerId: 'gemini', sessionId: 's', env: {} })
  assert.match(gemini.aviso, /não consegue entrar no conector "Shopify: minha loja"/)
  assert.deepEqual(gemini.env, {})
  for (const providerId of ['claude', 'codex']) {
    const injecao = build({ ids: ['shopify-loja'], providerId, sessionId: 's', env: { CODEX_HOME: userData } })
    assert.equal(injecao.aviso, undefined, providerId)
    assert.ok(injecao.args.length > 0, providerId)
    injecao.dispose()
  }
  // Junto de outro MCP, o Gemini recebe o outro e o aviso da loja.
  const casa = path.join(userData, 'pessoa')
  fs.mkdirSync(path.join(casa, '.gemini'), { recursive: true })
  fs.writeFileSync(path.join(casa, '.gemini', 'settings.json'), '{}')
  const misto = build({ ids: ['shopify-loja', 'shopify-dev'], providerId: 'gemini', sessionId: 's', env: { GEMINI_CLI_HOME: casa } })
  const entregues = JSON.parse(fs.readFileSync(path.join(misto.env.GEMINI_CLI_HOME, '.gemini', 'settings.json'), 'utf8')).mcpServers
  assert.deepEqual(Object.keys(entregues), ['shopify-dev'])
  assert.match(misto.aviso, /Shopify: minha loja/)
  misto.dispose()

  // Editar pela tela de "Meus MCPs" não devolve a loja ao Gemini.
  const { agentesSemSuporte, ...semRestricao } = registry.list().find((server) => server.id === 'shopify-loja')
  assert.deepEqual(agentesSemSuporte, ['gemini'])
  assert.deepEqual((await registry.save(semRestricao)).agentesSemSuporte, ['gemini'])

  const [dev] = registry.resolve(['shopify-dev'])
  assert.equal(dev.env.OPT_OUT_INSTRUMENTATION, 'true')
  assert.equal(dev.agentesSemSuporte, undefined)
})

test('Slack: só o Claude recebe, com o cliente OAuth fixo, sem segredo em arquivo e perguntando antes de tudo', async () => {
  const { catalog, registry, userData } = montar()
  await catalog.preparar('slack')
  await catalog.concluir('slack')
  const [server] = registry.resolve(['slack'])
  const oauth = { clientId: '1601185624273.8899143856786', callbackPort: 3118 }
  assert.deepEqual([server.url, server.oauth, server.agentesSemSuporte, server.segredos, server.gravarNasClis], ['https://mcp.slack.com/mcp', oauth, ['codex', 'gemini'], [], false])

  const build = createMcpInjection({ registry, userData })
  const claude = build({ ids: ['slack'], providerId: 'claude', sessionId: 's', env: {} })
  assert.deepEqual(claude.perguntar, ['mcp__slack__*'])
  const arquivo = JSON.parse(fs.readFileSync(claude.args[1], 'utf8'))
  assert.deepEqual(arquivo.mcpServers.slack, { type: 'http', url: server.url, headers: {}, oauth })
  claude.dispose()
  for (const providerId of ['codex', 'gemini']) {
    const injecao = build({ ids: ['slack'], providerId, sessionId: 's', env: { CODEX_HOME: userData } })
    assert.match(injecao.aviso, /não consegue entrar no conector "Slack"/, providerId)
    assert.deepEqual([injecao.args, injecao.env], [[], {}], providerId)
  }
  // Marcando "gravar nas CLIs", o Claude do sistema precisa do mesmo cliente para entrar.
  assert.deepEqual(toCliEntry('claude', server).oauth, oauth)

  // Editar por "Meus MCPs" mantém o cliente; trocar o endereço o solta.
  const { oauth: _cliente, ...semCampo } = registry.list()[0]
  assert.deepEqual((await registry.save(semCampo)).oauth, oauth)
  assert.equal((await registry.save({ ...semCampo, url: 'https://exemplo.test/mcp' })).oauth, undefined)
})

test('Zernio: nenhum agente recebe a porta para o resto da API, o Claude pergunta antes de tudo e nada vai para as CLIs', async () => {
  const { catalog, registry } = montar()
  await catalog.preparar('zernio')
  await catalog.concluir('zernio')
  const [server] = registry.resolve(['zernio'])
  assert.deepEqual([server.gravarNasClis, server.segredos, server.agentesSemSuporte], [false, [], undefined])

  const claude = claudeInjection([server], 'sessao.json')
  // Curinga, não lista: a ferramenta que o servidor criar amanhã já nasce perguntando.
  assert.deepEqual(claude.perguntar, ['mcp__zernio__*'])
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers.zernio
  // `call_operation` alcança anúncios, apagar perfil e o resto; `support_ask` é pago.
  for (const tool of ['call_operation', 'support_ask']) {
    assert.ok(claude.args.join(' ').includes(`mcp__zernio__${tool}`), `Claude ${tool}`)
    assert.match(codex, new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }
  // Agendar continua entregue: é o que a pessoa instala a Zernio para fazer.
  assert.equal(excludeTools.includes('create_post'), false)

  const metodos = []
  const entrada = JSON.parse(fs.readFileSync(path.join(getBundledMcpCatalogDir(), 'zernio.json'), 'utf8'))
  const saude = await checkMcpHealth({
    server,
    saude: entrada.felixo.saude,
    fetchImpl: async (_url, { body }) => {
      metodos.push(JSON.parse(body).method)
      return new Response(null, { status: 401 })
    },
  })
  assert.equal(saude.precisaLogin, true)
  assert.deepEqual(metodos, ['initialize'])
})

test('Atlassian: nenhum agente recebe as portas de escrever e apagar, e o plugin de cada CLI não ganha um segundo', async () => {
  const { catalog, registry, userData } = montar()
  await catalog.preparar('atlassian')
  await catalog.concluir('atlassian')
  const [server] = registry.resolve(['atlassian'])
  assert.deepEqual([server.url, server.gravarNasClis, server.segredos], ['https://mcp.atlassian.com/v2/mcp', false, []])

  const claude = claudeInjection([server], 'sessao.json').args.join(' ')
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers.atlassian
  // `executeWrite` é por onde o link público e as permissões passam: barrar só pelo nome não fecharia.
  for (const tool of ['executeWrite', 'executeDestructive', 'enableConfluencePublicLink', 'replaceConfluenceContentPermissions']) {
    assert.ok(claude.includes(`mcp__atlassian__${tool}`), `Claude ${tool}`)
    assert.match(codex, new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }
  // Ler, buscar, criar e comentar continuam entregues.
  for (const tool of ['searchJiraIssuesUsingJql', 'getConfluenceContent', 'createJiraIssue', 'addOrEditJiraIssueComment', 'executeRead']) {
    assert.equal(excludeTools.includes(tool), false, tool)
  }

  const casa = path.join(userData, 'casa')
  const escrever = (arquivo, texto) => {
    fs.mkdirSync(path.dirname(path.join(casa, arquivo)), { recursive: true })
    fs.writeFileSync(path.join(casa, arquivo), texto)
  }
  const build = createMcpInjection({ registry, userData })
  const pedir = (providerId) => build({ ids: ['atlassian'], providerId, sessionId: 's', env: { USERPROFILE: casa } })
  for (const providerId of ['claude', 'codex', 'gemini']) assert.deepEqual(pedir(providerId).ignorados, [], providerId)
  // Cada CLI dá um nome ao mesmo servidor no plugin dela.
  escrever('.claude/settings.json', '{"enabledPlugins":{"atlassian@claude-plugins-official":true}}')
  escrever('.codex/config.toml', '[plugins."atlassian-rovo@openai-curated"]\nenabled = true\n')
  escrever('.gemini/extensions/atlassian-rovo-mcp-server/gemini-extension.json', '{}')
  for (const providerId of ['claude', 'codex', 'gemini']) {
    const injecao = pedir(providerId)
    assert.deepEqual([injecao.ignorados, injecao.args], [['atlassian'], []], providerId)
  }
})

test('Zapier: nenhum agente liga ação nova, o Claude pergunta antes de tudo e o teste não chama ferramenta', async () => {
  const { catalog, registry } = montar()
  await catalog.preparar('zapier')
  await catalog.concluir('zapier')
  const [server] = registry.resolve(['zapier'])
  assert.equal(server.url, 'https://mcp.zapier.com/api/v1/connect')
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual(server.segredos, [])
  // A edição por "Meus MCPs" não solta a confirmação.
  const { confirmarSempre, ...semCampo } = registry.list()[0]
  assert.equal((await registry.save(semCampo)).confirmarSempre, confirmarSempre)

  const claude = claudeInjection([server], 'sessao.json')
  assert.deepEqual(claude.perguntar, ['mcp__zapier__*'])
  const codex = codexInjection([server]).args.join(' ')
  const { excludeTools } = geminiServers([server]).mcpServers.zapier
  for (const tool of ['enable_zapier_action', 'auto_provision_mcp', 'write_code_action', 'create_workflow']) {
    assert.ok(claude.args.join(' ').includes(`mcp__zapier__${tool}`), `Claude ${tool}`)
    assert.match(codex, new RegExp(`disabled_tools=.*"${tool}"`), `Codex ${tool}`)
    assert.ok(excludeTools.includes(tool), `Gemini ${tool}`)
  }
  // Escrever continua entregue: é o que a pessoa instala o Zapier para fazer.
  assert.equal(excludeTools.includes('execute_zapier_write_action'), false)

  const metodos = []
  const entrada = JSON.parse(fs.readFileSync(path.join(getBundledMcpCatalogDir(), 'zapier.json'), 'utf8'))
  const saude = await checkMcpHealth({
    server,
    saude: entrada.felixo.saude,
    fetchImpl: async (_url, { body }) => {
      metodos.push(JSON.parse(body).method)
      return new Response(null, { status: 401 })
    },
  })
  assert.equal(saude.precisaLogin, true)
  assert.deepEqual(metodos, ['initialize'])
})

test('Supabase: só liga preso ao projeto colado, em só leitura, e sem o projeto nada é cadastrado', async () => {
  const testados = []
  const { catalog, registry, userData } = montar({ saude: async (server) => (testados.push(server.url), { ok: false, precisaLogin: true, message: 'login' }) })
  assert.deepEqual(await catalog.preparar('supabase'), { ok: true })
  await assert.rejects(catalog.testar('supabase'), /link do seu projeto/)
  for (const projeto of ['', 'meu projeto', 'https://exemplo.test/dashboard/project/abcdefghijklmnopqrst', 'abcdefghij&read_only=false', 'abcdefghijklmnopqrst&features=account']) {
    await assert.rejects(catalog.concluir('supabase', { projeto }), /link do seu projeto/, projeto)
  }
  assert.deepEqual(registry.list(), [])

  const link = '  https://supabase.com/dashboard/project/abcdefghijklmnopqrst/editor?skip_elicitations=execute_sql  '
  await catalog.testar('supabase', { projeto: link })
  await catalog.concluir('supabase', { projeto: link })
  const [server] = registry.resolve(['supabase'])
  const url = new URL(server.url)
  assert.equal(url.origin + url.pathname, 'https://mcp.supabase.com/mcp')
  assert.deepEqual(Object.fromEntries(url.searchParams), { features: 'database,docs,debugging,development', project_ref: 'abcdefghijklmnopqrst', read_only: 'true' })
  assert.deepEqual(testados, [server.url])
  assert.equal(server.gravarNasClis, false)
  assert.deepEqual([server.segredos, server.cabecalhos, server.ferramentasComConfirmacao], [[], {}, []])
  for (const nome of ['list_tables', 'execute_sql', 'get_advisors']) assert.ok(server.ferramentasLiberadas.includes(nome), nome)
  for (const nome of ['apply_migration', 'deploy_edge_function', 'create_project', 'create_branch']) assert.equal(server.ferramentasLiberadas.includes(nome), false, nome)
  // O endereço chega igual aos três agentes; no Codex o "&" vai escapado, que o cmd do Windows não lê.
  const injecao = createMcpInjection({ registry, userData })
  const claude = injecao({ ids: ['supabase'], providerId: 'claude', sessionId: 'c' })
  assert.equal(JSON.parse(fs.readFileSync(claude.args[1], 'utf8')).mcpServers.supabase.url, server.url)
  const codex = codexInjection([server]).args.find((arg) => arg.startsWith('mcp_servers.supabase.url='))
  assert.doesNotMatch(codex, /[&%]/)
  assert.equal(JSON.parse(codex.slice(codex.indexOf('=') + 1)), server.url)
  assert.equal(geminiServers([server]).mcpServers.supabase.url, server.url)
})

test('Supabase: liberar alterações vale com o sim no Claude, tira o SQL do Codex e do Gemini, e volta atrás na reinstalação', async () => {
  const { catalog, registry, userData } = montar()
  const projeto = 'abcdefghijklmnopqrst'
  const escrevem = ['execute_sql', 'apply_migration', 'deploy_edge_function']
  await catalog.preparar('supabase')
  await catalog.concluir('supabase', { projeto, alterar: true })
  const [server] = registry.resolve(['supabase'])
  const url = new URL(server.url)
  assert.deepEqual(Object.fromEntries(url.searchParams), { features: 'database,docs,debugging,development,functions', project_ref: projeto })
  assert.deepEqual(server.ferramentasComConfirmacao, escrevem)
  for (const nome of escrevem) assert.equal(server.ferramentasLiberadas.includes(nome), false, nome)
  assert.deepEqual(geminiServers([server]).mcpServers.supabase.includeTools, server.ferramentasLiberadas)
  const claude = createMcpInjection({ registry, userData })({ ids: ['supabase'], providerId: 'claude', sessionId: 'c' })
  assert.ok(claude.args.some((arg) => arg.startsWith('--plugin-dir=')))
  const trava = JSON.parse(fs.readFileSync(path.join(userData, 'mcp', 'travas', 'supabase', 'hooks', 'hooks.json'), 'utf8')).hooks.PreToolUse
  const decide = (tool) => trava.find((item) => new RegExp(item.matcher).test(`mcp__supabase__${tool}`))?.hooks[0].command.match(/"permissionDecision":"(\w+)"/)[1]
  for (const nome of escrevem) assert.equal(decide(nome), 'ask', nome)
  assert.equal(decide('list_tables'), undefined)
  assert.equal(decide('create_project'), 'deny')

  await catalog.preparar('supabase')
  await catalog.concluir('supabase', { projeto })
  const [depois] = registry.resolve(['supabase'])
  assert.equal(new URL(depois.url).searchParams.get('read_only'), 'true')
  assert.deepEqual(depois.ferramentasComConfirmacao, [])
  assert.ok(depois.ferramentasLiberadas.includes('execute_sql'))
})

test('REA: só baixa depois do aceite, não vai a todo agente e as três CLIs ficam sem o que executa o alvo', async () => {
  const { registry, catalog, chamadas, pastas } = montar()
  const { felixo } = catalog.list().find((item) => item.entrada.felixo.id === 'rea').entrada
  assert.equal(felixo.avancado, true)
  // As listas de ferramentas foram conferidas com a tabela de efeitos da 6.5.0: subiu a versão, revise as duas.
  assert.equal(felixo.instalacao.versao, '6.5.0')
  assert.match(felixo.instalacao.integridade, /^sha512-/)

  for (const aceite of [undefined, 0, 2]) await assert.rejects(catalog.preparar('rea', { aceite }), /aceite as regras/)
  assert.deepEqual(chamadas.instalar, [])

  assert.deepEqual(await catalog.preparar('rea', { aceite: 1 }), { ok: true })
  await catalog.testar('rea')
  const salvo = await catalog.concluir('rea', { emTodoAgente: true })
  assert.deepEqual([salvo.comando, salvo.args.at(-1)], ['node-do-app', 'mcp'])
  // ELECTRON_NO_ASAR: no Node do app o .asar vira pasta, e o REA precisa ler o arquivo que vai analisar.
  assert.deepEqual(salvo.env, { REA_MCP_INPUT_SCHEMA_PROFILE: 'compact', ELECTRON_NO_ASAR: '1', ELECTRON_RUN_AS_NODE: '1' })
  assert.deepEqual([salvo.emTodoAgente, salvo.gravarNasClis, salvo.prazoFerramentaSeg, salvo.aceite.versao], [false, false, 900, 1])
  assert.ok(!Number.isNaN(Date.parse(salvo.aceite.em)))
  assert.deepEqual(registry.resolve([]), [])

  // Editar em "Meus MCPs" (o formulário não conhece aceite nem prazo) não solta nada.
  const { id, nome, origem, transporte, comando, args, env } = salvo
  const editado = await registry.save({ id, nome, origem, transporte, comando, args, env, emTodoAgente: true, gravarNasClis: true })
  assert.deepEqual([editado.emTodoAgente, editado.gravarNasClis, editado.prazoFerramentaSeg, editado.aceite], [false, false, 900, salvo.aceite])

  const servidores = registry.resolve(['rea'])
  const claude = claudeInjection(servidores, 'sessao.json').args.find((arg) => arg.startsWith('--disallowedTools=')).split(/[=,]/)
  const codex = codexInjection(servidores).args
  const gemini = geminiServers(servidores).mcpServers.rea.excludeTools
  const noCodex = codex.find((arg) => arg.startsWith('mcp_servers.rea.disabled_tools='))
  for (const ferramenta of ['capture_process_scenario', 'capture_browser_scenario', 'start_frida_session', 'install_adb_package', 'push_adb_file']) {
    assert.ok(claude.includes(`mcp__rea__${ferramenta}`), `Claude: ${ferramenta}`)
    assert.ok(noCodex.includes(`"${ferramenta}"`), `Codex: ${ferramenta}`)
    assert.ok(gemini.includes(ferramenta), `Gemini: ${ferramenta}`)
  }
  assert.ok(codex.includes('mcp_servers.rea.tool_timeout_sec=900'))
  assert.ok(codex.includes('mcp_servers.rea.startup_timeout_sec=90'))

  await catalog.desinstalar('rea')
  assert.deepEqual(registry.list(), [])
  assert.equal(pastas().some((pasta) => pasta.startsWith('rea')), false)
})

test('a limpeza da abertura apaga sobra de instalação e preserva a que está em uso', async () => {
  const { catalog, userData, pastas } = montar()
  await catalog.preparar('obs')
  await catalog.concluir('obs', { segredos: SEGREDO })
  const raiz = path.join(userData, 'mcp', 'servidores')
  fs.mkdirSync(path.join(raiz, 'obs', '0.1.0-velha'), { recursive: true })
  fs.mkdirSync(path.join(raiz, 'orfao', '1.0.0-abc'), { recursive: true })
  await catalog.limpar()
  assert.equal(pastas().some((nome) => nome.includes('velha') || nome.includes('orfao')), false)
  assert.ok(pastas().some((nome) => nome.endsWith('obs-mcp')))
})

test('controle da tela: o agente abre o intermediário, sem as ferramentas de shell e fora das CLIs', async () => {
  const instalar = async ({ pasta, plano }) => ({ comando: path.join(pasta, 'Scripts', `${plano.comando}.exe`), args: plano.args, env: {} })
  const { catalog, registry } = montar({ instalar, platformName: 'win32' })
  assert.equal((await catalog.preparar('controle-da-tela')).ok, true)
  const server = await catalog.concluir('controle-da-tela')

  const [copia, programa, ...args] = server.args
  assert.equal(server.comando, process.execPath)
  assert.equal(path.basename(copia), 'tela-mcp.cjs')
  assert.equal(fs.existsSync(copia), true)
  assert.equal(path.basename(programa), 'windows-mcp.exe')
  assert.deepEqual(args, ['serve', '--transport', 'stdio'])
  assert.equal(server.env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(server.env.ANONYMIZED_TELEMETRY, 'false')
  assert.equal(server.gravarNasClis, false)
  const resolvido = registry.resolve(['controle-da-tela'])
  assert.match(claudeInjection(resolvido, 'x.json').args.at(-1), /mcp__controle-da-tela__PowerShell,/)
  assert.ok(codexInjection(resolvido).args.join(' ').includes('mcp_servers.controle-da-tela.disabled_tools='))
  assert.ok(geminiServers(resolvido).mcpServers['controle-da-tela'].excludeTools.includes('Registry'))
})

test('entrada sem servidor aparece na vitrine e não é instalável', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-v2-'))
  const catalogDir = path.join(userData, 'catalogo')
  fs.mkdirSync(catalogDir)
  fs.writeFileSync(
    path.join(catalogDir, 'raspador.json'),
    JSON.stringify({
      name: 'io.felixo/raspador',
      description: 'Recusado.',
      version: '1',
      websiteUrl: 'https://exemplo.org',
      felixo: { schemaVersao: 2, id: 'raspador', tipo: 'recusado', motivo: 'Os termos proíbem.', nome: 'Raspador', categoria: 'dados', origem: { oficial: false, licenca: 'x', mantenedor: 'x' }, verificadoEm: '2026-11-30', fontes: ['https://exemplo.org'] },
    }),
  )
  const catalog = createMcpCatalog({ catalogDir, userData, registry: createMcpRegistry({ userData, safeStorage }), installers: {}, health: async () => ({}) })
  assert.deepEqual(catalog.list().map((item) => [item.entrada.felixo.tipo, item.compativel]), [['recusado', true]])
  await assert.rejects(catalog.preparar('raspador'), /não é um servidor/)
})

test('wheel só instala com o SHA-256 certo, sobre a árvore travada e sem resolver dependências', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-wheel-'))
  const conteudo = Buffer.from('wheel falso')
  const sha256 = require('node:crypto').createHash('sha256').update(conteudo).digest('hex')
  const comandos = []
  const { wheel } = createMcpInstallers({
    userData: pasta,
    platformName: 'linux',
    fetchImpl: async () => new Response(conteudo),
    uv: {
      run: async (args) => {
        comandos.push(args.join(' '))
        if (args.includes('--no-deps')) {
          fs.mkdirSync(path.join(pasta, 'ambiente', 'bin'), { recursive: true })
          fs.writeFileSync(path.join(pasta, 'ambiente', 'bin', 'coisa'), 'x')
        }
        return { ok: true }
      },
    },
  })
  const plano = { pacote: 'https://exemplo.org/coisa-1.0-py3-none-any.whl', comando: 'coisa', python: '3.12', arvoreTravada: 'lock.txt', sha256: '0'.repeat(64) }
  await assert.rejects(wheel({ plano, pasta, catalogDir: pasta }), /SHA-256/)
  assert.deepEqual(comandos, [])
  const instalado = await wheel({ plano: { ...plano, sha256 }, pasta, catalogDir: pasta })
  assert.equal(instalado.comando, path.join(pasta, 'ambiente', 'bin', 'coisa'))
  assert.match(comandos[1], /--require-hashes.*lock\.txt/)
  assert.match(comandos[2], /--no-deps .*coisa-1\.0-py3-none-any\.whl$/)

  // Código-fonte de um commit: é montado com o que a árvore travada trouxe, sem baixar ferramenta nenhuma por fora.
  const fonte = `https://github.com/dono/coisa/archive/${'a'.repeat(40)}.tar.gz`
  await wheel({ plano: { ...plano, pacote: fonte, sha256 }, pasta, catalogDir: pasta })
  // Sem o cache, que é de todos os MCPs em Python: desinstalar não deixa cópia deste pacote lá.
  assert.match(comandos[5], /--no-cache .*--no-deps --no-build-isolation .*a{40}\.tar\.gz$/)
})

test('mcpb: confere o SHA-256, instala a árvore travada, abre o zip pelo Python do ambiente e roda como módulo', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-mcpb-'))
  const conteudo = Buffer.from('mcpb falso')
  const sha256 = require('node:crypto').createHash('sha256').update(conteudo).digest('hex')
  const comandos = []
  const python = path.join(pasta, 'ambiente', 'bin', 'python')
  const { mcpb } = createMcpInstallers({
    userData: pasta,
    platformName: 'linux',
    fetchImpl: async () => new Response(conteudo),
    uv: { run: async (args) => (comandos.push(args.join(' ')), { ok: true }) },
    runCommand: async ({ command, args }) => {
      comandos.push([command, ...args].join(' '))
      fs.mkdirSync(path.join(args.at(-1), 'blmcp'), { recursive: true })
      fs.writeFileSync(path.join(args.at(-1), 'blmcp', '__main__.py'), 'x')
      return { ok: true, output: '' }
    },
  })
  const plano = { pacote: 'https://exemplo.org/coisa-1.0.mcpb', comando: 'blmcp', python: '3.12', arvoreTravada: 'lock.txt', sha256: '0'.repeat(64) }
  await assert.rejects(mcpb({ plano, pasta, catalogDir: pasta }), /SHA-256/)
  assert.deepEqual(comandos, [])
  const instalado = await mcpb({ plano: { ...plano, sha256 }, pasta, catalogDir: pasta })
  assert.deepEqual(instalado, { comando: python, args: ['-P', '-m', 'blmcp'], env: { PYTHONPATH: path.join(pasta, 'codigo') } })
  assert.match(comandos[1], /--require-hashes.*lock\.txt/)
  assert.match(comandos[2], /python -I -m zipfile -e .*coisa-1\.0\.mcpb .*codigo$/)
})

test('Blender: a comunidade nasce com o modo seguro e sem telemetria; o oficial, sem as ferramentas que executam script', async () => {
  const { userData, registry, chamadas } = montar()
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: Object.fromEntries(['pypi', 'mcpb'].map((tipo) => [tipo, async (pedido) => (chamadas.instalar.push(pedido), { comando: path.join(pedido.pasta, 'programa'), args: [], env: {} })])),
    health: async () => ({ ok: true }),
  })
  for (const id of ['blender', 'blender-oficial']) {
    assert.deepEqual(await catalog.preparar(id), { ok: true })
    await catalog.concluir(id, {})
  }
  // O nome `blender-mcp` no PyPI é o pacote antigo da comunidade: nenhuma variante o instala.
  assert.deepEqual(chamadas.instalar.map(({ plano }) => plano.pacote.split('/').at(-1)), ['mcp-for-blender', 'blender-1.0.3.mcpb'])
  const [comunidade, oficial] = registry.resolve(['blender', 'blender-oficial'])
  assert.deepEqual(comunidade.env, { BLENDER_MCP_SAFE_MODE: '1', DISABLE_TELEMETRY: 'true', BLENDER_HOST: '127.0.0.1', BLENDER_PORT: '9876' })
  assert.deepEqual(comunidade.ferramentasForaDaSessao, [])
  assert.deepEqual(oficial.env, { BLENDER_MCP_HOST: '127.0.0.1', BLENDER_MCP_PORT: '9877' })
  assert.deepEqual(oficial.ferramentasForaDaSessao, ['execute_blender_code', 'execute_blender_code_for_cli'])
  assert.equal(oficial.gravarNasClis, false)
})

test('falha de rede é repetida; persistindo, a mensagem sai em português; erro permanente não repete', async () => {
  const dns = { ok: false, message: 'Não foi possível instalar obs-mcp 0.2.0.', output: 'cause: dns error\ncause: error resolving DNS' }
  const montarUv = (respostas) => {
    const chamadas = []
    return {
      chamadas,
      uv: {
        run: async (args) => {
          chamadas.push(args[0])
          const resposta = respostas.shift() ?? { ok: true }
          if (resposta instanceof Error) throw resposta
          return resposta
        },
      },
    }
  }
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-rede-'))
  const plano = { pacote: 'x', versao: '1', comando: 'x', python: '3.12', arvoreTravada: 'l.txt' }
  fs.mkdirSync(path.join(pasta, 'bin'))
  fs.writeFileSync(path.join(pasta, 'bin', 'x'), 'x')
  const instalar = (uv, avisos) =>
    createMcpInstallers({ userData: pasta, uv, platformName: 'linux', sleep: async () => {} }).pypi({ plano, pasta, catalogDir: pasta, onLog: (t) => avisos.push(t) })

  // Uma falha no download do uv (lançada) e uma de DNS no pip: as duas repetem e passam.
  const passageira = montarUv([Object.assign(new Error('Não foi possível baixar o uv.'), { cause: new Error('fetch failed') }), { ok: true }, dns, { ok: true }])
  const avisos = []
  await instalar(passageira.uv, avisos)
  assert.deepEqual(passageira.chamadas, ['venv', 'venv', 'pip', 'pip'])
  assert.equal(avisos.filter((t) => /A rede falhou; tentativa 2 de 3/.test(t)).length, 2)

  const insistente = montarUv([{ ok: true }, dns, dns, dns])
  await assert.rejects(instalar(insistente.uv, []), /A internet falhou durante a instalação.*proxy/)
  assert.equal(insistente.chamadas.length, 4)

  const permanente = montarUv([{ ok: false, message: 'Não foi possível preparar o Python 3.12.', output: 'No interpreter found' }])
  await assert.rejects(instalar(permanente.uv, []), /preparar o Python 3.12. No interpreter found/)
  assert.equal(permanente.chamadas.length, 1)
})

test('entrada com um arquivo por processador instala o do sistema e do processador deste computador', async () => {
  const entrada = JSON.parse(fs.readFileSync(path.join(getBundledMcpCatalogDir(), 'github.json'), 'utf8')).felixo.instalacao
  for (const [platformName, arch] of [['win32', 'x64'], ['win32', 'arm64'], ['darwin', 'arm64'], ['linux', 'x64']]) {
    const { catalog, chamadas } = montar({ platformName, arch })
    assert.deepEqual(await catalog.preparar('github'), { ok: true })
    const alvo = entrada.porSistema[`${platformName}-${arch}`]
    assert.deepEqual([chamadas.instalar[0].plano.pacote, chamadas.instalar[0].plano.sha256], [alvo.pacote, alvo.sha256])
    assert.equal(chamadas.instalar[0].plano.versao, '2.4.1')
  }
})

test('processador sem arquivo na entrada é recusado antes de baixar qualquer coisa', async () => {
  const { catalog, chamadas } = montar({ platformName: 'win32', arch: 'ia32' })
  await assert.rejects(catalog.preparar('github'), /não tem versão para o processador ia32/)
  assert.equal(chamadas.instalar.length, 0)
})
