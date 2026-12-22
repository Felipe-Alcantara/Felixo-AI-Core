'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

const { abortActiveInstalls, cancelInstalls, holdQuitForInstalls, trackInstall } = require('./active-installs.cjs')

/** Instalação falsa que só termina quando é abortada. */
const atéAbortar = (signal) =>
  new Promise((resolve) => signal.addEventListener('abort', () => resolve('cancelada'), { once: true }))

test('cancelar alcança só a instalação daquela chave, e ela sai do registro ao terminar', async () => {
  const openia = trackInstall('official:openia', atéAbortar)
  const rodada = trackInstall('auto-install', atéAbortar)

  assert.equal(cancelInstalls('official:openia'), true)
  assert.equal(await openia, 'cancelada')
  assert.equal(cancelInstalls('official:openia'), false)

  await abortActiveInstalls()
  assert.equal(await rodada, 'cancelada')
})

test('a saída espera a instalação parar, mas não passa do teto', async () => {
  let sinal
  trackInstall('auto-install', (signal) => {
    sinal = signal
    return new Promise(() => {})
  })
  await abortActiveInstalls({ timeoutMs: 20 })

  assert.equal(sinal.aborted, true)
  assert.equal(cancelInstalls('auto-install'), false, 'não pode segurar a saída outra vez')
})

test('o will-quit só é segurado havendo instalação, e o app sai depois que ela para', async () => {
  let segurados = 0
  let saidas = 0
  let terminou = false
  let sair
  const pediuParaSair = new Promise((resolve) => (sair = resolve))
  const event = { preventDefault: () => (segurados += 1) }
  const app = {
    quit: () => {
      saidas += 1
      sair()
    },
  }

  assert.equal(holdQuitForInstalls(event, app), false)

  trackInstall('official:openia', async (signal) => {
    await atéAbortar(signal)
    terminou = true
  })
  assert.equal(holdQuitForInstalls(event, app), true)
  await pediuParaSair

  assert.deepEqual({ segurados, saidas, terminou }, { segurados: 1, saidas: 1, terminou: true })
  assert.equal(holdQuitForInstalls(event, app), false)
})
