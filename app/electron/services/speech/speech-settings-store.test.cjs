require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {
  DEFAULT_CONFIG,
  createSpeechSettingsStore,
  isLoopbackBaseUrl,
  normalizeBaseUrl,
  normalizeConfig,
} = require('./speech-settings-store.cjs')
const { assincrono } = require('../../__fixtures__/safe-storage.cjs')
const { aquecerCofres } = require('../../core/encrypted-file.cjs')

// "Cifra" de brinquedo, só para provar que o arquivo NÃO guarda a chave em texto puro.
const cofreDeBrinquedo = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(`ENC:${Buffer.from(text).toString('base64')}`),
  decryptString: (buffer) => Buffer.from(buffer.toString().replace(/^ENC:/, ''), 'base64').toString(),
}
const safeStorage = assincrono(cofreDeBrinquedo)

async function comPasta(run) {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-speech-'))
  try {
    return await run(userData)
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
}

test('só https (ou http em loopback) recebe a chave; o resto cai no padrão', () => {
  assert.equal(normalizeBaseUrl('https://api.groq.com/openai/v1/'), 'https://api.groq.com/openai/v1')
  assert.equal(normalizeBaseUrl('http://localhost:8080/v1'), 'http://localhost:8080/v1')
  assert.equal(normalizeBaseUrl('http://127.0.0.1:9000'), 'http://127.0.0.1:9000')
  for (const ruim of ['http://api.exemplo.com/v1', 'ftp://x', 'file:///etc', 'javascript:1', 'https://user:pass@x.com', '', null, 3]) {
    assert.equal(normalizeBaseUrl(ruim), null, String(ruim))
  }
  assert.throws(() => normalizeConfig({ baseUrl: 'http://api.exemplo.com' }), /Endereço da API recusado/)
})

test('endereço http de rede local (192.168.x.x) é recusado com mensagem, sem trocar pelo padrão nem gravar', async () => {
  assert.throws(() => normalizeConfig({ baseUrl: 'http://192.168.0.5:8080/v1' }), /https .*localhost/)
  assert.throws(() => normalizeConfig({ baseUrl: '' }), /Endereço da API recusado/)
  await comPasta((userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    assert.throws(() => store.saveConfig({ baseUrl: 'http://192.168.0.5:8080/v1', model: 'm', language: 'pt' }), /Endereço da API recusado/)
    assert.equal(fs.existsSync(path.join(userData, 'config', 'speech-config.json')), false)
  })
})

test('normalizeConfig: idioma vazio = automático; inválido é recusado; modelo vazio volta ao padrão', () => {
  assert.equal(normalizeConfig({ language: 'pt-BR' }).language, 'pt')
  assert.equal(normalizeConfig({ language: 'EN' }).language, 'en')
  assert.equal(normalizeConfig({ language: '' }).language, '')
  assert.equal(normalizeConfig({ language: '   ' }).language, '')
  assert.equal(normalizeConfig({}).language, DEFAULT_CONFIG.language)
  for (const ruim of ['12', 'xyz1', 'p', 7]) {
    assert.throws(() => normalizeConfig({ language: ruim }), /Idioma inválido/, String(ruim))
  }
  assert.equal(normalizeConfig({ model: '  ' }).model, 'gpt-transcribe')
  assert.equal(normalizeConfig(undefined).baseUrl, DEFAULT_CONFIG.baseUrl)
})

test('modelo da OpenAI que vai ser desligado vira gpt-transcribe, só no endereço da OpenAI', () => {
  const desligados = ['whisper-1', 'gpt-4o-transcribe', 'gpt-4o-mini-transcribe', 'gpt-4o-mini-transcribe-2025-12-15', 'gpt-4o-mini-transcribe-2025-03-20', 'gpt-4o-transcribe-diarize']
  for (const model of desligados) {
    assert.equal(normalizeConfig({ baseUrl: 'https://api.openai.com/v1/', model }).model, 'gpt-transcribe', model)
  }
  // Outro provedor ou servidor local com o mesmo nome de modelo fica como está.
  for (const baseUrl of ['https://api.groq.com/openai/v1', 'http://127.0.0.1:8765/v1', 'https://api.openai.com.exemplo.com/v1']) {
    for (const model of desligados) assert.equal(normalizeConfig({ baseUrl, model }).model, model, `${baseUrl} ${model}`)
  }
  assert.equal(normalizeConfig({ baseUrl: 'https://api.openai.com/v1', model: 'modelo-novo' }).model, 'modelo-novo')
})

test('quem já tinha salvo whisper-1 na OpenAI passa a usar gpt-transcribe sem salvar de novo', async () => {
  await comPasta((userData) => {
    const arquivo = path.join(userData, 'config', 'speech-config.json')
    const salvo = JSON.stringify({ baseUrl: 'https://api.openai.com/v1', model: 'whisper-1', language: 'en' })
    fs.mkdirSync(path.dirname(arquivo), { recursive: true })
    fs.writeFileSync(arquivo, salvo)
    const store = createSpeechSettingsStore({ userData, safeStorage })
    assert.deepEqual(store.readConfig(), { baseUrl: 'https://api.openai.com/v1', model: 'gpt-transcribe', language: 'en' })
    // É o que a tela usa para o preço e para a chave do "não perguntar de novo".
    assert.equal(store.getConfig().model, 'gpt-transcribe')
    assert.equal(fs.readFileSync(arquivo, 'utf8'), salvo, 'ler não regrava o arquivo')
  })
})

test('salvar com idioma vazio grava idioma vazio (automático)', async () => {
  await comPasta((userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    store.saveConfig({ baseUrl: 'https://api.groq.com/openai/v1', model: 'm', language: '' })
    assert.equal(store.readConfig().language, '')
  })
})

test('a chave é gravada cifrada, nunca em texto puro, e o renderer só vê "configurada"', async () => {
  await comPasta(async (userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    assert.equal(store.getConfig().keyConfigured, false)
    await store.setKey('  sk-segredo-123  ')
    assert.equal(store.getConfig().keyConfigured, true)
    assert.equal('key' in store.getConfig(), false)
    assert.equal(await store.readKeyForRequest(), 'sk-segredo-123')
    for (const arquivo of fs.readdirSync(path.join(userData, 'config'))) {
      const conteudo = fs.readFileSync(path.join(userData, 'config', arquivo), 'latin1')
      assert.equal(conteudo.includes('sk-segredo-123'), false, `${arquivo} vazou a chave`)
    }
  })
})

test('sem cifra disponível a chave NÃO é gravada, e o erro explica o porquê', async () => {
  await comPasta(async (userData) => {
    const semCifra = assincrono({ ...cofreDeBrinquedo, isEncryptionAvailable: () => false })
    const store = createSpeechSettingsStore({ userData, safeStorage: semCifra })
    await assert.rejects(() => store.setKey('sk-x'), /armazenamento cifrado/)
    assert.equal(fs.existsSync(path.join(userData, 'config', 'speech-key.bin')), false)
    assert.equal(store.getConfig().keyConfigured, false)
  })
})

test('chave vazia é recusada; apagar a chave a remove', async () => {
  await comPasta(async (userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    await assert.rejects(() => store.setKey('   '), /Informe a chave/)
    await store.setKey('sk-x')
    await store.clearKey()
    assert.equal(store.getConfig().keyConfigured, false)
  })
})

test('a config persiste e um arquivo corrompido volta ao padrão sem quebrar', async () => {
  await comPasta((userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    store.saveConfig({ baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo', language: 'pt-BR' })
    assert.deepEqual(store.readConfig(), { baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo', language: 'pt' })
    fs.writeFileSync(path.join(userData, 'config', 'speech-config.json'), '{ nao json')
    assert.deepEqual(store.readConfig(), { ...DEFAULT_CONFIG })
  })
})

test('isLoopbackBaseUrl: só endereços desta máquina contam como servidor local', () => {
  for (const local of ['http://localhost:8080/v1', 'http://127.0.0.1:9000', 'https://localhost/v1']) {
    assert.equal(isLoopbackBaseUrl(local), true, local)
  }
  for (const remoto of ['https://api.openai.com/v1', 'http://192.168.0.5:8080', 'https://localhost.evil.com/v1', 'http://x', '', null]) {
    assert.equal(isLoopbackBaseUrl(remoto), false, String(remoto))
  }
})

test('a config diz se a chave é exigida: nuvem sim, servidor local não', async () => {
  await comPasta((userData) => {
    const store = createSpeechSettingsStore({ userData, safeStorage })
    assert.equal(store.getConfig().keyRequired, true)
    store.saveConfig({ baseUrl: 'http://127.0.0.1:8080/v1', model: 'base', language: 'pt' })
    assert.equal(store.getConfig().keyRequired, false)
    store.saveConfig({ baseUrl: 'https://api.groq.com/openai/v1', model: 'm', language: 'pt' })
    assert.equal(store.getConfig().keyRequired, true)
  })
})

test('com o addon, a chave já copiada não é decifrada: nem ao abrir, nem para dizer que existe (R5)', async () => {
  await comPasta(async (userData) => {
    let decifragens = 0
    const contado = assincrono({
      ...cofreDeBrinquedo,
      decryptString: (buffer) => { decifragens += 1; return cofreDeBrinquedo.decryptString(buffer) },
    })
    // Cofre do sistema de mentira, com a regra do Rust: só vale a cópia tirada do arquivo atual.
    let copia = ''
    const addon = { speechKeyReady: (origem) => copia.startsWith(`${origem}\n`) }
    const mirror = (_antes, depois) => { copia = depois.apiKey ?? '' }
    const abrir = () => createSpeechSettingsStore({ userData, safeStorage: contado, mirror, addon })
    const secretPath = path.join(userData, 'config', 'speech-key.bin')

    await abrir().setKey('sk-nova')
    assert.match(copia, /^[0-9a-f]{64}\nsk-nova$/)
    // Reabrindo o app: o aquecimento pula o ditado e a loja nem decifra.
    await aquecerCofres({ userData, safeStorage: contado, fora: ['config/speech-key.bin'] })
    const reaberto = abrir()
    await reaberto.pronto
    assert.equal(reaberto.getConfig().keyConfigured, true)
    assert.equal(reaberto.origemNoCofre(), copia.split('\n')[0])
    assert.equal(decifragens, 0)

    // Cópia de outro arquivo (outro perfil, troca que falhou): volta ao arquivo e recopia.
    copia = 'outra\nsk-velha'
    assert.equal(reaberto.origemNoCofre(), null)
    assert.equal(await reaberto.readKeyForRequest(), 'sk-nova')
    await abrir().pronto
    assert.match(copia, /\nsk-nova$/)

    await reaberto.clearKey()
    assert.equal(copia, '')
    assert.equal(fs.existsSync(secretPath), false)
    assert.equal(reaberto.getConfig().keyConfigured, false)
  })
})

test('a chave do ditado é copiada ao abrir, ao trocar e ao apagar; o arquivo continua sendo o lido', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-speech-copia-'))
  const safeStorage = assincrono({
    isEncryptionAvailable: () => true,
    encryptString: (value) => Buffer.from(value, 'utf8'),
    decryptString: (value) => value.toString('utf8'),
  })
  const copias = []
  const mirror = (antes, depois) => copias.push([antes, depois])
  try {
    const store = createSpeechSettingsStore({ userData, safeStorage, mirror })
    assert.deepEqual(copias, [], 'sem chave não há o que copiar')
    await store.setKey('sk-um')
    await store.setKey('sk-dois')
    assert.equal(await store.readKeyForRequest(), 'sk-dois')
    await createSpeechSettingsStore({ userData, safeStorage, mirror }).pronto
    await store.clearKey()
    assert.deepEqual(copias, [
      [{}, { apiKey: 'sk-um' }],
      [{ apiKey: 'sk-um' }, { apiKey: 'sk-dois' }],
      [{}, { apiKey: 'sk-dois' }],
      [{ apiKey: 'sk-dois' }, {}],
    ])
  } finally {
    fs.rmSync(userData, { recursive: true, force: true })
  }
})
