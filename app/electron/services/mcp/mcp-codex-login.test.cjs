require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')

const { createMcpCodexLogin } = require('./mcp-codex-login.cjs')

const REMOTO = { id: 'remoto', transporte: 'http', url: 'https://exemplo.test/mcp', cabecalhos: {}, secretValues: { 'X-Chave': 'SEGREDO' } }
const LOCAL = { id: 'local', transporte: 'stdio', comando: 'x', args: [], env: {}, secretValues: {} }
const SO_CLAUDE = { ...REMOTO, id: 'so-claude', nome: 'Só Claude', agentesSemSuporte: ['codex'] }
const registry = { resolve: (ids) => [REMOTO, LOCAL, SO_CLAUDE].filter((server) => ids.includes(server.id)) }

function falso() {
  const filho = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() })
  return filho
}

function montar({ resultado = { ok: true, stdout: '', stderr: '' }, aoRodar = () => {}, env = {} } = {}) {
  const pedidos = []
  const opcoesDoProcesso = []
  const login = createMcpCodexLogin({
    registry,
    env,
    resolveAccountEnv: (accountId) => (accountId === 'sumiu' ? { ok: false, message: 'Conta não encontrada.' } : { ok: true, env: { CODEX_HOME: accountId ?? 'sistema' } }),
    spawn: (_comando, _args, opcoes) => (opcoesDoProcesso.push(opcoes), falso()),
    runCommand: async (opcoes) => {
      pedidos.push(opcoes)
      await aoRodar(opcoes)
      return resultado
    },
  })
  return { login, pedidos, opcoesDoProcesso }
}

test('roda codex mcp login na conta escolhida, com os -c do MCP e sem segredo no argv', async () => {
  const urls = []
  const { login, pedidos, opcoesDoProcesso } = montar({
    aoRodar: ({ command, spawn }) => {
      const filho = spawn(command, [], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })
      filho.stderr.emit('data', 'Authorize by opening this URL:\nhttps://exemplo.test/authorize?state=1\n')
      filho.stderr.emit('data', 'https://exemplo.test/outra\n')
    },
  })
  const fim = await login.entrar('remoto', 'conta-1', { onUrl: (url) => urls.push(url) })
  assert.equal(fim.ok, true)
  // O Codex lê a entrada enquanto espera o navegador (medido: com ela fechada ele desiste na hora).
  assert.deepEqual(opcoesDoProcesso, [{ stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true }])
  const [pedido] = pedidos
  assert.equal(pedido.command, 'codex')
  assert.deepEqual(pedido.args.slice(0, 3), ['mcp', 'login', 'remoto'])
  assert.equal(pedido.args.includes('--no-browser'), false)
  assert.match(pedido.args.join(' '), /mcp_servers\.remoto\.url="https:\/\/exemplo\.test\/mcp"/)
  assert.equal(pedido.args.join(' ').includes('SEGREDO'), false)
  assert.equal(pedido.env.CODEX_HOME, 'conta-1')
  assert.equal(pedido.env.FELIXO_MCP_REMOTO_X_CHAVE, 'SEGREDO')
  assert.deepEqual(urls, ['https://exemplo.test/authorize?state=1'])
})

test('automação pede sem navegador; falha mostra o motivo do Codex', async () => {
  const { login, pedidos } = montar({
    env: { FELIXO_MCP_LOGIN_NO_BROWSER: '1' },
    resultado: { ok: false, message: 'codex saiu com 1', stdout: '', stderr: 'Error: servidor não anuncia OAuth\n' },
  })
  const fim = await login.entrar('remoto', null)
  assert.equal(pedidos[0].args.includes('--no-browser'), true)
  assert.equal(fim.ok, false)
  assert.match(fim.message, /servidor não anuncia OAuth/)
})

test('cancelar interrompe o login; não há dois ao mesmo tempo', async () => {
  let soltar
  const { login } = montar({
    aoRodar: ({ signal }) =>
      new Promise((ok) => {
        soltar = ok
        signal.addEventListener('abort', ok)
      }),
    resultado: { ok: false, cancelled: true, message: 'cancelado', stdout: '', stderr: '' },
  })
  const andamento = login.entrar('remoto', null)
  await assert.rejects(login.entrar('remoto', null), /andamento/)
  login.cancelar('remoto')
  assert.deepEqual(await andamento, { ok: false, cancelled: true, message: 'Login cancelado.' })
  assert.equal(typeof soltar, 'function')
})

test('só MCP de endereço, cadastrado, numa conta que existe', async () => {
  const { login, pedidos } = montar()
  await assert.rejects(login.entrar('local', null), /endereço/)
  await assert.rejects(login.entrar('nada', null), /não encontrado/)
  await assert.rejects(login.entrar('remoto', 'sumiu'), /Conta não encontrada/)
  await assert.rejects(login.entrar('so-claude', null), /O Codex ainda não consegue entrar no conector "Só Claude"/)
  assert.equal(pedidos.length, 0)
})
