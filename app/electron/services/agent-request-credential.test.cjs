const assert = require('node:assert/strict')
const { test } = require('node:test')

const { assinarPedido, conferirAutor, montarCracha } = require('./agent-request-credential.cjs')

/** Os crachás de antes da 0.1.756, escritos por extenso: quem não muda tem de sair igual, byte a byte. */
const ANTES = {
  codex: 'codex.2c274705777c114bd41804848966425b090d29f1e8c645a96082ee454848934f',
  claude: 'claude.2374eebcdbc00237f75cfb386183e1c87c4b5a0e685b8da04e3daf7e0ee9f83d',
  outro: 'outro.fc2e9db146a34e41d5069d808a0c945b151f050762b67504729b62837049c7df',
}

function naPlataforma(nome, rodar) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')
  Object.defineProperty(process, 'platform', { ...original, value: nome })
  try {
    return rodar()
  } finally {
    Object.defineProperty(process, 'platform', original)
  }
}

const cracha = (agente) => montarCracha('segredo', 'canvas:t1', agente)
const aceita = (agente, doCracha) =>
  conferirAutor(assinarPedido({ id: 'p1' }, { terminalId: 'canvas:t1', agente, chave: doCracha.split('.')[1] }), 'segredo') !== null

test('no macOS e no Linux, o crachá que o Codex gravou em arquivo deixa de assinar; o novo assina', () => {
  for (const plataforma of ['darwin', 'linux']) {
    naPlataforma(plataforma, () => {
      assert.notEqual(cracha('codex'), ANTES.codex)
      assert.equal(aceita('codex', ANTES.codex), false)
      assert.equal(aceita('codex', cracha('codex')), true)
    })
  }
})

test('o crachá dos outros agentes, e o do Codex no Windows, continua o mesmo', () => {
  for (const plataforma of ['darwin', 'linux', 'win32']) {
    for (const agente of ['claude', 'outro']) assert.equal(naPlataforma(plataforma, () => cracha(agente)), ANTES[agente])
  }
  assert.equal(naPlataforma('win32', () => cracha('codex')), ANTES.codex)
  assert.equal(naPlataforma('win32', () => aceita('codex', ANTES.codex)), true)
})
