require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { findCodexRollout, findGeminiSession, readCodexSession, readGeminiSession } = require('./agent-usage-session-sources.cjs')

const ID = '0199aaaa-bbbb-7ccc-8ddd-eeeeffff0000'

function pasta(run) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-uso-sessao-'))
  try {
    run(base)
  } finally {
    fs.rmSync(base, { recursive: true, force: true })
  }
}
const gravar = (arquivo, texto) => {
  fs.mkdirSync(path.dirname(arquivo), { recursive: true })
  fs.writeFileSync(arquivo, texto)
}
const linha = (type, payload, timestamp = '2026-12-01T10:00:00.000Z') => JSON.stringify({ timestamp, type, payload })

// Formato medido num rollout do Codex 0.174 (números trocados).
const tokenCount = (total, ultimo, usado, timestamp) =>
  linha(
    'event_msg',
    {
      type: 'token_count',
      info: {
        total_token_usage: { input_tokens: total, cached_input_tokens: 800, cache_write_input_tokens: 0, output_tokens: 100, reasoning_output_tokens: 40, total_tokens: total + 100 },
        last_token_usage: { input_tokens: ultimo, cached_input_tokens: 0, output_tokens: 0, total_tokens: ultimo },
        model_context_window: 200000,
      },
      rate_limits: { limit_id: 'codex', primary: { used_percent: usado, window_minutes: 300, resets_at: 1796100000 }, secondary: null, credits: null },
    },
    timestamp,
  )

test('Codex: acha o rollout da conversa e usa o último token_count, o modelo e a janela', () => {
  pasta((base) => {
    const arquivo = path.join(base, 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${ID}.jsonl`)
    gravar(path.join(base, 'sessions', '2026', '12', '01', 'rollout-2026-12-01T09-00-00-outra.jsonl'), 'x\n')
    gravar(
      arquivo,
      [
        linha('turn_context', { model: 'gpt-x', effort: 'high' }),
        tokenCount(1000, 20000, 10),
        tokenCount(5000, 50000, 12, '2026-12-01T10:05:00.000Z'),
        linha('event_msg', { type: 'token_count', info: null, rate_limits: null }),
        '{"linha pela metade',
      ].join('\n'),
    )
    assert.equal(findCodexRollout(base, ID), arquivo)
    assert.equal(findCodexRollout(base, 'nao-existe'), null)
    const leitura = readCodexSession(arquivo)
    assert.deepEqual(leitura.session.tokens, { input: 4200, output: 100, cacheRead: 800, cacheWrite: 0, reasoning: 40, total: 5100 })
    assert.equal(leitura.session.contextUsedPercent, 25)
    assert.equal(leitura.session.contextWindowTokens, 200000)
    assert.equal(leitura.session.model, 'gpt-x')
    assert.equal(leitura.session.effort, 'high')
    assert.equal(leitura.session.costUsdEquivalent, null)
    assert.equal(leitura.measuredAt, '2026-12-01T10:05:00.000Z')
    assert.equal(leitura.accountWindows[0].used, 12)
  })
})

test('Codex: arquivo grande lê só o fim, e sem token_count não há leitura', () => {
  pasta((base) => {
    const arquivo = path.join(base, 'r.jsonl')
    gravar(arquivo, `${linha('response_item', { texto: 'a'.repeat(900000) })}\n${tokenCount(2000, 1000, 3)}\n`)
    assert.equal(readCodexSession(arquivo).session.tokens.total, 2100)
    // O modelo ficou fora do trecho lido: vale o da leitura anterior.
    assert.equal(readCodexSession(arquivo, { session: { model: 'de-antes', effort: null } }).session.model, 'de-antes')
    gravar(arquivo, `${linha('turn_context', { model: 'gpt-x' })}\n`)
    assert.equal(readCodexSession(arquivo), null)
  })
})

const mensagem = (id, tokens, extra = {}) => ({ id, type: 'gemini', model: 'gemini-x', timestamp: '2026-12-01T11:00:00.000Z', tokens, ...extra })
const T = { input: 1000, output: 50, cached: 600, thoughts: 10, tool: 5, total: 1065 }

test('Gemini: soma os tokens por mensagem, valendo a última versão de cada uma, nos dois formatos', () => {
  pasta((base) => {
    const chats = path.join(base, '.gemini', 'tmp', 'projeto', 'chats')
    const jsonl = path.join(chats, `session-2026-12-01T11-00-${ID.slice(0, 8)}.jsonl`)
    gravar(jsonl, [JSON.stringify({ sessionId: ID, kind: 'main' }), JSON.stringify(mensagem('a', { ...T, output: 1, total: 1016 })), JSON.stringify(mensagem('a', T)), JSON.stringify({ id: 'u', type: 'user' }), JSON.stringify(mensagem('b', T)), '{"pela metade'].join('\n'))
    gravar(path.join(chats, 'session-2026-12-01T11-00-00000000.jsonl'), JSON.stringify({ sessionId: 'outra' }))
    assert.equal(findGeminiSession(base, ID), jsonl)
    assert.equal(findGeminiSession(base, 'ffffffff-0000'), null)
    const leitura = readGeminiSession(jsonl)
    assert.deepEqual(leitura.session.tokens, { input: 800, output: 100, cacheRead: 1200, cacheWrite: null, reasoning: 20, total: 2130 })
    assert.equal(leitura.session.model, 'gemini-x')
    assert.equal(leitura.session.contextUsedPercent, null)
    assert.deepEqual(leitura.accountWindows, [])

    const antigo = path.join(chats, 'session-antigo.json')
    gravar(antigo, JSON.stringify({ sessionId: ID, messages: [mensagem('a', T)] }, null, 2))
    assert.equal(readGeminiSession(antigo).session.tokens.total, 1065)
    gravar(antigo, JSON.stringify({ sessionId: ID, messages: [] }))
    assert.equal(readGeminiSession(antigo), null)
  })
})
