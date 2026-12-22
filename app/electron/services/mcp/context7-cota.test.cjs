const test = require('node:test')
const assert = require('node:assert/strict')

const { createContext7Cota } = require('./context7-cota.cjs')

const cadastro = (secretValues, origem = 'catalogo:context7') => ({
  resolve: () => [{ id: 'context7', origem, secretValues }],
})
const responde = (status, corpo, pedidos = []) => async (url, opcoes) => {
  pedidos.push([url, opcoes.headers.authorization])
  return { ok: status < 400, status, json: async () => corpo }
}

test('com a chave guardada, devolve o uso do mês e manda a chave só ao Context7', async () => {
  const pedidos = []
  const corpo = { plan: 'free', usageResetsAt: '2027-01-01T00:00:00.000Z', member: { requests: 812, includedInPlan: 1000 } }
  const cota = createContext7Cota({ registry: cadastro({ Authorization: 'Bearer ctx7sk-1' }), fetchImpl: responde(200, corpo, pedidos) })

  assert.deepEqual(await cota.uso(), { instalado: true, temChave: true, usadas: 812, inclusas: 1000, renovaEm: '2027-01-01T00:00:00.000Z', gratis: true })
  assert.deepEqual(pedidos, [['https://context7.com/api/v2/usage', 'Bearer ctx7sk-1']])
})

test('sem chave, sem instalação ou com um "context7" cadastrado à mão, nada sai do app', async () => {
  const fetchImpl = async () => assert.fail('não era para consultar')
  assert.deepEqual(await createContext7Cota({ registry: cadastro({}), fetchImpl }).uso(), { instalado: true, temChave: false })
  assert.deepEqual(await createContext7Cota({ registry: { resolve: () => [] }, fetchImpl }).uso(), { instalado: false })
  assert.deepEqual(await createContext7Cota({ registry: cadastro({ Authorization: 'x' }, ''), fetchImpl }).uso(), { instalado: false })
})

test('chave recusada ou resposta estranha viram mensagem, sem repetir a chave', async () => {
  const registry = cadastro({ Authorization: 'ctx7sk-segredo' })
  await assert.rejects(createContext7Cota({ registry, fetchImpl: responde(401, {}) }).uso(), /recusou a chave/)
  await assert.rejects(createContext7Cota({ registry, fetchImpl: responde(503, {}) }).uso(), /resposta 503/)
  await assert.rejects(createContext7Cota({ registry, fetchImpl: responde(200, { member: {} }) }).uso(), /formato/)
})
