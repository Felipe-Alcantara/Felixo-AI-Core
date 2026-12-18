require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parseClaudeModelOutput,
  parseCodexModelsCache,
  parseGeminiModelOutput,
  parseClaudeInitialize,
} = require('./agent-model-parsers.cjs')

// ---------------------------------------------------------------- Claude

test('lê os modelos da linha "Available:" do /model', () => {
  // Saída real de `claude -p "/model"` (capturada da CLI instalada).
  const saida = [
    'Current model: Opus 5 (effort: high)',
    'Usage: /model <name>. Available: sonnet, opus, haiku, fable, best, sonnet[1m], opus[1m], fable[1m], opusplan, default, or a full model ID.',
  ].join('\n')

  assert.deepEqual(parseClaudeModelOutput(saida), [
    'sonnet',
    'opus',
    'haiku',
    'fable',
    'best',
    'sonnet[1m]',
    'opus[1m]',
    'fable[1m]',
    'opusplan',
    'default',
  ])
})

test('descarta o texto de escape que fecha a lista do Claude', () => {
  // "or a full model ID." não é um modelo — é a frase que encerra a lista.
  const modelos = parseClaudeModelOutput(
    'Usage: /model <name>. Available: sonnet, opus, or a full model ID.',
  )

  assert.deepEqual(modelos, ['sonnet', 'opus'])
})

test('devolve lista vazia quando a saída do Claude não tem a lista', () => {
  // Erro de autenticação, mudança de formato, saída vazia: nenhum desses pode
  // virar um modelo inventado — quem chama decide o que fazer com o vazio.
  for (const saida of ['', 'Current model: Opus 5', 'Error: not logged in']) {
    assert.deepEqual(parseClaudeModelOutput(saida), [], `falhou para: ${saida}`)
  }
})

test('tolera espaçamento irregular e itens repetidos', () => {
  const modelos = parseClaudeModelOutput(
    'Available:   sonnet ,opus,  sonnet , haiku',
  )

  assert.deepEqual(modelos, ['sonnet', 'opus', 'haiku'], 'deveria deduplicar preservando a ordem')
})

// ----------------------------------------------------------------- Codex

/** Recorte do ~/.codex/models_cache.json real, com os campos que importam. */
function createCodexCache(overrides = {}) {
  return {
    fetched_at: '2026-08-09T14:27:52.340229856Z',
    models: [
      {
        slug: 'gpt-5.6-sol',
        display_name: 'GPT-5.6 Sol',
        visibility: 'list',
        default_reasoning_level: 'low',
        supported_reasoning_levels: [
          { effort: 'low' },
          { effort: 'medium' },
          { effort: 'high' },
          { effort: 'xhigh' },
          { effort: 'max' },
          { effort: 'ultra' },
        ],
      },
      {
        slug: 'gpt-5.6-sol-wm',
        display_name: 'GPT-5.6 Sol (interno)',
        visibility: 'hide',
        supported_reasoning_levels: [{ effort: 'low' }],
      },
      {
        slug: 'gpt-5.6-luna',
        display_name: 'GPT-5.6 Luna',
        visibility: 'list',
        default_reasoning_level: 'medium',
        supported_reasoning_levels: [
          { effort: 'low' },
          { effort: 'medium' },
          { effort: 'high' },
          { effort: 'xhigh' },
          { effort: 'max' },
        ],
      },
    ],
    ...overrides,
  }
}

test('lê modelos e níveis de esforço do cache do Codex', () => {
  const resultado = parseCodexModelsCache(createCodexCache())

  assert.deepEqual(
    resultado.models.map((modelo) => modelo.id),
    ['gpt-5.6-sol', 'gpt-5.6-luna'],
  )
  // O esforço varia por modelo — Luna não tem "ultra", Sol tem.
  assert.deepEqual(resultado.models[0].effortLevels, [
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
    'ultra',
  ])
  assert.deepEqual(resultado.models[1].effortLevels, [
    'low',
    'medium',
    'high',
    'xhigh',
    'max',
  ])
})

test('esconde do menu os modelos marcados como visibility hide', () => {
  // `-wm` e `codex-auto-review` são internos da CLI; oferecê-los no menu de
  // agentes seria expor algo que o usuário não deveria escolher.
  const ids = parseCodexModelsCache(createCodexCache()).models.map((m) => m.id)

  assert.ok(!ids.includes('gpt-5.6-sol-wm'))
})

test('preserva o nome de exibição e o esforço padrão do Codex', () => {
  const [sol] = parseCodexModelsCache(createCodexCache()).models

  assert.equal(sol.label, 'GPT-5.6 Sol')
  assert.equal(sol.defaultEffort, 'low')
})

test('ignora níveis de esforço que o app não conhece', () => {
  // A CLI pode inventar um nível novo; o app só sabe montar a flag para os
  // que conhece, e um valor desconhecido viraria argumento inválido.
  const cache = createCodexCache({
    models: [
      {
        slug: 'gpt-novo',
        visibility: 'list',
        supported_reasoning_levels: [
          { effort: 'low' },
          { effort: 'turbo-quantico' },
          { effort: 'high' },
        ],
      },
    ],
  })

  assert.deepEqual(parseCodexModelsCache(cache).models[0].effortLevels, ['low', 'high'])
})

test('devolve vazio para cache do Codex ausente ou malformado', () => {
  for (const entrada of [null, undefined, {}, { models: 'nada' }, { models: [] }]) {
    assert.deepEqual(parseCodexModelsCache(entrada).models, [])
  }
})

test('descarta entradas do Codex sem slug', () => {
  const cache = createCodexCache({
    models: [{ visibility: 'list', display_name: 'sem slug' }, { slug: 'ok', visibility: 'list' }],
  })

  assert.deepEqual(
    parseCodexModelsCache(cache).models.map((m) => m.id),
    ['ok'],
  )
})

// ---------------------------------------------------------------- Gemini

test('lê os modelos de uma listagem do Gemini', () => {
  const saida = [
    'Available models:',
    '  gemini-3-pro-preview',
    '  gemini-3-flash',
    '  gemini-2.5-pro',
  ].join('\n')

  assert.deepEqual(parseGeminiModelOutput(saida), [
    'gemini-3-pro-preview',
    'gemini-3-flash',
    'gemini-2.5-pro',
  ])
})

test('não confunde mensagem de erro do Gemini com modelo', () => {
  // No ambiente do dono do projeto o Gemini falha por tier da conta: a saída
  // é um traceback, e nada ali pode virar opção de modelo no menu.
  const saida = [
    'Error authenticating: IneligibleTierError: This client is no longer supported',
    '    at throwIneligibleOrProjectIdError (file:///home/user/cli.js:1:1)',
    'Ripgrep is not available. Falling back to GrepTool.',
  ].join('\n')

  assert.deepEqual(parseGeminiModelOutput(saida), [])
})

test('aceita apenas identificadores com cara de modelo Gemini', () => {
  const saida = ['gemini-3-flash', 'Warning: 256-color support not detected.', 'gemini-2.5-pro'].join(
    '\n',
  )

  assert.deepEqual(parseGeminiModelOutput(saida), ['gemini-3-flash', 'gemini-2.5-pro'])
})

test('Codex: ordem do próprio Codex (priority), fast pelo service_tiers e o sucessor de quem sai de linha', () => {
  const cache = {
    identity: { email: 'nunca@sai.daqui' },
    models: [
      { slug: 'gpt-5.6-sol', priority: 9, display_name: 'GPT-5.6-Sol', visibility: 'list', service_tiers: { id: 'priority', name: 'Fast' }, upgrade: { model: 'gpt-6.2-sol', migration_markdown: 'texto', retirement_at: '2026-12-23T20:00:00Z' } },
      { slug: 'gpt-6.2-sol', priority: 1, display_name: 'GPT-6.2-Sol', visibility: 'list', service_tiers: [{ id: 'priority' }] },
      { slug: 'gpt-6-luna', priority: 5, display_name: 'GPT-6-Luna', visibility: 'list' },
      { slug: 'gpt-reserve', priority: 4, visibility: 'hide' },
    ],
  }
  const { models } = parseCodexModelsCache(cache)
  assert.deepEqual(models.map((m) => m.id), ['gpt-6.2-sol', 'gpt-6-luna', 'gpt-5.6-sol'])
  assert.deepEqual(models.map((m) => m.fast), [true, false, true])
  assert.deepEqual(models[2].upgrade, { model: 'gpt-6.2-sol', retirementAt: '2026-12-23T20:00:00Z' })
  assert.equal(models[0].upgrade, undefined)
  assert.doesNotMatch(JSON.stringify(models), /nunca@sai/)
})

test('Claude initialize: apelidos com a versão real, esforço, fast e o padrão recomendado', () => {
  const resposta = {
    models: [
      { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)', supportedEffortLevels: ['low', 'high'], supportsFastMode: true },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportedEffortLevels: ['low', 'medium', 'high', 'xhigh', 'max'], supportsFastMode: true },
      { value: 'haiku', resolvedModel: 'claude-haiku-5-5', displayName: 'Haiku 5.5', supportedEffortLevels: [], supportsFastMode: false },
      { value: 'mal formado; rm -rf', displayName: 'x' },
      { value: 'sonnet', displayName: 'Sonnet 5.5', supportedEffortLevels: ['low', 'nivel-novo'] },
    ],
    account: { email: 'nunca@sai.daqui' },
  }
  const r = parseClaudeInitialize(resposta)
  assert.deepEqual(r.models, ['opus', 'haiku', 'sonnet'])
  assert.deepEqual(r.labels, { opus: 'Opus 5.5', haiku: 'Haiku 5.5', sonnet: 'Sonnet 5.5' })
  assert.deepEqual(r.resolved, { opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' })
  // '' é o "Padrão" do seletor: os esforços do item default.
  assert.deepEqual(r.effortLevels, { '': ['low', 'high'], opus: ['low', 'medium', 'high', 'xhigh', 'max'], sonnet: ['low'] })
  assert.deepEqual(r.fastModels, ['opus'])
  assert.equal(r.defaultLabel, 'Opus 5.5')
  assert.doesNotMatch(JSON.stringify(r), /nunca@sai/)
  assert.deepEqual(parseClaudeInitialize({}).models, [])
})

test('Claude initialize: nome sem versão ("Opus") ganha a versão do resolvedModel', () => {
  const r = parseClaudeInitialize({
    models: [
      { value: 'default', resolvedModel: 'claude-opus-5-5', displayName: 'Default (recommended)' },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus' },
      { value: 'claude-fable-5-1[1m]', resolvedModel: 'claude-fable-5-1', displayName: 'Fable' },
      { value: 'haiku', resolvedModel: 'claude-haiku-4-5-20251001', displayName: 'Haiku' },
      { value: 'sonnet', resolvedModel: 'claude-sonnet-5', displayName: 'Sonnet' },
      { value: 'misterio', resolvedModel: 'modelo-sem-padrao', displayName: 'Mistério' },
    ],
  })
  assert.deepEqual(r.labels, { opus: 'Opus 5.5', 'claude-fable-5-1[1m]': 'Fable 5.1', haiku: 'Haiku 4.5', sonnet: 'Sonnet 5', misterio: 'Mistério' })
  assert.equal(r.defaultLabel, 'Opus 5.5')
})

test('Claude initialize: o Padrão tem os esforços dele (do item default ou do modelo para o qual resolve)', () => {
  const comDefault = parseClaudeInitialize({
    models: [
      { value: 'default', resolvedModel: 'claude-opus-5-5', supportedEffortLevels: ['low', 'high', 'max'] },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportedEffortLevels: ['low', 'medium'] },
    ],
  })
  assert.deepEqual(comDefault.effortLevels[''], ['low', 'high', 'max'])
  const semDefault = parseClaudeInitialize({
    models: [
      { value: 'default', resolvedModel: 'claude-opus-5-5' },
      { value: 'opus', resolvedModel: 'claude-opus-5-5', displayName: 'Opus 5.5', supportedEffortLevels: ['low', 'medium'] },
    ],
  })
  assert.deepEqual(semDefault.effortLevels[''], ['low', 'medium'])
})
