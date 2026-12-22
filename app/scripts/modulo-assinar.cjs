'use strict'

/**
 * Para quem mantém o catálogo de módulos (`docs/projeto/MODULOS.md`, seção 6). A senha da chave vem
 * de FELIXO_CATALOGO_SENHA, para não ficar no histórico do terminal.
 *
 *   node scripts/modulo-assinar.cjs chave <chave.pem>
 *   node scripts/modulo-assinar.cjs assinar <chave.pem> <modulo.fxmodule>
 */

const { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, webcrypto } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const APP = path.join(__dirname, '..')
const USO = 'Uso: modulo-assinar.cjs chave <chave.pem> | assinar <chave.pem> <modulo.fxmodule>'

const idDaChave = (publica) => createHash('sha256').update(publica.export({ format: 'jwk' }).x).digest('hex').slice(0, 8)

function criarChave(arquivo, passphrase) {
  const relativo = path.relative(path.join(APP, '..'), path.resolve(arquivo))
  if (!relativo.startsWith('..') && !path.isAbsolute(relativo)) {
    throw new Error('A chave privada não pode ficar dentro do repositório.')
  }
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase })
  // `wx` nunca escreve por cima de uma chave que já existe.
  fs.writeFileSync(arquivo, pem, { flag: 'wx', mode: 0o600 })
  console.log('Chave criada. Acrescente em CATALOG_KEYS (src/features/canvas/services/agent-module-signature.ts):')
  console.log(`{ id: '${idDaChave(publicKey)}', publicKey: '${publicKey.export({ format: 'jwk' }).x}' }`)
}

async function assinar(arquivoDaChave, arquivoDoModulo, passphrase) {
  const chave = createPrivateKey({ key: fs.readFileSync(arquivoDaChave), passphrase })
  const id = idDaChave(createPublicKey(chave))
  const der = chave.export({ type: 'pkcs8', format: 'der' })
  const privada = await webcrypto.subtle.importKey('pkcs8', der, 'Ed25519', false, ['sign'])

  // O mesmo código que o app usa para aceitar o módulo, carregado pelo Vite.
  const { runnerImport } = await import('vite')
  const carregar = async (arquivo) => (await runnerImport(path.join(APP, 'src/features', arquivo), { configFile: false, root: APP })).module
  const { signModuleFile } = await carregar('canvas/services/agent-module-signature.ts')
  const { defaultAutomations } = await carregar('shared/data/automations.ts')
  const { listAvailableSkills } = require('../electron/services/skills/skills-catalog.cjs')
  const catalogo = {
    skillIds: new Set(listAvailableSkills({ resolveBuiltinPath: (slug) => slug }).map((skill) => skill.id)),
    promptIds: new Set(defaultAutomations.map((prompt) => prompt.id)),
  }

  fs.writeFileSync(arquivoDoModulo, await signModuleFile(fs.readFileSync(arquivoDoModulo, 'utf8'), catalogo, id, privada))
  console.log(`Assinado com a chave ${id}: ${arquivoDoModulo}`)
}

async function main([comando, arquivoDaChave, arquivoDoModulo]) {
  const senha = process.env.FELIXO_CATALOGO_SENHA
  if (!senha) throw new Error('Defina FELIXO_CATALOGO_SENHA com a senha da chave.')
  if (comando === 'chave' && arquivoDaChave) return criarChave(arquivoDaChave, senha)
  if (comando === 'assinar' && arquivoDoModulo) return assinar(arquivoDaChave, arquivoDoModulo, senha)
  throw new Error(USO)
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
