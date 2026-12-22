'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const vm = require('node:vm')
const { createMainEvaluator } = require('../electron/core/devtools-main-eval.cjs')
const paineis = require('./canvas-smoke-paineis.cjs')

test('todo check exportado entra na lista que a sessão J executa, sem repetição', () => {
  const exportados = Object.keys(paineis).filter((nome) => nome.startsWith('checar')).sort()
  const executados = paineis.CHECKS_DOS_PAINEIS.map((check) => check.name).sort()
  assert.deepEqual(executados, exportados)
  assert.equal(new Set(executados).size, executados.length)
})

test('a sessão J roda por padrão, aponta o seletor de pasta para a fixture e executa a lista', () => {
  const smoke = fs.readFileSync(path.join(__dirname, 'canvas-smoke.cjs'), 'utf8')
  assert.match(smoke, /SESSOES \|\| '(?:[A-Z],)*J[,']/)
  assert.match(smoke, /letter: 'J',[\s\S]{0,900}get env\(\) \{\s*return ambienteDosPaineis\(\)\s*\}[\s\S]{0,200}run: \(page\) => executarChecksDosPaineis\(page\)/)
})

test('os canais falsos do System Design pedem login até um sync interativo, pela membrana do main-eval', async () => {
  const handlers = new Map()
  const mainWindow = { webContents: { ipc: { removeHandler: (canal) => handlers.delete(canal), handle: (canal, fn) => handlers.set(canal, fn) } } }
  const avaliar = createMainEvaluator({ vm, getScope: () => ({ mainWindow }) })
  avaliar(paineis.scriptDoLoginDoSystemDesign({ enabled: false }))

  const automatico = await handlers.get('system-design:sync')({}, { interactive: false })
  assert.equal(automatico.ok, false)
  assert.deepEqual([...automatico.results].map((r) => r.reason), ['login', 'login', 'login'])
  assert.equal((await handlers.get('system-design:get-config')()).config.guides[0].syncState, 'offline-fallback')

  const clique = await handlers.get('system-design:sync')({}, { interactive: true })
  assert.equal(clique.ok, true)
  assert.equal(clique.config.enabled, true)
  assert.equal(clique.config.guides[0].syncState, 'synced')
  assert.deepEqual(JSON.parse(avaliar('JSON.stringify(mainWindow.felixoSmokeSyncs)')), [
    { interactive: false, projectRoot: null },
    { interactive: true, projectRoot: null },
  ])
})

test('o inventário cita cada check dos painéis (nenhum teste órfão)', () => {
  const dados = ['overlays.ts', 'tools-agents.ts', 'tools-workspace.ts'].map((n) => fs.readFileSync(path.join(__dirname, '..', 'src/features/canvas/inventory/data', n), 'utf8')).join('\n')
  for (const check of paineis.CHECKS_DOS_PAINEIS) {
    assert.ok(dados.includes(`check: '${check.name}'`), `o inventário não cita ${check.name}`)
  }
})

test('o repositório de fixture, o remoto e a pasta de exportação somem quando o smoke termina', (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-paineis-saida-'))
  t.after(() => fs.rmSync(base, { recursive: true, force: true }))
  const env = { ...process.env, TEMP: base, TMP: base, TMPDIR: base }
  delete env.FELIXO_SMOKE_REPO
  const modulo = JSON.stringify(path.join(__dirname, 'canvas-smoke-paineis.cjs'))

  execFileSync(process.execPath, ['-e', `require(${modulo}).ambienteDosPaineis()`], { env })

  assert.deepEqual(fs.readdirSync(base), [])
})

test('a fixture de Git: repositório com remoto, uma alteração, um arquivo novo e uma branch extra', () => {
  const dir = paineis.criarRepositorioDeFixture()
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
  try {
    assert.equal(git('branch', '--show-current'), 'main')
    assert.match(git('branch', '--list', 'outra'), /outra/)
    assert.match(git('remote', '-v'), /origin/)
    assert.deepEqual(git('status', '--short').split('\n').map((l) => l.trim()).sort(), ['?? novo.txt', 'M src/a.txt'])
    assert.equal(git('rev-list', '--count', 'origin/main..main'), '0')
    assert.equal(paineis.ambienteDosPaineis().FELIXO_DEVTOOLS_PROJECT_FOLDER, dir)

    // Tentativa seguinte: depois de o Source Control empurrar o commit com a alteração de a.txt, a fixture volta ao começo.
    git('add', 'src/a.txt')
    git('commit', '-qm', 'commit do smoke')
    git('push', '-q', 'origin', 'main')
    git('checkout', '-q', 'outra')
    paineis.restaurarFixture(dir)
    assert.equal(git('branch', '--show-current'), 'main')
    assert.deepEqual(git('status', '--short').split(String.fromCharCode(10)).map((l) => l.trim()).sort(), ['?? novo.txt', 'M src/a.txt'])
    assert.equal(git('rev-list', '--count', 'origin/main'), '1')
    assert.equal(git('rev-parse', 'main'), git('rev-parse', 'origin/main'))
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
    fs.rmSync(`${dir}-remoto.git`, { recursive: true, force: true })
  }
})
