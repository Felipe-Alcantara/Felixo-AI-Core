'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const zlib = require('node:zlib')
const { scanCodexUsage } = require('./codex-usage-history.cjs')
const { parsePricing } = require('./claude-usage-history.cjs')

// Preço fictício só do teste: não é tabela oficial.
const PRICING = parsePricing({ source: 'fixture do teste', asOf: '2026-01-01', currency: 'USD', models: { 'gpt-x': { input: 10, output: 20, cacheRead: 1 } } })

const AT = '2026-03-02T10:00:00.000Z'
const entry = (type, payload, timestamp = AT) => JSON.stringify({ timestamp, type, payload })
const meta = (extra) => entry('session_meta', { cwd: path.join(os.tmpdir(), 'meu-projeto'), ...extra })
const turn = (model) => entry('turn_context', { model })
const usage = (input_tokens, cached_input_tokens, output_tokens) => ({ input_tokens, cached_input_tokens, output_tokens })
const count = (total, last) => entry('event_msg', { type: 'token_count', info: { total_token_usage: total, last_token_usage: last } })
const record = (response_id, value) => entry('token_usage_record', { response_id, usage: value })

function makeRoot(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-codex-usage-'))
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    const text = Array.isArray(content) ? content.join('\n') + '\n' : content
    fs.writeFileSync(file, name.endsWith('.zst') && Array.isArray(content) ? zlib.zstdCompressSync(text) : text)
  }
  return root
}

const tokens = (rows) => rows.map((row) => [row.model, row.messages, row.input, row.cacheRead, row.output])

test('cada pedido vale uma vez: evento repetido, total que volta atrás e registro por resposta', async () => {
  const root = makeRoot({
    'sessions/2026/03/02/rollout-2026-03-02T10-00-00-a.jsonl': [
      meta(),
      entry('response_item', { type: 'message', content: 'texto secreto com "token_count"' }),
      turn('gpt-x'),
      count(usage(1_000_000, 400_000, 100_000), usage(1_000_000, 400_000, 100_000)),
      count(usage(1_000_000, 400_000, 100_000), usage(1_000_000, 400_000, 100_000)), // repetido
      count(usage(50, 0, 5), usage(50, 0, 5)), // sessão retomada: o total recomeçou
      // A CLI atualizada grava o registro antes do token_count do mesmo pedido.
      record('r1', usage(30, 10, 3)),
      count(usage(80, 10, 8), usage(30, 10, 3)),
      '{quebrado "token_count"',
    ],
  })
  try {
    const result = await scanCodexUsage({ roots: [root, path.join(root, 'nao-existe')], pricing: PRICING })
    assert.deepEqual(tokens(result.rows), [['gpt-x', 3, 600_070, 400_010, 100_008]])
    const [row] = result.rows
    assert.deepEqual([row.origin, row.project, row.day], ['codex', 'meu-projeto', '2026-03-02'])
    assert.equal(row.costUsd.toFixed(6), ((600_070 * 10 + 400_010 + 100_008 * 20) / 1e6).toFixed(6))
    assert.ok(!JSON.stringify(result).includes('secreto'))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('lê o rollout comprimido e o arquivado, sem repetir o par nem o que o fork copiou', async (t) => {
  const first = [meta(), turn('gpt-x'), count(usage(10, 0, 1), usage(10, 0, 1)), record('r1', usage(20, 0, 2))]
  const root = makeRoot({
    'sessions/rollout-2026-03-01T00-00-00-a.jsonl.zst': first,
    'sessions/rollout-2026-03-01T00-00-00-a.jsonl': first,
    'sessions/rollout-2026-03-01T01-00-00-corrompido.jsonl.zst': 'isto não é zstd',
    'archived_sessions/rollout-2026-03-01T02-00-00-b.jsonl.zst': [meta(), turn('gpt-x-mini'), count(usage(5, 0, 1), usage(5, 0, 1))],
    'sessions/rollout-2026-03-02T00-00-00-fork.jsonl': [
      meta({ forked_from_id: 'a', cwd: path.join(os.tmpdir(), 'do-fork') }),
      meta(), // a origem, copiada junto
      turn('gpt-x'),
      count(usage(10, 0, 1), usage(10, 0, 1)),
      record('r1', usage(20, 0, 2)),
      record('r2', usage(100, 0, 9)),
    ],
  })
  try {
    const result = await scanCodexUsage({ roots: [root], pricing: PRICING })
    assert.deepEqual(result.rows.map((row) => [row.project, row.model, row.input, row.output]), [
      ['do-fork', 'gpt-x', 100, 9],
      ['meu-projeto', 'gpt-x', 30, 3],
      ['meu-projeto', 'gpt-x-mini', 5, 1],
    ])
    // O `-mini` é outro modelo: não herda o preço do nome curto.
    assert.deepEqual(result.unpricedModels, ['gpt-x-mini'])
    // Na segunda leitura só o arquivo que falhou é aberto de novo, e a soma não muda.
    const opened = t.mock.method(fs, 'createReadStream')
    assert.deepEqual(await scanCodexUsage({ roots: [root], pricing: PRICING }), result)
    assert.deepEqual(opened.mock.calls.map((call) => path.basename(call.arguments[0])), ['rollout-2026-03-01T01-00-00-corrompido.jsonl.zst'])
    assert.deepEqual((await scanCodexUsage({ roots: [root], sinceMs: Date.parse('2026-04-01') })).rows, [])
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
