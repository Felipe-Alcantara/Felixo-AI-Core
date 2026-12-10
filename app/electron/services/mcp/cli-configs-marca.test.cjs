'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { composeConfig } = require('./cli-configs.cjs')

const ANTIGA = '# Gravado pelo Felixo AI Core; remova em Configurações → MCPs dos agentes.'

test('o bloco gravado com o marcador antigo sai inteiro, sem comentário órfão', () => {
  const texto = ['model = "x"', '', ANTIGA, '[mcp_servers.demo]', 'command = "node"', ''].join('\n')
  assert.equal(composeConfig('codex', texto, 'demo', null), 'model = "x"\n')
})

test('o bloco novo manda a pessoa ao tópico que existe e substitui o antigo', () => {
  const texto = [ANTIGA, '[mcp_servers.demo]', 'command = "node"', ''].join('\n')
  const saida = composeConfig('codex', texto, 'demo', { command: 'node' })
  assert.match(saida, /Configurações → Integrações\./)
  assert.equal(saida.includes('MCPs dos agentes'), false)
  assert.equal(composeConfig('codex', saida, 'demo', null).trim(), '')
})
