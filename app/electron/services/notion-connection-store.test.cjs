require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createNotionConnectionStore } = require('./notion-connection-store.cjs')
const { assincrono } = require('../__fixtures__/safe-storage.cjs')

test('loja Notion separa metadados públicos do token cifrado', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-store-'))
  try {
    const store = createNotionConnectionStore({
      userData,
      safeStorage: fakeSafeStorage(),
      idFactory: () => 'connection-1',
      now: () => '2026-09-08T12:00:00.000Z',
    })

    const saved = await store.save({ label: 'Pessoal', profileId: 'felipe', token: 'secret_token' })
    assert.deepEqual(saved, {
      id: 'connection-1',
      label: 'Pessoal',
      profileId: 'felipe',
      createdAt: '2026-09-08T12:00:00.000Z',
      updatedAt: '2026-09-08T12:00:00.000Z',
      lastTestedAt: null,
      hasToken: true,
    })
    assert.deepEqual(store.list(), [saved])
    assert.equal(fs.readFileSync(store.storePath, 'utf8').includes('secret_token'), false)
    assert.equal(fs.readFileSync(store.secretsPath, 'utf8').includes('secret_token'), false)
    assert.equal(store.getCredential('connection-1').token, 'secret_token')

    const updated = await store.save({ id: 'connection-1', label: 'Pessoal atualizada' })
    assert.equal(updated.label, 'Pessoal atualizada')
    assert.equal(store.getCredential('connection-1').token, 'secret_token')
    assert.equal(store.markTested('connection-1').lastTestedAt, '2026-09-08T12:00:00.000Z')
    assert.equal(await store.remove('connection-1'), true)
    assert.deepEqual(store.list(), [])
    assert.equal(store.getCredential('connection-1'), null)
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('loja isola completamente duas conexões da mesma pessoa — token, metadados e remoção não vazam entre elas', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-store-multi-'))
  try {
    const ids = ['connection-a', 'connection-b']
    let nextId = 0
    const store = createNotionConnectionStore({
      userData,
      safeStorage: fakeSafeStorage(),
      idFactory: () => ids[nextId++],
      now: () => '2026-09-10T12:00:00.000Z',
    })

    await store.save({ label: 'Conta pessoal', profileId: 'felipe', token: 'token_secreto_A' })
    await store.save({ label: 'Conta do trabalho', profileId: 'felipe', token: 'token_secreto_B' })

    // Cada conexão só devolve o PRÓPRIO token, nunca o da outra.
    assert.equal(store.getCredential('connection-a').token, 'token_secreto_A')
    assert.equal(store.getCredential('connection-b').token, 'token_secreto_B')

    // A listagem pública nunca inclui nenhum dos dois tokens em texto — nem
    // por engano cruzado (o token de B aparecendo na entrada de A ou vice-versa).
    const listagem = store.list()
    assert.equal(listagem.length, 2)
    const listagemTexto = JSON.stringify(listagem)
    assert.equal(listagemTexto.includes('token_secreto_A'), false)
    assert.equal(listagemTexto.includes('token_secreto_B'), false)
    assert.deepEqual(listagem.map((c) => c.hasToken), [true, true])

    // Nenhum arquivo em disco (metadados nem segredo cifrado) contém o
    // texto plano de NENHUM dos dois tokens.
    const storeFileTexto = fs.readFileSync(store.storePath, 'utf8')
    const secretsFileTexto = fs.readFileSync(store.secretsPath, 'utf8')
    for (const token of ['token_secreto_A', 'token_secreto_B']) {
      assert.equal(storeFileTexto.includes(token), false)
      assert.equal(secretsFileTexto.includes(token), false)
    }

    // Atualizar só o rótulo de A não toca o token de B nem o expõe.
    await store.save({ id: 'connection-a', label: 'Conta pessoal (renomeada)' })
    assert.equal(store.getCredential('connection-b').token, 'token_secreto_B')

    // Remover A não apaga nem corrompe o token de B — a conexão B continua
    // 100% funcional depois.
    assert.equal(await store.remove('connection-a'), true)
    assert.equal(store.getCredential('connection-a'), null)
    assert.equal(store.getCredential('connection-b').token, 'token_secreto_B')
    assert.deepEqual(store.list().map((c) => c.id), ['connection-b'])
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('loja recusa salvar quando o chaveiro não é cifrado', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-store-basic-'))
  try {
    const store = createNotionConnectionStore({
      userData,
      safeStorage: fakeSafeStorage('basic'),
    })
    assert.equal((await store.canStoreSecret()).ok, false)
    await assert.rejects(() => store.save({ label: 'Pessoal', token: 'secret_token' }), /chaveiro|backend basic/)
    assert.deepEqual(store.list(), [])
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('basic_text do Electron recente (sem criptografia) mostra a mensagem do chaveiro', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-store-basic-text-'))
  try {
    const store = createNotionConnectionStore({
      userData,
      safeStorage: fakeSafeStorage('basic_text', false),
    })
    assert.equal((await store.canStoreSecret()).ok, false)
    assert.match((await store.canStoreSecret()).reason, /chaveiro/)
    await assert.rejects(() => store.save({ label: 'Pessoal', token: 'secret_token' }), /chaveiro/)
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

function fakeSafeStorage(backend = 'os_crypt', available = true) {
  return assincrono({
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString: (value) => Buffer.from(value, 'utf8').toString('base64'),
    decryptString: (value) => Buffer.from(Buffer.isBuffer(value) ? value.toString('utf8') : value, 'base64').toString('utf8'),
  })
}

test('cofre ilegível não é vazio: save recusa e os tokens das outras conexões sobrevivem', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-store-corrompido-'))
  try {
    let contador = 0
    const store = createNotionConnectionStore({
      userData,
      safeStorage: fakeSafeStorage(),
      idFactory: () => `id-${++contador}`,
    })
    const a = await store.save({ label: 'A', token: 'token-a' })
    const b = await store.save({ label: 'B', token: 'token-b' })
    const intacto = fs.readFileSync(store.secretsPath)

    fs.writeFileSync(store.secretsPath, '%%não decifra%%')
    const corrompido = fs.readFileSync(store.secretsPath)
    await assert.rejects(() => store.save({ label: 'C', token: 'token-c' }), /ilegível/)
    await assert.rejects(() => store.remove(a.id), /ilegível/)
    assert.deepEqual(fs.readFileSync(store.secretsPath), corrompido)
    assert.deepEqual(store.list().map((item) => item.id), [a.id, b.id])
    assert.equal(fs.readdirSync(path.dirname(store.secretsPath)).some((name) => name.endsWith('.tmp')), false)

    fs.writeFileSync(store.secretsPath, intacto)
    const c = await store.save({ label: 'C', token: 'token-c' })
    assert.equal(store.getCredential(a.id).token, 'token-a')
    assert.equal(store.getCredential(b.id).token, 'token-b')
    assert.equal(store.getCredential(c.id).token, 'token-c')
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})

test('o token do Notion é copiado ao salvar, ao abrir e ao remover (o arquivo continua sendo o lido)', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-copia-'))
  const copias = []
  const mirror = (antes, depois) => copias.push([antes, depois])
  try {
    const abrir = () => createNotionConnectionStore({ userData, safeStorage: fakeSafeStorage(), idFactory: () => 'c1', mirror })
    const store = abrir()
    await store.save({ label: 'Pessoal', token: 'secret_um' })
    await abrir().pronto
    await store.remove('c1')

    assert.deepEqual(copias, [
      [{}, { c1: 'secret_um' }],
      [{}, { c1: 'secret_um' }],
      [{ c1: 'secret_um' }, {}],
    ])
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})
