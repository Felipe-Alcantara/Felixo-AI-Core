'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const { test } = require('node:test')

const { AREAS, CODES, LIMITE_VALOR_BYTES, VaultError, createSecretVault } = require('./secret-vault.cjs')
const { assincrono } = require('../__fixtures__/safe-storage.cjs')

const USER_DATA = path.join('raiz', 'userData')
const SEM_ADDON = () => ({ addon: null, motivo: 'ausente' })

/** Disco em memória: o que a reserva grava e lê, sem tocar o disco real. */
function createMemoryFs() {
  const arquivos = new Map()
  const gravacoes = []
  const erroDeArquivo = (code) => Object.assign(new Error(`${code}: arquivo`), { code })
  return {
    arquivos,
    gravacoes,
    mkdirSync() {},
    readFileSync(caminho) {
      if (!arquivos.has(caminho)) throw erroDeArquivo('ENOENT')
      return arquivos.get(caminho)
    },
    writeFileSync(caminho, conteudo, opcoes) {
      gravacoes.push({ caminho, opcoes })
      arquivos.set(caminho, Buffer.from(conteudo))
    },
    renameSync(origem, destino) {
      arquivos.set(destino, arquivos.get(origem))
      arquivos.delete(origem)
    },
    unlinkSync(caminho) {
      if (!arquivos.has(caminho)) throw erroDeArquivo('ENOENT')
      arquivos.delete(caminho)
    },
  }
}

/** `safeStorage` falso: cifra reversível, e recusa o que não foi cifrado por ele (outro chaveiro). */
const cifrarFalso = (texto) => Buffer.from(`ENC1:${Buffer.from(texto, 'utf8').toString('base64')}`)

function createFakeSafeStorage({ disponivel = true, backend } = {}) {
  return assincrono({
    isEncryptionAvailable: () => disponivel,
    getSelectedStorageBackend: backend ? () => backend : undefined,
    encryptString: cifrarFalso,
    decryptString(buffer) {
      const texto = Buffer.from(buffer).toString('utf8')
      if (!texto.startsWith('ENC1:')) throw new Error('Error while decrypting the ciphertext provided to safeStorage.decryptString.')
      return Buffer.from(texto.slice(5), 'base64').toString('utf8')
    },
  })
}

function createReservaVault(extra = {}) {
  const fileSystem = createMemoryFs()
  const vault = createSecretVault({
    userData: USER_DATA,
    safeStorage: createFakeSafeStorage(),
    fileSystem,
    carregarAddon: SEM_ADDON,
    ...extra,
  })
  return { vault, fileSystem }
}

function arquivoDa(area) {
  return path.join(USER_DATA, 'vault', `${area}.bin`)
}

function erroComCodigo(code) {
  return (erro) => {
    assert.ok(erro instanceof VaultError, `esperava VaultError, veio ${erro}`)
    assert.equal(erro.code, code)
    return true
  }
}

/** Addon falso com a mesma API e os mesmos erros (`error.code`) do real, em memória. */
function createFakeAddon({ limite = Infinity } = {}) {
  const itens = new Map()
  const chamadas = []
  const erroDoAddon = (code, message) => Object.assign(new Error(message), { code })
  const chave = (area, nome) => `${area}\u0000${nome}`
  const addon = {
    itens,
    chamadas,
    falha: null,
    abiVersion: () => 2,
    has(area, nome) {
      chamadas.push(['has', area, nome])
      if (addon.falha) throw addon.falha
      return itens.has(chave(area, nome))
    },
    get(area, nome) {
      chamadas.push(['get', area, nome])
      if (addon.falha) throw addon.falha
      return itens.get(chave(area, nome)) ?? null
    },
    set(area, nome, valor) {
      chamadas.push(['set', area, nome])
      if (addon.falha) throw addon.falha
      if (Buffer.byteLength(valor) > limite) throw erroDoAddon(CODES.LIMITE_DO_BACKEND, 'passa do limite do chaveiro')
      itens.set(chave(area, nome), valor)
    },
    delete(area, nome) {
      chamadas.push(['delete', area, nome])
      if (addon.falha) throw addon.falha
      itens.delete(chave(area, nome))
    },
    list(area) {
      chamadas.push(['list', area])
      if (addon.falha) throw addon.falha
      return [...itens.keys()].filter((k) => k.startsWith(`${area}\u0000`)).map((k) => k.split('\u0000')[1]).sort()
    },
    status() {
      chamadas.push(['status'])
      return {
        backend: 'fake',
        disponivel: true,
        motivo: undefined,
        limiteValorBytes: 4096,
        limiteDoBackendBytes: limite === Infinity ? undefined : limite,
        areas: Object.fromEntries(AREAS.map((a) => [a, addon.list(a).length])),
      }
    },
  }
  return addon
}

function createNativeVault({ addon = createFakeAddon(), ...extra } = {}) {
  const { vault, fileSystem } = createReservaVault({ carregarAddon: () => ({ addon, motivo: 'carregado' }), ...extra })
  return { vault, fileSystem, addon }
}

// ---------------------------------------------------------------------------
// Reserva em JS (sem addon)
// ---------------------------------------------------------------------------

test('sem addon, o modo é reserva e o motivo vem do loader', async () => {
  const { vault } = createReservaVault()
  assert.equal(vault.modo, 'reserva')
  const status = await vault.status()
  assert.equal(status.modo, 'reserva')
  assert.equal(status.motivoDaReserva, 'ausente')
})

test('reserva: ausente é null/false/lista vazia, nunca erro', async () => {
  const { vault } = createReservaVault()
  assert.equal(await vault.get('notion', 'x'), null)
  assert.equal(await vault.has('notion', 'x'), false)
  assert.deepEqual(await vault.list('notion'), [])
  await vault.delete('notion', 'x')
})

test('reserva: set, get, has, list e delete de ida e volta; o arquivo some quando a área esvazia', async () => {
  const { vault, fileSystem } = createReservaVault()
  await vault.set('mcp', 'b', 'valor-b')
  await vault.set('mcp', 'a', 'valor-ã')
  assert.equal(await vault.get('mcp', 'a'), 'valor-ã')
  assert.equal(await vault.has('mcp', 'b'), true)
  assert.deepEqual(await vault.list('mcp'), ['a', 'b'])

  await vault.set('mcp', 'a', 'novo')
  assert.equal(await vault.get('mcp', 'a'), 'novo')
  assert.deepEqual(await vault.list('mcp'), ['a', 'b'])

  await vault.delete('mcp', 'a')
  assert.equal(await vault.get('mcp', 'a'), null)
  assert.deepEqual(await vault.list('mcp'), ['b'])
  await vault.delete('mcp', 'b')
  assert.equal(fileSystem.arquivos.has(arquivoDa('mcp')), false)
  assert.deepEqual(await vault.list('mcp'), [])
})

test('reserva: o arquivo é cifrado, em modo 0600, por temporário + rename', async () => {
  const { vault, fileSystem } = createReservaVault()
  await vault.set('speech', 'chave', 'SEGREDO-EM-CLARO')

  const gravado = fileSystem.arquivos.get(arquivoDa('speech'))
  assert.ok(!gravado.toString('utf8').includes('SEGREDO-EM-CLARO'))
  assert.ok(!gravado.toString('utf8').includes('chave'))
  assert.equal(fileSystem.gravacoes.length, 1)
  assert.match(fileSystem.gravacoes[0].caminho, /\.tmp$/)
  assert.equal(fileSystem.gravacoes[0].opcoes.mode, 0o600)
  assert.equal([...fileSystem.arquivos.keys()].some((c) => c.endsWith('.tmp')), false)
})

test('reserva: cada área tem o seu arquivo e o seu conjunto de nomes', async () => {
  const { vault, fileSystem } = createReservaVault()
  await vault.set('notion', 'x', 'n')
  await vault.set('mcp', 'x', 'm')
  assert.equal(await vault.get('notion', 'x'), 'n')
  assert.equal(await vault.get('mcp', 'x'), 'm')
  assert.deepEqual(await vault.list('speech'), [])
  assert.equal(fileSystem.arquivos.size, 2)
})

test('reserva: a opção arquivos troca o caminho de uma área', async () => {
  const { vault, fileSystem } = createReservaVault({ arquivos: { notion: path.join('outro', 'n.bin') } })
  await vault.set('notion', 'x', 'v')
  assert.equal(fileSystem.arquivos.has(path.join('outro', 'n.bin')), true)
})

test('reserva: nomes ordenados pelos bytes UTF-8, como o Rust', async () => {
  const { vault } = createReservaVault()
  for (const nome of ['\u{1F600}', '～', 'b', 'a']) await vault.set('mcp', nome, 'v')
  // Em UTF-16 o emoji (D83D...) vem antes de U+FF5E; em UTF-8 ele vem depois.
  assert.deepEqual(await vault.list('mcp'), ['a', 'b', '～', '\u{1F600}'])
})

test('área, nome e valor inválidos são recusados com códigos próprios', async () => {
  const { vault, fileSystem } = createReservaVault()
  for (const area of ['outra', '', 'NOTION', 'notion ', undefined, 3, null]) {
    await assert.rejects(() => vault.get(area, 'x'), erroComCodigo(CODES.AREA_INVALIDA), String(area))
    await assert.rejects(() => vault.list(area), erroComCodigo(CODES.AREA_INVALIDA))
  }
  for (const nome of ['', ' x', 'x ', 'a\nb', 'a\u0000b', '__indice__', '__sonda__', 'n'.repeat(129), undefined, 7, 'a\uD800b']) {
    await assert.rejects(() => vault.set('notion', nome, 'v'), erroComCodigo(CODES.NOME_INVALIDO), JSON.stringify(nome))
    await assert.rejects(() => vault.has('notion', nome), erroComCodigo(CODES.NOME_INVALIDO))
  }
  await vault.set('notion', 'n'.repeat(128), 'v')
  await vault.set('notion', 'conexão/ação:1', 'v')
  for (const valor of ['', undefined, null, 42, 'a\uD800b']) {
    await assert.rejects(() => vault.set('notion', 'x', valor), erroComCodigo(CODES.VALOR_INVALIDO), String(valor))
  }
  assert.equal(fileSystem.gravacoes.length, 2, 'nada foi gravado pelos pedidos recusados')
})

test('o teto do valor é de 4096 bytes UTF-8, não de caracteres', async () => {
  const { vault } = createReservaVault()
  await vault.set('notion', 'no-teto', 'a'.repeat(LIMITE_VALOR_BYTES))
  assert.equal((await vault.get('notion', 'no-teto')).length, LIMITE_VALOR_BYTES)
  await assert.rejects(() => vault.set('notion', 'x', 'a'.repeat(LIMITE_VALOR_BYTES + 1)), erroComCodigo(CODES.VALOR_GRANDE))
  await assert.rejects(() => vault.set('notion', 'x', 'ã'.repeat(2049)), erroComCodigo(CODES.VALOR_GRANDE))
  assert.equal(await vault.has('notion', 'x'), false)
})

test('reserva: arquivo ilegível nunca é vazio e nunca é sobrescrito', async () => {
  const casos = {
    'cifrado por outro chaveiro': Buffer.from('lixo-que-o-safestorage-nao-abre'),
    'não é um objeto': cifrarFalso('[1,2]'),
    'valor que não é texto': cifrarFalso('{"a":{"b":"c"}}'),
    'nome inválido': cifrarFalso('{"__indice__":"x"}'),
    'JSON quebrado': cifrarFalso('{"a":'),
  }
  for (const [descricao, conteudo] of Object.entries(casos)) {
    const { vault, fileSystem } = createReservaVault()
    fileSystem.arquivos.set(arquivoDa('mcp'), conteudo)
    for (const operacao of [
      () => vault.get('mcp', 'a'),
      () => vault.has('mcp', 'a'),
      () => vault.list('mcp'),
      () => vault.set('mcp', 'novo', 'v'),
      () => vault.delete('mcp', 'a'),
    ]) {
      await assert.rejects(operacao, erroComCodigo(CODES.ILEGIVEL), descricao)
    }
    assert.equal(fileSystem.arquivos.get(arquivoDa('mcp')), conteudo, `${descricao}: o arquivo continua como estava`)
    assert.equal(fileSystem.gravacoes.length, 0, descricao)
  }
})

test('reserva: falha de leitura que não é ENOENT também é ilegível', async () => {
  const { vault, fileSystem } = createReservaVault()
  fileSystem.readFileSync = () => {
    throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
  }
  await assert.rejects(() => vault.get('notion', 'x'), erroComCodigo(CODES.ILEGIVEL))
})

test('reserva: sem criptografia de verdade é indisponível; ler área sem arquivo continua null', async () => {
  const casos = {
    'sem safeStorage': null,
    'criptografia indisponível': createFakeSafeStorage({ disponivel: false }),
    'backend basic_text': createFakeSafeStorage({ backend: 'basic_text' }),
  }
  for (const [descricao, safeStorage] of Object.entries(casos)) {
    const { vault, fileSystem } = createReservaVault({ safeStorage })
    assert.equal(await vault.get('notion', 'x'), null, descricao)
    await assert.rejects(() => vault.set('notion', 'x', 'v'), erroComCodigo(CODES.INDISPONIVEL), descricao)
    // Há arquivo, mas não dá para abrir sem cifra: indisponível, não vazio.
    fileSystem.arquivos.set(arquivoDa('notion'), Buffer.from('qualquer'))
    await assert.rejects(() => vault.get('notion', 'x'), erroComCodigo(CODES.INDISPONIVEL), descricao)
    const status = await vault.status()
    assert.equal(status.disponivel, false, descricao)
    assert.equal(status.motivo, CODES.INDISPONIVEL)
    assert.ok(Object.values(status.areas).every((n) => n === null))
  }
})

test('reserva: falha ao gravar vira INDISPONIVEL e deixa o arquivo anterior', async () => {
  const { vault, fileSystem } = createReservaVault()
  await vault.set('notion', 'x', 'antes')
  const anterior = fileSystem.arquivos.get(arquivoDa('notion'))
  fileSystem.renameSync = () => {
    throw new Error('disco cheio')
  }
  await assert.rejects(() => vault.set('notion', 'x', 'depois'), erroComCodigo(CODES.INDISPONIVEL))
  assert.equal(fileSystem.arquivos.get(arquivoDa('notion')), anterior)
})

test('reserva: status conta por área e nunca traz valores', async () => {
  const { vault } = createReservaVault({ safeStorage: createFakeSafeStorage({ backend: 'gnome_libsecret' }) })
  await vault.set('notion', 'a', 'SEGREDO-1')
  await vault.set('notion', 'b', 'SEGREDO-2')
  await vault.set('mcp', 'm', 'SEGREDO-3')
  const status = await vault.status()
  assert.deepEqual(status.areas, { 'cli-accounts': 0, notion: 2, mcp: 1, speech: 0 })
  assert.equal(status.backend, 'safestorage:gnome_libsecret')
  assert.equal(status.disponivel, true)
  assert.equal(status.limiteValorBytes, 4096)
  assert.equal(status.limiteDoBackendBytes, null)
  assert.ok(!JSON.stringify(status).includes('SEGREDO'))
})

test('reserva: status com uma área ilegível marca só ela como null', async () => {
  const { vault, fileSystem } = createReservaVault()
  await vault.set('notion', 'a', 'v')
  fileSystem.arquivos.set(arquivoDa('mcp'), Buffer.from('lixo'))
  const { areas } = await vault.status()
  assert.equal(areas.mcp, null)
  assert.equal(areas.notion, 1)
})

test('createSecretVault exige userData', () => {
  assert.throws(() => createSecretVault({ safeStorage: createFakeSafeStorage() }), /userData/)
})

// ---------------------------------------------------------------------------
// Com addon (falso)
// ---------------------------------------------------------------------------

test('com addon, delega tudo a ele e não toca a reserva', async () => {
  const { vault, fileSystem, addon } = createNativeVault()
  assert.equal(vault.modo, 'nativo')
  await vault.set('notion', 'b', 'vb')
  await vault.set('notion', 'a', 'va')
  assert.equal(await vault.get('notion', 'a'), 'va')
  assert.equal(await vault.has('notion', 'b'), true)
  assert.deepEqual(await vault.list('notion'), ['a', 'b'])
  await vault.delete('notion', 'a')
  assert.equal(await vault.get('notion', 'a'), null)
  assert.equal(addon.itens.size, 1)
  assert.equal(fileSystem.gravacoes.length, 0)
  assert.equal(fileSystem.arquivos.size, 0)
})

test('com addon, os argumentos inválidos são recusados antes de chegar nele', async () => {
  const { vault, addon } = createNativeVault()
  await assert.rejects(() => vault.get('outra', 'x'), erroComCodigo(CODES.AREA_INVALIDA))
  await assert.rejects(() => vault.set('notion', ' x', 'v'), erroComCodigo(CODES.NOME_INVALIDO))
  await assert.rejects(() => vault.set('notion', 'x', ''), erroComCodigo(CODES.VALOR_INVALIDO))
  await assert.rejects(() => vault.set('notion', 'x', 'a'.repeat(4097)), erroComCodigo(CODES.VALOR_GRANDE))
  assert.deepEqual(addon.chamadas, [])
})

test('com addon, ilegível e indisponível passam como estão e NÃO viram ausente nem caem na reserva', async () => {
  for (const code of [CODES.ILEGIVEL, CODES.INDISPONIVEL]) {
    const { vault, fileSystem, addon } = createNativeVault()
    fileSystem.arquivos.set(arquivoDa('notion'), cifrarFalso('{"x":"da-reserva"}'))
    addon.falha = Object.assign(new Error('falha do chaveiro'), { code })
    await assert.rejects(() => vault.get('notion', 'x'), erroComCodigo(code))
    await assert.rejects(() => vault.has('notion', 'x'), erroComCodigo(code))
    await assert.rejects(() => vault.list('notion'), erroComCodigo(code))
    await assert.rejects(() => vault.set('notion', 'x', 'v'), erroComCodigo(code))
    await assert.rejects(() => vault.delete('notion', 'x'), erroComCodigo(code))
  }
})

test('com addon, erro sem código (panic do Rust, TypeError) vira VAULT_INTERNO com a causa', async () => {
  const { vault, addon } = createNativeVault()
  addon.falha = new Error('panic no cofre nativo: explodiu\n  at ...')
  await assert.rejects(
    () => vault.get('notion', 'x'),
    (erro) => {
      assert.equal(erro.code, CODES.INTERNO)
      assert.match(erro.message, /explodiu/)
      assert.doesNotMatch(erro.message, /at \.\.\./)
      assert.equal(erro.cause, addon.falha)
      return true
    },
  )
})

test('valor acima do limite do chaveiro vai para a reserva e o get o encontra', async () => {
  const { vault, fileSystem, addon } = createNativeVault({ addon: createFakeAddon({ limite: 10 }) })
  const grande = 'g'.repeat(50)
  await vault.set('mcp', 'grande', grande)
  await vault.set('mcp', 'pequeno', 'p')

  assert.equal(addon.itens.has('mcp\u0000grande'), false)
  assert.equal(fileSystem.arquivos.has(arquivoDa('mcp')), true)
  assert.equal(await vault.get('mcp', 'grande'), grande)
  assert.equal(await vault.has('mcp', 'grande'), true)
  assert.equal(await vault.get('mcp', 'pequeno'), 'p')
  assert.deepEqual(await vault.list('mcp'), ['grande', 'pequeno'])

  await vault.delete('mcp', 'grande')
  assert.equal(await vault.get('mcp', 'grande'), null)
  assert.equal(fileSystem.arquivos.has(arquivoDa('mcp')), false)
})

test('o valor que antes era grande e agora cabe passa a morar só no chaveiro', async () => {
  const { vault, fileSystem, addon } = createNativeVault({ addon: createFakeAddon({ limite: 10 }) })
  await vault.set('mcp', 'k', 'g'.repeat(50))
  await vault.set('mcp', 'k', 'curto')
  assert.equal(addon.itens.get('mcp\u0000k'), 'curto')
  assert.equal(fileSystem.arquivos.has(arquivoDa('mcp')), false)
  await vault.delete('mcp', 'k')
  assert.equal(await vault.get('mcp', 'k'), null)
})

test('o valor que antes era pequeno e agora passa do limite não deixa cópia velha no chaveiro', async () => {
  const { vault, addon } = createNativeVault({ addon: createFakeAddon({ limite: 10 }) })
  await vault.set('mcp', 'k', 'curto')
  await vault.set('mcp', 'k', 'g'.repeat(50))
  assert.equal(addon.itens.has('mcp\u0000k'), false)
  assert.equal(await vault.get('mcp', 'k'), 'g'.repeat(50))
})

test('limite do chaveiro com a reserva indisponível: o erro da reserva aparece e nada é perdido', async () => {
  const { vault, addon } = createNativeVault({
    addon: createFakeAddon({ limite: 10 }),
    safeStorage: createFakeSafeStorage({ disponivel: false }),
  })
  await vault.set('mcp', 'k', 'curto')
  await assert.rejects(() => vault.set('mcp', 'k', 'g'.repeat(50)), erroComCodigo(CODES.INDISPONIVEL))
  assert.equal(addon.itens.get('mcp\u0000k'), 'curto')
})

test('com addon, status passa o do addon com modo nativo', async () => {
  const { vault } = createNativeVault()
  await vault.set('notion', 'a', 'SEGREDO')
  const status = await vault.status()
  assert.equal(status.modo, 'nativo')
  assert.equal(status.backend, 'fake')
  assert.equal(status.areas.notion, 1)
  assert.ok(!JSON.stringify(status).includes('SEGREDO'))
})

test('o addon é resolvido uma vez e só na primeira operação', async () => {
  let carregamentos = 0
  const addon = createFakeAddon()
  const vault = createSecretVault({
    userData: USER_DATA,
    safeStorage: createFakeSafeStorage(),
    fileSystem: createMemoryFs(),
    carregarAddon: () => {
      carregamentos += 1
      return { addon, motivo: 'carregado' }
    },
  })
  assert.equal(carregamentos, 0)
  await vault.get('notion', 'x')
  await vault.get('notion', 'y')
  assert.equal(carregamentos, 1)
})
