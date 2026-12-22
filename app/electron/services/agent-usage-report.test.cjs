'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  parseAgentAuth,
  parseAgentUsage,
} = require('./agent-usage-report.cjs')

test('agent usage report parses Claude rate limits and preserves zero', () => {
  const result = parseAgentUsage(
    'claude',
    JSON.stringify({
      rate_limits: {
        five_hour: {
          used_percentage: 0,
          resets_at: 1_800_000_000,
        },
        seven_day: {
          used_percentage: 42.5,
          resets_at: '2026-09-01T12:00:00.000Z',
        },
      },
    }),
  )

  assert.deepEqual(
    result.metrics.map(({ key, used, limit, remaining, unit, resetAt }) => ({
      key,
      used,
      limit,
      remaining,
      unit,
      resetAt,
    })),
    [
      {
        key: 'rate_limits.five_hour',
        used: 0,
        limit: 100,
        remaining: 100,
        unit: '%',
        resetAt: '2027-01-15T08:00:00.000Z',
      },
      {
        key: 'rate_limits.seven_day',
        used: 42.5,
        limit: 100,
        remaining: 57.5,
        unit: '%',
        resetAt: '2026-09-01T12:00:00.000Z',
      },
    ],
  )
})

test('agent usage report parses generic quota fields only in quota paths', () => {
  const result = parseAgentUsage(
    'gemini',
    JSON.stringify({
      quota: {
        requests: { used: 3, limit: 10, remaining: 7, unit: 'requests' },
      },
      unrelated: { current: 99, max: 100 },
    }),
  )

  assert.deepEqual(result.metrics, [
    {
      key: 'quota.requests',
      label: 'Requests',
      used: 3,
      limit: 10,
      remaining: 7,
      unit: 'requests',
      precision: 'exact',
      resetAt: null,
    },
  ])
})

test('agent auth report shows the identity in full, with a stable fingerprint', () => {
  const result = parseAgentAuth(
    'claude',
    JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      email: 'alice@example.com',
      subscriptionType: 'pro',
    }),
  )

  assert.equal(result.authStatus, 'logged_in')
  assert.equal(result.account, 'alice@example.com')
  // Inteiro na tela: com duas contas do mesmo domínio, a forma abreviada saía
  // igual para as duas e não dizia qual linha era qual.
  assert.equal(result.identityDisplay, 'alice@example.com')
  assert.match(result.identityKey, /^[a-f0-9]{64}$/)
})

test('a mesma conta continua com o mesmo fingerprint, ainda que escrita diferente', () => {
  const primeira = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, email: 'Alice@Example.com ' }),
  )
  const segunda = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, email: 'alice@example.com' }),
  )

  assert.equal(primeira.identityKey, segunda.identityKey)
})

test('contas diferentes no mesmo domínio ficam distinguíveis na tela', () => {
  const uma = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, email: 'pessoa.pessoal@example.com' }),
  )
  const outra = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, email: 'pessoa.trabalho@example.com' }),
  )

  assert.notEqual(uma.identityDisplay, outra.identityDisplay)
  assert.notEqual(uma.identityKey, outra.identityKey)
})

test('Claude guarda o nome da fonte de chave de API como fato de cobrança, nunca a chave', () => {
  const withKey = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiKeySource: 'ANTHROPIC_API_KEY' }),
  )
  const without = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiKeySource: 'none' }),
  )
  const leaked = parseAgentAuth(
    'claude',
    JSON.stringify({ loggedIn: true, apiKeySource: 'sk-ant-api03-segredo-que-nao-sai-0123' }),
  )

  assert.equal(withKey.apiKeySource, 'ANTHROPIC_API_KEY')
  assert.equal(without.apiKeySource, null)
  assert.doesNotMatch(JSON.stringify(leaked), /segredo-que-nao-sai/)
  assert.equal(parseAgentAuth('codex', 'Logged in using ChatGPT').apiKeySource, null)
})

test('agent auth report never turns a redacted Openia key into an account identity', () => {
  const result = parseAgentAuth(
    'openia',
    JSON.stringify({ configured: true, active: 'sk-live-secret-value' }),
  )

  assert.equal(result.authStatus, 'logged_in')
  assert.equal(result.account, '[oculto]')
  assert.equal(result.identityKey, null)
  assert.equal(result.identityDisplay, null)
  assert.doesNotMatch(JSON.stringify(result), /sk-live-secret-value/)
})

test('agent usage report lê o saldo publicado pelo openia statusline', () => {
  const result = parseAgentUsage(
    'openia',
    'OpenRouter  usado $0.4210  ·  resta $4.58  (de $5.00)',
  )

  assert.deepEqual(result.metrics, [
    {
      key: 'credits',
      label: 'Créditos da conta',
      used: 0.421,
      limit: 5,
      remaining: 4.58,
      unit: 'US$',
      precision: 'reported',
      resetAt: null,
    },
  ])
})

test('agent usage report não inventa saldo quando o openia não tem chave', () => {
  // As duas respostas curtas do launcher quando ele não consegue consultar.
  assert.deepEqual(parseAgentUsage('openia', 'openia: sem chave').metrics, [])
  assert.deepEqual(
    parseAgentUsage('openia', 'openia: uso indisponível').metrics,
    [],
  )
})

test('agent usage report lê o saldo negativo do openia (gastou mais do que comprou)', () => {
  // O `format_line` do Openia 0.2.1 escreve o sinal depois do cifrão.
  const [metric] = parseAgentUsage('openia', 'OpenRouter  usado $5.5200  ·  resta $-0.52  (de $5.00)').metrics

  assert.equal(metric?.used, 5.52)
  assert.equal(metric.remaining, -0.52)
  assert.equal(metric.limit, 5)
})

test('agent usage report aceita saldo zerado do openia como zero', () => {
  const [metric] = parseAgentUsage(
    'openia',
    'OpenRouter  usado $0.0000  ·  resta $0.00  (de $0.00)',
  ).metrics

  assert.equal(metric.used, 0)
  assert.equal(metric.remaining, 0)
  assert.equal(metric.limit, 0)
})

// Envelope do `agy usage --json` (Antigravity CLI 1.5.22+). Valores e conta são inventados.
test('Antigravity: o `agy usage` vira uma janela por balde, e balde sem número nunca vira 0%', () => {
  const saida = (extra = {}) =>
    JSON.stringify({
      status: 'SUCCESS',
      command: {
        name: 'usage',
        data: {
          groups: [
            {
              name: 'Gemini Models',
              buckets: [
                { id: 'gemini-5h', window: '5h', remaining_fraction: 0.375, reset_time: '2026-10-30T12:00:00Z' },
                { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0, reset_time: '2026-11-04T12:00:00Z' },
              ],
            },
            {
              name: 'Claude & GPT Models',
              buckets: [
                { id: '3p-weekly', window: 'weekly', remaining_fraction: 1 },
                { id: '3p-5h', window: '5h', remaining_amount: 120 },
                { id: '3p-daily', window: 'daily', remaining_fraction: 0.5, disabled: true },
              ],
            },
          ],
        },
      },
      ...extra,
    })

  assert.deepEqual(
    parseAgentUsage('antigravity', saida()).metrics.map(({ key, label, used, remaining, resetAt, scope }) => [key, label, used, remaining, resetAt, scope]),
    [
      ['gemini-5h', 'Janela de 5 horas · Gemini', 62.5, 37.5, '2026-10-30T12:00:00.000Z', undefined],
      // Zero informado pela CLI é número de verdade: acabou.
      ['gemini-weekly', 'Janela de 7 dias · Gemini', 100, 0, '2026-11-04T12:00:00.000Z', undefined],
      // Grupo de outros modelos não decide se a conta está livre.
      ['3p-weekly', 'Janela de 7 dias · Claude & GPT', 0, 100, null, 'model'],
    ],
  )
  assert.deepEqual(parseAgentUsage('antigravity', saida({ status: 'ERROR' })).metrics, [])
  assert.deepEqual(parseAgentUsage('antigravity', '{"status":"SUCCESS","command":{"name":"usage"}}').metrics, [])
  assert.deepEqual(parseAgentUsage('antigravity', 'Please sign in to view your quota').metrics, [])
})

// Saídas medidas com a Antigravity CLI 1.5.8 no Windows (13/11/2026), sem e com login.
test('Antigravity: a lista do `agy models` prova o login; "Please sign in" é falta de login', () => {
  const logada = parseAgentAuth(
    'antigravity',
    'gemini-3.8-flash-high\tGemini 3.8 Flash (High)\nclaude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)\n\nFetching available models...',
  )
  assert.equal(logada.authStatus, 'logged_in')
  assert.equal(logada.method, 'login do Google (cofre do sistema)')

  const deslogada = parseAgentAuth(
    'antigravity',
    'Fetching available models...\nError: Please sign in to view available models. Launch the CLI without arguments to sign in.',
  )
  assert.equal(deslogada.authStatus, 'logged_out')
  assert.equal(deslogada.method, null)

  assert.equal(parseAgentAuth('antigravity', 'Fetching available models...').authStatus, 'unknown')
})
