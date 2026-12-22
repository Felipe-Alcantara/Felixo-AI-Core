require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const {
  getAdapterSpawnArgs,
} = require('./orchestrator/cli-execution-planner.cjs')
const {
  chatMcpContext,
  collectRunProcessThreadIds,
  collectThreadFamily,
  createOrchestrationModel,
  createOrchestrationStatusResponse,
  createProviderSwitchListResponse,
  createProviderSwitchRecorder,
  createSpawnPermissionContext,
  createToolLoopLimitMessage,
  createToolLoopProgressState,
  getPersistentCloseLogLevel,
  recordModelAvailabilityEvent,
  resolveOrchestrationSpawnModel,
  respondToProviderSwitch,
  sendCliEvent,
  spawnOrchestrationAgent,
  shouldAbortForToolLoop,
  shouldSuppressPersistentTrailingOutput,
} = require('./ipc-handlers.cjs')
const {
  createModelAvailabilityRegistry,
  detectAvailabilityIssue,
} = require('./orchestrator/model-availability.cjs')
const {
  createOrchestrationTerminalEvent,
} = require('./terminal-event-formatter.cjs')
const qaLogger = require('./qa-logger.cjs')

test('chat pelo ACP do Gemini leva os MCPs "em todo agente"; as outras CLIs não recebem segredo no contexto', () => {
  const pedidos = []
  const registry = {
    resolve: (ids) => (pedidos.push(ids), [
      { id: 'zap', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', cabecalhos: {}, secretValues: { 'X-Token': 't' } },
      // O chat não pede confirmação por ferramenta: quem a exige fica de fora.
      { id: 'youtube', transporte: 'stdio', comando: 'yutu', args: ['mcp'], env: {}, secretValues: {}, exigeConfirmacao: true },
    ]),
  }
  assert.deepEqual(chatMcpContext('gemini-acp', registry), {
    mcpServers: [{ type: 'http', name: 'zap', url: 'http://127.0.0.1:8000/mcp', headers: [{ name: 'X-Token', value: 't' }] }],
  })
  assert.deepEqual(pedidos, [[]])
  assert.deepEqual(chatMcpContext('claude', registry), {})
  assert.deepEqual(chatMcpContext('gemini-acp', null), {})
  // Cofre indisponível não impede a conversa.
  assert.deepEqual(chatMcpContext('gemini-acp', { resolve: () => { throw new Error('cofre') } }), {})
  assert.equal(pedidos.length, 1)
})

test('chat do Gemini não recebe MCP com ferramentas travadas: o ACP não tem como tirá-las', () => {
  const registry = {
    resolve: () => [
      { id: 'zap', transporte: 'http', url: 'http://127.0.0.1:8000/mcp', cabecalhos: {}, secretValues: {} },
      { id: 'n8n', transporte: 'http', url: 'http://127.0.0.1:5678/mcp-server/http', cabecalhos: {}, secretValues: {}, ferramentasForaDaSessao: ['publish_workflow'] },
      { id: 'railway', transporte: 'http', url: 'https://mcp.railway.com/', cabecalhos: {}, secretValues: {}, ferramentasLiberadas: ['whoami'] },
    ],
  }
  assert.deepEqual(chatMcpContext('gemini-acp', registry).mcpServers.map((server) => server.name), ['zap'])
})

test('ipc handlers use spawn args when native resume is disabled', () => {
  const adapter = {
    getSpawnArgs(prompt) {
      return {
        command: 'gemini',
        args: ['--prompt', prompt],
      }
    },
    getResumeArgs(prompt) {
      return {
        command: 'gemini',
        args: ['--resume', 'provider-session-id', '--prompt', prompt],
      }
    },
  }

  assert.deepEqual(
    getAdapterSpawnArgs(adapter, 'Continua', {
      isContinuation: true,
      usesNativeResume: false,
    }),
    {
      command: 'gemini',
      args: ['--prompt', 'Continua'],
    },
  )
})

test('ipc handlers use resume args when native resume is enabled', () => {
  const adapter = {
    getSpawnArgs(prompt) {
      return {
        command: 'claude',
        args: ['--print', prompt],
      }
    },
    getResumeArgs(prompt) {
      return {
        command: 'claude',
        args: ['--resume', 'provider-session-id', prompt],
      }
    },
  }

  assert.deepEqual(
    getAdapterSpawnArgs(adapter, 'Continua', {
      isContinuation: true,
      usesNativeResume: true,
    }),
    {
      command: 'claude',
      args: ['--resume', 'provider-session-id', 'Continua'],
    },
  )
})

test('ipc handlers create lightweight models for orchestration sub-agents', () => {
  assert.deepEqual(createOrchestrationModel('claude'), {
    id: 'orchestration-claude',
    name: 'Sub-agente claude',
    command: 'claude',
    source: 'orchestration',
    cliType: 'claude',
  })
})

test('ipc handlers format orchestration terminal events', () => {
  const event = createOrchestrationTerminalEvent({
    type: 'orchestration_agent_spawn',
    runId: 'run-1',
    parentThreadId: 'thread-codex-1',
    agentId: 'reviewer-1',
    cliType: 'claude',
    threadId: 'thread-reviewer-1',
  })

  assert.equal(event.kind, 'lifecycle')
  assert.equal(event.title, 'Sub-agente iniciado')
  assert.match(event.chunk, /reviewer-1/)
  assert.deepEqual(event.metadata, {
    runId: 'run-1',
    parentThreadId: 'thread-codex-1',
    agentId: 'reviewer-1',
    cliType: 'claude',
    threadId: 'thread-reviewer-1',
  })
})

test('ipc handlers create orchestration status responses', () => {
  const run = {
    runId: 'run-1',
    status: 'waiting_agents',
  }
  const runner = {
    getRun(runId) {
      return runId === 'run-1' ? run : null
    },
    getRunByThreadId(threadId) {
      return threadId === 'thread-codex-1' ? run : null
    },
    listRuns() {
      return [run]
    },
  }

  assert.deepEqual(createOrchestrationStatusResponse(runner, { runId: 'run-1' }), {
    ok: true,
    run,
  })
  assert.deepEqual(
    createOrchestrationStatusResponse(runner, {
      threadId: 'thread-codex-1',
    }),
    {
      ok: true,
      run,
    },
  )
  assert.deepEqual(createOrchestrationStatusResponse(runner, {}), {
    ok: true,
    runs: [run],
  })
  assert.deepEqual(
    createOrchestrationStatusResponse(runner, { runId: 'missing' }),
    {
      ok: false,
      message: 'Run de orquestracao nao encontrado.',
    },
  )
})

test('ipc handlers route orchestration spawn away from limited providers', () => {
  const registry = createModelAvailabilityRegistry({
    now: () => new Date('2026-05-02T15:10:00-03:00'),
  })
  const claudeModel = {
    id: 'claude-sonnet',
    name: 'Claude Sonnet',
    command: 'claude',
    source: 'CLI local',
    cliType: 'claude',
    providerModel: 'sonnet',
  }
  const codexModel = {
    id: 'codex-mini',
    name: 'Codex Mini',
    command: 'codex',
    source: 'CLI local',
    cliType: 'codex',
    providerModel: 'gpt-5.4-mini',
  }

  registry.recordError({
    model: claudeModel,
    cliType: 'claude',
    message: "You're out of extra usage · resets 4:40pm (America/Sao_Paulo)",
  })

  const result = resolveOrchestrationSpawnModel(
    'claude',
    {
      availableModels: [claudeModel, codexModel],
      orchestratorSettings: {},
      modelAvailabilityRegistry: registry,
    },
    { prompt: 'Revise este codigo.' },
  )

  assert.equal(result.ok, true)
  assert.equal(result.model.id, 'codex-mini')
  assert.equal(result.modelChoice.selectionRule, 'provider-fallback')
  assert.equal(result.modelChoice.requestedCliType, 'claude')
  assert.equal(result.modelChoice.selectedCliType, 'codex')
  assert.equal(result.modelChoice.unavailableCount, 1)
})

test('ipc handlers keep preferred operational model for requested cliType', () => {
  const firstModel = {
    id: 'claude-sonnet',
    name: 'Claude Sonnet',
    command: 'claude',
    source: 'CLI local',
    cliType: 'claude',
  }
  const preferredModel = {
    id: 'claude-opus',
    name: 'Claude Opus',
    command: 'claude',
    source: 'CLI local',
    cliType: 'claude',
  }

  const result = resolveOrchestrationSpawnModel('claude', {
    availableModels: [firstModel, preferredModel],
    orchestratorSettings: {
      preferredModelIds: ['claude-opus'],
      blockedModelIds: [],
    },
  })

  assert.equal(result.ok, true)
  assert.equal(result.model.id, 'claude-opus')
  assert.equal(result.modelChoice.selectionRule, 'preferred-model')
})

test('ipc handlers collect thread family recursively for reset', () => {
  const parents = new Map([
    ['run-1:orchestrator-turn-2', 'thread-parent'],
    ['run-1:gemini-1', 'thread-parent'],
    ['run-1:gemini-1:tool', 'run-1:gemini-1'],
    ['other-child', 'other-parent'],
  ])

  assert.deepEqual(collectThreadFamily('thread-parent', parents), [
    'thread-parent',
    'run-1:orchestrator-turn-2',
    'run-1:gemini-1',
    'run-1:gemini-1:tool',
  ])
})

test('ipc handlers suppress duplicate persistent final events', () => {
  const endedAt = 1000
  const lastError = {
    type: 'error',
    message: "You're out of extra usage · resets 6:20pm (America/Sao_Paulo)",
    endedAt,
  }

  assert.equal(
    shouldSuppressPersistentTrailingOutput(
      lastError,
      {
        type: 'error',
        message: "You're out of extra usage · resets 6:20pm (America/Sao_Paulo)",
      },
      endedAt + 25,
    ),
    true,
  )
  assert.equal(
    shouldSuppressPersistentTrailingOutput(
      { type: 'final_answer', endedAt },
      { type: 'done' },
      endedAt + 25,
    ),
    true,
  )
  assert.equal(
    shouldSuppressPersistentTrailingOutput(
      lastError,
      { type: 'error', message: 'Erro diferente.' },
      endedAt + 25,
    ),
    false,
  )
  assert.equal(
    shouldSuppressPersistentTrailingOutput(lastError, { type: 'error' }, endedAt + 6000),
    false,
  )
})

test('ipc handlers abort repeated tool use without text', () => {
  const progress = createToolLoopProgressState(3)

  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_use',
      tool: 'grep_search',
    }),
    false,
  )
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_use',
      tool: 'read_file',
    }),
    false,
  )
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'text',
      text: 'Encontrei o problema.',
    }),
    false,
  )
  assert.equal(progress.toolUsesWithoutText, 0)
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_use',
      tool: 'grep_search',
    }),
    false,
  )
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_result',
      output: 'ok',
    }),
    false,
  )
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_use',
      tool: 'grep_search',
    }),
    false,
  )
  assert.equal(
    shouldAbortForToolLoop(progress, {
      type: 'tool_use',
      tool: 'grep_search',
    }),
    true,
  )
})

test('ipc handlers explain tool loop guard failures', () => {
  assert.match(
    createToolLoopLimitMessage('gemini', 20),
    /20 ferramentas sem gerar resposta textual/,
  )
})

test('ipc handlers do not log completed persistent closes as errors', () => {
  assert.equal(getPersistentCloseLogLevel({ code: 143, didComplete: true }), 'info')
  assert.equal(getPersistentCloseLogLevel({ code: 143, didComplete: false }), 'error')
  assert.equal(getPersistentCloseLogLevel({ code: 0, didComplete: false }), 'info')
})

test('spawnOrchestrationAgent routes the spawn through sendCliRequest with selected model', async () => {
  const calls = []
  const sendCliRequest = (params, _webContents, ctx) => {
    calls.push({ params, ctx })
    return { ok: true, threadId: params.threadId }
  }

  const claudeModel = {
    id: 'claude-cli',
    name: 'Claude CLI',
    command: 'claude',
    source: 'CLI',
    cliType: 'claude',
  }

  const result = await spawnOrchestrationAgent({
    run: { runId: 'r1', parentThreadId: 't1', orchestratorCliType: 'claude', orchestratorModel: claudeModel, originalPrompt: 'orig' },
    event: { agentId: 'a1', cliType: 'claude', prompt: 'analise o auth.py', accountId: 'conta-b' },
    threadId: 'thread-a1',
    context: {
      availableModels: [claudeModel],
      orchestratorSettings: {},
      cwd: '/tmp',
      accountSelection: { mode: 'chain' },
    },
    sendCliRequest,
  })

  assert.equal(result.ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].params.model.cliType, 'claude')
  // applyVariantDefaults should have filled providerModel/effort
  assert.equal(calls[0].params.model.providerModel, 'opus')
  assert.equal(calls[0].params.model.reasoningEffort, 'medium')
  assert.equal(calls[0].ctx.role, 'agent')
  assert.equal(calls[0].ctx.agentId, 'a1')
  // A escolha de conta da conversa segue para o sub-agente, e a troca aceita força a conta confirmada.
  assert.deepEqual(calls[0].ctx.accountSelection, { mode: 'chain' })
  assert.equal(calls[0].ctx.forcedAccountId, 'conta-b')
  // O modelo usado volta no resultado: a troca por limite respawna no mesmo modelo.
  assert.equal(result.model.cliType, 'claude')
})

test('spawnOrchestrationAgent fails fast when no model available', async () => {
  const result = await spawnOrchestrationAgent({
    run: { runId: 'r1', parentThreadId: 't1' },
    event: { agentId: 'a1', cliType: 'claude', prompt: 'tarefa' },
    threadId: 'thread-a1',
    context: { availableModels: [], orchestratorSettings: {} },
    sendCliRequest: () => {
      throw new Error('should not be called')
    },
  })

  assert.equal(result.ok, false)
})

test('sendCliEvent anexa a classe de falha decidida no processo principal aos eventos de erro', () => {
  const sent = []
  const webContents = {
    isDestroyed: () => false,
    send: (channel, payload) => sent.push({ channel, payload }),
  }

  sendCliEvent(webContents, {
    type: 'error',
    sessionId: 's-1',
    message: 'API Error: 401 Unauthorized — rate limit headers missing',
  })
  sendCliEvent(webContents, { type: 'error', sessionId: 's-1', message: 'Error: failed to parse line 429' })
  sendCliEvent(webContents, { type: 'error', sessionId: 's-1', message: 'stream disconnected before completion: ECONNRESET' })
  sendCliEvent(webContents, { type: 'error', sessionId: 's-1', message: 'Credit balance is too low' })
  sendCliEvent(webContents, { type: 'text', sessionId: 's-1', text: 'rate limit exceeded' })
  sendCliEvent(webContents, {
    type: 'error',
    sessionId: 's-1',
    message: 'qualquer',
    failure: { failureClass: 'limit', availabilityStatus: 'limit_reached' },
  })

  assert.deepEqual(sent.map(({ channel }) => channel), Array(6).fill('cli:stream'))
  assert.deepEqual(sent.map(({ payload }) => payload.failure), [
    { failureClass: 'auth', availabilityStatus: 'no_login' },
    { failureClass: 'unknown', availabilityStatus: null },
    { failureClass: 'network', availabilityStatus: null },
    { failureClass: 'billing', availabilityStatus: 'limit_reached' },
    undefined,
    { failureClass: 'limit', availabilityStatus: 'limit_reached' },
  ])
  assert.equal(sent[0].payload.message, 'API Error: 401 Unauthorized — rate limit headers missing')
  assert.equal('failure' in sent[4].payload, false, 'evento que não é erro passa intacto')
})

test('sendCliEvent passa a CLI para a taxonomia: chat e orquestrador concordam nas frases do provedor', () => {
  // Antes: withCliFailure chamava describeCliFailure sem cliType, e só as
  // frases genéricas valiam no chat — "Your access token could not be
  // refreshed" do Codex dava unknown no chat e no_login no orquestrador.
  const sent = []
  const webContents = { isDestroyed: () => false, send: (_channel, payload) => sent.push(payload) }
  const casos = [
    ['codex', 'Your access token could not be refreshed. Please log out and sign in again.'],
    ['claude', "You've hit your session limit · resets 4:40pm (America/Sao_Paulo)"],
  ]

  for (const [cliType, message] of casos) {
    sendCliEvent(webContents, { type: 'error', sessionId: 's-1', message }, cliType)
    const esperado = detectAvailabilityIssue({ message, cliType })
    assert.ok(esperado, `${cliType}: o orquestrador reconhece a frase`)
    assert.equal(sent.at(-1).failure.availabilityStatus, esperado.status, cliType)
  }
  assert.deepEqual(sent.map((payload) => payload.failure.failureClass), ['auth', 'limit'])
})

test('sendCliEvent não envia para uma janela destruída', () => {
  let sends = 0
  sendCliEvent({ isDestroyed: () => true, send: () => { sends += 1 } }, { type: 'error', message: 'x' })
  sendCliEvent(null, { type: 'error', message: 'x' })
  assert.equal(sends, 0)
})

test('o motivo de disponibilidade sai redigido no log QA e no evento de terminal', (t) => {
  const qaEntries = []
  qaLogger.__setDiskStoreForTests(null)
  qaLogger.__setMainWindowGetterForTests(() => ({
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (channel, payload) => {
        if (channel === 'qa-logger:entry') qaEntries.push(payload)
      },
    },
  }))
  t.after(() => qaLogger.__setMainWindowGetterForTests(null))

  const terminalEvents = []
  const targetWebContents = {
    isDestroyed: () => false,
    send: (channel, payload) => {
      if (channel === 'cli:terminal-output') terminalEvents.push(payload)
    },
  }

  const sentinels = [
    'Authorization: Bearer SENTINELA-bearer-0123456789',
    'sk-ant-api03-SENTINELA0123456789',
    'sk-or-v1-SENTINELA0123456789abcdef',
    'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTRU5USU5FTEEifQ.U0VOVElORUxBLWFzc2luYXR1cmE',
  ]

  const issue = recordModelAvailabilityEvent({
    cliEvent: {
      type: 'error',
      message: `API Error: 401 Unauthorized ${sentinels.join(' ')}`,
    },
    cliType: 'claude',
    model: { id: 'claude-redacao', name: 'Claude', cliType: 'claude' },
    targetWebContents,
    threadId: 'thread-redacao',
  })

  assert.equal(issue.status, 'no_login')
  const availabilityLog = qaEntries.find((entry) => entry.scope === 'model:availability')
  assert.ok(availabilityLog, 'o evento de disponibilidade vai para o log QA')
  assert.equal(terminalEvents.length, 1)

  const emitted = JSON.stringify({ issue, availabilityLog, terminalEvents })
  assert.doesNotMatch(emitted, /SENTINELA|U0VOVElORUxB/, 'nenhum segredo sai do processo principal')
  assert.match(availabilityLog.details.reason, /\[oculto\]/)
})

test('cli:provider-switch:respond valida o formato antes de chegar ao runner', async () => {
  const calls = []
  const runner = {
    resolveProviderSwitch: async (params) => {
      calls.push(params)
      return params.accept
        ? { ok: true, outcome: 'accepted', run: { runId: 'run-1', agentJobs: [] } }
        : { ok: false, code: 'DECISION_NOT_PENDING' }
    },
  }
  const decisionId = '6f1b1c1e-6a8e-4f4e-9a36-0f9d6f0c2b11'

  for (const params of [
    undefined,
    { decisionId: 'decision-1', accept: true },
    { decisionId, accept: 'true' },
    { decisionId, accept: 1 },
    { decisionId: `${decisionId}x`, accept: false },
  ]) {
    const result = await respondToProviderSwitch(runner, params)
    assert.deepEqual(
      { ok: result.ok, code: result.code },
      { ok: false, code: 'INVALID_PARAMS' },
    )
  }
  assert.equal(calls.length, 0)

  const result = await respondToProviderSwitch(runner, {
    decisionId,
    accept: false,
    extra: 'ignorado',
  })
  assert.equal(result.code, 'DECISION_NOT_PENDING')
  assert.deepEqual(calls, [{ decisionId, accept: false }])

  const accepted = await respondToProviderSwitch(runner, { decisionId, accept: true })
  assert.deepEqual(accepted, { ok: true, outcome: 'accepted' }, 'o run não atravessa o IPC')
})

test('cli:stop para o turno reinvocado e os sub-agentes que rodam, nunca a thread da conversa', () => {
  const runs = [
    {
      runId: 'run-1',
      currentTurn: 2,
      agentJobs: [
        { agentId: 'a1', status: 'pending', threadId: null },
        { agentId: 'a2', status: 'running', threadId: 'run-1:a2' },
        { agentId: 'a3', status: 'completed', threadId: 'run-1:a3' },
        { agentId: 'a4', status: 'running', threadId: 'thread-chat' },
      ],
    },
  ]

  assert.deepEqual(collectRunProcessThreadIds(runs, 'thread-chat'), [
    'run-1:orchestrator-turn-2',
    'run-1:a2',
  ])
  // Turno refeito noutra conta (troca aceita no card) tem thread própria: é ela que para.
  assert.equal(
    collectRunProcessThreadIds([{ ...runs[0], turnRetry: 1 }], 'thread-chat')[0],
    'run-1:orchestrator-turn-2:fb1',
  )
  assert.deepEqual(collectRunProcessThreadIds([], 'thread-chat'), [])
})

test('cli:provider-switch:list devolve as decisões pendentes do runner', () => {
  const requests = [{ decisionId: 'a' }]
  assert.deepEqual(
    createProviderSwitchListResponse({ listProviderSwitches: () => requests }),
    { ok: true, requests },
  )
})

test('o registro de trocas de provedor não quebra sem banco e loga falha de gravação', (t) => {
  const withoutDatabase = createProviderSwitchRecorder(null)
  assert.doesNotThrow(() => withoutDatabase({ decisionId: 'x' }))

  const qaEntries = []
  qaLogger.__setDiskStoreForTests(null)
  qaLogger.__setMainWindowGetterForTests(() => ({
    isDestroyed: () => false,
    webContents: {
      isDestroyed: () => false,
      send: (channel, payload) => {
        if (channel === 'qa-logger:entry') qaEntries.push(payload)
      },
    },
  }))
  t.after(() => qaLogger.__setMainWindowGetterForTests(null))
  const broken = createProviderSwitchRecorder({
    connection: {
      prepare() {
        throw new Error('banco travado')
      },
      exec() {
        throw new Error('banco travado')
      },
    },
  })
  assert.doesNotThrow(() =>
    broken({
      decisionId: '6f1b1c1e-6a8e-4f4e-9a36-0f9d6f0c2b11',
      state: 'accepted',
      fromCliType: 'claude',
      toCliType: 'codex',
      requestedAt: '2026-05-01T12:00:00.000Z',
      decidedAt: '2026-05-01T12:01:00.000Z',
      expiresAt: '2026-05-01T12:10:00.000Z',
    }),
  )
  const failure = qaEntries.find((entry) => entry.scope === 'orchestration:provider-switch')
  assert.ok(failure, 'a falha de gravação vai para o log QA')
  assert.match(failure.message, /banco travado/)
})

test('pedido de permissão da CLI: a resposta vai para a sessão persistente, não para o runner, e entra na mesma lista', async () => {
  const decisionId = '1a2b3c4d-1111-4222-8333-444455556666'
  const runnerCalls = []
  const runner = {
    resolveProviderSwitch: async (params) => runnerCalls.push(params),
    listProviderSwitches: () => [{ decisionId: 'troca', requestedAt: '2026-11-16T03:05:00.000Z' }],
  }
  const respostas = []
  const sessions = {
    hasPermissionRequest: (id) => id === decisionId,
    respondPermission: (params) => {
      respostas.push(params)
      return { ok: true, decisionId: params.decisionId, outcome: params.allow ? 'accepted' : 'refused' }
    },
    listPermissionRequests: () => [{ decisionId, kind: 'permission', requestedAt: '2026-11-16T03:00:00.000Z' }],
  }

  const result = await respondToProviderSwitch(runner, { decisionId, accept: false }, sessions)

  assert.deepEqual(result, { ok: true, decisionId, outcome: 'refused' })
  assert.deepEqual(respostas, [{ decisionId, allow: false }])

  // "Aprovar tudo desta sessão" passa só num sim; valor que não é booleano é recusado.
  await respondToProviderSwitch(runner, { decisionId, accept: true, forSession: true }, sessions)
  await respondToProviderSwitch(runner, { decisionId, accept: false, forSession: true }, sessions)
  const invalido = await respondToProviderSwitch(runner, { decisionId, accept: true, forSession: 'sim' }, sessions)
  assert.deepEqual(respostas.slice(1), [{ decisionId, allow: true, forSession: true }, { decisionId, allow: false }])
  assert.equal(invalido.code, 'INVALID_PARAMS')
  assert.equal(runnerCalls.length, 0)
  assert.deepEqual(
    createProviderSwitchListResponse(runner, sessions).requests.map((item) => item.decisionId),
    [decisionId, 'troca'],
  )
})

test('Claude só pergunta com as duas caixas marcadas; com só a geral segue em acesso total', () => {
  const pergunta = (settings) => createSpawnPermissionContext({ settings, cliType: 'claude' }).confirmSensitiveActions

  assert.equal(pergunta({ requireConfirmationForSensitiveActions: true }), false)
  assert.equal(pergunta({ requireConfirmationForClaude: true }), false)
  assert.equal(pergunta({ requireConfirmationForSensitiveActions: true, requireConfirmationForClaude: true }), true)
})

// Procurados em cada abertura, por fora do adaptador: o que solta a CLI de qualquer pergunta.
const FULL_ACCESS_FLAGS = ['bypassPermissions', '--dangerously-bypass-approvals-and-sandbox', 'sandbox_mode="danger-full-access"', '--yolo']

test('nenhuma flag de acesso total sai fora da escolha da pessoa ou do padrão (total)', (t) => {
  const variaveis = ['FELIXO_CLAUDE_PERMISSION_MODE', 'FELIXO_CODEX_FULL_ACCESS', 'FELIXO_GEMINI_FULL_ACCESS']
  const antes = variaveis.map((nome) => [nome, process.env[nome]])
  t.after(() => antes.forEach(([nome, valor]) => { if (valor !== undefined) process.env[nome] = valor }))
  variaveis.forEach((nome) => delete process.env[nome])

  const perguntam = ['claude', 'codex-app-server', 'gemini-acp']
  const escolhas = {
    'sem escolha': { settings: null, pergunta: false },
    'caixas desmarcadas': { settings: { requireConfirmationForSensitiveActions: false, requireConfirmationForClaude: false }, pergunta: false },
    'pedir confirmação': { settings: { requireConfirmationForSensitiveActions: true, requireConfirmationForClaude: true }, pergunta: true },
    'turno só de coordenação': { settings: null, role: 'orchestrator', pergunta: true },
    'acesso só no projeto': { settings: { accessLevel: 'project' }, pergunta: true },
    'acesso só leitura': { settings: { accessLevel: 'read' }, pergunta: true },
  }

  for (const cliType of [...perguntam, 'codex', 'gemini']) {
    const adapter = require(`./adapters/${cliType}-adapter.cjs`)
    for (const [escolha, { settings, role, pergunta }] of Object.entries(escolhas)) {
      const context = { providerSessionId: 'sessao-1', ...createSpawnPermissionContext({ role, settings, cliType }) }
      // `codex exec` e o Gemini sem ACP não conseguem perguntar: a escolha não os alcança.
      // O seletor "Acesso" alcança todas: o que não pergunta é barrado pelo sandbox ou pela falta do `--yolo`.
      const semTotal = role === 'orchestrator' || Boolean(settings?.accessLevel) || (pergunta && perguntam.includes(cliType))
      // O app usa o processo persistente quando o adaptador tem um; o resto é reserva, que só não pode sobrar.
      const usadas = adapter.getPersistentSpawnArgs ? ['getPersistentSpawnArgs'] : ['getSpawnArgs', 'getResumeArgs']
      for (const abertura of ['getPersistentSpawnArgs', 'getSpawnArgs', 'getResumeArgs']) {
        if (!adapter[abertura]) continue
        const { args } = abertura === 'getPersistentSpawnArgs' ? adapter[abertura](context) : adapter[abertura]('oi', context)
        const total = args.some((arg) => FULL_ACCESS_FLAGS.includes(arg))
        const onde = `${cliType}, ${abertura}, ${escolha}: ${args.join(' ')}`
        if (semTotal) assert.equal(total, false, onde)
        else if (usadas.includes(abertura)) assert.equal(total, true, onde)
      }
    }
  }
})

test('turno automático do orquestrador só coordena; o turno da pessoa segue como antes', () => {
  const registry = { resolve: () => [{ id: 'zap', transporte: 'http', url: 'http://127.0.0.1:1/mcp', cabecalhos: {}, secretValues: {} }] }

  const automatico = createSpawnPermissionContext({ role: 'orchestrator', settings: {}, cliType: 'gemini-acp', registry })
  // confirmSensitiveActions: sem ele, a sessão persistente aprova sozinha o que o Codex e o Gemini pedirem.
  assert.deepEqual(automatico, {
    coordinatorOnly: true,
    confirmSensitiveActions: true,
    claudePermissionMode: 'default',
    codexFullAccess: 'off',
    geminiFullAccess: 'off',
  })

  for (const role of [undefined, 'agent']) {
    const comum = createSpawnPermissionContext({ role, settings: {}, cliType: 'gemini-acp', registry })
    assert.equal(comum.coordinatorOnly, false)
    assert.equal(comum.confirmSensitiveActions, false)
    assert.equal(comum.mcpServers.length, 1)
  }
})

test('seletor "Acesso": o sub-agente herda o nível, a caixa do Claude segue valendo e só leitura não leva MCP', () => {
  const registry = { resolve: () => [{ id: 'zap', transporte: 'http', url: 'http://127.0.0.1:1/mcp', cabecalhos: {}, secretValues: {} }] }
  const caixas = { requireConfirmationForSensitiveActions: true, requireConfirmationForClaude: true }
  const contexto = (settings, cliType = 'claude', role = 'agent') => createSpawnPermissionContext({ role, settings, cliType, registry })

  assert.equal(contexto({ accessLevel: 'project' }).claudePermissionMode, 'acceptEdits')
  assert.equal(contexto({ accessLevel: 'project', ...caixas }).claudePermissionMode, 'default')
  assert.equal(contexto({ accessLevel: 'read', ...caixas }).claudePermissionMode, 'plan')
  assert.equal(contexto({ accessLevel: 'total' }).accessLevel, undefined)
  assert.equal(contexto({ accessLevel: 'project' }, 'gemini-acp').mcpServers.length, 1)
  assert.equal(contexto({ accessLevel: 'read' }, 'gemini-acp').mcpServers, undefined)
  // O turno que só coordena já é mais restrito que os dois níveis.
  assert.equal(contexto({ accessLevel: 'read' }, 'claude', 'orchestrator').accessLevel, undefined)
})

test('cli:provider-switch:respond: motivo só numa recusa, texto de até 300 caracteres', async () => {
  const decisionId = '1a2b3c4d-1111-4222-8333-444455556666'
  const runnerCalls = []
  const runner = { resolveProviderSwitch: async (params) => (runnerCalls.push(params), { ok: true }) }
  const respostas = []
  const sessions = {
    hasPermissionRequest: (id) => id === decisionId,
    respondPermission: (params) => (respostas.push(params), { ok: true }),
  }
  const respond = (params) => respondToProviderSwitch(runner, { decisionId, accept: false, ...params }, sessions)

  for (const reason of [1, { texto: 'x' }, 'x'.repeat(301)]) {
    assert.equal((await respond({ reason })).code, 'INVALID_PARAMS')
  }
  assert.equal(respostas.length, 0)

  await respond({ reason: '  muito arriscado  ' })
  await respond({ reason: '   ' })
  await respond({ accept: true, reason: 'ignorado no sim' })
  assert.deepEqual(respostas, [
    { decisionId, allow: false, reason: 'muito arriscado' },
    { decisionId, allow: false },
    { decisionId, allow: true },
  ])

  const outra = '9a2b3c4d-1111-4222-8333-444455556666'
  await respond({ decisionId: outra, reason: 'use outro' })
  assert.deepEqual(runnerCalls, [{ decisionId: outra, accept: false, reason: 'use outro' }])
})
