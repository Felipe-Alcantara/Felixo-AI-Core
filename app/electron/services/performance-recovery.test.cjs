'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { startPerformanceRecovery } = require('./performance-recovery.cjs')

function profile(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-recovery-'))
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }))
  return directory
}

test('primeira abertura e encerramento normal não ativam recuperação', (t) => {
  const userData = profile(t)
  const first = startPerformanceRecovery({ userData, pid: 101 })
  assert.equal(first.needsRecovery(), false)
  first.close()
  const next = startPerformanceRecovery({ userData, pid: 102 })
  assert.equal(next.needsRecovery(), false)
  next.close()
})

test('app fechado pelo instalador ao atualizar não é queda; queda na mesma versão, ou já marcada, é', (t) => {
  const abrirDepoisDe = (marcador, version) => {
    const userData = profile(t)
    fs.mkdirSync(path.join(userData, 'performance-recovery'))
    fs.writeFileSync(path.join(userData, 'performance-recovery', '101.json'), marcador)
    return startPerformanceRecovery({ userData, version, pid: 102 }).needsRecovery()
  }
  // Até a v0.1.719 o marcador não dizia a versão.
  assert.equal(abrirDepoisDe('{"pending":false}', '0.1.720'), false)
  assert.equal(abrirDepoisDe('{"pending":false,"version":"0.1.720"}', '0.1.721'), false)
  assert.equal(abrirDepoisDe('{"pending":false,"version":"0.1.720"}', '0.1.720'), true)
  assert.equal(abrirDepoisDe('{"pending":true}', '0.1.720'), true)
  assert.equal(abrirDepoisDe('', '0.1.720'), true, 'arquivo cortado no meio é queda')
})

test('contrato: o app diz a própria versão ao marcador', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8')
  assert.match(main, /startPerformanceRecovery\(\{ userData: app\.getPath\('userData'\), version: app\.getVersion\(\) \}\)/)
})

test('interrupção ativa recuperação e confirmação permite encerramento limpo', (t) => {
  const userData = profile(t)
  startPerformanceRecovery({ userData, pid: 101 })
  const next = startPerformanceRecovery({ userData, pid: 102 })
  assert.equal(next.needsRecovery(), true)
  next.acknowledge()
  assert.equal(next.needsRecovery(), false)
  next.close()
  const after = startPerformanceRecovery({ userData, pid: 103 })
  assert.equal(after.needsRecovery(), false)
  after.close()
})

test('PID reutilizado por um processo vivo não esconde a interrupção', (t) => {
  const userData = profile(t)
  // O processo pai está vivo, como estaria quem herdasse o PID da sessão que caiu.
  startPerformanceRecovery({ userData, pid: process.ppid })
  const next = startPerformanceRecovery({ userData, pid: 102 })
  assert.equal(next.needsRecovery(), true)
  assert.deepEqual(fs.readdirSync(path.join(userData, 'performance-recovery')), ['102.json'])
})

test('instâncias simultâneas: a trava vem antes do marcador, e o "Reiniciar agora" fecha o seu', () => {
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8')
  const lock = main.indexOf('claimSingleInstance({')
  assert.ok(lock !== -1 && lock < main.indexOf('startPerformanceRecovery({'), 'a recuperação roda antes da trava de instância única')
  // No AppImage o processo novo nasce com este ainda vivo e já sem a trava.
  assert.match(main, /performanceRecovery\?\.close\(\)\s+app\.quit\(\)/)
})

test('erro de leitura da pasta não derruba a abertura', (t) => {
  const userData = profile(t)
  const log = t.mock.method(console, 'error', () => {})
  fs.writeFileSync(path.join(userData, 'performance-recovery'), 'não é pasta')
  const recovery = startPerformanceRecovery({ userData, pid: 101 })
  assert.equal(recovery.needsRecovery(), false)
  recovery.close()
  assert.equal(log.mock.callCount(), 1)
})

test('erro de escrita mantém o marcador antigo para a próxima abertura', (t) => {
  const userData = profile(t)
  t.mock.method(console, 'error', () => {})
  startPerformanceRecovery({ userData, pid: 101 })
  fs.mkdirSync(path.join(userData, 'performance-recovery', '102.json'))
  const next = startPerformanceRecovery({ userData, pid: 102 })
  assert.equal(next.needsRecovery(), true)
  next.close()
  assert.ok(fs.existsSync(path.join(userData, 'performance-recovery', '101.json')))
})

test('falha do renderer e recuperação não confirmada sobrevivem ao encerramento', (t) => {
  const userData = profile(t)
  const first = startPerformanceRecovery({ userData, pid: 101 })
  first.rendererCrashed()
  first.close()
  const next = startPerformanceRecovery({ userData, pid: 102 })
  assert.equal(next.needsRecovery(), true)
  next.close()
  const after = startPerformanceRecovery({ userData, pid: 103 })
  assert.equal(after.needsRecovery(), true)
  after.acknowledge()
  after.close()
})
