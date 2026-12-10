'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { build, cargoLibraryFileName, describeTarget, parseArgs } = require('./build-native-vault.cjs')

test('a biblioteca do cargo tem o nome de cada sistema', () => {
  assert.equal(cargoLibraryFileName('win32'), 'felixo_vault.dll')
  assert.equal(cargoLibraryFileName('darwin'), 'libfelixo_vault.dylib')
  assert.equal(cargoLibraryFileName('linux'), 'libfelixo_vault.so')
})

test('parseArgs separa o que é do script do que vai ao cargo', () => {
  assert.deepEqual(parseArgs([]), { cargo: true, target: null, verify: false, cargoArgs: [] })
  assert.deepEqual(parseArgs(['--no-cargo']), { cargo: false, target: null, verify: false, cargoArgs: [] })
  assert.deepEqual(parseArgs(['--verify']), { cargo: true, target: null, verify: true, cargoArgs: [] })
  assert.deepEqual(parseArgs(['--', '-j', '2']), { cargo: true, target: null, verify: false, cargoArgs: ['-j', '2'] })
  assert.throws(() => parseArgs(['--verify', '--target', 'aarch64-unknown-linux-gnu']), /não combina/)
  assert.equal(parseArgs(['--target', 'aarch64-unknown-linux-gnu']).target, 'aarch64-unknown-linux-gnu')
  assert.throws(() => parseArgs(['--target']), /exige um valor/)
  assert.throws(() => parseArgs(['--outra']), /desconhecido/)
})

test('o alvo do rustc vira o par plataforma-arquitetura do nome do .node', () => {
  assert.deepEqual(describeTarget('aarch64-unknown-linux-gnu'), { platform: 'linux', arch: 'arm64' })
  assert.deepEqual(describeTarget('x86_64-pc-windows-msvc'), { platform: 'win32', arch: 'x64' })
  assert.deepEqual(describeTarget('aarch64-apple-darwin'), { platform: 'darwin', arch: 'arm64' })
  assert.throws(() => describeTarget('riscv64-unknown-linux-gnu'), /não suportado/)
})

test('compilação cruzada: lê de target/<triple>/release e nomeia pelo alvo, não pelo host', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-vault-cross-'))
  try {
    const alvo = path.join(raiz, 'target')
    fs.mkdirSync(path.join(alvo, 'aarch64-unknown-linux-gnu', 'release'), { recursive: true })
    fs.writeFileSync(path.join(alvo, 'aarch64-unknown-linux-gnu', 'release', 'libfelixo_vault.so'), 'arm')

    const gerado = build(
      { cargo: false, target: 'aarch64-unknown-linux-gnu', cargoArgs: [] },
      { env: { CARGO_TARGET_DIR: alvo }, platform: 'win32', arch: 'x64', outDir: raiz },
    )

    assert.equal(gerado, path.join(raiz, 'felixo-vault.linux-arm64.node'))
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true })
  }
})

test('--no-cargo copia a biblioteca de CARGO_TARGET_DIR para o nome que o loader procura', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-vault-build-'))
  const alvo = path.join(raiz, 'target')
  const saida = path.join(raiz, 'saida') // nunca o diretório real do crate: lá pode haver um addon de verdade
  try {
    fs.mkdirSync(path.join(alvo, 'release'), { recursive: true })
    fs.mkdirSync(saida)
    fs.writeFileSync(path.join(alvo, 'release', 'libfelixo_vault.so'), 'binario falso')

    const gerado = build(
      { cargo: false, cargoArgs: [] },
      { env: { CARGO_TARGET_DIR: alvo }, platform: 'linux', arch: 'x64', outDir: saida },
    )

    assert.equal(gerado, path.join(saida, 'felixo-vault.linux-x64.node'))
    assert.equal(fs.readFileSync(gerado, 'utf8'), 'binario falso')
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true })
  }
})

test('--verify reprova um .node que não carrega, com o motivo', () => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-vault-verify-'))
  try {
    fs.mkdirSync(path.join(raiz, 'release'))
    fs.writeFileSync(path.join(raiz, 'release', 'libfelixo_vault.so'), 'isto não é uma biblioteca')

    assert.throws(
      () => build(
        { cargo: false, target: null, verify: true, cargoArgs: [] },
        { env: { CARGO_TARGET_DIR: raiz }, platform: 'linux', arch: 'x64', outDir: raiz },
      ),
      /não carregou \(motivo: falha-ao-carregar/,
    )
  } finally {
    fs.rmSync(raiz, { recursive: true, force: true })
  }
})

test('sem a biblioteca do cargo, falha dizendo onde procurou', () => {
  const alvo = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-vault-vazio-'))
  try {
    assert.throws(
      () => build({ cargo: false, cargoArgs: [] }, { env: { CARGO_TARGET_DIR: alvo }, platform: 'linux', arch: 'x64', outDir: alvo }),
      /Biblioteca não encontrada/,
    )
  } finally {
    fs.rmSync(alvo, { recursive: true, force: true })
  }
})
