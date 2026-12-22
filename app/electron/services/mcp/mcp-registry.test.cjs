require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')

function fakeSafeStorage(backend = 'os_crypt', available = true) {
  return assincrono({
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
    decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
  })
}

async function withRegistry(run, safeStorage = fakeSafeStorage()) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-registry-'))
  try {
    await run(createMcpRegistry({ userData, safeStorage }), userData)
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

const obs = {
  id: 'obs',
  nome: 'OBS',
  transporte: 'stdio',
  comando: 'obs-mcp.exe',
  args: ['--porta', '4455'],
  env: { OBS_HOST: 'localhost', OBS_PASSWORD: 'nao-pode-ir-para-o-json' },
  segredos: ['OBS_PASSWORD'],
}

test('o segredo fica so no cofre: a definicao e a lista publica nao o carregam', async () => {
  await withRegistry(async (registry, userData) => {
    const saved = await registry.save(obs, { OBS_PASSWORD: 's3gredo' })
    assert.deepEqual(saved.segredosConfigurados, ['OBS_PASSWORD'])
    assert.equal(saved.env.OBS_PASSWORD, undefined)
    for (const file of ['servers.json', 'secrets.bin']) {
      assert.equal(fs.readFileSync(path.join(userData, 'mcp', file), 'utf8').includes('s3gredo'), false)
    }
    assert.equal(fs.readFileSync(path.join(userData, 'mcp', 'servers.json'), 'utf8').includes('nao-pode-ir'), false)
    assert.equal(JSON.stringify(registry.list()).includes('s3gredo'), false)
    assert.deepEqual(registry.resolve(['obs'])[0].secretValues, { OBS_PASSWORD: 's3gredo' })
  })
})

test('salvar de novo sem o valor mantem o segredo; string vazia remove; remover apaga tudo', async () => {
  await withRegistry(async (registry) => {
    await registry.save(obs, { OBS_PASSWORD: 's3gredo' })
    await registry.save({ ...obs, nome: 'OBS Studio' })
    assert.equal(registry.resolve(['obs'])[0].secretValues.OBS_PASSWORD, 's3gredo')
    assert.deepEqual((await registry.save(obs, { OBS_PASSWORD: '' })).segredosConfigurados, [])
    await registry.save(obs, { OBS_PASSWORD: 'outro' })
    assert.equal(await registry.remove('obs'), true)
    assert.deepEqual(registry.list(), [])
    assert.deepEqual(registry.resolve(['obs']), [])
    assert.equal(await registry.remove('obs'), false)
  })
})

test('resolve ignora id desconhecido e o cabecalho secreto do http sai da definicao', async () => {
  await withRegistry(async (registry) => {
    await registry.save(
      { id: 'zap', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', cabecalhos: { Authorization: 'Bearer x' }, segredos: ['Authorization'] },
      { Authorization: 'Bearer real' },
    )
    const [zap, ...resto] = registry.resolve(['zap', 'sumiu'])
    assert.equal(resto.length, 0)
    assert.deepEqual(zap.cabecalhos, {})
    assert.deepEqual(zap.secretValues, { Authorization: 'Bearer real' })
    assert.equal(zap.execucao, 'remoto')
  })
})

test('entrada invalida e recusada', async () => {
  await withRegistry(async (registry) => {
    await assert.rejects(() => registry.save({ ...obs, id: 'Obs Studio' }), /Id de MCP inválido/)
    await assert.rejects(() => registry.save({ ...obs, transporte: 'sse' }), /Transporte/)
    await assert.rejects(() => registry.save({ ...obs, comando: '' }), /comando/)
    await assert.rejects(() => registry.save({ id: 'x', transporte: 'http', url: 'ftp://a' }), /http ou https/)
    await assert.rejects(() => registry.save({ id: 'x', transporte: 'http', url: 'http://u:p@a/' }), /credenciais/)
    await assert.rejects(() => registry.save(obs, { OUTRO: 'v' }), /lista de segredos/)
  })
})

test('sem chaveiro seguro o segredo nao e gravado em texto', async () => {
  await withRegistry(async (registry, userData) => {
    await assert.rejects(() => registry.save(obs, { OBS_PASSWORD: 's3gredo' }), /chaveiro/)
    assert.deepEqual(registry.list(), [])
    assert.equal(fs.existsSync(path.join(userData, 'mcp', 'secrets.bin')), false)
  }, fakeSafeStorage('basic'))
})

test('basic_text do Electron recente (sem criptografia) tambem pede o chaveiro', async () => {
  await withRegistry(async (registry, userData) => {
    await assert.rejects(() => registry.save(obs, { OBS_PASSWORD: 's3gredo' }), /chaveiro/)
    assert.equal(fs.existsSync(path.join(userData, 'mcp', 'secrets.bin')), false)
  }, fakeSafeStorage('basic_text', false))
})

test('cofre ilegível não é vazio: save recusa e os segredos dos outros servidores sobrevivem', async () => {
  await withRegistry(async (registry, userData) => {
    const outro = { ...obs, id: 'outro', nome: 'Outro' }
    await registry.save(obs, { OBS_PASSWORD: 's3gredo' })
    const arquivo = path.join(userData, 'mcp', 'secrets.bin')
    const intacto = fs.readFileSync(arquivo)

    fs.writeFileSync(arquivo, '%%não decifra%%')
    const corrompido = fs.readFileSync(arquivo)
    await assert.rejects(() => registry.save(outro, { OBS_PASSWORD: 'novo' }), /ilegível/)
    assert.deepEqual(fs.readFileSync(arquivo), corrompido)
    assert.deepEqual(registry.list().map((server) => server.id), ['obs'])
    assert.equal(fs.readdirSync(path.dirname(arquivo)).some((name) => name.endsWith('.tmp')), false)

    fs.writeFileSync(arquivo, intacto)
    await registry.save(outro, { OBS_PASSWORD: 'novo' })
    assert.deepEqual(registry.resolve(['obs', 'outro']).map((server) => server.secretValues.OBS_PASSWORD), ['s3gredo', 'novo'])
  })
})

test('os segredos de MCP são copiados como servidor/nome, e saem quando o servidor é removido', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-copia-'))
  const copias = []
  const mirror = (antes, depois) => copias.push([Object.keys(antes), depois])
  try {
    const abrir = () => createMcpRegistry({ userData, safeStorage: fakeSafeStorage(), mirror })
    const registry = abrir()
    await registry.save({ id: 'zap', transporte: 'http', url: 'http://127.0.0.1:1/mcp', segredos: ['X-Token'] }, { 'X-Token': 'segredo' })
    await abrir().pronto
    await registry.remove('zap')

    assert.deepEqual(copias, [
      [[], { 'zap/X-Token': 'segredo' }],
      [[], { 'zap/X-Token': 'segredo' }],
      [['zap/X-Token'], {}],
    ])
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('ferramentas fora da sessão: guardadas, mantidas numa edição que não as traz e nunca gravadas nas CLIs', async () => {
  await withRegistry(async (registry) => {
    const n8n = { id: 'n8n', transporte: 'http', url: 'http://127.0.0.1:5678/mcp-server/http', segredos: ['Authorization'], ferramentasForaDaSessao: ['publish_workflow', 'archive_workflow'] }
    const salvo = await registry.save({ ...n8n, gravarNasClis: true }, { Authorization: 'Bearer x' })
    assert.deepEqual(salvo.ferramentasForaDaSessao, ['publish_workflow', 'archive_workflow'])
    // Com trava, o MCP só vale na sessão: na configuração da CLI ninguém a aplicaria.
    assert.equal(salvo.gravarNasClis, false)

    // A edição pela tela genérica não conhece o campo: a trava fica.
    await registry.save({ id: 'n8n', transporte: 'http', url: n8n.url, segredos: ['Authorization'], emTodoAgente: true })
    const [lido] = registry.list()
    assert.deepEqual(lido.ferramentasForaDaSessao, ['publish_workflow', 'archive_workflow'])
    assert.equal(lido.emTodoAgente, true)
    assert.equal(lido.segredosConfigurados.includes('Authorization'), true)

    await assert.rejects(() => registry.save({ ...n8n, ferramentasForaDaSessao: ['nome com espaço'] }), /ferramenta/i)
  })
})

test('MCP npm do catálogo acompanha o app que mudou de pasta; o cadastrado à mão fica como está', async () => {
  await withRegistry(async (registry, userData) => {
    const env = { ELECTRON_RUN_AS_NODE: '1' }
    await registry.save({ id: 'do-catalogo', origem: 'catalogo:do-catalogo', transporte: 'stdio', comando: 'C:\\antiga\\Felixo AI Core.exe', args: ['x.js'], env })
    await registry.save({ id: 'a-mao', transporte: 'stdio', comando: 'C:\\outro\\Code.exe', args: ['y.js'], env })
    const depois = createMcpRegistry({ userData, safeStorage: fakeSafeStorage(), nodeExecutable: 'C:\\nova\\Felixo AI Core.exe' })
    assert.deepEqual(
      Object.fromEntries(depois.resolve(['do-catalogo', 'a-mao']).map((server) => [server.id, server.comando])),
      { 'do-catalogo': 'C:\\nova\\Felixo AI Core.exe', 'a-mao': 'C:\\outro\\Code.exe' },
    )
  })
})

test('a leitura de saúde guarda os argumentos e o painel da cota, para o Testar repetir a consulta', async () => {
  await withRegistry(async (registry) => {
    const saude = { tipo: 'ferramenta', ferramenta: 'resolve-library-id', argumentos: { libraryName: 'react' }, cotaMensal: 'https://context7.com/dashboard' }
    const context7 = { id: 'context7', transporte: 'http', url: 'https://mcp.context7.com/mcp', saude }
    assert.deepEqual((await registry.save(context7)).saude, saude)
    const torta = await registry.save({ ...context7, saude: { ...saude, argumentos: ['react'], cotaMensal: 'file:///x' } })
    assert.deepEqual(torta.saude, { tipo: 'ferramenta', ferramenta: 'resolve-library-id' })
  })
})

test('compartilhado com comando: o app guarda como subir, só em endereço local, e a dependência fica', async () => {
  await withRegistry(async (registry) => {
    const zap = {
      id: 'zap',
      transporte: 'http',
      execucao: 'compartilhado',
      url: 'http://127.0.0.1:8000/mcp',
      comando: 'python',
      args: ['servidor_http.py'],
      saude: { tipo: 'dependencia', url: 'http://127.0.0.1:8080/api/health', ajuda: 'Abra o QR.' },
    }
    const salvo = await registry.save(zap)
    assert.equal(salvo.comando, 'python')
    assert.deepEqual(salvo.args, ['servidor_http.py'])
    assert.deepEqual(registry.list()[0].saude, zap.saude)
    await assert.rejects(async () => registry.save({ ...zap, url: 'https://exemplo.com/mcp' }), /endereço local/)
    // Sem "compartilhado", um endereço não ganha comando: o app não roda nada por ele.
    assert.equal((await registry.save({ ...zap, execucao: 'remoto' })).comando, undefined)
  })
})
