'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { ambienteSemNode, julgar, lerTela } = require('./codex-sem-node.cjs')

test('o ambiente não deixa Node nenhum à vista, em qualquer grafia do PATH', () => {
  const env = ambienteSemNode(
    {
      Path: 'C:\\hostedtoolcache\\node',
      ProgramFiles: 'C:\\Program Files',
      SystemRoot: 'C:\\Windows',
      FELIXO_AUTO_INSTALL_CLIS: '0',
      TEMP: 'C:\\t',
    },
    'C:\\raiz',
  )

  assert.equal(env.Path, undefined, 'sobrou a grafia antiga do PATH')
  assert.ok(!env.PATH.includes('node'))
  assert.ok(env.ProgramFiles.startsWith('C:\\raiz'), 'o app acrescentaria Program Files\\nodejs')
  assert.equal(env.FELIXO_AUTO_INSTALL_CLIS, undefined)
  assert.equal(env.TEMP, 'C:\\t')
})

test('lê a tela apesar de cor e de espaço pulado com o cursor', () => {
  assert.equal(lerTela('\x1b[2m>_ \x1b[1mOpenAI\x1b[1CCodex\x1b[0m (v1)'), 'interface')
  assert.equal(lerTela('Error: stdin is not a terminal\r\n'), 'sem-terminal')
  assert.equal(lerTela('C:\\projeto> codex'), null)
})

test('só é prova se abre com o atalho e falha sem ele pelo motivo certo', () => {
  assert.equal(julgar('interface', 'sem-terminal'), null)
  assert.match(julgar('sem-terminal', 'sem-terminal'), /não abriu/)
  assert.match(julgar('interface', 'interface'), /controle não reprovou/)
  assert.match(julgar('interface', 'sem resposta'), /controle não reprovou/)
})
