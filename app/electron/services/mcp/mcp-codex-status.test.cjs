require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')

const { createMcpCodexStatus } = require('./mcp-codex-status.cjs')

const SERVIDORES = [
  { id: 'com-oauth', transporte: 'http', execucao: 'remoto', url: 'https://exemplo.invalid/mcp', cabecalhos: {}, secretValues: {} },
  { id: 'quebrado', transporte: 'stdio', execucao: 'por-agente', comando: 'x', args: [], env: {}, secretValues: {} },
  { id: 'unico', transporte: 'stdio', execucao: 'compartilhado', comando: 'y', args: [], env: {}, secretValues: {} },
  { id: 'so-claude', transporte: 'http', execucao: 'remoto', url: 'https://claude.invalid/mcp', cabecalhos: {}, secretValues: {}, agentesSemSuporte: ['codex'] },
]

test('por conta: sem login vira "precisa de login", e a instância única não é aberta', async () => {
  const sessoes = []
  const status = createMcpCodexStatus({
    registry: { list: () => SERVIDORES, resolve: () => SERVIDORES },
    contas: () => [{ id: null, label: 'Login do sistema' }, { id: 'c1', label: 'Trabalho' }],
    resolveAccountEnv: (id) => (id ? { ok: false, message: 'Conta sem pasta.' } : { ok: true, env: { CODEX_HOME: 'sem-config' } }),
    runSession: async (opcoes) => {
      sessoes.push(opcoes)
      const data = [
        { name: 'com-oauth', authStatus: 'notLoggedIn', tools: {} },
        { name: 'quebrado', authStatus: 'unsupported', tools: {}, toolsError: 'não abriu' },
        { name: 'da-pessoa', authStatus: 'unsupported', tools: {} },
      ]
      return { ok: true, responses: { 'mcpServerStatus/list': { status: 'ok', result: { data, nextCursor: null } } } }
    },
  })

  const [sistema, trabalho] = await status.listar()

  assert.deepEqual(Object.keys(sistema.servidores), ['com-oauth', 'quebrado'])
  assert.equal(sistema.servidores['com-oauth'].estado, 'precisa-login')
  assert.deepEqual(sistema.servidores.quebrado, { estado: 'falhou', motivo: 'não abriu' })
  assert.equal(trabalho.erro, 'Conta sem pasta.')
  assert.equal(sessoes.length, 1)
  assert.ok(sessoes[0].args.some((arg) => arg.startsWith('mcp_servers.com-oauth.url=')))
  assert.ok(!sessoes[0].args.join(' ').includes('mcp_servers.unico'))
  assert.ok(!sessoes[0].args.join(' ').includes('mcp_servers.so-claude'))
})
