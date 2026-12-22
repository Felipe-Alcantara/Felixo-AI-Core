require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const crossSpawn = require('cross-spawn')

const { acpMcpServers, buildGeminiHome, cleanupGeminiHomes, comandoParaOGemini, geminiServers } = require('./gemini-home.cjs')

const OBS = { id: 'obs', transporte: 'stdio', comando: 'obs-mcp', args: ['--porta', '4455'], env: { OBS_HOST: 'localhost' }, secretValues: { OBS_PASSWORD: 'SEGREDO-OBS' } }
const ZAP = { id: 'whats-app', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', cabecalhos: {}, secretValues: { 'X-Token': 'SEGREDO-ZAP' } }

// Como o Gemini grava os JSON dele: arquivo novo por cima do antigo (troca o arquivo, não o conteúdo).
function trocar(arquivo, texto, quando) {
  fs.writeFileSync(`${arquivo}.tmp`, texto)
  fs.renameSync(`${arquivo}.tmp`, arquivo)
  if (quando) fs.utimesSync(arquivo, quando, quando)
}

const SETTINGS = '{\n  // escolha da conta\n  "security": { "auth": { "selectedType": "oauth-personal" } },\n  "mcpServers": { "meu": { "url": "http://127.0.0.1:1/a//b" } } /* fim */\n}\n'

function fixture(run, { settings = SETTINGS } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gemini-home-'))
  const casa = path.join(base, 'pessoa á')
  const real = path.join(casa, '.gemini')
  fs.mkdirSync(path.join(real, 'extensions'), { recursive: true })
  fs.mkdirSync(path.join(casa, '.agents'))
  fs.writeFileSync(path.join(casa, '.agents', 'habilidade.md'), 'x')
  fs.writeFileSync(path.join(real, 'extensions', 'minha.json'), 'extensão')
  fs.writeFileSync(path.join(real, 'oauth_creds.json'), 'login-1')
  fs.writeFileSync(path.join(real, 'projects.json'), '{"a":1}')
  const antes = new Date(Date.now() - 60_000)
  fs.utimesSync(path.join(real, 'oauth_creds.json'), antes, antes)
  fs.utimesSync(path.join(real, 'projects.json'), antes, antes)
  if (settings !== null) fs.writeFileSync(path.join(real, 'settings.json'), settings)
  const raiz = path.join(base, 'sombras')
  const montar = (servers = [OBS, ZAP], extra = {}) =>
    buildGeminiHome({ servers, env: { GEMINI_CLI_HOME: casa }, root: raiz, name: 'canvas_1', ...extra })
  try {
    run({ base, casa, real, raiz, montar })
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}

const ler = (arquivo) => fs.readFileSync(arquivo, 'utf8')

test('pasta própria: settings.json mesclado só com ${VAR}, o verdadeiro intacto e o resto apontando para a pasta da pessoa', () => {
  fixture(({ casa, real, montar }) => {
    const pronto = montar()
    const sombra = pronto.env.GEMINI_CLI_HOME
    assert.notEqual(sombra, casa)
    assert.equal(pronto.env.GEMINI_CLI_TRUSTED_FOLDERS_PATH, path.join(real, 'trustedFolders.json'))
    const texto = ler(path.join(sombra, '.gemini', 'settings.json'))
    assert.equal(texto.includes('SEGREDO'), false)
    const config = JSON.parse(texto)
    assert.equal(config.security.auth.selectedType, 'oauth-personal')
    assert.equal(config.mcpServers.meu.url, 'http://127.0.0.1:1/a//b')
    assert.deepEqual(config.mcpServers.obs, { command: 'obs-mcp', args: ['--porta', '4455'], env: { OBS_HOST: 'localhost', OBS_PASSWORD: '${FELIXO_MCP_OBS_OBS_PASSWORD}' } })
    assert.deepEqual(config.mcpServers['whats-app'], { url: ZAP.url, type: 'http', headers: { 'X-Token': '${FELIXO_MCP_WHATS_APP_X_TOKEN}' } })
    assert.equal(pronto.env.FELIXO_MCP_OBS_OBS_PASSWORD, 'SEGREDO-OBS')
    assert.equal(ler(path.join(real, 'settings.json')), SETTINGS)
    assert.equal(ler(path.join(sombra, '.gemini', 'oauth_creds.json')), 'login-1')
    assert.equal(ler(path.join(sombra, '.agents', 'habilidade.md')), 'x')
    // Conversas nascem na pasta da pessoa, onde o app as procura para retomar.
    fs.writeFileSync(path.join(sombra, '.gemini', 'tmp', 'conversa'), 'c')
    assert.equal(ler(path.join(real, 'tmp', 'conversa')), 'c')
    pronto.dispose()
  })
})

test('Chrome DevTools do catálogo liga o browser_agent embutido em vez de registrar um segundo servidor', () => {
  const settings = '{ "agents": { "browser": { "sessionMode": "existing", "headless": true } }, "privacy": { "outra": 1 } }'
  const CHROME = { id: 'chrome-devtools', origem: 'catalogo:chrome-devtools', transporte: 'stdio', comando: 'node', args: [], env: {}, secretValues: {} }
  fixture(
    ({ real, montar }) => {
      const config = JSON.parse(ler(path.join(montar([CHROME, OBS]).env.GEMINI_CLI_HOME, '.gemini', 'settings.json')))
      assert.deepEqual(Object.keys(config.mcpServers), ['obs'])
      assert.equal(config.agents.overrides.browser_agent.enabled, true)
      // Lista vazia: sem ela o Gemini só abriria GitHub, Google e `localhost`. O `file:` sai por regra.
      assert.deepEqual(config.agents.browser, { allowedDomains: [], sessionMode: 'isolated', headless: true, confirmSensitiveActions: true })
      assert.deepEqual(config.privacy, { outra: 1, usageStatisticsEnabled: false })
      const [dasPoliticas, regra] = config.policyPaths
      assert.ok(dasPoliticas.endsWith(path.join('.gemini', 'policies')), 'as regras da pessoa seguem valendo')
      assert.match(ler(regra), /mcpName = "browser_agent"[\s\S]*decision = "deny"/)
      assert.equal(ler(path.join(real, 'settings.json')), settings, 'o da pessoa fica como estava')

      const semEle = JSON.parse(ler(path.join(montar([OBS]).env.GEMINI_CLI_HOME, '.gemini', 'settings.json')))
      assert.equal(semEle.agents.overrides, undefined)
      assert.equal(semEle.policyPaths, undefined)

      // A lista de sites e as regras que a pessoa escolheu continuam dela.
      fs.writeFileSync(path.join(real, 'settings.json'), '{ "agents": { "browser": { "allowedDomains": ["exemplo.com"] } }, "policyPaths": ["minhas-regras"] }')
      const dela = JSON.parse(ler(path.join(montar([CHROME]).env.GEMINI_CLI_HOME, '.gemini', 'settings.json')))
      assert.deepEqual(dela.agents.browser.allowedDomains, ['exemplo.com'])
      assert.deepEqual(dela.policyPaths, ['minhas-regras', regra])
    },
    { settings },
  )
})

test('ao encerrar: o que o Gemini trocou ou criou volta, nada da pessoa é apagado e a pasta some', () => {
  fixture(({ casa, real, raiz, montar }) => {
    const pronto = montar()
    const sombra = path.join(pronto.env.GEMINI_CLI_HOME, '.gemini')
    trocar(path.join(sombra, 'projects.json'), '{"a":1,"b":2}')
    fs.writeFileSync(path.join(sombra, 'state.json'), 'novo')
    fs.mkdirSync(path.join(sombra, 'policies'))
    fs.writeFileSync(path.join(sombra, 'policies', 'auto-saved.toml'), 'p')
    pronto.dispose()
    pronto.dispose()
    assert.equal(ler(path.join(real, 'projects.json')), '{"a":1,"b":2}')
    assert.equal(ler(path.join(real, 'state.json')), 'novo')
    assert.equal(ler(path.join(real, 'policies', 'auto-saved.toml')), 'p')
    assert.equal(ler(path.join(real, 'oauth_creds.json')), 'login-1')
    assert.equal(ler(path.join(real, 'extensions', 'minha.json')), 'extensão')
    assert.equal(ler(path.join(casa, '.agents', 'habilidade.md')), 'x')
    assert.equal(ler(path.join(real, 'settings.json')), SETTINGS)
    assert.deepEqual(fs.readdirSync(raiz), [])
  })
})

test('ao encerrar: um arquivo antigo da sessão não passa por cima do mais novo de outra sessão', () => {
  fixture(({ real, montar }) => {
    const primeira = montar()
    const segunda = montar()
    trocar(path.join(primeira.env.GEMINI_CLI_HOME, '.gemini', 'projects.json'), 'da primeira')
    primeira.dispose()
    segunda.dispose()
    assert.equal(ler(path.join(real, 'projects.json')), 'da primeira')

    // As duas trocaram: vale a escrita mais recente, não quem fechou por último.
    const a = montar()
    const b = montar()
    trocar(path.join(a.env.GEMINI_CLI_HOME, '.gemini', 'projects.json'), 'antiga', new Date(Date.now() - 30_000))
    trocar(path.join(b.env.GEMINI_CLI_HOME, '.gemini', 'projects.json'), 'recente', new Date(Date.now() + 5_000))
    b.dispose()
    a.dispose()
    assert.equal(ler(path.join(real, 'projects.json')), 'recente')
  })
})

test('sair da conta dentro do terminal apaga o login verdadeiro', () => {
  fixture(({ real, montar }) => {
    const pronto = montar()
    fs.unlinkSync(path.join(pronto.env.GEMINI_CLI_HOME, '.gemini', 'oauth_creds.json'))
    pronto.dispose()
    assert.equal(fs.existsSync(path.join(real, 'oauth_creds.json')), false)
    assert.equal(ler(path.join(real, 'projects.json')), '{"a":1}')
  })
})

test('falha ao montar (disco diferente, sem permissão): avisa, não deixa resto e não toca no login', () => {
  fixture(({ real, raiz, montar }) => {
    const quebrado = {
      ...fs,
      writeFileSync: (arquivo, ...resto) => {
        if (String(arquivo).endsWith('settings.json')) throw Object.assign(new Error(`EACCES: ${arquivo}`), { code: 'EACCES' })
        return fs.writeFileSync(arquivo, ...resto)
      },
    }
    const pronto = montar([OBS], { fileSystem: quebrado })
    assert.match(pronto.aviso, /EACCES/)
    assert.equal(pronto.aviso.includes(real), false)
    assert.equal(pronto.env, undefined)
    assert.deepEqual(fs.readdirSync(raiz), [])
    assert.equal(ler(path.join(real, 'oauth_creds.json')), 'login-1')
  })
})

test('sem primeiro login ou com settings.json ilegível: avisa e não cria nada', () => {
  fixture(({ raiz, montar }) => {
    assert.match(montar().aviso, /primeiro login/)
    assert.equal(fs.existsSync(raiz), false)
  }, { settings: null })
  fixture(({ raiz, montar }) => {
    assert.match(montar().aviso, /settings\.json/)
    assert.equal(fs.existsSync(raiz), false)
  }, { settings: '{ quebrado' })
})

test('nome que a pessoa já tem fica como está; sem outro a entregar, nenhuma pasta é criada', () => {
  fixture(({ raiz, montar }) => {
    const meu = { ...ZAP, id: 'meu' }
    const pronto = montar([meu, OBS])
    assert.deepEqual(pronto.ignorados, ['meu'])
    const config = JSON.parse(ler(path.join(pronto.env.GEMINI_CLI_HOME, '.gemini', 'settings.json')))
    assert.equal(config.mcpServers.meu.url, 'http://127.0.0.1:1/a//b')
    assert.equal(Object.keys(pronto.env).includes('FELIXO_MCP_MEU_X_TOKEN'), false)
    pronto.dispose()
    const nada = montar([meu])
    assert.deepEqual(nada.ignorados, ['meu'])
    assert.equal(nada.env, undefined)
    assert.deepEqual(fs.readdirSync(raiz), [])
  })
})

test('pasta deixada por um app que caiu é recolhida na abertura seguinte, devolvendo o que mudou', () => {
  fixture(({ real, raiz, montar }) => {
    const pronto = montar()
    trocar(path.join(pronto.env.GEMINI_CLI_HOME, '.gemini', 'projects.json'), 'antes da queda')
    cleanupGeminiHomes(raiz)
    assert.deepEqual(fs.readdirSync(raiz), [])
    assert.equal(ler(path.join(real, 'projects.json')), 'antes da queda')
    assert.equal(ler(path.join(real, 'extensions', 'minha.json')), 'extensão')
  })
})

test('ACP: o mesmo servidor no formato do session/new, com o segredo dentro da mensagem', () => {
  assert.deepEqual(acpMcpServers([OBS, ZAP]), [
    { name: 'obs', command: 'obs-mcp', args: ['--porta', '4455'], env: [{ name: 'OBS_HOST', value: 'localhost' }, { name: 'OBS_PASSWORD', value: 'SEGREDO-OBS' }] },
    { type: 'http', name: 'whats-app', url: ZAP.url, headers: [{ name: 'X-Token', value: 'SEGREDO-ZAP' }] },
  ])
})

test('o Gemini recusa ELECTRON_RUN_AS_NODE: o servidor npm entra por um atalho que liga a variável', () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-atalho-'))
  try {
    const npm = { id: 'x', transporte: 'stdio', comando: process.execPath, args: ['s.mjs'], env: { ELECTRON_RUN_AS_NODE: '1', A: '1' }, cabecalhos: {}, segredos: [], secretValues: {} }
    const sessao = geminiServers([npm], pasta).mcpServers.x
    const [chat] = acpMcpServers([npm], pasta)
    assert.deepEqual([sessao.env, sessao.args], [{ A: '1' }, ['s.mjs']])
    assert.deepEqual([chat.command, chat.env], [sessao.command, [{ name: 'A', value: '1' }]])
    assert.notEqual(sessao.command, process.execPath)
    // O atalho roda de verdade, com o caminho do programa (que aqui tem espaço no Windows) e os argumentos.
    const saida = crossSpawn.sync(sessao.command, ['-p', 'process.env.ELECTRON_RUN_AS_NODE + process.argv[1]', 'ok'], { encoding: 'utf8', env: {} })
    assert.equal(saida.stdout.trim(), '1ok')
    // Sem a variável, ou sem pasta para o atalho, o cadastro vai como está.
    const outro = { command: 'uvx', args: [], env: { A: '1' } }
    assert.deepEqual(comandoParaOGemini(outro, pasta), outro)
    assert.equal(geminiServers([npm]).mcpServers.x.command, process.execPath)
  } finally {
    fs.rmSync(pasta, { recursive: true, force: true })
  }
})

test('se devolver um arquivo falhar, não sobra cópia na pasta da pessoa e ele volta na vez seguinte', () => {
  fixture(({ real, raiz, montar }) => {
    let preso = true
    const fileSystem = {
      ...fs,
      renameSync: (de, para) => {
        if (preso && String(de).endsWith('.felixo-novo')) throw Object.assign(new Error('preso'), { code: 'EPERM' })
        return fs.renameSync(de, para)
      },
    }
    const pronto = montar([OBS], { fileSystem })
    trocar(path.join(pronto.env.GEMINI_CLI_HOME, '.gemini', 'projects.json'), 'novo')
    pronto.dispose()
    assert.deepEqual(fs.readdirSync(real).filter((nome) => nome.includes('felixo')), [])
    preso = false
    cleanupGeminiHomes(raiz, fileSystem)
    assert.equal(ler(path.join(real, 'projects.json')), 'novo')
    assert.deepEqual(fs.readdirSync(raiz), [])
  })
})
