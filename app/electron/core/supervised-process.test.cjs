'use strict'

/**
 * O que só o módulo tem: o resultado bruto e a saída cooperativa. Prazo, cancelamento e
 * corrida do `close` com o kill já são cobertos pelos testes de `official-cli-service`, e a
 * árvore de verdade por `install-routes-process-tree` e `openia-image-service`.
 */

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const { runSupervisedProcess } = require('./supervised-process.cjs')

const esperar = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms))

function criarFilho(pid = 4321) {
  const filho = new EventEmitter()
  filho.pid = pid
  filho.stdout = Object.assign(new EventEmitter(), { setEncoding() {} })
  filho.stderr = null // stdio 'ignore'
  return filho
}

describe('runSupervisedProcess', () => {
  it('entrega cada pedaço de stdout e de stderr a onOutput, na ordem em que chega', async () => {
    const filho = criarFilho()
    filho.stderr = new EventEmitter() // sem `setEncoding`, como os filhos de mentira dos chamadores
    const pedacos = []
    const promessa = runSupervisedProcess({ command: 'x', spawn: () => filho, onOutput: (p) => pedacos.push(p) })

    filho.stdout.emit('data', 'um')
    filho.stderr.emit('data', Buffer.from('aviso'))
    filho.stdout.emit('data', 'dois')
    filho.emit('close', 0, null)
    const result = await promessa

    assert.deepEqual(pedacos, ['um', 'aviso', 'dois'])
    assert.equal(result.stdout, 'umdois')
    assert.equal(result.stderr, 'aviso')
  })

  it('guarda o FIM da saída, até o limite, e devolve código e sinal', async () => {
    const filho = criarFilho()
    const promessa = runSupervisedProcess({ command: 'x', outputLimit: 4, spawn: () => filho })

    filho.stdout.emit('data', 'abc')
    filho.stdout.emit('data', 'def')
    filho.emit('close', 3, null)

    assert.deepEqual(await promessa, {
      code: 3,
      signal: null,
      stdout: 'cdef',
      stderr: '',
      timedOut: false,
      cancelled: false,
      skipped: false,
    })
  })

  it('já cancelado, não cria processo', async () => {
    const result = await runSupervisedProcess({
      command: 'x',
      signal: AbortSignal.abort(),
      spawn: () => assert.fail('não deveria criar o processo'),
    })

    assert.equal(result.cancelled, true)
    assert.equal(result.skipped, true)
  })

  it('saída cooperativa: o filho que sai sozinho não é morto', async () => {
    const filho = criarFilho()
    const controlador = new AbortController()
    let pedidos = 0
    const promessa = runSupervisedProcess({
      command: 'x',
      signal: controlador.signal,
      cooperative: { ask: () => (pedidos += 1), graceMs: 10_000 },
      spawn: () => filho,
      killTree: async () => assert.fail('saiu sozinho: não há o que matar'),
    })

    controlador.abort()
    filho.emit('close', 6, null)
    const result = await promessa

    assert.equal(pedidos, 1)
    assert.equal(result.cancelled, true)
    assert.equal(result.code, 6)
  })

  it('saída cooperativa ignorada: mata a árvore e só resolve quando o filho sai', async () => {
    const filho = criarFilho(99)
    const controlador = new AbortController()
    const mortes = []
    let resolvido = false
    const promessa = runSupervisedProcess({
      command: 'x',
      signal: controlador.signal,
      platformName: 'linux',
      cooperative: { ask: () => {}, graceMs: 1 },
      killGraceMs: 7,
      spawn: () => filho,
      killTree: async (options) => mortes.push(options),
    })
    void promessa.then(() => (resolvido = true))

    controlador.abort()
    await esperar()
    assert.deepEqual(mortes, [{ pid: 99, platformName: 'linux', graceMs: 7 }])
    assert.equal(resolvido, false, 'a árvore foi morta, mas o filho ainda não saiu')

    filho.emit('close', null, 'SIGKILL')
    assert.equal((await promessa).signal, 'SIGKILL')
  })
})
