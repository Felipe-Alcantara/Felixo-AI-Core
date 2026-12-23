'use strict'

const assert = require('node:assert/strict')
const path = require('node:path')
const { test, beforeEach } = require('node:test')

const {
  ABI_ESPERADA,
  carregarCofreNativo,
  caminhoForaDoAsar,
  nativeAddonFileName,
  obterCofreNativo,
  resumirCofreNativo,
  zerarCofreNativoParaTeste,
} = require('./native-loader.cjs')

// Sem compilar Rust: o addon é um objeto falso e o disco, uma função.
const DIR = path.join('raiz', 'native', 'felixo-vault')
const base = (extra = {}) => ({ env: {}, platform: 'linux', arch: 'x64', dir: DIR, existsSync: () => true, ...extra })

beforeEach(() => zerarCofreNativoParaTeste())

test('o nome do .node é plataforma-arquitetura, como o script de build grava', () => {
  assert.equal(nativeAddonFileName('win32', 'x64'), 'felixo-vault.win32-x64.node')
  assert.equal(nativeAddonFileName('linux', 'arm64'), 'felixo-vault.linux-arm64.node')
  assert.equal(nativeAddonFileName('darwin', 'arm64'), 'felixo-vault.darwin-arm64.node')
})

test('com o addon certo, devolve o addon e a versão da ABI', () => {
  const addon = { abiVersion: () => ABI_ESPERADA }
  let pedido = null
  const resultado = carregarCofreNativo(base({ requireFn: (caminho) => ((pedido = caminho), addon) }))

  assert.equal(resultado.addon, addon)
  assert.equal(resultado.motivo, 'carregado')
  assert.equal(resultado.abiVersion, ABI_ESPERADA)
  assert.equal(pedido, path.join(DIR, 'felixo-vault.linux-x64.node'))
})

test('FELIXO_DISABLE_NATIVE=1 nem tenta carregar', () => {
  const resultado = carregarCofreNativo(base({
    env: { FELIXO_DISABLE_NATIVE: '1' },
    existsSync: () => assert.fail('não devia nem olhar o disco'),
    requireFn: () => assert.fail('não devia tentar o require'),
  }))

  assert.equal(resultado.addon, null)
  assert.equal(resultado.motivo, 'desativado-por-ambiente')
})

test('outro valor de FELIXO_DISABLE_NATIVE não desliga o addon', () => {
  const addon = { abiVersion: () => ABI_ESPERADA }
  const resultado = carregarCofreNativo(base({ env: { FELIXO_DISABLE_NATIVE: '0' }, requireFn: () => addon }))
  assert.equal(resultado.addon, addon)
})

test('sem o .node no pacote, não tenta o require e cai na reserva', () => {
  const resultado = carregarCofreNativo(base({
    existsSync: () => false,
    requireFn: () => assert.fail('não devia tentar o require'),
  }))

  assert.equal(resultado.addon, null)
  assert.equal(resultado.motivo, 'ausente')
})

test('addon que não carrega (libc, antivírus) vira reserva com a causa, sem lançar', () => {
  const resultado = carregarCofreNativo(base({
    requireFn: () => {
      throw new Error('invalid ELF header\nsegunda linha')
    },
  }))

  assert.equal(resultado.addon, null)
  assert.equal(resultado.motivo, 'falha-ao-carregar: invalid ELF header')
})

test('addon com ABI diferente é recusado', () => {
  const resultado = carregarCofreNativo(base({ requireFn: () => ({ abiVersion: () => ABI_ESPERADA + 1 }) }))

  assert.equal(resultado.addon, null)
  assert.equal(resultado.abiVersion, ABI_ESPERADA + 1)
  assert.equal(resultado.motivo, `abi-incompativel (addon ${ABI_ESPERADA + 1}, esperado ${ABI_ESPERADA})`)
})

test('addon sem abiVersion, ou cuja abiVersion lança, é recusado', () => {
  assert.equal(carregarCofreNativo(base({ requireFn: () => ({}) })).motivo, 'sem-abiVersion')

  const resultado = carregarCofreNativo(base({
    requireFn: () => ({
      abiVersion: () => {
        throw new Error('panic no cofre nativo: x')
      },
    }),
  }))
  assert.equal(resultado.addon, null)
  assert.equal(resultado.motivo, 'falha-na-abiVersion: panic no cofre nativo: x')
})

test('dentro do app.asar o .node é procurado em app.asar.unpacked', () => {
  const dir = path.join('r', 'resources', 'app.asar', 'native', 'felixo-vault')
  let pedido = null
  carregarCofreNativo(base({ dir, requireFn: (caminho) => ((pedido = caminho), { abiVersion: () => ABI_ESPERADA }) }))

  assert.equal(pedido, path.join('r', 'resources', 'app.asar.unpacked', 'native', 'felixo-vault', 'felixo-vault.linux-x64.node'))
  assert.equal(caminhoForaDoAsar('/x/app.asar.unpacked/y'), '/x/app.asar.unpacked/y')
})

test('o resultado do processo é decidido e registrado uma vez só', () => {
  const mensagens = []
  let carregamentos = 0
  const opcoes = base({
    log: (mensagem) => mensagens.push(mensagem),
    requireFn: () => {
      carregamentos += 1
      return { abiVersion: () => ABI_ESPERADA }
    },
  })

  const primeiro = obterCofreNativo(opcoes)
  const segundo = obterCofreNativo(opcoes)

  assert.equal(primeiro, segundo)
  assert.equal(carregamentos, 1)
  assert.deepEqual(mensagens, ['[felixo] cofre: addon nativo em uso (abi ' + ABI_ESPERADA + ')'])
})

test('sem addon, o registro único diz que a reserva em JS está em uso e por quê', () => {
  const mensagens = []
  obterCofreNativo(base({ existsSync: () => false, log: (mensagem) => mensagens.push(mensagem) }))

  assert.deepEqual(mensagens, ['[felixo] cofre: reserva em JS em uso (motivo: ausente)'])
})

test('o resumo do relatório não leva o objeto do addon', () => {
  obterCofreNativo(base({ requireFn: () => ({ abiVersion: () => ABI_ESPERADA }), log: () => {} }))

  assert.deepEqual(resumirCofreNativo(), { carregado: true, motivo: 'carregado', abiVersion: 3, abiEsperada: 3 })
})
