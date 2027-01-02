require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { assincrono, comPedidoAberto } = require('../__fixtures__/safe-storage.cjs')
const { ARQUIVOS_CIFRADOS, aquecerCofres, cifraDisponivel, createEncryptedFile } = require('./encrypted-file.cjs')

const cofreCom = (prefixo) =>
  assincrono({
    isEncryptionAvailable: () => true,
    encryptString: (texto) => Buffer.from(`${prefixo}${texto}`),
    decryptString: (cifrado) => cifrado.toString().slice(prefixo.length),
  })

const pasta = () => fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-cifrado-'))

test('Linux sem chaveiro (prefixo v10, chave fixa) não grava; o v10 do Windows é cifra de verdade', async () => {
  const filePath = path.join(pasta(), 'x.bin')
  const linux = createEncryptedFile({ safeStorage: cofreCom('v10'), filePath, platform: 'linux' })

  assert.equal(await cifraDisponivel(cofreCom('v10'), 'linux'), false)
  await assert.rejects(() => linux.gravar('segredo'), /chaveiro/)
  assert.equal(fs.existsSync(filePath), false)

  assert.equal(await cifraDisponivel(cofreCom('v11'), 'linux'), true)
  assert.equal(await cifraDisponivel(cofreCom('v10'), 'win32'), true)
  assert.equal(await cifraDisponivel(null, 'win32'), false)
})

test('macOS com o Keychain trancado e o pedido cancelado: recusa em português, sem gravar', async () => {
  const filePath = path.join(pasta(), 'x.bin')
  // O Electron 45 diz que a cifra está disponível e só falha na hora de cifrar, com o texto cru.
  const trancado = {
    encryptStringAsync: async () => {
      throw new Error('Error while encrypting the text provided to safeStorage.encryptStringAsync.')
    },
  }
  const cofre = createEncryptedFile({ safeStorage: trancado, filePath, platform: 'darwin' })

  await assert.rejects(() => cofre.gravar('segredo'), /chaveiro do sistema.*nada foi gravado/i)
  assert.equal(fs.existsSync(filePath), false)
})

test('a leitura síncrona só serve o que foi decifrado, e só enquanto o arquivo for o mesmo', async () => {
  const filePath = path.join(pasta(), 'x.bin')
  fs.writeFileSync(filePath, 'v11antes')
  const cofre = createEncryptedFile({ safeStorage: cofreCom('v11'), filePath })

  assert.throws(() => cofre.ler(), /ainda não foi decifrado/)
  assert.equal(await cofre.carregar(), 'antes')
  assert.equal(cofre.ler(), 'antes')

  fs.writeFileSync(filePath, 'v11trocado')
  assert.throws(() => cofre.ler(), /ainda não foi decifrado/, 'o texto velho não vale para o arquivo novo')
  // A própria leitura pede a decifragem em segundo plano.
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(cofre.ler(), 'trocado')

  fs.unlinkSync(filePath)
  assert.throws(() => cofre.ler(), { code: 'ENOENT' })
})

test('aquecer decifra o que existe antes de a janela abrir, e um chaveiro que não responde não a segura', async () => {
  const userData = pasta()
  const safeStorage = cofreCom('v11')
  const filePath = path.join(userData, 'mcp', 'secrets.bin')
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, 'v11guardado')

  await aquecerCofres({ userData, safeStorage })
  assert.equal(createEncryptedFile({ safeStorage, filePath }).ler(), 'guardado')

  const mudo = { decryptStringAsync: () => new Promise(() => {}) }
  await aquecerCofres({ userData, safeStorage: mudo, prazoMs: 10 })
})

test('a lista de arquivos aquecidos cobre tudo o que as lojas gravam', async () => {
  const userData = pasta()
  const safeStorage = cofreCom('v11')
  const { createCliAccountStore } = require('../services/cli-account-store.cjs')
  const { createNotionConnectionStore } = require('../services/notion-connection-store.cjs')
  const { createSpeechSettingsStore } = require('../services/speech/speech-settings-store.cjs')
  const { createMcpRegistry } = require('../services/mcp/mcp-registry.cjs')
  const { createN8nKeyStore } = require('../services/n8n/n8n-key-store.cjs')
  const { createAgentPermissions } = require('../services/agent-permissions.cjs')

  const contas = createCliAccountStore({ userData, safeStorage })
  await contas.setSecret(contas.create({ providerId: 'openia', label: 'a' }).id, 'sk')
  await createNotionConnectionStore({ userData, safeStorage }).save({ label: 'n', token: 't' })
  await createSpeechSettingsStore({ userData, safeStorage }).setKey('k')
  await createMcpRegistry({ userData, safeStorage }).save({ id: 'z', transporte: 'http', url: 'http://127.0.0.1:1/mcp', segredos: ['X'] }, { X: 'v' })
  await createN8nKeyStore({ userData, safeStorage }).salvar('http://127.0.0.1:5678', 'chave')
  await createAgentPermissions({ userData, safeStorage }).carregar()

  const gravados = fs
    .readdirSync(userData, { recursive: true })
    .filter((nome) => nome.endsWith('.bin'))
    .map((nome) => nome.split(path.sep).join('/'))
  assert.deepEqual(gravados.sort(), [...ARQUIVOS_CIFRADOS].sort())
})

test('guardar um segredo com o pedido do chaveiro na tela soma ao que já estava lá, e negado não muda arquivo nenhum', async () => {
  const { createCliAccountStore } = require('../services/cli-account-store.cjs')
  const { createNotionConnectionStore } = require('../services/notion-connection-store.cjs')
  const { createMcpRegistry } = require('../services/mcp/mcp-registry.cjs')
  const { createAgentPermissions } = require('../services/agent-permissions.cjs')
  const arquivos = ['config/cli-account-secrets.bin', 'config/notion-connection-secrets.bin', 'mcp/secrets.bin', 'config/agent-permissions.bin']

  for (const resposta of [true, false]) {
    const userData = pasta()
    const cofre = cofreCom('v11')
    const abrir = (safeStorage) => {
      const contas = createCliAccountStore({ userData, safeStorage })
      const notion = createNotionConnectionStore({ userData, safeStorage })
      const mcp = createMcpRegistry({ userData, safeStorage })
      const permissoes = createAgentPermissions({ userData, safeStorage })
      const leitura = permissoes.carregar()
      const guardar = (nome) =>
        Promise.allSettled([
          contas.setSecret(contas.create({ providerId: 'openia', label: nome }).id, `chave-${nome}`),
          notion.save({ label: nome, token: `chave-${nome}` }),
          mcp.save({ id: nome, transporte: 'http', url: 'http://127.0.0.1:1/mcp', segredos: ['X'] }, { X: `chave-${nome}` }),
          permissoes.definir({ agente: 'claude', acoes: [`github-comando:chave-${nome}`], liberar: true }),
        ])
      return { leitura, guardar }
    }
    const noDisco = () => arquivos.map((nome) => fs.readFileSync(path.join(userData, nome), 'utf8'))

    const primeira = abrir(cofre)
    await primeira.leitura
    await primeira.guardar('um')
    const antes = noDisco()
    const { safeStorage, responder } = comPedidoAberto(cofre)
    const segunda = abrir(safeStorage)
    const gravacoes = segunda.guardar('dois')
    responder(resposta)
    await Promise.all([segunda.leitura, gravacoes])

    if (!resposta) assert.deepEqual(noDisco(), antes)
    else noDisco().forEach((texto, i) => assert.ok(texto.includes('chave-um') && texto.includes('chave-dois'), arquivos[i]))
  }
})

test('nenhum método síncrono do safeStorage no código do app (o Electron 46 os remove)', () => {
  const raiz = path.join(__dirname, '..')
  const usos = fs
    .readdirSync(raiz, { recursive: true })
    .filter((nome) => nome.endsWith('.cjs') && !nome.endsWith('.test.cjs') && !nome.startsWith('__fixtures__'))
    .filter((nome) => /\.(encryptString|decryptString|isEncryptionAvailable)\b/.test(fs.readFileSync(path.join(raiz, nome), 'utf8')))
  assert.deepEqual(usos, [])
})
