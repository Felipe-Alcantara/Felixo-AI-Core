'use strict'
require('./pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Roda o executor de verdade numa pasta com testes que nunca terminam. Sem o
 * prazo, o `npm test` espera para sempre: aqui ele precisa falhar em tempo
 * limitado, dizendo o arquivo e o teste.
 */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { test } = require('node:test')
const { esperarAte } = require('./esperar-ate.cjs')

const EXECUTOR = path.resolve(__dirname, '..', 'run-node-unit-tests.cjs')
const LIMITE_MS = 4_000

function rodar(arquivos, env = {}, argumentos = []) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-prazo-'))
  fs.mkdirSync(path.join(raiz, 'electron'))
  fs.mkdirSync(path.join(raiz, 'scripts'))
  for (const [nome, corpo] of Object.entries(arquivos)) {
    fs.writeFileSync(path.join(raiz, 'electron', nome), `const test = require('node:test')\n${corpo}\n`)
  }
  const ambiente = { ...process.env, FELIXO_TEST_FILE_TIMEOUT_MS: String(LIMITE_MS), ...env }
  // O executor de dentro é um runner novo, não um arquivo de teste deste.
  delete ambiente.NODE_TEST_CONTEXT
  delete ambiente.NODE_OPTIONS
  const inicio = Date.now()
  const resultado = spawnSync(process.execPath, [EXECUTOR, ...argumentos], { cwd: raiz, env: ambiente, encoding: 'utf8', timeout: 60_000 })
  const duracao = Date.now() - inicio
  const pidDoNeto = path.join(raiz, 'neto.pid')
  const neto = fs.existsSync(pidDoNeto) ? Number(fs.readFileSync(pidDoNeto, 'utf8')) : 0
  fs.rmSync(raiz, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
  return { ...resultado, duracao, neto, saida: `${resultado.stdout}${resultado.stderr}` }
}

test('teste preso, laço síncrono e recurso esquecido falham dizendo o arquivo e o teste', () => {
  const r = rodar({
    'preso.test.cjs': "test('espera o que nunca chega', () => new Promise(() => { setInterval(() => {}, 1000) }))",
    'laco.test.cjs': "test('gira para sempre', () => { for (;;) {} })",
    'esquecido.test.cjs': "test('passa e deixa um timer', () => { setInterval(() => {}, 1000) })",
    // Neto com a saída herdada: sem derrubar a árvore, o runner esperaria por ele.
    'neto.test.cjs': "test('deixa um processo filho', () => { require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},120000)'], { stdio: 'inherit' }); return new Promise(() => {}) })",
    'normal.test.cjs': "test('continua verde', () => {})",
  })

  assert.equal(r.error, undefined, `o executor não terminou sozinho:\n${r.saida}`)
  assert.equal(r.status, 124, r.saida) // "parado", e não o 1 de teste que falhou
  assert.match(r.saida, /parado[^\n]*\(saída 124\)/)
  assert.match(r.saida, /preso\.test\.cjs\.[^\n]* \[CPU do processo: \d+\.\d s\]/)
  assert.match(r.saida, /prazo de 4 s estourado em [^\n]*preso\.test\.cjs\. Testes em andamento: espera o que nunca chega/)
  assert.match(r.saida, /prazo de 4 s estourado em [^\n]*laco\.test\.cjs\. Testes em andamento: gira para sempre/)
  assert.match(r.saida, /prazo de 4 s estourado em [^\n]*esquecido\.test\.cjs\. Nenhum teste em andamento/)
  assert.match(r.saida, /prazo de 4 s estourado em [^\n]*neto\.test\.cjs\. Testes em andamento: deixa um processo filho/)
  assert.match(r.saida, /continua verde/)
  assert.doesNotMatch(r.saida, /estourado em [^\n]*normal\.test\.cjs/)
  assert.ok(r.duracao < 45_000, `demorou ${r.duracao} ms`)
})

function vivo(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('na lista do test:native, o preso falha, a árvore dele morre e o runner segue', async (t) => {
  // Como numa PTY: o shell é filho do arquivo de teste e o comando dentro dele, neto.
  const shell = [
    "const neto = require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(()=>{},60000)'], { stdio: 'ignore' })",
    "require('node:fs').writeFileSync('neto.pid', String(neto.pid))",
    'setTimeout(()=>{},60000)',
  ].join(';')
  const r = rodar(
    {
      'pty.integration.test.cjs': `test('PTY que não responde', () => { require('node:child_process').spawn(process.execPath, ['-e', ${JSON.stringify(shell)}], { stdio: 'ignore' }); return new Promise(() => {}) })`,
      'seguinte.integration.test.cjs': "test('roda depois do preso', () => {})",
    },
    {},
    ['--test-concurrency=1', 'electron/pty.integration.test.cjs', 'electron/seguinte.integration.test.cjs'],
  )
  t.after(() => r.neto && vivo(r.neto) && process.kill(r.neto, 'SIGKILL'))

  assert.equal(r.error, undefined, `o executor não terminou sozinho:\n${r.saida}`)
  assert.equal(r.status, 124, r.saida)
  assert.match(r.saida, /prazo de 4 s estourado em [^\n]*pty\.integration\.test\.cjs\. Testes em andamento: PTY que não responde/)
  assert.match(r.saida, /roda depois do preso/)
  assert.ok(r.neto > 0, `o neto não chegou a nascer:\n${r.saida}`)
  await esperarAte(() => !vivo(r.neto), `o neto ${r.neto} morrer com o arquivo preso`)
})

test('suíte sem teste preso continua verde', () => {
  const r = rodar({ 'normal.test.cjs': "test('continua verde', () => {})" })

  assert.equal(r.status, 0, r.saida)
  assert.doesNotMatch(r.saida, /estourado/)
})

test('teste que só falha continua saindo com 1, sem se dizer parado', () => {
  const r = rodar({ 'falha.test.cjs': "test('falha', () => { throw new Error('quebrou') })" })

  assert.equal(r.status, 1, r.saida)
  assert.doesNotMatch(r.saida, /parado|estourado/)
})

test('o teto da suíte inteira encerra, diz quem seguia vivo e não deixa processo para trás', async (t) => {
  // O prazo do arquivo é longo: aqui o vigia dele não dispara, só o teto da suíte.
  const r = rodar(
    { 'preso.test.cjs': "test('espera o que nunca chega', () => new Promise(() => { require('node:fs').writeFileSync('neto.pid', String(process.pid)); setInterval(() => {}, 1000) }))" },
    { FELIXO_TEST_FILE_TIMEOUT_MS: '120000', FELIXO_TEST_TOTAL_TIMEOUT_MS: '5000' },
  )
  t.after(() => r.neto && vivo(r.neto) && process.kill(r.neto, 'SIGKILL'))

  assert.equal(r.error, undefined, r.saida)
  assert.equal(r.status, 124, r.saida)
  assert.match(r.saida, /a suíte passou de 5 s/)
  assert.match(r.saida, /vivo há [^\n]*, CPU [^\n]*preso\.test\.cjs/)
  assert.ok(r.neto > 0, `o arquivo preso não chegou a rodar:\n${r.saida}`)
  await esperarAte(() => !vivo(r.neto), `o processo ${r.neto} do arquivo preso morrer`)
})
