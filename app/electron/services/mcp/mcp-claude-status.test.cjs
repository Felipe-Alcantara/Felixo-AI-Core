require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createMcpClaudeStatus, estadoDoClaude } = require('./mcp-claude-status.cjs')

const http = (id, extra = {}) => ({ id, transporte: 'http', execucao: 'remoto', url: `https://${id}.invalid/mcp`, cabecalhos: {}, secretValues: {}, ...extra })
const SERVIDORES = [
  http('com-oauth'),
  http('com-chave', { secretValues: { Authorization: 'segredo-de-teste' } }),
  http('so-codex', { agentesSemSuporte: ['claude'] }),
  { id: 'local', transporte: 'stdio', execucao: 'compartilhado', comando: 'y', args: [], env: {}, secretValues: {} },
]

// Saídas copiadas do `claude mcp get` 2.1.356.
const saida = (status, issue) => `x:\n  Scope: Project config (shared via .mcp.json)\n  Status: ${status}\n${issue ? `  Issue: ${issue}\n` : ''}  Type: http\n`

test('lê os três estados do `claude mcp get` e não repassa segredo da causa', () => {
  assert.equal(estadoDoClaude(saida('✔ Connected')).estado, 'pronto')
  assert.equal(estadoDoClaude(saida('! Needs authentication')).estado, 'precisa-login')
  const falhou = estadoDoClaude(saida('✘ Failed to connect', 'HTTP 500 para segredo-de-teste'), ['segredo-de-teste'])
  assert.equal(falhou.estado, 'falhou')
  assert.match(falhou.motivo, /HTTP 500/)
  assert.doesNotMatch(falhou.motivo, /segredo-de-teste/)
  assert.equal(estadoDoClaude(saida('⏸ Pending approval')).estado, 'desconhecido')
  assert.equal(estadoDoClaude('No MCP server named "x".').estado, 'desconhecido')
})

test('por conta, um servidor por vez: só os de endereço, com o segredo fora do disco', async () => {
  const pasta = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-claude-')), 'conferir')
  const pedidos = []
  const status = createMcpClaudeStatus({
    registry: { list: () => SERVIDORES, resolve: () => SERVIDORES },
    contas: () => [{ id: null, label: 'Login do sistema' }, { id: 'c1', label: 'Trabalho' }],
    resolveAccountEnv: (id) => (id ? { ok: false, message: 'Conta sem pasta.' } : { ok: true, env: { CLAUDE_CONFIG_DIR: pasta } }),
    pasta,
    run: async (opcoes) => {
      pedidos.push(opcoes)
      return { stdout: saida(opcoes.args.at(-1) === 'com-oauth' ? '! Needs authentication' : '✔ Connected') }
    },
  })

  const [sistema, trabalho] = await status.listar()

  assert.equal(sistema.providerId, 'claude')
  assert.deepEqual(Object.keys(sistema.servidores), ['com-oauth', 'com-chave'])
  assert.equal(sistema.servidores['com-oauth'].estado, 'precisa-login')
  assert.equal(sistema.servidores['com-chave'].estado, 'pronto')
  assert.equal(trabalho.erro, 'Conta sem pasta.')
  // Nunca `mcp list`: ele pode subir o stdio de instância única que a pessoa configurou.
  assert.deepEqual(pedidos.map((pedido) => pedido.args.slice(-3)), [['mcp', 'get', 'com-oauth'], ['mcp', 'get', 'com-chave']])
  const escrito = fs.readFileSync(path.join(pasta, '.mcp.json'), 'utf8')
  assert.doesNotMatch(escrito, /segredo-de-teste/)
  assert.ok(Object.values(pedidos[0].env).includes('segredo-de-teste'))
})

test('sem o Claude instalado, a conta diz por quê em vez de marcar os servidores', async () => {
  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-claude-'))
  const status = createMcpClaudeStatus({
    registry: { list: () => SERVIDORES, resolve: () => SERVIDORES },
    contas: () => [{ id: null, label: 'Login do sistema' }],
    resolveAccountEnv: () => ({ ok: true, env: { CLAUDE_CONFIG_DIR: pasta } }),
    pasta,
    run: async () => ({ error: new Error('ENOENT'), stdout: '' }),
  })

  const [conta] = await status.listar()

  assert.equal(conta.erro, 'Não foi possível abrir o Claude.')
  assert.deepEqual(conta.servidores, {})
})
