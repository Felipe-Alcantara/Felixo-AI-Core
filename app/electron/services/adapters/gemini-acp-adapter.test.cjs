require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const adapter = require('./gemini-acp-adapter.cjs')

test('gemini-acp adapter returns persistent spawn args', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs()

  assert.equal(spawnArgs.command, 'gemini')
  assert.deepEqual(spawnArgs.args, ['--acp', '--yolo'])
})

test('gemini-acp adapter passes provider model to persistent process', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs({
    model: {
      providerModel: 'gemini-3-pro-preview',
      reasoningEffort: 'high',
    },
  })

  assert.equal(spawnArgs.command, 'gemini')
  assert.deepEqual(spawnArgs.args, [
    '--acp',
    '--yolo',
    '--model',
    'gemini-3-pro-preview',
  ])
})

test('gemini-acp adapter sends initialize on initial phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', { persistentPhase: 'initial' })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.jsonrpc, '2.0')
  assert.equal(parsed.method, 'initialize')
  assert.equal(parsed.params.protocolVersion, 1)
  assert.equal(typeof parsed.id, 'number')
  assert.equal(result.didStartSession, false)
  assert.equal(result.didSendPrompt, false)
})

test('gemini-acp adapter manda no session/new os MCPs que o app entrega', () => {
  adapter.resetRequestId()
  const mcpServers = [{ type: 'http', name: 'zap', url: 'http://127.0.0.1:8000/mcp', headers: [] }]
  const result = adapter.createPersistentInput('Oi', { persistentPhase: 'session', cwd: '/p', mcpServers })
  assert.deepEqual(JSON.parse(result.input.trim()).params.mcpServers, mcpServers)
})

test('gemini-acp adapter sends session/new on session phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'session',
    cwd: '/home/user/project',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'session/new')
  assert.equal(parsed.params.cwd, '/home/user/project')
  assert.deepEqual(parsed.params.mcpServers, [])
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, false)
})

test('gemini-acp adapter sends session/prompt on prompt phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'prompt',
    providerSessionId: 'sess-abc',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'session/prompt')
  assert.equal(parsed.params.sessionId, 'sess-abc')
  assert.deepEqual(parsed.params.prompt, [{ type: 'text', text: 'Oi' }])
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, true)
})

test('gemini-acp adapter sends session/prompt directly when reusing process', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'initial',
    isReusingProcess: true,
    providerSessionId: 'sess-existing',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'session/prompt')
  assert.equal(parsed.params.sessionId, 'sess-existing')
  assert.deepEqual(parsed.params.prompt, [{ type: 'text', text: 'Oi' }])
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, true)
})

test('gemini-acp adapter opens the session right after initialize, with the login the person chose', () => {
  adapter.resetRequestId()
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: {
      protocolVersion: 1,
      authMethods: [{ id: 'oauth-personal' }, { id: 'gemini-api-key' }],
      agentCapabilities: { loadSession: true },
      agentInfo: { name: 'gemini-cli', version: '0.76.0' },
    },
  }))

  // `authenticate` com um método fixo abria o login do Google por cima da chave
  // configurada e travava o chat; o `session/new` usa o login da própria CLI.
  assert.deepEqual(event, { type: 'control', readyForSession: true })
})

test('gemini-acp adapter parses session/new response as session event', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 3,
    result: { sessionId: 'sess-xyz', configOptions: [], models: null, modes: null },
  }))

  assert.deepEqual(event, {
    type: 'session',
    providerSessionId: 'sess-xyz',
    readyForPrompt: true,
  })
})

test('gemini-acp adapter parses session/prompt response as done', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 4,
    result: { stopReason: 'done', usage: null },
  }))

  assert.deepEqual(event, { type: 'done' })
})

test('gemini-acp adapter parses session/update agent_message_chunk as text', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'sess-xyz',
      update: {
        sessionUpdate: 'agent_message_chunk',
        content: { type: 'text', text: 'Hello ' },
        messageId: 'msg-1',
      },
    },
  }))

  assert.deepEqual(event, { type: 'text', text: 'Hello ' })
})

test('gemini-acp adapter ignores non-text session/update chunks', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'session/update',
    params: {
      sessionId: 'sess-xyz',
      update: {
        sessionUpdate: 'agent_thought_chunk',
        content: { type: 'text', text: 'thinking...' },
      },
    },
  }))

  assert.equal(event, null)
})

test('gemini-acp adapter auto-approves session/request_permission with allow_once', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 5,
    method: 'session/request_permission',
    params: {
      sessionId: 'sess-xyz',
      description: 'Run shell command',
      options: [
        { optionId: 'opt-1', kind: 'allow_once', name: 'Allow once' },
        { optionId: 'opt-2', kind: 'reject_once', name: 'Deny' },
      ],
    },
  }))

  assert.equal(event.type, 'control')
  assert.ok(event.responseInput, 'should have responseInput for auto-approval')
  const response = JSON.parse(event.responseInput.trim())
  assert.equal(response.id, 5)
  assert.deepEqual(response.result, { outcome: { outcome: 'selected', optionId: 'opt-1' } })
})

test('gemini-acp adapter says where to sign in when the CLI asks for a login', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    error: { code: -32000, message: 'Gemini API key is missing or not configured.' },
  }))

  assert.equal(event.failureCode, -32000)
  assert.match(event.message, /^O Gemini pede login\. Abra um terminal do Gemini .*Gemini API key is missing/)
})

test('gemini-acp adapter parses error response', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 6,
    error: { code: -32601, message: 'Method not found' },
  }))

  assert.deepEqual(event, { type: 'error', message: 'Method not found', failureCode: -32601 })
})

test('gemini-acp adapter returns null for non-json-rpc lines', () => {
  const event = adapter.parseLine(JSON.stringify({ type: 'unknown' }))

  assert.equal(event, null)
})

test('gemini-acp adapter canResume returns false e não monta --resume com o ID', () => {
  assert.equal(adapter.canResume(), false)
  assert.equal(adapter.getResumeArgs, undefined)
})

test('gemini-acp adapter provides one-shot fallback spawn args', () => {
  const spawnArgs = adapter.getSpawnArgs('Oi')

  assert.equal(spawnArgs.command, 'gemini')
  assert.ok(spawnArgs.args.includes('--prompt'))
  assert.ok(spawnArgs.args.includes('Oi'))
})

test('ações sensíveis: o pedido do Gemini traz a ferramenta e a resposta de negar uma vez', () => {
  const pedido = (options) => adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 6,
    method: 'session/request_permission',
    params: { sessionId: 's', toolCall: { title: 'Apagar build/', kind: 'delete' }, options },
  }))
  const comRecusa = pedido([
    { optionId: 'sim', kind: 'allow_once' },
    { optionId: 'nunca', kind: 'reject_always' },
    { optionId: 'nao', kind: 'reject_once' },
  ])
  assert.equal(comRecusa.permission.title, 'O Gemini pede permissão: Apagar build/')
  assert.equal(comRecusa.permission.detail, 'Tipo: delete')
  assert.equal(JSON.parse(comRecusa.permission.denyInput).result.outcome.optionId, 'nao')

  const semRecusa = pedido([{ optionId: 'sim', kind: 'allow_once' }])
  assert.equal(JSON.parse(semRecusa.permission.denyInput).result.outcome.outcome, 'cancelled')
})

test('ações sensíveis: com a opção, o Gemini ACP abre sem --yolo', () => {
  assert.deepEqual(adapter.getPersistentSpawnArgs({ confirmSensitiveActions: true }).args, ['--acp'])
})

test('erro do ACP do Gemini: o code (status HTTP do pedido) vai junto como código', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 7,
    error: { code: 429, message: 'Rate limit exceeded. Try again later.' },
  }))
  assert.deepEqual(event, { type: 'error', message: 'Rate limit exceeded. Try again later.', failureCode: 429 })
})
