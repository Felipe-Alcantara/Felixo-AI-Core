require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const adapter = require('./codex-app-server-adapter.cjs')

test('codex-app-server adapter returns persistent spawn args', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs()

  assert.equal(spawnArgs.command, 'codex')
  assert.deepEqual(spawnArgs.args, [
    'app-server',
    '--config',
    'sandbox_mode="danger-full-access"',
    '--config',
    'approval_policy="never"',
  ])
})

test('codex-app-server adapter passes model config to persistent process', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs({
    model: {
      providerModel: 'gpt-5.5',
      reasoningEffort: 'high',
    },
  })

  assert.equal(spawnArgs.command, 'codex')
  assert.deepEqual(spawnArgs.args, [
    'app-server',
    '--config',
    'sandbox_mode="danger-full-access"',
    '--config',
    'approval_policy="never"',
    '--config',
    'model="gpt-5.5"',
    '--config',
    'model_reasoning_effort="high"',
  ])
})

test('codex-app-server adapter sends initialize + initialized on initial phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', { persistentPhase: 'initial' })
  const lines = result.input.trim().split('\n')

  assert.equal(lines.length, 2, 'should emit initialize request + initialized notification')

  const initRequest = JSON.parse(lines[0])
  assert.equal(initRequest.method, 'initialize')
  assert.equal(initRequest.params.clientInfo.name, 'felixo-ai-core')
  assert.equal(typeof initRequest.id, 'number')

  const initializedNotif = JSON.parse(lines[1])
  assert.equal(initializedNotif.method, 'initialized')
  assert.equal(initializedNotif.id, undefined)

  assert.equal(result.didStartSession, false)
  assert.equal(result.didSendPrompt, false)
})

test('codex-app-server adapter sends thread/start on session phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'session',
    cwd: '/tmp/test-project',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'thread/start')
  assert.equal(parsed.params.cwd, '/tmp/test-project')
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, false)
})

test('codex-app-server adapter sends turn/start on prompt phase', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'prompt',
    providerSessionId: 'thread-123',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'turn/start')
  assert.equal(parsed.params.threadId, 'thread-123')
  assert.deepEqual(parsed.params.input, [{ type: 'text', text: 'Oi' }])
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, true)
})

test('codex-app-server adapter sends turn/start directly when reusing process', () => {
  adapter.resetRequestId()
  const result = adapter.createPersistentInput('Oi', {
    persistentPhase: 'initial',
    isReusingProcess: true,
    providerSessionId: 'thread-123',
  })
  const parsed = JSON.parse(result.input.trim())

  assert.equal(parsed.method, 'turn/start')
  assert.equal(parsed.params.threadId, 'thread-123')
  assert.equal(result.didStartSession, true)
  assert.equal(result.didSendPrompt, true)
})

test('codex-app-server adapter parses initialize response as control', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 1,
    result: {
      serverInfo: { name: 'codex', version: '0.125.0' },
      capabilities: { threads: true },
    },
  }))

  assert.deepEqual(event, { type: 'control', readyForSession: true })
})

test('codex-app-server adapter parses real initialize response without jsonrpc', () => {
  const event = adapter.parseLine(JSON.stringify({
    id: 1,
    result: {
      userAgent: 'felixo-ai-core/0.125.0',
      codexHome: '/tmp/felixo-codex-home',
      platformFamily: 'unix',
      platformOs: 'linux',
    },
  }))

  assert.deepEqual(event, { type: 'control', readyForSession: true })
})

test('codex-app-server adapter parses thread/start response as session', () => {
  const event = adapter.parseLine(JSON.stringify({
    id: 2,
    result: {
      thread: {
        id: 'thread-123',
        status: { type: 'idle' },
      },
      model: 'gpt-5.5',
      cwd: '/tmp/test-project',
    },
  }))

  assert.deepEqual(event, {
    type: 'session',
    providerSessionId: 'thread-123',
    readyForPrompt: true,
  })
})

test('codex-app-server adapter parses legacy threadId response as session', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 2,
    result: {
      threadId: 'thread-123',
    },
  }))

  assert.deepEqual(event, {
    type: 'session',
    providerSessionId: 'thread-123',
    readyForPrompt: true,
  })
})

test('codex-app-server adapter parses thread/started as session', () => {
  const event = adapter.parseLine(JSON.stringify({
    method: 'thread/started',
    params: {
      thread: { id: 'thread-123', status: 'active' },
    },
  }))

  assert.deepEqual(event, {
    type: 'session',
    providerSessionId: 'thread-123',
    readyForPrompt: true,
  })
})

test('codex-app-server adapter parses agentMessage delta as text', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'item/agentMessage/delta',
    params: {
      delta: 'Hello ',
      itemId: 'item-1',
      threadId: 'thread-123',
      turnId: 'turn-1',
    },
  }))

  assert.deepEqual(event, {
    type: 'text',
    text: 'Hello ',
    streamItemId: 'item-1',
  })
})

test('codex-app-server adapter parses turn/completed as done', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'turn/completed',
    params: {
      threadId: 'thread-123',
      turn: { id: 'turn-1', status: 'completed' },
    },
  }))

  assert.deepEqual(event, {
    type: 'done',
    providerSessionId: 'thread-123',
  })
})

test('codex-app-server adapter parses error notification', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'error',
    params: { message: 'something broke' },
  }))

  assert.deepEqual(event, { type: 'error', message: 'something broke' })
})

test('codex-app-server adapter parses error response', () => {
  const event = adapter.parseLine(JSON.stringify({
    id: 5,
    error: { code: -32601, message: 'Method not found' },
  }))

  assert.deepEqual(event, { type: 'error', message: 'Method not found' })
})

test('codex-app-server adapter auto-approves command execution request', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 10,
    method: 'item/commandExecution/requestApproval',
    params: {
      threadId: 'thread-123',
      turnId: 'turn-1',
      itemId: 'item-1',
      command: 'ls -la',
    },
  }))

  assert.equal(event.type, 'control')
  assert.ok(event.responseInput, 'should have responseInput for auto-approval')
  const response = JSON.parse(event.responseInput.trim())
  assert.equal(response.id, 10)
  assert.equal(response.result.decision, 'accept')
})

test('codex-app-server adapter auto-approves file change request', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 11,
    method: 'item/fileChange/requestApproval',
    params: {
      threadId: 'thread-123',
      turnId: 'turn-1',
      itemId: 'item-2',
      filePath: '/home/user/project/src/main.js',
    },
  }))

  assert.equal(event.type, 'control')
  assert.ok(event.responseInput, 'should have responseInput for auto-approval')
  const response = JSON.parse(event.responseInput.trim())
  assert.equal(response.id, 11)
  assert.equal(response.result.decision, 'accept')
})

test('codex-app-server adapter ignores reasoning deltas', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'item/reasoning/textDelta',
    params: { delta: 'thinking...' },
  }))

  assert.equal(event, null)
})

test('codex-app-server adapter returns null for non-json-rpc lines', () => {
  const event = adapter.parseLine(JSON.stringify({ type: 'unknown' }))

  assert.equal(event, null)
})

test('codex-app-server adapter canResume returns false', () => {
  assert.equal(adapter.canResume(), false)
})

test('codex-app-server adapter provides one-shot fallback spawn args', () => {
  const spawnArgs = adapter.getSpawnArgs('Oi')

  assert.equal(spawnArgs.command, 'codex')
  assert.ok(spawnArgs.args.includes('exec'))
  assert.ok(spawnArgs.args.includes('Oi'))
})

test('ações sensíveis: o pedido de aprovação traz o que o Codex quer fazer e a resposta de negar', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 12,
    method: 'item/commandExecution/requestApproval',
    params: { threadId: 't', turnId: 'u', itemId: 'i', command: ['git', 'push'], cwd: '/projeto', reason: 'publicar' },
  }))

  assert.equal(event.permission.title, 'O Codex quer rodar um comando')
  assert.equal(event.permission.kind, 'execute')
  assert.equal(event.permission.detail, 'Comando: git push\nPasta: /projeto\nMotivo: publicar')
  assert.equal(JSON.parse(event.responseInput).result.decision, 'accept')
  assert.equal(JSON.parse(event.permission.denyInput).result.decision, 'decline')
  assert.equal(JSON.parse(event.permission.denyInput).id, 12)
})

test('ações sensíveis: o pedido de alteração diz quais arquivos, que só vêm no item/started', () => {
  const line = (method, params, id) => adapter.parseLine(JSON.stringify({ ...(id ? { id } : {}), method, params }))
  const changes = [
    { path: '/projeto/novo.txt', kind: { type: 'add' }, diff: '+oi' },
    { path: '/projeto/velho.txt', kind: { type: 'delete' }, diff: '' },
    ...Array.from({ length: 10 }, (_, index) => ({ path: `/projeto/a${index}.txt`, kind: { type: 'update' }, diff: '' })),
  ]
  assert.equal(line('item/started', { threadId: 't', item: { type: 'fileChange', id: 'c1', changes, status: 'inProgress' } }), null)
  const ask = () => line('item/fileChange/requestApproval', { threadId: 't', turnId: 'u', itemId: 'c1' }, 13).permission

  const detail = ask().detail.split('\n')
  assert.deepEqual(detail.slice(0, 3), ['Criar: /projeto/novo.txt', 'Apagar: /projeto/velho.txt', 'Alterar: /projeto/a0.txt'])
  assert.deepEqual(detail.slice(-2), ['Alterar: /projeto/a7.txt', 'E mais 2 arquivo(s).'])

  // O item fechado sai da memória.
  assert.equal(line('item/completed', { threadId: 't', item: { type: 'fileChange', id: 'c1', changes } }), null)
  assert.equal(ask().detail, null)
})

test('ações sensíveis: com a opção, o Codex App Server abre na pasta de trabalho pedindo aprovação', () => {
  const { args } = adapter.getPersistentSpawnArgs({ confirmSensitiveActions: true })
  assert.ok(args.includes('sandbox_mode="workspace-write"'))
  assert.ok(args.includes('approval_policy="on-request"'))
  assert.equal(args.includes('approval_policy="never"'), false)
  assert.equal(args.includes('sandbox_mode="danger-full-access"'), false)
})

// Contrato medido com `codex app-server generate-json-schema` e com o app-server rodando: codex-cli 0.180.0-alpha.24.
const pedidoDoServidor = (method, params) => adapter.parseLine(JSON.stringify({ id: 'r-1', method, params }))
const resposta = (linha) => JSON.parse(linha)
const elicitation = (extra = {}) => ({
  threadId: 't', turnId: 'u', serverName: 'eco', mode: 'form', message: 'Enviar mesmo?',
  requestedSchema: { type: 'object', properties: {} }, ...extra,
})

test('codex 0.180.0-alpha.24: nenhum pedido do servidor fica sem resposta', () => {
  const metodos = [
    'item/commandExecution/requestApproval', 'item/fileChange/requestApproval', 'item/permissions/requestApproval',
    'item/tool/requestUserInput', 'mcpServer/elicitation/request', 'item/tool/call',
    'account/chatgptAuthTokens/refresh', 'attestation/generate', 'applyPatchApproval', 'execCommandApproval', 'metodo/novo',
  ]
  for (const method of metodos) {
    const event = pedidoDoServidor(method, {})
    assert.equal(event?.type, 'control', method)
    assert.equal(resposta(event.responseInput).id, 'r-1', method)
  }

  const pergunta = pedidoDoServidor('item/tool/requestUserInput', { questions: [{ id: 'q', question: 'Qual pasta?' }] })
  assert.deepEqual(resposta(pergunta.responseInput).result, { answers: {} })
  assert.match(pergunta.notice.detail, /Qual pasta\?/)
  assert.equal(resposta(pedidoDoServidor('metodo/novo', {}).responseInput).error.code, -32601)
})

test('codex 0.180.0-alpha.24: aprovação de ferramenta de MCP segue o modo; pergunta do MCP só aceita com pessoa', () => {
  const meta = { codex_approval_kind: 'mcp_tool_call', persist: ['session', 'always'], tool_name: 'gravar', tool_params: { texto: 'oi' } }
  const ferramenta = pedidoDoServidor('mcpServer/elicitation/request', elicitation({ _meta: meta }))
  assert.equal(ferramenta.permission.detail, 'MCP: eco\nFerramenta: gravar\nEntrada: {"texto":"oi"}')
  assert.deepEqual(resposta(ferramenta.responseInput).result, { action: 'accept', content: {} })
  assert.deepEqual(resposta(ferramenta.permission.denyInput).result, { action: 'decline' })
  assert.equal(ferramenta.notice, undefined)

  const pergunta = pedidoDoServidor('mcpServer/elicitation/request', elicitation({ _meta: null }))
  assert.deepEqual(resposta(pergunta.responseInput).result, { action: 'decline' }, 'sem pessoa, nada de sim')
  assert.deepEqual(resposta(pergunta.permission.approveInput).result, { action: 'accept', content: {} })
  assert.equal(pergunta.permission.detail, 'MCP eco: Enviar mesmo?')
  assert.equal(pergunta.notice.detail, 'MCP eco: Enviar mesmo?')
})

test('codex: elicitation com campo para preencher ou link é recusada com aviso, nunca vira card', () => {
  const casos = [
    elicitation({ requestedSchema: { type: 'object', properties: { email: { type: 'string' } } } }),
    elicitation({ mode: 'url', url: 'https://exemplo.test/entrar', elicitationId: 'e', requestedSchema: undefined }),
  ]
  for (const params of casos) {
    const event = pedidoDoServidor('mcpServer/elicitation/request', params)
    assert.deepEqual(resposta(event.responseInput).result, { action: 'decline' })
    assert.equal(event.permission, undefined)
    assert.match(event.notice.detail, /Enviar mesmo\?/)
  }
  assert.match(pedidoDoServidor('mcpServer/elicitation/request', casos[1]).notice.detail, /exemplo\.test/)
})

test('erro do app-server no protocolo atual: mensagem e código vêm de params.error; willRetry não encerra', () => {
  // Forma de ErrorNotification no esquema gerado pelo Codex 0.171.0-alpha.7.
  const limite = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'error',
    params: {
      error: { message: "You've hit your usage limit.", codexErrorInfo: 'usageLimitExceeded', additionalDetails: null },
      threadId: 't',
      turnId: 'u',
      willRetry: false,
    },
  }))
  assert.deepEqual(limite, { type: 'error', message: "You've hit your usage limit.", failureCode: 'usageLimitExceeded' })

  const conexao = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'error',
    params: {
      error: { message: 'stream disconnected', codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: 503 } } },
      threadId: 't',
      turnId: 'u',
      willRetry: false,
    },
  }))
  assert.deepEqual(conexao, {
    type: 'error',
    message: 'stream disconnected',
    failureCode: 'responseStreamDisconnected',
    httpStatus: 503,
  })

  const vaiTentar = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    method: 'error',
    params: { error: { message: 'Reconnecting… 1/5', codexErrorInfo: { responseStreamDisconnected: { httpStatusCode: null } } }, threadId: 't', turnId: 'u', willRetry: true },
  }))
  assert.equal(vaiTentar, null, 'o Codex tenta de novo sozinho; não é o fim do pedido')
})

test('pedido de permissão extra: permitir devolve o perfil pedido, negar devolve vazio (protocolo v2)', () => {
  const event = adapter.parseLine(JSON.stringify({
    jsonrpc: '2.0',
    id: 13,
    method: 'item/permissions/requestApproval',
    params: { threadId: 't', turnId: 'u', itemId: 'i', cwd: '/p', permissions: { network: { enabled: true } } },
  }))

  assert.deepEqual(JSON.parse(event.responseInput).result, { permissions: { network: { enabled: true } }, scope: 'turn' })
  assert.deepEqual(JSON.parse(event.permission.denyInput).result, { permissions: {}, scope: 'turn' })
})
