'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')
const test = require('node:test')

const {
  CLI_AUTO_INSTALL_KEY,
  createCliAutoInstallTimer,
  readCliAutoInstall,
  registerCliAutoInstallPreferenceIpc,
} = require('./cli-setup-preference.cjs')

const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') return { ipcMain: { handle: () => {} } }
  return originalLoad.call(this, request, parent, isMain)
}
const { registerCliAutoInstallHandlers } = require('../services/cli-auto-install.cjs')
Module._load = originalLoad

function repositorio(inicial = {}) {
  const valores = new Map(Object.entries(inicial))
  return { valores, get: (key) => (valores.has(key) ? valores.get(key) : null), set: (key, value) => valores.set(key, value) }
}

function registrar(settingsRepository, onEnable) {
  const handlers = {}
  registerCliAutoInstallPreferenceIpc({
    ipcMain: { handle: (channel, handler) => (handlers[channel] = handler) },
    settingsRepository,
    onEnable,
  })
  return handlers
}

test('ligada por padrão; só o false gravado desliga', () => {
  assert.equal(readCliAutoInstall(repositorio()), true)
  assert.equal(readCliAutoInstall(repositorio({ [CLI_AUTO_INSTALL_KEY]: false })), false)
  assert.equal(readCliAutoInstall(repositorio({ [CLI_AUTO_INSTALL_KEY]: 'false' })), true)
  assert.equal(readCliAutoInstall(undefined), true)
  assert.equal(readCliAutoInstall({ get() { throw new Error('banco fechado') } }), true)
})

test('a IPC lê, grava e só avisa o serviço quando a opção é ligada', () => {
  const repo = repositorio()
  let ligou = 0
  const handlers = registrar(repo, () => (ligou += 1))

  assert.deepEqual(handlers['clis:get-auto-install'](), { ok: true, enabled: true })
  assert.deepEqual(handlers['clis:set-auto-install']({}, false), { ok: true, enabled: false })
  assert.equal(repo.valores.get(CLI_AUTO_INSTALL_KEY), false)
  assert.equal(ligou, 0)
  assert.deepEqual(handlers['clis:set-auto-install']({}, true), { ok: true, enabled: true })
  assert.equal(ligou, 1)
})

test('valor que não é booleano e falha do banco não mudam a escolha', () => {
  const repo = repositorio({ [CLI_AUTO_INSTALL_KEY]: false })
  const handlers = registrar(repo)
  for (const invalido of ['true', 1, null, undefined, {}]) {
    assert.equal(handlers['clis:set-auto-install']({}, invalido).ok, false)
  }
  assert.equal(repo.valores.get(CLI_AUTO_INSTALL_KEY), false)

  let ligou = 0
  const quebrado = registrar({ get: () => false, set: () => { throw new Error('disco cheio') } }, () => (ligou += 1))
  const resposta = quebrado['clis:set-auto-install']({}, true)
  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /Não foi possível salvar/)
  assert.equal(ligou, 0)
})

// Com o serviço de verdade: se ele deixar de agendar pelo setTimeoutFn, este teste pega.
test('desligada, a rodada da abertura do serviço não começa; religada, começa', () => {
  delete process.env.FELIXO_AUTO_INSTALL_CLIS
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-preferencia-'))
  const repo = repositorio({ [CLI_AUTO_INSTALL_KEY]: false })
  const agendadas = []
  let deteccoes = 0
  const service = registerCliAutoInstallHandlers(() => null, {
    appPaths: { userData, config: path.join(userData, 'config') },
    appVersion: '0.0.0',
    describePath: () => [],
    // Nunca resolve: a rodada religada para na detecção, sem rede nem instalação.
    detect: () => {
      deteccoes += 1
      return new Promise(() => {})
    },
    setTimeoutFn: createCliAutoInstallTimer(repo, (callback) => agendadas.push(callback)),
  })

  assert.equal(agendadas.length, 1)
  agendadas[0]()
  assert.equal(deteccoes, 0)
  assert.equal(service.getStatus().state, 'idle')

  repo.set(CLI_AUTO_INSTALL_KEY, true)
  agendadas[0]()
  assert.ok(deteccoes > 0)
  assert.equal(service.getStatus().state, 'checking')
  service.stop()
})

test('o main liga a preferência ao serviço, ao portão dos terminais e à ponte', () => {
  const main = fs.readFileSync(path.join(__dirname, '../main.cjs'), 'utf8')
  const preload = fs.readFileSync(path.join(__dirname, '../preload.cjs'), 'utf8')
  assert.match(main, /setTimeoutFn: createCliAutoInstallTimer\(settingsRepository\)/)
  assert.match(main, /canRepair: \(\) => readCliAutoInstall\(settingsRepository\)/)
  assert.match(main, /registerCliAutoInstallPreferenceIpc\(\{/)
  assert.match(preload, /ipcRenderer\.invoke\('clis:get-auto-install'\)/)
  assert.match(preload, /ipcRenderer\.invoke\('clis:set-auto-install', enabled\)/)
})
