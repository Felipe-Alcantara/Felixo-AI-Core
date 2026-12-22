'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { updateKeepingPrevious } = require('./cli-update-guard.cjs')

/** Uma CLI global como o npm deixa: pacote com dependência aninhada e atalho (link relativo no POSIX). */
function montar(t) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-guarda-ção-'))
  t.after(() => fs.promises.rm(raiz, { recursive: true, force: true }))
  const packageDir = path.join(raiz, 'node_modules', '@escopo', 'cli')
  const binDir = path.join(raiz, 'bin')
  const backupRoot = path.join(raiz, 'clis-anterior')
  const programa = path.join(packageDir, 'node_modules', 'nativo', 'cli.exe')
  const atalho = path.join(binDir, process.platform === 'win32' ? 'cli.cmd' : 'cli')
  fs.mkdirSync(path.dirname(programa), { recursive: true })
  fs.mkdirSync(binDir)
  fs.writeFileSync(path.join(packageDir, 'package.json'), '{"version":"1.0.0"}')
  fs.writeFileSync(programa, 'programa 1.0.0')
  if (process.platform === 'win32') fs.writeFileSync(atalho, 'atalho 1.0.0')
  else fs.symlinkSync(path.relative(binDir, programa), atalho)
  fs.writeFileSync(path.join(binDir, 'outra-cli'), 'não é daqui')

  const versao = () => JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8')).version
  // existsSync segue o link: no POSIX o atalho só vale com o programa no lugar.
  const canOpen = () => fs.existsSync(programa) && fs.existsSync(atalho)
  /** O que o npm faz: tira a pasta antiga e põe a nova; aqui, sem o programa e sem o atalho. */
  const trocarPelaIncompleta = async () => {
    // `fs.promises`: o `rmSync` de alguns Nodes no Windows não apaga caminho com acento.
    await fs.promises.rm(packageDir, { recursive: true, force: true })
    await fs.promises.rm(atalho, { force: true })
    fs.mkdirSync(packageDir, { recursive: true })
    fs.writeFileSync(path.join(packageDir, 'package.json'), '{"version":"2.0.0"}')
    fs.writeFileSync(path.join(packageDir, 'so-na-nova.js'), '')
  }
  return {
    programa, atalho, packageDir, binDir, backupRoot, versao, canOpen, trocarPelaIncompleta,
    opcoes: { canOpen, packageDir, binDir, command: 'cli', backupRoot },
  }
}

test('o npm terminou com sucesso, mas sem o programa: a versão anterior volta inteira', async (t) => {
  const cli = montar(t)
  const result = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => {
      await cli.trocarPelaIncompleta()
      return { ok: true, message: 'instalado', output: 'saída do npm' }
    },
  })

  assert.equal(result.ok, false)
  assert.equal(result.restored, true)
  assert.equal(result.output, 'saída do npm')
  assert.equal(cli.versao(), '1.0.0')
  assert.equal(fs.readFileSync(cli.programa, 'utf8'), 'programa 1.0.0')
  assert.equal(cli.canOpen(), true)
  assert.deepEqual(fs.readdirSync(cli.packageDir).sort(), ['node_modules', 'package.json'], 'sobrou arquivo da versão nova')
  if (process.platform !== 'win32') assert.equal(fs.lstatSync(cli.atalho).isSymbolicLink(), true)
  assert.equal(fs.existsSync(cli.backupRoot), false, 'a guarda ficou ocupando disco')
})

test('a atualização que estoura no meio também devolve a versão anterior', async (t) => {
  const cli = montar(t)
  const result = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => {
      await cli.trocarPelaIncompleta()
      throw new Error('processo encerrado')
    },
  })

  assert.deepEqual([result.ok, result.restored, result.message], [false, true, 'processo encerrado'])
  assert.equal(cli.canOpen(), true)
})

test('a atualização que deu certo fica, e a falha que não quebrou nada não é mexida', async (t) => {
  const cli = montar(t)
  const nova = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => {
      fs.writeFileSync(path.join(cli.packageDir, 'package.json.novo'), '{"version":"2.0.0"}')
      fs.renameSync(path.join(cli.packageDir, 'package.json.novo'), path.join(cli.packageDir, 'package.json'))
      return { ok: true, message: 'instalado', output: '' }
    },
  })
  assert.deepEqual(nova, { ok: true, message: 'instalado', output: '' })
  assert.equal(cli.versao(), '2.0.0')

  const recusada = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => ({ ok: false, message: 'sem rede', output: '' }),
  })
  assert.deepEqual(recusada, { ok: false, message: 'sem rede', output: '' })
  assert.equal(fs.existsSync(cli.backupRoot), false)
})

test('a CLI que já não abria não tem o que guardar: só atualiza', async (t) => {
  const cli = montar(t)
  await fs.promises.rm(cli.programa)
  const result = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => {
      assert.equal(fs.existsSync(cli.backupRoot), false)
      return { ok: false, message: 'falhou', output: '' }
    },
  })
  assert.deepEqual(result, { ok: false, message: 'falhou', output: '' })
})

test('sem conseguir guardar a versão atual, não mexe nela', async (t) => {
  const cli = montar(t)
  fs.writeFileSync(cli.backupRoot, 'um arquivo no lugar da pasta')
  const result = await updateKeepingPrevious({
    ...cli.opcoes,
    update: async () => assert.fail('atualizou sem guarda'),
  })
  assert.equal(result.ok, false)
  assert.match(result.message, /não mexeu nela/)
  assert.equal(cli.canOpen(), true)
})
