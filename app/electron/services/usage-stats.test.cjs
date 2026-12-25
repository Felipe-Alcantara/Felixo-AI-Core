'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { collectUsageStats } = require('./usage-stats.cjs')
const { scanClaudeUsage } = require('./claude-usage-history.cjs')

// Meio-dia UTC: o dia local é o mesmo em qualquer fuso usado pelo CI.
const START = Date.UTC(2026, 2, 2, 12)
const at = (seconds) => new Date(START + seconds * 1000).toISOString()

const claudeLine = (seconds, uuid, extra) =>
  JSON.stringify({ sessionId: 'S1', cwd: '/x/loja', timestamp: at(seconds), uuid, ...extra })
const ask = (seconds, uuid, extra) => claudeLine(seconds, uuid, { type: 'user', message: { content: 'texto secreto' }, ...extra })
const reply = (seconds, uuid, id, { model = 'modelo-a', stop = 'tool_use', tools = [], input = 10, output = 5, ...extra } = {}) =>
  claudeLine(seconds, uuid, {
    type: 'assistant',
    requestId: `r-${id}`,
    message: {
      id,
      model,
      stop_reason: stop,
      content: tools.map(([toolId, name]) => ({ type: 'tool_use', id: toolId, name })),
      usage: { input_tokens: input, output_tokens: output },
    },
    ...extra,
  })
const result = (seconds, uuid, toolId, extra) =>
  claudeLine(seconds, uuid, { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: toolId, content: 'texto secreto' }] }, ...extra })

function makeRoot(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-stats-'))
  write(root, files)
  return root
}

function write(root, files) {
  for (const [name, lines] of Object.entries(files)) {
    const file = path.join(root, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, lines.join('\n') + '\n')
  }
}

const collect = (root, extra) =>
  collectUsageStats({ claudeRoots: [root], codexRoots: [root], storeFile: path.join(root, 'usage-stats.json'), ...extra })

const seconds = (session) => Object.values(session.days).reduce((sum, day) => sum + day.ms, 0) / 1000
/** Entrada, saída, leitura de cache, escrita de cache e segundos de um modelo. */
function model(session, name) {
  const total = [0, 0, 0, 0, 0]
  for (const day of Object.values(session.days)) day.models[name]?.forEach((value, index) => { total[index] += value })
  total[4] /= 1000
  return total
}

test('tempo trabalhando: do pedido à resposta, sem a espera pela pessoa e com teto no intervalo longo', async () => {
  const root = makeRoot({
    'projects/p/S1.jsonl': [
      ask(0, 'u1'),
      reply(10, 'a1', 'm1', { tools: [['t1', 'Bash']] }),
      result(70, 'r1', 't1'), // 60 s de ferramenta
      reply(80, 'a2', 'm2', { stop: 'end_turn' }), // 80 s no primeiro pedido
      ask(5000, 'u2'), // parado esperando a pessoa
      reply(5005, 'a3', 'm3', { tools: [['t2', 'AskUserQuestion']] }), // 5 s
      result(5900, 'r2', 't2'), // a pessoa respondendo não conta
      reply(5902, 'a4', 'm4', { tools: [['t3', 'Bash']] }), // 2 s
      result(9000, 'r3', 't3'), // sem registro por mais de 10 min: conta 10 min
      reply(9001, 'a5', 'm5', { stop: 'end_turn' }), // 1 s
      reply(9600, 'a6', 'm6', { stop: 'end_turn' }), // resposta nova sem pedido registrado: estava parado
    ],
  })
  const { sessions, warning } = await collect(root)

  assert.equal(warning, null)
  assert.equal(sessions.length, 1)
  assert.equal(seconds(sessions[0]), 80 + 5 + 2 + 600 + 1)
  assert.equal(sessions[0].project, 'loja')
  assert.equal(sessions[0].origin, 'claude')
  assert.deepEqual(model(sessions[0], 'modelo-a'), [60, 30, 0, 0, 688])
  const saved = fs.readFileSync(path.join(root, 'usage-stats.json'), 'utf8')
  assert.ok(!`${saved}${JSON.stringify(sessions)}`.includes('secreto'))
  assert.ok(!saved.includes('/x/'))
})

test('subagentes em paralelo: a sessão conta o relógio uma vez e cada modelo o seu', async () => {
  const side = { isSidechain: true }
  const sub = (agentId, modelName) => [
    ask(10, `${agentId}-u`, { ...side, agentId }),
    reply(110, `${agentId}-a`, `${agentId}-m`, { ...side, agentId, model: modelName, stop: 'end_turn' }),
  ]
  const root = makeRoot({
    'projects/p/S1.jsonl': [ask(0, 'u1'), reply(10, 'a1', 'm1', { tools: [['t1', 'Agent']] }), result(120, 'r1', 't1')],
    'projects/p/S1/subagents/agent-1.jsonl': sub('1', 'modelo-b'),
    'projects/p/S1/subagents/agent-2.jsonl': sub('2', 'modelo-b'),
    'projects/p/S1/subagents/agent-3.jsonl': sub('3', 'modelo-c'),
  })
  const { sessions } = await collect(root)

  assert.equal(sessions.length, 1)
  assert.equal(seconds(sessions[0]), 120)
  assert.equal(model(sessions[0], 'modelo-a')[4], 120)
  assert.deepEqual(model(sessions[0], 'modelo-b'), [20, 10, 0, 0, 100])
  assert.equal(model(sessions[0], 'modelo-c')[4], 100)
})

test('conversa retomada que copia mensagens antigas conta uma vez, também depois de a original sumir', async () => {
  const old = [ask(0, 'u1'), reply(30, 'a1', 'm1', { stop: 'end_turn' })]
  const copy = old.map((line) => JSON.stringify({ ...JSON.parse(line), sessionId: 'S2' }))
  const resumed = [
    ...copy,
    ask(100, 'u2', { sessionId: 'S2' }),
    reply(110, 'a2', 'm2', { stop: 'end_turn', sessionId: 'S2' }),
  ]
  const root = makeRoot({ 'projects/p/S1.jsonl': old, 'projects/p/S2.jsonl': resumed })
  const first = await collect(root)

  const summary = (sessions) => sessions.map((session) => [seconds(session), ...model(session, 'modelo-a').slice(0, 2)])
  assert.deepEqual(summary(first.sessions), [[30, 10, 5], [10, 10, 5]])

  fs.rmSync(path.join(root, 'projects', 'p', 'S1.jsonl'))
  assert.deepEqual(summary((await collect(root)).sessions), [[30, 10, 5], [10, 10, 5]])
})

test('o registro próprio: reler não dobra, conversa apagada continua e a que cresce soma', async () => {
  const lines = [ask(0, 'u1'), reply(30, 'a1', 'm1')]
  const root = makeRoot({ 'projects/p/S1.jsonl': lines })
  const first = await collect(root)
  const saved = fs.readFileSync(path.join(root, 'usage-stats.json'), 'utf8')
  assert.deepEqual((await collect(root)).sessions, first.sessions)
  assert.equal(fs.readFileSync(path.join(root, 'usage-stats.json'), 'utf8'), saved)

  write(root, { 'projects/p/S1.jsonl': [...lines, result(40, 'r1', 't'), reply(50, 'a2', 'm2', { stop: 'end_turn' })] })
  const grown = await collect(root)
  assert.equal(seconds(grown.sessions[0]), 50)
  assert.deepEqual(model(grown.sessions[0], 'modelo-a'), [20, 10, 0, 0, 50])

  fs.rmSync(path.join(root, 'projects'), { recursive: true })
  assert.deepEqual((await collect(root)).sessions, grown.sessions)
})

test('tokens iguais aos do leitor de custo, inclusive com linha parcial e resposta repetida', async () => {
  const root = makeRoot({
    'projects/p/S1.jsonl': [reply(1, 'a1', 'm1', { output: 1 }), reply(2, 'a2', 'm1', { output: 40 }), reply(3, 'a3', 'm2')],
    'projects/q/S2.jsonl': [reply(1, 'a1', 'm1', { output: 40, sessionId: 'S2' })],
  })
  const cost = await scanClaudeUsage({ roots: [root] })
  const { sessions } = await collect(root)

  const sum = (index) => sessions.reduce((total, session) => total + model(session, 'modelo-a')[index], 0)
  assert.deepEqual([sum(0), sum(1)], [cost.rows[0].input, cost.rows[0].output])
})

test('registro corrompido: guarda uma cópia, o painel funciona e o arquivo volta a ser válido', async () => {
  const root = makeRoot({ 'projects/p/S1.jsonl': [ask(0, 'u1'), reply(30, 'a1', 'm1')] })
  const storeFile = path.join(root, 'usage-stats.json')
  fs.writeFileSync(storeFile, '{"version":1,"sessions":{"claude:x":')

  const read = await collect(root)
  assert.equal(read.warning, 'recovered')
  assert.equal(read.sessions.length, 1)
  const copy = fs.readdirSync(root).find((name) => name.startsWith('usage-stats.json.corrompido-'))
  assert.equal(fs.readFileSync(path.join(root, copy), 'utf8'), '{"version":1,"sessions":{"claude:x":')
  assert.equal(JSON.parse(fs.readFileSync(storeFile, 'utf8')).version, 1)
  assert.equal((await collect(root)).warning, null)
})

test('registro de uma versão mais nova não é sobrescrito, e falha ao gravar não derruba a leitura', async () => {
  const root = makeRoot({ 'projects/p/S1.jsonl': [ask(0, 'u1'), reply(30, 'a1', 'm1')] })
  const storeFile = path.join(root, 'usage-stats.json')
  fs.writeFileSync(storeFile, '{"version":2,"sessions":{}}')

  const newer = await collect(root)
  assert.equal(newer.warning, 'notSaved')
  assert.equal(newer.sessions.length, 1)
  assert.equal(fs.readFileSync(storeFile, 'utf8'), '{"version":2,"sessions":{}}')

  // A pasta do registro é um arquivo: não há onde gravar.
  const blocked = await collect(root, { storeFile: path.join(storeFile, 'registro.json') })
  assert.equal(blocked.warning, 'notSaved')
  assert.equal(blocked.sessions.length, 1)
})

const codexLine = (seconds, type, payload) => JSON.stringify({ timestamp: at(seconds), type, payload })
const event = (seconds, type, extra) => codexLine(seconds, 'event_msg', { type, ...extra })
const item = (seconds, type, extra) => codexLine(seconds, 'response_item', { type, ...extra })
const tokenRecord = (seconds, id) => codexLine(seconds, 'token_usage_record', { response_id: id, usage: { input_tokens: 100, cached_input_tokens: 40, output_tokens: 7 } })
const rollout = (id, extra) => codexLine(0, 'session_meta', { id, session_id: id, cwd: '/y/api', ...extra })

test('Codex: conta dentro do turno, sem a pergunta à pessoa, e o fork não repete o original', async () => {
  const turn = [
    event(0, 'task_started', { turn_id: 't1' }),
    item(1, 'message', {}), // antes de se saber o modelo
    codexLine(1, 'turn_context', { model: 'gpt-x' }),
    item(20, 'reasoning', {}),
    tokenRecord(21, 'resp-1'),
    item(30, 'function_call', { name: 'request_user_input', call_id: 'call-1' }),
    event(31, 'token_count', {}),
    item(500, 'function_call_output', { call_id: 'call-1', output: 'texto secreto' }),
    item(510, 'message', {}),
    event(512, 'task_complete', { turn_id: 't1' }),
    event(900, 'thread_settings_applied', {}), // fora de turno
    event(1000, 'task_started', { turn_id: 't2' }),
    event(1005, 'turn_aborted', { turn_id: 't2' }),
  ]
  const root = makeRoot({
    'sessions/2026/03/02/rollout-2026-03-02T12-00-00-a.jsonl': [rollout('A'), ...turn],
    'sessions/2026/03/02/rollout-2026-03-02T13-00-00-b.jsonl': [rollout('B', { forked_from_id: 'A' }), ...turn],
  })
  const { sessions } = await collect(root)

  assert.equal(sessions.length, 1)
  assert.equal(sessions[0].origin, 'codex')
  assert.equal(sessions[0].project, 'api')
  // 31 s até a pergunta, 12 s depois da resposta e 5 s do turno interrompido.
  assert.deepEqual(model(sessions[0], 'gpt-x'), [60, 7, 40, 0, 48])
  assert.ok(!JSON.stringify(sessions).includes('secreto'))
})
