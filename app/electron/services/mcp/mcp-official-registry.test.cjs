require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createOfficialRegistry, criarRascunho } = require('./mcp-official-registry.cjs')
const { createMcpCatalog, getBundledMcpCatalogDir } = require('./mcp-catalog.cjs')
const { createMcpInstallers } = require('./mcp-installers.cjs')
const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { validarEntrada } = require('./mcp-catalog-validator.cjs')

const META = 'io.modelcontextprotocol.registry/official'
// Formato real devolvido pelo registro em 30/11/2026.
const PACOTE = {
  $schema: 'https://static.modelcontextprotocol.io/schemas/2025-09-29/server.schema.json',
  name: 'com.exemplo/remote-filesystem',
  description: 'MCP server for remote filesystem operations on cloud storage.',
  repository: { url: 'https://github.com/exemplo/mcp-servers', source: 'github' },
  version: '0.1.5',
  packages: [
    {
      registryType: 'npm',
      identifier: '@exemplo/remote-fs',
      version: '0.1.5',
      runtimeHint: 'npx',
      transport: { type: 'stdio' },
      runtimeArguments: [{ type: 'positional', value: '-y' }],
      packageArguments: [{ type: 'named', name: '--modo', default: 'leitura' }, { type: 'positional', valueHint: 'pasta' }],
      environmentVariables: [
        { name: 'GCS_BUCKET', isRequired: true, description: 'Nome do bucket.' },
        { name: 'GCS_PRIVATE_KEY', isSecret: true },
        { name: 'GCS_MAKE_PUBLIC', default: 'false' },
        { name: 'GCS_ROOT_PATH' },
      ],
    },
  ],
}
const REMOTO = {
  name: 'ai.exemplo/obsidian',
  description: 'Connect assistants to a vault.',
  version: '0.4.0',
  remotes: [{ type: 'streamable-http', url: 'https://server.exemplo.ai/mcp', headers: [{ name: 'Authorization', value: 'Bearer {api_key}' }] }],
}
const hoje = { hoje: '2026-11-30' }
const com = (base, mudar) => {
  const copia = structuredClone(base)
  mudar(copia)
  return copia
}

test('rascunho de pacote: não curado, versão fixa, o que pedir à pessoa e o que já vem preenchido', () => {
  const rascunho = criarRascunho(PACOTE, hoje)
  const { felixo } = rascunho
  assert.equal(felixo.naoCurado, true)
  assert.match(felixo.id, /^reg-remote-filesystem-[a-f0-9]{5}$/)
  assert.deepEqual(felixo.instalacao, { tipo: 'npm', pacote: '@exemplo/remote-fs', versao: '0.1.5', comando: 'remote-fs', args: ['--modo', 'leitura'] })
  assert.deepEqual(felixo.segredos.map((s) => [s.nome, s.obrigatorio]), [['GCS_BUCKET', true], ['GCS_PRIVATE_KEY', false]])
  assert.deepEqual(rascunho.packages[0].environmentVariables.filter((v) => !v.isSecret), [{ name: 'GCS_MAKE_PUBLIC', value: 'false' }, { name: 'GCS_ROOT_PATH' }])
  assert.match(felixo.riscos[0], /Ninguém da equipe/)
  // Não passa como curado.
  assert.match(validarEntrada(rascunho).join(' '), /campo desconhecido "naoCurado"/)
})

test('rascunho remoto: cabeçalho com molde vira segredo com a dica do formato', () => {
  const { felixo, remotes } = criarRascunho(REMOTO, hoje)
  assert.equal(felixo.instalacao.tipo, 'remoto')
  assert.equal(felixo.segredos[0].nome, 'Authorization')
  assert.match(felixo.segredos[0].comoObter, /Bearer \{api_key\}/)
  assert.deepEqual(remotes[0].headers, [{ name: 'Authorization', isSecret: true }])
})

test('recusa o que seria perigoso ou o app não sabe instalar', () => {
  const casos = [
    [com(PACOTE, (s) => s.packages[0].environmentVariables.push({ name: 'NODE_OPTIONS', default: '--require x' })), /NODE_OPTIONS/],
    [com(PACOTE, (s) => s.packages[0].environmentVariables.push({ name: 'Path', default: 'x' })), /Path/],
    [com(PACOTE, (s) => (s.packages[0].environmentVariables[0].name = 'A B')), /A B/],
    [com(PACOTE, (s) => (s.packages[0].version = 'latest')), /formato oficial/],
    [com(PACOTE, (s) => (s.packages[0].version = '^1.0')), /versão fixa/],
    [com(PACOTE, (s) => (s.packages[0].identifier = 'https://x/pacote.tgz')), /nome ou versão/],
    [com(PACOTE, (s) => (s.packages[0].packageArguments[1].isRequired = true)), /argumentos/],
    [com(PACOTE, (s) => (s.packages[0].registryType = 'oci')), /ainda não sabe instalar/],
    [com(REMOTO, (s) => (s.remotes[0].url = 'http://sem-https/mcp')), /ainda não sabe instalar/],
    [com(REMOTO, (s) => (s.remotes[0].url = 'https://{conta}.exemplo/mcp')), /ainda não sabe instalar/],
    [{ name: 'sem-barra', description: 'x', version: '1' }, /formato oficial/],
    [undefined, /formato oficial/],
  ]
  for (const [server, mensagem] of casos) assert.throws(() => criarRascunho(server, hoje), mensagem)
})

const resposta = (body, status = 200) => new Response(JSON.stringify(body), { status })

test('busca pede só a última versão e descarta o que é inválido, antigo ou apagado', async () => {
  const urls = []
  const registro = createOfficialRegistry({
    fetchImpl: async (url) => {
      urls.push(url)
      return resposta({
        metadata: { nextCursor: 'mais' },
        servers: [
          { server: PACOTE, _meta: { [META]: { isLatest: true, status: 'active', publishedAt: '2026-05-25T09:19:02Z' } } },
          { server: REMOTO, _meta: { [META]: { isLatest: false } } },
          { server: REMOTO, _meta: { [META]: { status: 'deleted' } } },
          { server: { name: 'quebrado' } },
        ],
      })
    },
  })
  const { resultados, proximo } = await registro.buscar('  file system  ')
  assert.deepEqual(resultados.map((r) => [r.name, r.version, r.publicadoEm]), [['com.exemplo/remote-filesystem', '0.1.5', '2026-05-25']])
  assert.equal(proximo, 'mais')
  const url = new URL(urls[0])
  assert.equal(url.origin, 'https://registry.modelcontextprotocol.io')
  assert.deepEqual([url.searchParams.get('search'), url.searchParams.get('version')], ['file system', 'latest'])
})

test('sem rede ou com erro do servidor a busca diz o que houve', async () => {
  await assert.rejects(createOfficialRegistry({ fetchImpl: async () => Promise.reject(new TypeError('x')) }).buscar('a'), /internet/)
  await assert.rejects(createOfficialRegistry({ fetchImpl: async () => resposta({}, 503) }).buscar('a'), /503/)
})

test('avisa versão nova do npm, do PyPI e do registro; fonte fora do ar não esconde as outras', async () => {
  const registro = createOfficialRegistry({
    fetchImpl: async (url) => {
      if (url.includes('registry.npmjs.org')) return resposta({ version: '2.0.0' })
      if (url.includes('pypi.org')) return resposta({}, 500)
      return resposta({ server: { ...REMOTO, version: '0.5.0', repository: { url: 'https://github.com/exemplo/x' } } })
    },
  })
  const novidades = await registro.novidades([
    { id: 'a', versao: '1', pacote: { tipo: 'npm', nome: '@x/y', versao: '1.0.0' } },
    { id: 'b', versao: '1', pacote: { tipo: 'pypi', nome: 'obs-mcp', versao: '0.2.0' } },
    { id: 'c', versao: '0.4.0', registro: 'ai.exemplo/obsidian' },
    { id: 'd', versao: '0.5.0', registro: 'ai.exemplo/obsidian' },
    { id: 'e', versao: '1' },
  ])
  assert.deepEqual(novidades.map((n) => [n.id, n.atual, n.nova]), [['a', '1.0.0', '2.0.0'], ['c', '0.4.0', '0.5.0']])
  assert.equal(novidades[0].link, 'https://www.npmjs.com/package/@x/y?activeTab=versions')
})

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(value.toString('utf8'), 'base64').toString('utf8'),
})

test('instalar um resultado do registro marca a origem, aparece como instalado e não toma o lugar de outro', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-registro-'))
  const registry = createMcpRegistry({ userData, safeStorage })
  const catalog = createMcpCatalog({
    catalogDir: getBundledMcpCatalogDir(),
    userData,
    registry,
    installers: {},
    health: async () => ({ ok: true }),
    officialRegistry: createOfficialRegistry({
      fetchImpl: async (url) =>
        url.includes('/versions/latest')
          ? resposta({ server: REMOTO })
          : resposta({ servers: [{ server: REMOTO }, { server: { ...REMOTO, name: 'com.zernio/zernio' } }, { server: { ...REMOTO, name: 'io.github.exemplo/SoundCloud-mcp' } }] }),
    }),
  })
  const busca = await catalog.buscar('x')
  assert.deepEqual(busca.resultados.map((r) => r.curadoComo), [null, 'zernio', null])
  // O que o catálogo recusa vem da busca com o motivo, qualquer que seja o autor do servidor.
  assert.deepEqual(busca.resultados.map((r) => r.recusa?.slice(0, 27) ?? null), [null, null, 'Os termos da API do SoundCl'])

  const item = await catalog.rascunho('ai.exemplo/obsidian')
  const { id } = item.entrada.felixo
  assert.deepEqual(await catalog.preparar(id), { ok: true })
  await assert.rejects(catalog.concluir(id), /Preencha: Authorization/)
  const salvo = await catalog.concluir(id, { segredos: { Authorization: 'Bearer x' } })
  assert.equal(salvo.origem, 'registro:ai.exemplo/obsidian')
  assert.equal(salvo.url, 'https://server.exemplo.ai/mcp')
  assert.equal((await catalog.rascunho('ai.exemplo/obsidian')).instalado, true)
  assert.deepEqual(await catalog.novidades().then((n) => n.length), 0)
  assert.match((await catalog.desinstalar(id)).foraDoApp[0], /Revogue/)
  assert.deepEqual(registry.list(), [])
})

test('pacote PyPI sem curadoria é travado com hash antes de instalar', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-pypi-'))
  const comandos = []
  const { pypi } = createMcpInstallers({
    userData: pasta,
    platformName: 'linux',
    uv: {
      run: async (args) => {
        comandos.push(args.slice(0, 2).join(' '))
        if (args[0] === 'pip' && args[1] === 'compile') assert.equal(fs.readFileSync(args[2], 'utf8'), 'coisa-mcp==1.2.3\n')
        if (args[1] === 'install') {
          assert.ok(args.includes('--require-hashes'))
          assert.equal(args.at(-1), path.join(pasta, 'requisitos.txt'))
          fs.mkdirSync(path.join(pasta, 'bin'))
          fs.writeFileSync(path.join(pasta, 'bin', 'coisa-mcp'), 'x')
        }
        return { ok: true }
      },
    },
  })
  await pypi({ plano: { pacote: 'coisa-mcp', versao: '1.2.3', comando: 'coisa-mcp', python: '3.12' }, pasta })
  assert.deepEqual(comandos, [`venv ${pasta}`, 'pip compile', 'pip install'])
})
