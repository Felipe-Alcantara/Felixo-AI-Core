require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const toml = require('smol-toml')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createCliSync, cliSyncTarget } = require('./cli-sync.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const OBS = { id: 'obs', transporte: 'stdio', comando: 'C:\\Programas\\x y\\obs-mcp.exe', args: ['--porta', '4455'], env: { OBS_HOST: 'localhost' }, segredos: ['OBS_PASSWORD'], gravarNasClis: true }
const ZAP = { id: 'zap', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', segredos: ['X-Token'], gravarNasClis: true }

const CLAUDE = '{\n  "numStartups": 3,\n  "mcpServers": {\n    "meu": { "type": "http", "url": "http://127.0.0.1:1/mcp" }\n  }\n}\n'
const CODEX = '# minha configuração\nmodel = "x"\n\n[mcp_servers.meu]\nurl = "http://127.0.0.1:1/mcp"\n\n[projects."C:\\\\p"]\ntrust_level = "trusted"\n'
const GEMINI = '{\n  "security": { "auth": { "selectedType": "oauth-personal" } }\n}\n'

async function fixture(run, { claude = CLAUDE, codex = CODEX, gemini = GEMINI } = {}) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cli-sync-'))
  const home = path.join(base, 'pessoa á')
  const arquivos = {
    claude: path.join(home, '.claude.json'),
    codex: path.join(home, '.codex', 'config.toml'),
    gemini: path.join(home, '.gemini', 'settings.json'),
  }
  for (const [cli, texto] of Object.entries({ claude, codex, gemini })) {
    if (texto === null) continue
    fs.mkdirSync(path.dirname(arquivos[cli]), { recursive: true })
    fs.writeFileSync(arquivos[cli], texto)
  }
  fs.mkdirSync(home, { recursive: true })
  const userData = path.join(base, 'app')
  const registry = createMcpRegistry({ userData, safeStorage })
  const montar = (extra = {}) => createCliSync({ registry, userData, home, ...extra })
  try {
    await run({ base, home, arquivos, registry, userData, montar, sync: montar() })
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}

const ler = (arquivo) => fs.readFileSync(arquivo, 'utf8')
const json = (arquivo) => JSON.parse(ler(arquivo))
// O leitor de TOML devolve objetos sem protótipo.
const codex = (arquivo) => JSON.parse(JSON.stringify(toml.parse(ler(arquivo))))

test('grava nas três CLIs do login do sistema, com a senha em texto e sem mexer no resto', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(OBS, { OBS_PASSWORD: 'SEGREDO-OBS' })
    await registry.save(ZAP, { 'X-Token': 'SEGREDO-ZAP' })
    const status = sync.sync()
    assert.deepEqual(status.obs, { claude: 'gravado', codex: 'gravado', gemini: 'gravado' })
    assert.deepEqual(status.zap, { claude: 'gravado', codex: 'gravado', gemini: 'gravado' })

    const claude = json(arquivos.claude)
    assert.equal(claude.numStartups, 3)
    assert.equal(claude.mcpServers.meu.url, 'http://127.0.0.1:1/mcp')
    assert.deepEqual(claude.mcpServers.obs, { type: 'stdio', command: OBS.comando, args: OBS.args, env: { OBS_HOST: 'localhost', OBS_PASSWORD: 'SEGREDO-OBS' } })
    assert.deepEqual(claude.mcpServers.zap, { type: 'http', url: ZAP.url, headers: { 'X-Token': 'SEGREDO-ZAP' } })

    assert.equal(ler(arquivos.codex).startsWith(CODEX), true)
    const tabela = codex(arquivos.codex).mcp_servers
    assert.deepEqual(tabela.obs, { command: OBS.comando, args: OBS.args, env: { OBS_HOST: 'localhost', OBS_PASSWORD: 'SEGREDO-OBS' } })
    assert.deepEqual(tabela.zap, { url: ZAP.url, http_headers: { 'X-Token': 'SEGREDO-ZAP' } })

    const gemini = json(arquivos.gemini)
    assert.equal(gemini.security.auth.selectedType, 'oauth-personal')
    assert.deepEqual(gemini.mcpServers.zap, { url: ZAP.url, type: 'http', headers: { 'X-Token': 'SEGREDO-ZAP' } })
  })
})

test('sem MCP cadastrado nenhum arquivo é tocado', async () => {
  await fixture(({ arquivos, sync }) => {
    assert.deepEqual(sync.sync(), {})
    assert.equal(ler(arquivos.claude), CLAUDE)
    assert.equal(ler(arquivos.codex), CODEX)
    assert.equal(ler(arquivos.gemini), GEMINI)
  })
})

test('remover no app tira só o que o app gravou, e o config.toml volta ao que era', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(OBS, { OBS_PASSWORD: 's' })
    await registry.save(ZAP, { 'X-Token': 't' })
    sync.sync()
    await registry.remove('obs')
    await registry.remove('zap')
    assert.deepEqual(sync.sync(), {})
    assert.equal(ler(arquivos.codex), CODEX)
    assert.deepEqual(json(arquivos.claude), JSON.parse(CLAUDE))
    assert.deepEqual(json(arquivos.gemini), JSON.parse(GEMINI))
  })
})

test('mudança no cadastro regrava a entrada do app', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 'antigo' })
    sync.sync()
    await registry.save(ZAP, { 'X-Token': 'novo' })
    assert.equal(sync.sync().zap.codex, 'gravado')
    assert.equal(codex(arquivos.codex).mcp_servers.zap.http_headers['X-Token'], 'novo')
    assert.equal(json(arquivos.claude).mcpServers.zap.headers['X-Token'], 'novo')
    assert.equal(ler(arquivos.codex).startsWith(CODEX), true)
  })
})

test('nunca sobrescreve: nome que a pessoa já tem, ou o mesmo destino com outro nome', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save({ id: 'meu', transporte: 'http', url: 'http://127.0.0.1:9/outro', gravarNasClis: true })
    await registry.save({ id: 'copia', transporte: 'http', url: 'http://127.0.0.1:1/mcp', gravarNasClis: true })
    const status = sync.sync()
    assert.deepEqual([status.meu.claude, status.meu.codex], ['da-pessoa', 'da-pessoa'])
    assert.deepEqual([status.copia.claude, status.copia.codex], ['ja-existe', 'ja-existe'])
    assert.equal(ler(arquivos.claude), CLAUDE)
    assert.equal(ler(arquivos.codex), CODEX)
    await registry.remove('meu')
    sync.sync()
    assert.equal(json(arquivos.claude).mcpServers.meu.url, 'http://127.0.0.1:1/mcp')
    assert.equal(codex(arquivos.codex).mcp_servers.meu.url, 'http://127.0.0.1:1/mcp')
  })
})

test('entrada que a pessoa editou passa a ser dela: nem regrava nem apaga', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    sync.sync()
    const claude = json(arquivos.claude)
    claude.mcpServers.zap.url = 'http://127.0.0.1:8000/editado'
    fs.writeFileSync(arquivos.claude, JSON.stringify(claude))
    await registry.save({ ...ZAP, url: 'http://127.0.0.1:8001/mcp' }, {})
    assert.equal(sync.sync().zap.claude, 'da-pessoa')
    await registry.remove('zap')
    sync.sync()
    assert.equal(json(arquivos.claude).mcpServers.zap.url, 'http://127.0.0.1:8000/editado')
    assert.equal(codex(arquivos.codex).mcp_servers.zap, undefined)
  })
})

test('entrada que a pessoa apagou na CLI não volta até o cadastro mudar', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    sync.sync()
    fs.writeFileSync(arquivos.codex, CODEX)
    assert.equal(sync.sync().zap.codex, 'removido-na-cli')
    assert.equal(ler(arquivos.codex), CODEX)
    await registry.save(ZAP, { 'X-Token': 'novo' })
    assert.equal(sync.sync().zap.codex, 'gravado')
  })
})

test('CLI nunca usada, arquivo ilegível e settings do Gemini com comentários ficam como estão', async () => {
  const comentado = '{\n  // meu\n  "ui": {}\n}\n'
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    assert.deepEqual(sync.sync().zap, { claude: 'sem-cli', codex: 'ilegivel', gemini: 'tem-comentarios' })
    assert.equal(fs.existsSync(arquivos.claude), false)
    assert.equal(ler(arquivos.codex), '[quebrado')
    assert.equal(ler(arquivos.gemini), comentado)
  }, { claude: null, codex: '[quebrado', gemini: comentado })
})

test('config.toml em que acrescentar uma tabela quebraria o arquivo não é escrito', async () => {
  const inline = 'mcp_servers = { meu = { url = "http://127.0.0.1:1/mcp" } }\n'
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    assert.equal(sync.sync().zap.codex, 'erro')
    assert.equal(ler(arquivos.codex), inline)
  }, { codex: inline })
})

test('sem o segredo obrigatório nada é gravado', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP)
    assert.equal(sync.sync().zap.claude, 'falta-segredo')
    assert.equal(ler(arquivos.claude), CLAUDE)
  })
})

test('a CLI que grava no meio da escrita não perde o que escreveu', async () => {
  await fixture(async ({ arquivos, registry, montar }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    let interferiu = false
    const fileSystem = {
      ...fs,
      writeFileSync: (arquivo, ...resto) => {
        fs.writeFileSync(arquivo, ...resto)
        if (!interferiu && String(arquivo).includes('.claude.json')) {
          interferiu = true
          fs.writeFileSync(arquivos.claude, JSON.stringify({ numStartups: 4 }))
        }
      },
    }
    assert.equal(montar({ fileSystem }).sync().zap.claude, 'gravado')
    const claude = json(arquivos.claude)
    assert.equal(claude.numStartups, 4)
    assert.equal(claude.mcpServers.zap.url, ZAP.url)
    assert.deepEqual(fs.readdirSync(path.dirname(arquivos.claude)).filter((nome) => nome.includes('felixo')), [])
  })
})

test('owned: só o que o app gravou, intacto, e só no arquivo que o terminal vai ler', async () => {
  await fixture(async ({ base, arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 't' })
    await registry.save({ id: 'meu', transporte: 'http', url: 'http://127.0.0.1:9/x' })
    sync.sync()
    assert.deepEqual([...sync.owned('codex', {})], ['zap'])
    assert.deepEqual([...sync.owned('codex', { CODEX_HOME: path.join(base, 'conta') })], [])
    assert.deepEqual([...sync.owned('gemini', { HOME: path.join(base, 'conta'), USERPROFILE: path.join(base, 'conta') })], [])
    fs.writeFileSync(arquivos.codex, CODEX)
    assert.deepEqual([...sync.owned('codex', {})], [])
  })
})

test('salvar e remover no registro já levam às CLIs', async () => {
  await fixture(async ({ base, home, arquivos }) => {
    const userData = path.join(base, 'app2')
    let sync
    const registry = createMcpRegistry({ userData, safeStorage, onChange: () => sync.sync() })
    sync = createCliSync({ registry, userData, home })
    await registry.save(ZAP, { 'X-Token': 't' })
    assert.equal(codex(arquivos.codex).mcp_servers.zap.url, ZAP.url)
    await registry.remove('zap')
    assert.equal(ler(arquivos.codex), CODEX)
  })
})

test('só o app instalado e normal grava nas CLIs; teste usa a pasta que pedir', () => {
  const normal = { env: { A: '1' }, isPackaged: true, devtoolsPort: NaN, isReleaseSmoke: false, home: '/h' }
  assert.deepEqual(cliSyncTarget(normal), { home: '/h', env: { A: '1' } })
  assert.equal(cliSyncTarget({ ...normal, isPackaged: false }), null)
  assert.equal(cliSyncTarget({ ...normal, devtoolsPort: 9222 }), null)
  assert.equal(cliSyncTarget({ ...normal, isReleaseSmoke: true }), null)
  const teste = { ...normal, isPackaged: false, devtoolsPort: 9222, env: { FELIXO_MCP_CLI_HOME: '/falsa', CODEX_HOME: '/real' } }
  assert.deepEqual(cliSyncTarget(teste), { home: '/falsa', env: {} })
})

test('cofre ilegível não é senha removida: o que está nas CLIs fica', async () => {
  await fixture(async ({ arquivos, home, userData }) => {
    const registry = createMcpRegistry({ userData, safeStorage })
    await registry.save(ZAP, { 'X-Token': 't' })
    const sync = createCliSync({ registry, userData, home })
    sync.sync()
    const gravado = ler(arquivos.codex)
    // O app reaberto com o chaveiro fechado: os segredos estão lá, mas não abrem.
    const fechado = { ...safeStorage, decryptStringAsync: async () => { throw new Error('chaveiro fechado') } }
    createCliSync({ registry: createMcpRegistry({ userData, safeStorage: fechado }), userData, home }).sync()
    assert.equal(ler(arquivos.codex), gravado)
    // Senha de fato removida no app: aí a entrada sai.
    await registry.save(ZAP, { 'X-Token': '' })
    assert.equal(sync.sync().zap.codex, 'falta-segredo')
    assert.equal(ler(arquivos.codex), CODEX)
  })
})

test('se a troca do arquivo falhar, não sobra cópia com as senhas ao lado dele', async () => {
  await fixture(async ({ arquivos, registry, montar }) => {
    await registry.save(ZAP, { 'X-Token': 'SEGREDO-ZAP' })
    const fileSystem = {
      ...fs,
      renameSync: (de, para) => {
        if (String(para).endsWith('.claude.json')) throw Object.assign(new Error('preso'), { code: 'EPERM' })
        return fs.renameSync(de, para)
      },
    }
    const status = montar({ fileSystem }).sync()
    assert.equal(status.zap.claude, 'erro')
    assert.equal(status.zap.codex, 'gravado')
    assert.equal(ler(arquivos.claude), CLAUDE)
    assert.deepEqual(fs.readdirSync(path.dirname(arquivos.claude)).filter((nome) => nome.includes('felixo')), [])
  })
})

test('MCP novo não vai para as CLIs sem a pessoa pedir; o que já existia continua indo', async () => {
  await fixture(async ({ arquivos, registry, userData, sync }) => {
    await registry.save({ ...ZAP, gravarNasClis: undefined }, { 'X-Token': 'SEGREDO-ZAP' })
    assert.equal(registry.list()[0].gravarNasClis, false)
    sync.sync()
    assert.equal(json(arquivos.claude).mcpServers.zap, undefined)
    assert.equal(ler(arquivos.claude).includes('SEGREDO-ZAP'), false)

    // Cadastro gravado antes desta opção existir: sem o campo no arquivo.
    const cadastro = path.join(userData, 'mcp', 'servidores.json')
    const arquivo = fs.existsSync(cadastro) ? cadastro : fs.readdirSync(path.join(userData, 'mcp')).map((nome) => path.join(userData, 'mcp', nome)).find((caminho) => caminho.endsWith('.json') && ler(caminho).includes('"servidores"'))
    const antigo = json(arquivo)
    delete antigo.servidores[0].gravarNasClis
    fs.writeFileSync(arquivo, JSON.stringify(antigo))
    assert.equal(registry.list()[0].gravarNasClis, true)
  })
})

test('desligar tira das CLIs só a entrada que o app gravou', async () => {
  await fixture(async ({ arquivos, registry, sync }) => {
    await registry.save(ZAP, { 'X-Token': 'SEGREDO-ZAP' })
    sync.sync()
    assert.ok(json(arquivos.claude).mcpServers.zap)

    await registry.save({ ...ZAP, gravarNasClis: false })
    sync.sync()
    assert.equal(json(arquivos.claude).mcpServers.zap, undefined)
    assert.ok(json(arquivos.claude).mcpServers.meu, 'a entrada da pessoa fica')
    assert.equal(codex(arquivos.codex).mcp_servers.zap, undefined)
    assert.ok(codex(arquivos.codex).mcp_servers.meu)
  })
})

test('salvar sem dizer nada sobre as CLIs mantém a escolha anterior', async () => {
  await fixture(async ({ registry }) => {
    await registry.save(ZAP)
    await registry.save({ ...ZAP, gravarNasClis: undefined, url: 'http://127.0.0.1:9/mcp' })
    assert.equal(registry.list()[0].gravarNasClis, true)
  })
})
