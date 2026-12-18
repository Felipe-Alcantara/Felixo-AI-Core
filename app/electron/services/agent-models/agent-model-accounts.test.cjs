require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createAccountModelCatalog, entradaDoCodex, herdarSucessores } = require('./agent-model-accounts.cjs')

function cenario(run) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-modelos-contas-'))
  const homes = { restrita: path.join(raiz, 'codex-restrita'), completa: path.join(raiz, 'codex-completa') }
  const gravarCache = (home, modelos) => {
    fs.mkdirSync(home, { recursive: true })
    fs.writeFileSync(path.join(home, 'models_cache.json'), JSON.stringify({ identity: { email: 'x@y.z' }, models: modelos }))
  }
  gravarCache(homes.restrita, [
    { slug: 'gpt-6-luna', priority: 1, display_name: 'GPT-6-Luna', visibility: 'list' },
    { slug: 'gpt-5.6-luna', priority: 2, display_name: 'GPT-5.6-Luna', visibility: 'list' },
  ])
  gravarCache(homes.completa, [
    { slug: 'gpt-6.3-astra', priority: 1, display_name: 'GPT-6.3-Astra', visibility: 'list', service_tiers: [{ id: 'priority' }], supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }] },
    { slug: 'gpt-5.6-sol', priority: 9, display_name: 'GPT-5.6-Sol', visibility: 'list', upgrade: { model: 'gpt-6.2-sol', retirement_at: '2026-12-23T20:00:00Z' } },
  ])
  const claudes = []
  const catalogo = createAccountModelCatalog({
    cacheDir: raiz,
    // Codex sem pasta conhecida aponta para uma vazia: nunca para o ~/.codex de quem roda o teste.
    buildEnv: (accountId, providerId) =>
      providerId === 'codex' ? { CODEX_HOME: homes[accountId] ?? path.join(raiz, `vazia-${accountId}`) } : { CONTA: accountId },
    consultarClaude: async ({ env }) => {
      claudes.push(env.CONTA)
      if (env.CONTA === 'quebrada') throw new Error('claude não respondeu ao initialize a tempo')
      return { models: ['opus', 'fable'], labels: { opus: 'Opus 5.5', fable: 'Fable 5.2' }, resolved: { opus: 'claude-opus-5-5' }, effortLevels: {}, fastModels: ['opus'], defaultLabel: 'Opus 5.5' }
    },
    now: () => new Date('2026-12-18T05:00:00.000Z'),
  })
  return Promise.resolve(run({ catalogo, raiz, claudes, homes })).finally(() => fs.rmSync(raiz, { recursive: true, force: true }))
}

test('Codex: cada conta lê o próprio cache, na ordem do Codex, com nome, fast e sucessor', () =>
  cenario(async ({ catalogo }) => {
    const restrita = await catalogo.refresh('codex', 'restrita')
    const completa = await catalogo.refresh('codex', 'completa')
    assert.deepEqual(restrita.entry.models, ['gpt-6-luna', 'gpt-5.6-luna'])
    assert.deepEqual(completa.entry.models, ['gpt-6.3-astra', 'gpt-5.6-sol'])
    assert.deepEqual(completa.entry.labels, { 'gpt-6.3-astra': 'GPT-6.3-Astra', 'gpt-5.6-sol': 'GPT-5.6-Sol' })
    assert.deepEqual(completa.entry.fastModels, ['gpt-6.3-astra'])
    assert.deepEqual(completa.entry.upgrades, { 'gpt-5.6-sol': { model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' } })
    assert.deepEqual(completa.entry.effortLevels, { 'gpt-6.3-astra': ['low', 'high'] })
    assert.equal(completa.entry.defaultLabel, 'GPT-6.3-Astra')
    assert.equal(completa.entry.discoveredAt, '2026-12-18T05:00:00.000Z')
    assert.deepEqual((await catalogo.get('codex', 'restrita')).models, ['gpt-6-luna', 'gpt-5.6-luna'])
  }))

test('Claude: initialize no ambiente da conta; o login do sistema é a conta vazia', () =>
  cenario(async ({ catalogo, claudes }) => {
    const r = await catalogo.refresh('claude', '')
    assert.equal(r.ok, true)
    assert.deepEqual(r.entry.labels, { opus: 'Opus 5.5', fable: 'Fable 5.2' })
    assert.equal(r.entry.defaultLabel, 'Opus 5.5')
    assert.deepEqual(claudes, [''])
    assert.deepEqual((await catalogo.get('claude', '')).models, ['opus', 'fable'])
  }))

test('falha na consulta mantém a lista anterior e diz o motivo; nada é gravado no lugar', () =>
  cenario(async ({ catalogo, raiz }) => {
    await catalogo.refresh('claude', 'boa')
    const ruim = await catalogo.refresh('claude', 'quebrada')
    assert.equal(ruim.ok, false)
    assert.match(ruim.motivo, /não respondeu/)
    assert.equal(ruim.entry, null)
    assert.deepEqual((await catalogo.get('claude', 'boa')).models, ['opus', 'fable'])
    assert.doesNotMatch(fs.readFileSync(path.join(raiz, 'agent-models-contas.json'), 'utf8'), /x@y\.z/)
    const gemini = await catalogo.refresh('gemini', '')
    assert.equal(gemini.ok, false)
  }))

test('duas consultas da mesma conta ao mesmo tempo viram uma só', () =>
  cenario(async ({ catalogo, claudes }) => {
    await Promise.all([catalogo.refresh('claude', 'a'), catalogo.refresh('claude', 'a')])
    assert.deepEqual(claudes, ['a'])
  }))

test('entradaDoCodex devolve null sem modelos', () => {
  assert.equal(entradaDoCodex([], '2026-12-18T00:00:00.000Z'), null)
})

test('modelo que saiu da lista guarda o sucessor que a CLI tinha indicado', () =>
  cenario(async ({ catalogo, homes }) => {
    await catalogo.refresh('codex', 'completa')
    // Depois da data de saída, o Codex tira o gpt-5.6-sol do cache (e o aviso de troca junto).
    fs.writeFileSync(path.join(homes.completa, 'models_cache.json'), JSON.stringify({ models: [{ slug: 'gpt-6.3-astra', priority: 1 }, { slug: 'gpt-6.2-sol', priority: 2 }] }))
    const depois = await catalogo.refresh('codex', 'completa')
    assert.deepEqual(depois.entry.upgrades, { 'gpt-5.6-sol': { model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' } })
  }))

test('herdarSucessores: só herda de quem saiu; quem continua na lista sem aviso perde o aviso', () => {
  const anterior = { upgrades: { a: { model: 'b' }, c: { model: 'd' } } }
  assert.deepEqual(herdarSucessores(anterior, { models: ['b', 'c'] }).upgrades, { a: { model: 'b' } })
  assert.deepEqual(herdarSucessores(null, { models: ['b'] }), { models: ['b'] })
  assert.deepEqual(herdarSucessores(anterior, { models: ['a', 'c'] }), { models: ['a', 'c'] })
})

test('conta do Codex que nunca rodou: motivo claro, sem caminho de pasta', () =>
  cenario(async ({ catalogo }) => {
    const r = await catalogo.refresh('codex', 'nunca-rodou')
    assert.equal(r.ok, false)
    assert.match(r.motivo, /ainda não gravou a lista/)
    assert.doesNotMatch(r.motivo, /[\\/]/)
  }))
