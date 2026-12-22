'use strict'

require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { spawnSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { removeTreeSync } = require('./build-output.cjs')

const APP = path.join(__dirname, '..')
const SCRIPT = path.join(__dirname, 'modulo-assinar.cjs')
const PILOTO = path.join(APP, '../docs/modulos/imagem-para-redes-sociais.fxmodule')

test('cria a chave cifrada, assina só o que entra no catálogo e o app confere', async (t) => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-assinar-'))
  t.after(() => removeTreeSync(pasta))
  const env = { ...process.env, FELIXO_CATALOGO_SENHA: 'senha-de-teste' }
  const rodar = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8', env })
  const chave = path.join(pasta, 'chave.pem')
  const modulo = path.join(pasta, 'modulo.fxmodule')

  const criada = rodar('chave', chave)
  assert.equal(criada.status, 0, criada.stderr)
  assert.match(fs.readFileSync(chave, 'utf8'), /ENCRYPTED PRIVATE KEY/)
  assert.equal(rodar('chave', chave).status, 1, 'não escreve por cima de uma chave')
  assert.match(rodar('chave', path.join(__dirname, 'chave.pem')).stderr, /dentro do repositório/)

  const original = fs.readFileSync(PILOTO, 'utf8')
  fs.writeFileSync(modulo, original)
  const semPublicador = rodar('assinar', chave, modulo)
  assert.equal(semPublicador.status, 1)
  assert.match(semPublicador.stderr, /sem "publisher"/)
  assert.equal(fs.readFileSync(modulo, 'utf8'), original)

  fs.writeFileSync(modulo, JSON.stringify({ ...JSON.parse(original), publisher: 'Alguém' }))
  const assinado = rodar('assinar', chave, modulo)
  assert.equal(assinado.status, 0, assinado.stderr)

  const [, id, publicKey] = /id: '(\w+)', publicKey: '([\w-]+)'/.exec(criada.stdout)
  const { runnerImport } = await import('vite')
  const fonte = path.join(APP, 'src/features/canvas/services/agent-module-signature.ts')
  const { module: app } = await runnerImport(fonte, { configFile: false, root: APP })
  assert.deepEqual(await app.checkModuleSignature(fs.readFileSync(modulo, 'utf8'), [{ id, publicKey }]), { ok: true })
})
