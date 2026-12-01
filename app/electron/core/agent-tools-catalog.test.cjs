require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')

const { AGENT_TOOLS, checkAgentTools, listAgentTools, registerAgentToolsIpcHandlers } = require('./agent-tools-catalog.cjs')

const detectar = (respostas) => {
  const pedidos = []
  const detect = async (info) => (pedidos.push(info), { detected: false, version: null, ...respostas[info.command] })
  return { detect, pedidos }
}
const registry = { list: () => [{ id: 'obs', nome: 'OBS Studio', segredos: ['OBS_PASSWORD'], segredosConfigurados: ['OBS_PASSWORD'] }, { id: 'sem-senha', nome: 'Sem senha', segredos: ['K'], segredosConfigurados: [] }] }

test('o catálogo é fixo no código: comando e argumento nunca vêm de quem pede', async () => {
  const { detect, pedidos } = detectar({ git: { detected: true, version: '2.50.0' } })
  const resultado = await checkAgentTools(['git', 'rm -rf /', '__proto__', 'constructor'], { detect, registry })
  assert.deepEqual(resultado.map((r) => [r.id, r.ok]), [['git', true], ['rm -rf /', false], ['__proto__', false], ['constructor', false]])
  assert.deepEqual(pedidos.map((p) => p.command), ['git'])
  assert.match(resultado[1].message, /não conhece/)
  assert.ok(Object.isFrozen(AGENT_TOOLS))
})

test('diz o que falta: ausente com o jeito de instalar, versão antiga e MCP não cadastrado ou sem senha', async () => {
  const { detect } = detectar({ node: { detected: true, version: '18.2.0' } })
  const [notion, node, obs, semSenha, outro] = await checkAgentTools(['notion-tasks', 'node', 'mcp:obs', 'mcp:sem-senha', 'mcp:sumiu'], { detect, registry })
  assert.equal(notion.ok, false)
  assert.match(notion.message, /não foi encontrad/)
  assert.match(notion.message, /github\.com/)
  assert.equal(node.ok, false)
  assert.match(node.message, /18\.2\.0.*20/)
  assert.deepEqual([obs.ok, obs.name], [true, 'MCP OBS Studio'])
  assert.match(semSenha.message, /senha/)
  assert.match(outro.message, /cadastrado/)
})

test('pela interface: lista para a tela e confere só textos, com teto', async () => {
  const canais = new Map()
  const { detect, pedidos } = detectar({})
  registerAgentToolsIpcHandlers({ ipcMain: { handle: (canal, fn) => canais.set(canal, fn) }, registry, detect, getEnv: () => ({}) })
  const lista = await canais.get('agent-tools:list')()
  assert.deepEqual(lista.tools, listAgentTools())
  assert.equal(JSON.stringify(lista).includes('versionFlag'), false)
  const resposta = await canais.get('agent-tools:check')(null, ['git', 5, { command: 'x' }])
  assert.deepEqual(resposta.results.map((r) => r.id), ['git'])
  assert.equal(pedidos.length, 1)
  assert.equal((await canais.get('agent-tools:check')(null, 'git')).ok, false)
})
