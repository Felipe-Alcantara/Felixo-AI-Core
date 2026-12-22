'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { motivoParaRecusar } = require('./tutorial-reinstalacao-nsis.cjs')

// O roteiro apaga o perfil do app: a guarda é o que impede isso na máquina de uma pessoa.
test('a reinstalação do tutorial só roda em máquina descartável e limpa', () => {
  const env = { GITHUB_ACTIONS: 'true', APPDATA: 'C:\\r', LOCALAPPDATA: 'C:\\l', ProgramFiles: 'C:\\p' }
  const limpa = { plataforma: 'win32', env, existe: () => false }

  assert.equal(motivoParaRecusar(limpa), null)
  assert.match(motivoParaRecusar({ ...limpa, plataforma: 'linux' }), /Windows/)
  assert.match(motivoParaRecusar({ ...limpa, env: { ...env, GITHUB_ACTIONS: undefined } }), /descartável/)
  for (const pasta of ['C:\\r\\felixo-ai-core', 'C:\\l\\Programs\\Felixo AI Core', 'C:\\p\\Felixo AI Core']) {
    assert.match(motivoParaRecusar({ ...limpa, existe: (caminho) => caminho === pasta }), /já existe/)
  }
})
