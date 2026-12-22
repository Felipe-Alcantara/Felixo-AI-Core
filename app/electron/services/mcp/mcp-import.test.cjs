require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpRegistry } = require('./mcp-registry.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { createMcpImport, listPlaces } = require('./mcp-import.cjs')

const safeStorage = assincrono({
  isEncryptionAvailable: () => true,
  encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
  decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
})

const ZAP = 'http://127.0.0.1:8000/mcp'

async function fixture(run) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-import-'))
  const home = path.join(base, 'pessoa')
  const conta = path.join(base, 'conta-codex')
  const gravar = (arquivo, texto) => {
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    fs.writeFileSync(arquivo, texto)
  }
  gravar(
    path.join(home, '.claude.json'),
    JSON.stringify({
      mcpServers: {
        whatsapp: { type: 'http', url: ZAP },
        OBS_Studio: { type: 'stdio', command: 'C:\\x\\obs-mcp.exe', args: [], env: { OBS_HOST: 'localhost', OBS_PASSWORD: 'SEGREDO-OBS' } },
        antigo: { type: 'sse', url: 'http://127.0.0.1:2/sse' },
        remoto: { type: 'http', url: 'https://exemplo.test/mcp?apiKey=SEGREDO-URL', headers: { Authorization: 'Bearer SEGREDO-CABECALHO' } },
      },
    }),
  )
  gravar(path.join(home, '.gemini', 'settings.json'), `{\n  // meu\n  "mcpServers": { "whatsapp": { "httpUrl": "${ZAP}" } }\n}\n`)
  gravar(
    path.join(conta, 'config.toml'),
    `[mcp_servers.zap]\nurl = "${ZAP}"\n\n[mcp_servers.pacote]\ncommand = "npx"\nargs = ["-y", "@exemplo/servidor"]\nenv_vars = ["EXEMPLO_API_KEY"]\n`,
  )
  gravar(path.join(home, '.codex', 'config.toml'), '[quebrado')
  const registry = createMcpRegistry({ userData: path.join(base, 'app'), safeStorage })
  const places = () => listPlaces({ home, accounts: [{ providerId: 'codex', label: 'Trabalho', profileDir: conta }] })
  try {
    await run({ base, home, registry, importer: createMcpImport({ registry, places }) })
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}

const porNome = (resultado) => Object.fromEntries(resultado.candidatos.map((item) => [item.id, item]))

test('procurar junta o mesmo servidor de vários lugares, só lendo e sem devolver segredo', async () => {
  await fixture(({ base, importer }) => {
    const antes = fs.readFileSync(path.join(base, 'pessoa', '.claude.json'), 'utf8')
    const resultado = importer.scan()
    const achados = porNome(resultado)
    assert.deepEqual(achados.whatsapp.locais, ['Claude (login do sistema)', 'Gemini (login do sistema)', 'Codex (conta Trabalho)'])
    assert.equal(resultado.lidos, 3)
    assert.deepEqual(resultado.falhas, ['Codex (login do sistema)'])
    assert.deepEqual(achados['obs-studio'].segredos, ['OBS_PASSWORD'])
    assert.deepEqual(achados.pacote.semValor, ['EXEMPLO_API_KEY'])
    assert.equal(achados.pacote.destino, 'npx @exemplo/servidor')
    assert.match(achados.antigo.impedimento, /SSE/)
    assert.equal(achados.remoto.destino, 'https://exemplo.test/mcp?…')
    assert.equal(JSON.stringify(resultado).includes('SEGREDO'), false)
    assert.equal(fs.readFileSync(path.join(base, 'pessoa', '.claude.json'), 'utf8'), antes)
  })
})

test('trazer cadastra com a senha no cofre e não repete o que já está no cadastro', async () => {
  await fixture(async ({ registry, importer }) => {
    const achados = porNome(importer.scan())
    await importer.importar(achados['obs-studio'].chave)
    await importer.importar(achados.remoto.chave)
    await importer.importar(achados.whatsapp.chave)
    const [obs, remoto, zap] = registry.resolve(['obs-studio', 'remoto', 'whatsapp'])
    assert.deepEqual(obs.env, { OBS_HOST: 'localhost' })
    assert.deepEqual(obs.secretValues, { OBS_PASSWORD: 'SEGREDO-OBS' })
    assert.equal(obs.nome, 'OBS_Studio')
    assert.equal(obs.origem, 'importado')
    assert.deepEqual(remoto.cabecalhos, {})
    assert.deepEqual(remoto.secretValues, { Authorization: 'Bearer SEGREDO-CABECALHO' })
    assert.equal(zap.url, ZAP)
    assert.equal(porNome(importer.scan()).whatsapp.jaCadastrado, true)
    await assert.rejects(() => importer.importar(achados.whatsapp.chave), /já está cadastrado/)
    await assert.rejects(() => importer.importar(achados.antigo.chave), /SSE/)
    await assert.rejects(() => importer.importar('nada'), /não foi encontrado/)
  })
})

test('o elevenlabs-mcp local, aposentado, aparece com o aviso e não é trazido', async () => {
  await fixture(async ({ home, importer }) => {
    fs.writeFileSync(
      path.join(home, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          voz: { command: 'C:\\x\\uvx.exe', args: ['elevenlabs-mcp==0.12.2'], env: { ELEVENLABS_API_KEY: 'SEGREDO' } },
          imagem: { command: 'docker', args: ['run', '-i', 'mcp/elevenlabs:latest'] },
          terceiro: { command: 'npx', args: ['-y', 'elevenlabs-mcp'] },
        },
      }),
    )
    const achados = porNome(importer.scan())
    assert.match(achados.voz.impedimento, /aposentou.*catálogo/)
    assert.match(achados.imagem.impedimento, /aposentou/)
    assert.equal(achados.terceiro.impedimento, null)
    await assert.rejects(() => importer.importar(achados.voz.chave), /aposentou/)
  })
})

test('o server-github antigo do npm, descontinuado, aparece com o aviso e aponta o catálogo', async () => {
  await fixture(async ({ home, importer }) => {
    fs.writeFileSync(
      path.join(home, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          antigo: { command: 'cmd', args: ['/c', 'npx', '-y', '@modelcontextprotocol/server-github@2025.4.8'] },
          outro: { command: 'npx', args: ['-y', '@modelcontextprotocol/server-gitlab'] },
        },
      }),
    )
    const achados = porNome(importer.scan())
    assert.match(achados.antigo.impedimento, /descontinuado.*catálogo/)
    assert.equal(achados.outro.impedimento, null)
  })
})

test('variável de ambiente com PASS, PWD, PAT, CREDS, AUTH ou PRIVATE no nome vai para o cofre; PATH e parentes ficam públicos', async () => {
  const segredos = ['DB_PASS', 'PASSPHRASE', 'MYSQL_PWD', 'PWD', 'GITHUB_PAT', 'PAT', 'AWS_CREDS', 'API_AUTH', 'PRIVATE_KEY', 'PRIVATE_PEM', 'db_pass', 'github-pat']
  const publicas = ['PATH', 'PYTHONPATH', 'NODE_PATH', 'PATCH_LEVEL', 'BYPASS_CACHE', 'COMPASS_URL']
  const env = Object.fromEntries([...segredos, ...publicas].map((nome) => [nome, `VALOR-${nome}`]))
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-mcp-import-'))
  try {
    const home = path.join(base, 'pessoa')
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { banco: { type: 'stdio', command: 'banco-mcp', args: [], env } } }))
    const registry = createMcpRegistry({ userData: path.join(base, 'app'), safeStorage })
    const importer = createMcpImport({ registry, places: () => listPlaces({ home }) })
    const resultado = importer.scan()
    assert.deepEqual([...porNome(resultado).banco.segredos].sort(), [...segredos].sort())
    assert.equal(JSON.stringify(resultado).includes('VALOR-'), false)
    await importer.importar(porNome(resultado).banco.chave)
    const [banco] = registry.resolve(['banco'])
    assert.deepEqual(Object.keys(banco.env).sort(), [...publicas].sort())
    assert.deepEqual(Object.keys(banco.secretValues).sort(), [...segredos].sort())
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
})

test('nome já usado por outro servidor no cadastro ganha sufixo', async () => {
  await fixture(async ({ registry, importer }) => {
    await registry.save({ id: 'whatsapp', transporte: 'http', url: 'http://127.0.0.1:9/outro' })
    const item = importer.scan().candidatos.find((candidato) => candidato.nome === 'whatsapp')
    assert.equal(item.id, 'whatsapp-2')
  })
})
