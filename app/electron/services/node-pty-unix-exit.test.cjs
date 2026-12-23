'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const { test } = require('node:test')

const { holdTerminalUntilRead } = require('./node-pty-unix-exit.cjs')

function criarSessao() {
  return { ptsName: '/dev/ttys007', _socket: new EventEmitter() }
}

test('no macOS o app segura uma ponta do terminal até o socket fechar, e então a solta', () => {
  const session = criarSessao()
  const chamadas = []
  const files = {
    openSync: (...args) => (chamadas.push(['abre', ...args]), 42),
    closeSync: (descriptor) => chamadas.push(['fecha', descriptor]),
  }

  assert.equal(holdTerminalUntilRead(session, { platformName: 'darwin', files }), true)
  assert.deepEqual(chamadas, [['abre', '/dev/ttys007', fs.constants.O_RDWR | fs.constants.O_NOCTTY]])

  session._socket.emit('close')
  assert.deepEqual(chamadas.at(-1), ['fecha', 42])
})

test('programa que já acabou, outro sistema ou sessão sem terminal: nada fica aberto', () => {
  const semArquivo = { openSync: () => { throw new Error('ENXIO') }, closeSync: () => assert.fail('não abriu nada') }
  const session = criarSessao()

  assert.equal(holdTerminalUntilRead(session, { platformName: 'darwin', files: semArquivo }), false)
  session._socket.emit('close')
  for (const platformName of ['linux', 'win32']) assert.equal(holdTerminalUntilRead(criarSessao(), { platformName, files: semArquivo }), false)
  assert.equal(holdTerminalUntilRead({ _socket: new EventEmitter() }, { platformName: 'darwin', files: semArquivo }), false)
})
