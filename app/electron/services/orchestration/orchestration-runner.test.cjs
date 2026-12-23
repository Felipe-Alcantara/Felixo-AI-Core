require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const { setAppLocale } = require('../../core/app-locale.cjs')
const {
  createAgentResultsPrompt,
  createOrchestrationRunner,
} = require('./orchestration-runner.cjs')

test('orchestration runner spawns sub-agents and marks jobs running', async () => {
  const spawnCalls = []
  const runner = createTestRunner({
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
  })

  const result = await runner.handleOrchestrationEvent(
    {
      type: 'spawn_agent',
      agentId: 'reviewer-1',
      cliType: 'claude',
      prompt: 'Revise as alteracoes.',
    },
    createContext(),
  )

  assert.equal(result.ok, true)
  assert.equal(spawnCalls.length, 1)
  assert.equal(spawnCalls[0].threadId, 'thread-reviewer-1')
  assert.equal(result.run.status, 'running_orchestrator')
  assert.equal(result.run.agentJobs[0].status, 'running')
  assert.equal(result.run.agentJobs[0].threadId, 'thread-reviewer-1')
  assert.deepEqual(runner.getAgentJobByThreadId('thread-reviewer-1'), {
    runId: 'run-1',
    agentId: 'reviewer-1',
  })
})

test('orchestration runner emits model choice audit events', async () => {
  const terminalEvents = []
  const runner = createTestRunner({
    validateSpawnAgent: () => ({
      ok: true,
      modelChoice: {
        requestedCliType: 'claude',
        selectedCliType: 'claude',
        selectedModelId: 'claude-main',
        selectedModelName: 'Claude Main',
        providerModel: 'claude-sonnet',
        reasoningEffort: 'high',
        selectionRule: 'preferred-model',
        reason: 'Modelo preferido pelo usuario para este cliType.',
        candidateCount: 2,
        blockedCount: 1,
      },
    }),
    emitTerminalEvent: (event) => terminalEvents.push(event),
  })

  const result = await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext(),
  )

  assert.equal(result.ok, true)
  assert.equal(terminalEvents[0].type, 'orchestration_agent_spawn')
  assert.deepEqual(terminalEvents[1], {
    type: 'orchestration_model_choice',
    runId: 'run-1',
    parentThreadId: 'thread-codex-1',
    agentId: 'reviewer-1',
    requestedCliType: 'claude',
    threadId: 'thread-reviewer-1',
    selectedCliType: 'claude',
    selectedModelId: 'claude-main',
    selectedModelName: 'Claude Main',
    providerModel: 'claude-sonnet',
    reasoningEffort: 'high',
    selectionRule: 'preferred-model',
    reason: 'Modelo preferido pelo usuario para este cliType.',
    candidateCount: 2,
    blockedCount: 1,
  })
})

test('orchestration runner marks awaiting_agents runs as waiting', async () => {
  const runner = createTestRunner()

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  const result = await runner.handleOrchestrationEvent(
    {
      type: 'awaiting_agents',
      agentIds: ['reviewer-1'],
    },
    createContext({ runId: 'run-1' }),
  )

  assert.equal(result.ok, true)
  assert.equal(result.run.status, 'waiting_agents')
  assert.deepEqual(result.run.turns[0].agentIds, ['reviewer-1'])
})

test('orchestration runner completes runs and forwards final_answer to chat', async () => {
  const chatEvents = []
  const runner = createTestRunner({
    sendChatEvent: (event) => chatEvents.push(event),
  })

  const result = await runner.handleOrchestrationEvent(
    {
      type: 'final_answer',
      content: 'Implementacao concluida.',
    },
    createContext(),
  )

  assert.equal(result.run.status, 'completed')
  assert.equal(result.run.finalAnswer, 'Implementacao concluida.')
  assert.deepEqual(chatEvents, [
    {
      type: 'final_answer',
      content: 'Implementacao concluida.',
      sessionId: 'session-codex-1',
      threadId: 'thread-codex-1',
      parentThreadId: 'thread-codex-1',
      runId: 'run-1',
    },
  ])
})

test('orchestration runner keeps original chat session for reinvoked final_answer', async () => {
  const chatEvents = []
  const runner = createTestRunner({
    sendChatEvent: (event) => chatEvents.push(event),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({
      streamSessionId: 'session-parent-response',
      threadId: 'thread-codex-1',
    }),
  )
  chatEvents.length = 0

  const result = await runner.handleOrchestrationEvent(
    {
      type: 'final_answer',
      content: 'Resposta consolidada.',
    },
    createContext({
      runId: 'run-1',
      streamSessionId: 'run-1:orchestrator-turn-2',
      threadId: 'run-1:orchestrator-turn-2',
    }),
  )

  assert.equal(result.run.status, 'completed')
  assert.deepEqual(chatEvents, [
    {
      type: 'final_answer',
      content: 'Resposta consolidada.',
      sessionId: 'session-parent-response',
      threadId: 'run-1:orchestrator-turn-2',
      parentThreadId: 'thread-codex-1',
      runId: 'run-1',
    },
  ])
})

test('orchestration runner can start a new run on a completed parent thread', async () => {
  const runIds = ['run-1', 'run-2']
  const runner = createTestRunner({
    idGenerator: () => runIds.shift(),
  })

  await runner.handleOrchestrationEvent(
    {
      type: 'final_answer',
      content: 'Primeira resposta.',
    },
    createContext(),
  )

  const result = await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ streamSessionId: 'session-codex-2' }),
  )

  assert.equal(result.ok, true)
  assert.equal(result.run.runId, 'run-2')
  assert.equal(result.run.status, 'running_orchestrator')
})

test('orchestration runner resetThread clears active run cache by parent thread', async () => {
  const runIds = ['run-1', 'run-2']
  const runner = createTestRunner({
    idGenerator: () => runIds.shift(),
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  const reset = runner.resetThread('thread-codex-1')

  assert.deepEqual(reset.runIds, ['run-1'])
  assert.deepEqual(reset.failedRunIds, ['run-1'])
  assert.equal(runner.getRun('run-1').status, 'failed')
  assert.equal(runner.getAgentJobByThreadId('thread-reviewer-1'), null)

  const result = await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ streamSessionId: 'session-codex-2' }),
  )

  assert.equal(result.ok, true)
  assert.equal(result.run.runId, 'run-2')
})

test('orchestration runner reinvokes orchestrator after all jobs finish', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    {
      type: 'spawn_agent',
      agentId: 'researcher-1',
      cliType: 'gemini',
      prompt: 'Pesquise o contexto.',
    },
    createContext({ runId: 'run-1' }),
  )
  await runner.handleOrchestrationEvent(
    {
      type: 'awaiting_agents',
      agentIds: ['reviewer-1', 'researcher-1'],
    },
    createContext({ runId: 'run-1' }),
  )

  let result = await runner.onAgentJobCompleted({
    threadId: 'thread-reviewer-1',
    result: 'Sem riscos.',
  })
  assert.equal(invokeCalls.length, 0)
  assert.equal(result.run.status, 'waiting_agents')

  result = await runner.onAgentJobCompleted({
    threadId: 'thread-researcher-1',
    result: 'Contexto validado.',
  })

  assert.equal(result.ok, true)
  assert.equal(invokeCalls.length, 1)
  assert.equal(invokeCalls[0].run.currentTurn, 2)
  assert.match(invokeCalls[0].prompt, /Objetivo original:\nObjetivo inicial/)
  assert.match(invokeCalls[0].prompt, /`content` deve ser descritivo/)
  assert.match(invokeCalls[0].prompt, /Markdown direto, bem organizado e descritivo/)
  assert.match(invokeCalls[0].prompt, /Pergunta enviada ao sub-agente/)
  assert.match(invokeCalls[0].prompt, /Revise as alteracoes\./)
  assert.match(invokeCalls[0].prompt, /Pesquise o contexto\./)
  assert.match(invokeCalls[0].prompt, /Nao afirme que a tarefa foi feita/)
  assert.match(invokeCalls[0].prompt, /Agente reviewer-1 \(claude\)/)
  assert.match(invokeCalls[0].prompt, /Sem riscos\./)
  assert.equal(runner.getRun('run-1').status, 'running_orchestrator')
})

test('orchestration runner reinvokes orchestrator with failed job results', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    {
      type: 'awaiting_agents',
      agentIds: ['reviewer-1'],
    },
    createContext({ runId: 'run-1' }),
  )
  await runner.onAgentJobCompleted({
    threadId: 'thread-reviewer-1',
    error: 'Timeout.',
  })

  assert.equal(invokeCalls.length, 1)
  assert.match(invokeCalls[0].prompt, /Pergunta enviada ao sub-agente:\nRevise as alteracoes\./)
  assert.match(invokeCalls[0].prompt, /Status: erro/)
  assert.match(invokeCalls[0].prompt, /Mensagem:\nTimeout\./)
})

test('orchestration runner fails runs when agent limits are reached', async () => {
  const chatEvents = []
  const runner = createTestRunner({
    sendChatEvent: (event) => chatEvents.push(event),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ limits: { maxAgentsPerTurn: 1 } }),
  )
  const result = await runner.handleOrchestrationEvent(
    {
      type: 'spawn_agent',
      agentId: 'reviewer-2',
      cliType: 'claude',
      prompt: 'Revise tambem.',
    },
    createContext({ runId: 'run-1' }),
  )

  assert.equal(result.ok, false)
  assert.equal(result.run.status, 'failed')
  assert.equal(result.run.error, 'Limite de agentes por turno atingido.')
  assert.equal(chatEvents.some((event) => event.type === 'error'), true)
})

test('orchestration runner fails runs when spawn model is unavailable', async () => {
  const chatEvents = []
  const runner = createTestRunner({
    validateSpawnAgent: () => ({
      ok: false,
      message: 'Modelo bloqueado pelo usuario.',
      code: 'SPAWN_MODEL_UNAVAILABLE',
    }),
    sendChatEvent: (event) => chatEvents.push(event),
  })

  const result = await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext(),
  )

  assert.equal(result.ok, false)
  assert.equal(result.run.status, 'failed')
  assert.equal(result.run.error, 'Modelo bloqueado pelo usuario.')
  assert.equal(chatEvents.some((event) => event.type === 'error'), true)
})

test('orchestration runner fails runs when maxTurns blocks reinvocation', async () => {
  const chatEvents = []
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
    sendChatEvent: (event) => chatEvents.push(event),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ limits: { maxTurns: 1 } }),
  )
  await runner.handleOrchestrationEvent(
    {
      type: 'awaiting_agents',
      agentIds: ['reviewer-1'],
    },
    createContext({ runId: 'run-1' }),
  )
  const result = await runner.onAgentJobCompleted({
    threadId: 'thread-reviewer-1',
    result: 'Sem riscos.',
  })

  assert.equal(result.ok, false)
  assert.equal(result.run.status, 'failed')
  assert.equal(result.run.error, 'Limite de turnos de orquestracao atingido.')
  assert.equal(invokeCalls.length, 0)
  assert.equal(chatEvents.some((event) => event.type === 'error'), true)
})

test('orchestration runner fails expired runs', async () => {
  const chatEvents = []
  let now = new Date('2026-05-01T12:00:00.000Z')
  const runner = createTestRunner({
    now: () => now,
    sendChatEvent: (event) => chatEvents.push(event),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ limits: { maxRuntimeMinutes: 1 } }),
  )

  now = new Date('2026-05-01T12:02:01.000Z')
  const failedRuns = runner.failExpiredRuns()

  assert.equal(failedRuns.length, 1)
  assert.equal(failedRuns[0].status, 'failed')
  assert.equal(failedRuns[0].error, 'Timeout de orquestracao atingido.')
  assert.equal(chatEvents.some((event) => event.type === 'error'), true)
})

test('createAgentResultsPrompt formats current turn results', () => {
  const prompt = createAgentResultsPrompt({
    originalPrompt: 'Objetivo inicial',
    currentTurn: 1,
    agentJobs: [
      {
        turn: 1,
        agentId: 'reviewer-1',
        cliType: 'claude',
        prompt: 'Revise as alteracoes.',
        status: 'completed',
        result: 'Tudo certo.',
      },
      {
        turn: 1,
        agentId: 'researcher-1',
        cliType: 'gemini',
        prompt: 'Pesquise o contexto.',
        status: 'error',
        error: 'Timeout.',
      },
      {
        turn: 2,
        agentId: 'future-1',
        cliType: 'codex',
        prompt: 'Ignorar prompt.',
        status: 'completed',
        result: 'Ignorar.',
      },
    ],
  })

  assert.match(prompt, /Objetivo original:\nObjetivo inicial/)
  assert.match(prompt, /Pergunta enviada ao sub-agente:\nRevise as alteracoes\./)
  assert.match(prompt, /Pergunta enviada ao sub-agente:\nPesquise o contexto\./)
  assert.match(prompt, /Status: concluido/)
  assert.match(prompt, /Resultado:\nTudo certo\./)
  assert.match(prompt, /Status: erro/)
  assert.doesNotMatch(prompt, /Ignorar/)
  assert.match(prompt, /Se algum agente falhou:/)
})

test('createAgentResultsPrompt omits failure guidance when every job completed', () => {
  const prompt = createAgentResultsPrompt({
    originalPrompt: 'Objetivo inicial',
    currentTurn: 1,
    agentJobs: [
      {
        turn: 1,
        agentId: 'reviewer-1',
        cliType: 'claude',
        prompt: 'Revise as alteracoes.',
        status: 'completed',
        result: 'Tudo certo.',
      },
    ],
  })

  assert.doesNotMatch(prompt, /Se algum agente falhou:/)
})

test('orchestration runner re-spawns sub-agent on mid-task quota error', async () => {
  const spawnCalls = []
  const validateCalls = []
  const terminalEvents = []
  const runner = createTestRunner({
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
    validateSpawnAgent: (params) => {
      validateCalls.push(params)
      // First call (initial spawn): keep claude. Subsequent (fallback): switch to codex.
      if (validateCalls.length === 1) {
        return {
          ok: true,
          modelChoice: { selectionRule: 'best-available-model', selectedCliType: 'claude' },
          selectedModel: { id: 'claude-main', cliType: 'claude' },
        }
      }
      return {
        ok: true,
        modelChoice: {
          selectionRule: 'provider-fallback',
          selectedCliType: 'codex',
          fallbackFromCliType: 'claude',
        },
        selectedModel: { id: 'codex-main', cliType: 'codex' },
      }
    },
    emitTerminalEvent: (event) => terminalEvents.push(event),
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  const waiting = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: "You're out of extra usage · resets 4:40pm (America/Sao_Paulo)",
    partialOutput: 'Revisei até o arquivo X.',
  })

  // Claude → Codex troca de provedor: pergunta antes, sem re-spawn sozinho.
  assert.equal(waiting.ok, true)
  assert.equal(waiting.awaitingConfirmation, true)
  assert.equal(spawnCalls.length, 1, 'nada roda antes da resposta da pessoa')
  assert.equal(waiting.run.agentJobs[0].status, 'running', 'o job não falha enquanto espera')

  const result = await acceptPendingSwitch(runner)

  assert.equal(result.ok, true)
  assert.equal(result.outcome, 'accepted')
  assert.equal(spawnCalls.length, 2, 'agent should be re-spawned')
  assert.equal(spawnCalls[1].event.cliType, 'codex')
  assert.match(spawnCalls[1].event.prompt, /Tarefa original do sub-agente/)
  assert.match(spawnCalls[1].event.prompt, /Revisei até o arquivo X\./)
  const fallbackEvent = terminalEvents.find(
    (event) => event.type === 'orchestration_agent_fallback',
  )
  assert.ok(fallbackEvent, 'should emit orchestration_agent_fallback event')
  assert.equal(fallbackEvent.previousCliType, 'claude')
  assert.equal(fallbackEvent.nextCliType, 'codex')
})

test('orchestration runner stops fallback after max attempts', async () => {
  const spawnCalls = []
  const runner = createTestRunner({
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
    validateSpawnAgent: () => ({
      ok: true,
      modelChoice: { selectionRule: 'provider-fallback', fallbackFromCliType: 'claude' },
      selectedModel: { id: 'fallback', cliType: 'codex' },
    }),
    maxAgentFallbackAttempts: 1,
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  // O spawn inicial pediu claude e o seletor ofereceu codex: a pessoa aceita.
  await acceptPendingSwitch(runner)

  await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: 'rate limit exceeded',
  })
  // Second consecutive failure: should give up and mark job as error.
  const result = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: 'rate limit exceeded',
  })

  assert.equal(spawnCalls.length, 2, 'only one re-spawn allowed')
  assert.ok(!result.respawned)
})

test('orchestration runner does not re-spawn on non-quota errors', async () => {
  const spawnCalls = []
  const runner = createTestRunner({
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  const result = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: 'TypeError: cannot read property foo of undefined',
  })

  assert.equal(spawnCalls.length, 1, 'unrelated errors should not trigger fallback')
  assert.ok(!result.respawned)
})

test('orchestration runner blocks final_answer without spawn when prompt requires delegation', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  // Bypass spawn entirely: orchestrator goes straight for final_answer.
  const result = await runner.handleOrchestrationEvent(
    { type: 'final_answer', content: 'Aqui esta a resposta.' },
    createContext({ originalPrompt: 'Crie um arquivo de exemplo no projeto' }),
  )

  assert.equal(result.ok, true)
  assert.equal(result.rejected, true)
  assert.equal(invokeCalls.length, 1, 'guard should re-invoke orchestrator')
  assert.match(invokeCalls[0].prompt, /spawn_agent/)
})

test('orchestration runner allows final_answer for trivial prompts', async () => {
  const invokeCalls = []
  const sentChatEvents = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
    sendChatEvent: (event) => sentChatEvents.push(event),
  })

  const result = await runner.handleOrchestrationEvent(
    { type: 'final_answer', content: 'Oi! Como posso ajudar?' },
    createContext({ originalPrompt: 'oi' }),
  )

  assert.equal(result.ok, true)
  assert.notEqual(result.rejected, true)
  assert.equal(invokeCalls.length, 0)
  assert.ok(
    sentChatEvents.some((event) => event.type === 'final_answer'),
    'trivial greetings should pass through',
  )
})

test('orchestration runner allows final_answer when at least one agent was spawned', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    result: 'ok',
  })

  const result = await runner.handleOrchestrationEvent(
    { type: 'final_answer', content: 'Concluído.' },
    createContext({ originalPrompt: 'analise o auth.py em detalhe' }),
  )

  assert.equal(result.ok, true)
  assert.notEqual(result.rejected, true)
})

test('orchestration runner does not loop forever on guard rejection', async () => {
  const runner = createTestRunner({
    maxDelegationGuardAttempts: 1,
    invokeOrchestrator: async () => ({ ok: true }),
  })

  // First final_answer triggers guard.
  const first = await runner.handleOrchestrationEvent(
    { type: 'final_answer', content: 'pulei a delegacao' },
    createContext({ originalPrompt: 'crie um arquivo' }),
  )
  assert.equal(first.rejected, true)

  // Orchestrator stubbornly insists on final_answer again. Guard should
  // give up after maxDelegationGuardAttempts and let it through.
  const second = await runner.handleOrchestrationEvent(
    { type: 'final_answer', content: 'estou insistindo' },
    createContext({ originalPrompt: 'crie um arquivo' }),
  )
  assert.notEqual(second.rejected, true)
})

test('orchestration runner spreads simultaneous fallbacks across providers', async () => {
  // Setup: Codex and Gemini are both candidates for fallback. After two redirects
  // to Codex (default threshold), the third agent should be sent to Gemini.
  const spawnCalls = []
  const fallbackEvents = []
  const claudeModel = {
    id: 'claude-main', name: 'Claude Main', cliType: 'claude', command: 'claude', source: 'CLI local',
  }
  const codexModel = {
    id: 'codex-main', name: 'Codex Main', cliType: 'codex', command: 'codex', source: 'CLI local',
  }
  const geminiModel = {
    id: 'gemini-main', name: 'Gemini Main', cliType: 'gemini', command: 'gemini', source: 'CLI local',
  }
  const availableModels = [claudeModel, codexModel, geminiModel]

  const runner = createTestRunner({
    fallbackLoadThreshold: 2,
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
    validateSpawnAgent: ({ event }) => {
      // Initial spawn for each agent: keep claude. Mid-task fallback (and its
      // revalidation on accept): redirect to codex.
      const isFallbackCall = /Tarefa original do sub-agente/.test(event.prompt)
      return isFallbackCall
        ? {
            ok: true,
            modelChoice: { selectionRule: 'provider-fallback', fallbackFromCliType: 'claude' },
            selectedModel: codexModel,
          }
        : {
            ok: true,
            modelChoice: { selectionRule: 'best-available-model', selectedCliType: 'claude' },
            selectedModel: claudeModel,
          }
    },
    emitTerminalEvent: (event) => {
      if (event.type === 'orchestration_agent_fallback') fallbackEvents.push(event)
    },
  })

  const ctx = createContext({
    availableModels,
    orchestratorSettings: {},
  })

  // Spawn 3 agents and trigger a quota error on each.
  for (const agentId of ['a1', 'a2', 'a3']) {
    await runner.handleOrchestrationEvent(
      { type: 'spawn_agent', agentId, cliType: 'claude', prompt: 'tarefa' },
      ctx,
    )
    await runner.onAgentJobCompleted({
      runId: 'run-1',
      agentId,
      error: "You're out of extra usage · resets 4:40pm",
    })
    // Sair do Claude é troca de provedor: cada uma é aceita explicitamente.
    await acceptPendingSwitch(runner)
  }

  assert.equal(fallbackEvents.length, 3)
  assert.equal(fallbackEvents[0].nextCliType, 'codex')
  assert.equal(fallbackEvents[1].nextCliType, 'codex')
  assert.equal(
    fallbackEvents[2].nextCliType,
    'gemini',
    'after threshold, runner must spread to gemini',
  )
  assert.equal(fallbackEvents[2].spreadFromCliType, 'codex')
})

test('orchestration runner relays availability registry events to terminal', async () => {
  const terminalEvents = []
  const subscribers = []
  const fakeRegistry = {
    subscribe(listener) {
      subscribers.push(listener)
      return () => {}
    },
    getModelAvailability: () => ({ status: 'available' }),
  }
  const runner = createTestRunner({
    emitTerminalEvent: (event) => terminalEvents.push(event),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ modelAvailabilityRegistry: fakeRegistry }),
  )

  assert.equal(subscribers.length, 1, 'runner should subscribe once per registry')

  subscribers[0]({
    type: 'limited',
    cliType: 'claude',
    modelId: 'claude-sonnet',
    status: 'limit_reached',
  })

  const availabilityEvent = terminalEvents.find(
    (event) => event.type === 'orchestration_model_availability',
  )
  assert.ok(availabilityEvent)
  assert.equal(availabilityEvent.cliType, 'claude')
  assert.equal(availabilityEvent.modelId, 'claude-sonnet')
})

async function acceptPendingSwitch(runner) {
  const pending = runner.listProviderSwitches()
  assert.equal(pending.length, 1, 'deveria haver exatamente uma troca esperando a pessoa')
  return runner.resolveProviderSwitch({ decisionId: pending[0].decisionId, accept: true })
}

function createTestRunner(options = {}) {
  const now = options.now ?? (() => new Date('2026-05-01T12:00:00.000Z'))
  const idGenerator = options.idGenerator ?? (() => 'run-1')

  return createOrchestrationRunner({
    ...options,
    now,
    storeOptions: {
      idGenerator,
      now,
    },
    createThreadId: (_run, event) => `thread-${event.agentId}`,
  })
}

function createContext(overrides = {}) {
  return {
    parentThreadId: 'thread-codex-1',
    streamSessionId: 'session-codex-1',
    orchestratorModel: {
      id: 'codex',
      name: 'Codex',
      cliType: 'codex',
    },
    originalPrompt: 'Objetivo inicial',
    ...overrides,
  }
}

function createSpawnEvent(overrides = {}) {
  return {
    type: 'spawn_agent',
    agentId: 'reviewer-1',
    cliType: 'claude',
    prompt: 'Revise as alteracoes.',
    ...overrides,
  }
}

test('checkOrchestratorDoneWithoutSpawn re-invokes when orchestrator answered with free text', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  // Simulate the bridge: orchestrator emitted only text, no structured event,
  // and the stream just ended.
  const result = await runner.checkOrchestratorDoneWithoutSpawn({
    threadId: 'thread-codex-1',
    context: createContext({
      originalPrompt: 'Crie um arquivo de exemplo no projeto',
    }),
  })

  assert.equal(result?.rejected, true)
  assert.equal(invokeCalls.length, 1)
  assert.match(invokeCalls[0].prompt, /spawn_agent/)
})

test('shouldGuardOrchestratorDoneWithoutSpawn only guards pending direct work', async () => {
  const runner = createTestRunner()

  assert.equal(
    runner.shouldGuardOrchestratorDoneWithoutSpawn({
      threadId: 'thread-codex-1',
      context: createContext({
        originalPrompt: 'Crie um arquivo de exemplo no projeto',
      }),
    }),
    true,
  )

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ originalPrompt: 'Crie um arquivo' }),
  )

  assert.equal(
    runner.shouldGuardOrchestratorDoneWithoutSpawn({
      threadId: 'thread-codex-1',
      context: createContext({ originalPrompt: 'Crie um arquivo' }),
    }),
    false,
  )
})

test('checkOrchestratorDoneWithoutSpawn is a no-op for trivial prompts', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  const result = await runner.checkOrchestratorDoneWithoutSpawn({
    threadId: 'thread-codex-1',
    context: createContext({ originalPrompt: 'oi' }),
  })

  // Greeting → no rejection, no extra invoke.
  assert.notEqual(result?.rejected, true)
  assert.equal(invokeCalls.length, 0)
})

test('checkOrchestratorDoneWithoutSpawn skips when at least one agent already spawned', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ originalPrompt: 'Crie um arquivo' }),
  )

  const result = await runner.checkOrchestratorDoneWithoutSpawn({
    threadId: 'thread-codex-1',
    context: createContext({ originalPrompt: 'Crie um arquivo' }),
  })

  assert.notEqual(result?.rejected, true)
  assert.equal(invokeCalls.length, 0, 'guard must not fire when spawn already happened')
})

test('mid-task fallback propaga o cliType do agente que falhou', async () => {
  // `locatedJob` carrega apenas { runId, agentId }, então a detecção de
  // disponibilidade recebia `cliType: undefined`.
  //
  // Hoje isso não muda comportamento observável: o retorno da detecção só é
  // testado por `if (!issue)`, e nenhuma mensagem de limite deixa de ser
  // reconhecida por falta de cliType — o provedor afeta apenas o scope e o
  // cooldown do objeto, que ali são descartados. O registro persistido
  // também não dependia disso, porque `recordError` refaz a detecção por
  // conta própria com o cliType certo.
  //
  // O teste existe para que a informação continue chegando inteira: no dia
  // em que a decisão passar a olhar o scope (ex.: "limite da CLI toda →
  // migra de provedor; limite do modelo → tenta outro modelo"), o campo
  // precisa estar preenchido, e um undefined silencioso levaria à escolha
  // errada sem nada falhar.
  const recordedErrors = []
  const runner = createTestRunner({
    spawnAgent: async (params) => ({ ok: true, threadId: params.threadId }),
    validateSpawnAgent: () => ({
      ok: true,
      modelChoice: { selectionRule: 'best-available-model', selectedCliType: 'claude' },
      selectedModel: { id: 'claude-main', cliType: 'claude' },
    }),
  })

  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({
      modelAvailabilityRegistry: {
        recordError: (params) => recordedErrors.push(params),
      },
    }),
  )

  const result = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: 'rate limit exceeded',
  })

  assert.deepEqual(
    recordedErrors.map((entry) => entry.cliType),
    ['claude'],
    'o provedor do agente que falhou deveria chegar ao registro de disponibilidade',
  )
  assert.equal(result.ok, true)
})

test('respawn de fallback usa uma thread nova, soltando a do processo que falhou', async () => {
  // O processo anterior recebe SIGTERM com carência, então seu `close` ainda
  // pode emitir um erro depois do respawn. Enquanto o threadId antigo
  // apontasse para o mesmo job, esse evento atrasado era indistinguível do
  // resultado da nova tentativa: dispararia outro fallback, ou marcaria como
  // falho um job que o respawn ainda estava executando.
  const spawnCalls = []
  const validateCalls = []
  const runner = createTestRunner({
    spawnAgent: async (params) => {
      spawnCalls.push(params)
      return { ok: true, threadId: params.threadId }
    },
    validateSpawnAgent: () => {
      validateCalls.push(1)
      return validateCalls.length === 1
        ? {
            ok: true,
            modelChoice: { selectionRule: 'best-available-model', selectedCliType: 'claude' },
            selectedModel: { id: 'claude-main', cliType: 'claude' },
          }
        : {
            ok: true,
            modelChoice: { selectionRule: 'provider-fallback', selectedCliType: 'codex' },
            selectedModel: { id: 'codex-main', cliType: 'codex' },
          }
    },
  })

  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  const waiting = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: "You're out of extra usage · resets 4:40pm",
  })

  assert.equal(waiting.awaitingConfirmation, true)
  assert.equal(
    runner.getAgentJobByThreadId('thread-reviewer-1'),
    null,
    'enquanto a pessoa decide, um evento atrasado do processo que falhou não acha o job',
  )

  const result = await acceptPendingSwitch(runner)

  assert.equal(result.spawned, true)

  const threadNova = spawnCalls[1].threadId
  assert.notEqual(
    threadNova,
    'thread-reviewer-1',
    'a tentativa nova não pode reusar a thread do processo que falhou',
  )
  assert.equal(
    runner.getAgentJobByThreadId('thread-reviewer-1'),
    null,
    'a thread antiga deve ser solta, para eventos atrasados não acharem o job',
  )
  assert.deepEqual(runner.getAgentJobByThreadId(threadNova), {
    runId: 'run-1',
    agentId: 'reviewer-1',
  })
})


// ── Troca de provedor com confirmação (decisão 7 do dono) ──────────────────

const CLAUDE_MODEL = { id: 'claude-main', name: 'Claude Main', cliType: 'claude' }
const CODEX_MODEL = { id: 'codex-main', name: 'Codex Main', cliType: 'codex' }
const CODEX_APP_SERVER_MODEL = {
  id: 'codex-app',
  name: 'Codex App Server',
  cliType: 'codex-app-server',
}
const GEMINI_MODEL = { id: 'gemini-main', name: 'Gemini Main', cliType: 'gemini' }

function choice(model, selectionRule, extra = {}) {
  return {
    ok: true,
    selectedModel: model,
    modelChoice: {
      selectionRule,
      selectedCliType: model.cliType,
      reason: `Regra ${selectionRule}.`,
      ...extra,
    },
  }
}

function createSwitchHarness(options = {}) {
  const calls = {
    spawn: [],
    invoke: [],
    chat: [],
    terminal: [],
    records: [],
  }
  let clock = new Date('2026-05-01T12:00:00.000Z')
  let decisionCounter = 0
  const runner = createTestRunner({
    now: () => clock,
    createDecisionId: () => `decision-${(decisionCounter += 1)}`,
    spawnAgent: async (params) => {
      calls.spawn.push(params)
      return { ok: true, threadId: params.threadId }
    },
    invokeOrchestrator: async (params) => {
      calls.invoke.push(params)
      return { ok: true }
    },
    sendChatEvent: (event) => calls.chat.push(event),
    emitTerminalEvent: (event) => calls.terminal.push(event),
    recordSwitchDecision: (record) => calls.records.push(record),
    ...options,
  })

  return {
    runner,
    calls,
    advance(ms) {
      clock = new Date(clock.getTime() + ms)
    },
  }
}

function flushAsync() {
  return new Promise((resolve) => setImmediate(resolve))
}

test('provider-fallback no spawn inicial pergunta e não chama spawnAgent', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })

  const result = await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  assert.equal(result.ok, true)
  assert.equal(result.awaitingConfirmation, true)
  assert.equal(calls.spawn.length, 0, 'nenhum processo sobe antes da resposta')
  assert.equal(result.run.agentJobs[0].status, 'pending')

  const request = calls.chat.find((event) => event.type === 'provider_switch_request')
  assert.ok(request, 'o chat recebe o pedido de confirmação')
  assert.equal(request.decisionId, 'decision-1')
  assert.equal(request.kind, 'initial')
  assert.equal(request.fromCliType, 'claude')
  assert.equal(request.toCliType, 'codex')
  assert.equal(request.toModelName, 'Codex Main')
  assert.equal(request.rule, 'provider-fallback')
  assert.equal(request.sessionId, 'session-codex-1')
  assert.equal(request.threadId, 'thread-codex-1')
  assert.equal(request.expiresAt, '2026-05-01T12:10:00.000Z')
  assert.equal('payload' in request, false, 'estado interno não sai do main')
  assert.ok(
    calls.terminal.some((event) => event.type === 'orchestration_provider_switch_request'),
  )
  assert.equal(
    calls.terminal.some((event) => event.type === 'orchestration_agent_spawn'),
    false,
    'o log não diz que o sub-agente iniciou antes de iniciar',
  )
  assert.deepEqual(
    runner.listProviderSwitches().map((entry) => entry.decisionId),
    ['decision-1'],
  )
})

test('aceite gera um spawn só; aceite duplo recebe DECISION_NOT_PENDING', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  const [first, second] = await Promise.all([
    runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true }),
    runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true }),
  ])

  assert.equal(first.ok, true)
  assert.equal(first.outcome, 'accepted')
  assert.deepEqual(
    { ok: second.ok, code: second.code },
    { ok: false, code: 'DECISION_NOT_PENDING' },
  )
  assert.equal(calls.spawn.length, 1)
  assert.equal(calls.spawn[0].event.cliType, 'codex')
  assert.equal(runner.getRun('run-1').agentJobs[0].status, 'running')
  assert.deepEqual(
    calls.records.map((record) => [record.decisionId, record.state, record.outcome]),
    [['decision-1', 'accepted', 'accepted']],
  )
  assert.equal(calls.records[0].decidedAt, '2026-05-01T12:00:00.000Z')
  const resolved = calls.chat.find((event) => event.type === 'provider_switch_resolved')
  assert.equal(resolved.outcome, 'accepted')
  assert.equal(runner.listProviderSwitches().length, 0)
})

test('recusa no spawn inicial falha o job e reinvoca o orquestrador', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'last-resort', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    { type: 'awaiting_agents', agentIds: ['reviewer-1'] },
    createContext({ runId: 'run-1' }),
  )

  const result = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false })

  assert.equal(result.ok, true)
  assert.equal(result.outcome, 'refused')
  assert.equal(calls.spawn.length, 0, 'last-resort em outra família também não roda sozinho')
  const job = runner.getRun('run-1').agentJobs[0]
  assert.equal(job.status, 'error')
  assert.match(job.error, /claude → codex recusada pela pessoa/)
  assert.equal(calls.invoke.length, 1, 'o orquestrador recebe o resultado e decide')
  assert.match(calls.invoke[0].prompt, /recusada pela pessoa/)
  assert.deepEqual(
    calls.records.map((record) => record.state),
    ['refused'],
  )
})

test('recusa com motivo: o orquestrador recebe o motivo mascarado e o registro o guarda', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'last-resort', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    { type: 'awaiting_agents', agentIds: ['reviewer-1'] },
    createContext({ runId: 'run-1' }),
  )

  await runner.resolveProviderSwitch({
    decisionId: 'decision-1',
    accept: false,
    reason: 'fique no Claude; token=abcdef123456',
  })

  assert.match(calls.invoke[0].prompt, /Motivo da recusa, escrito pela pessoa: fique no Claude/)
  assert.doesNotMatch(calls.invoke[0].prompt, /abcdef123456/)
  assert.match(calls.records[0].refusalReason, /^fique no Claude/)
})

test('meio da tarefa: pergunta, conta a tentativa só no aceite e a recusa segue com o erro original', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: ({ event }) =>
      /Tarefa original do sub-agente/.test(event.prompt)
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    { type: 'awaiting_agents', agentIds: ['reviewer-1'] },
    createContext({ runId: 'run-1' }),
  )
  const originalError = "You're out of extra usage · resets 4:40pm"

  const waiting = await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: originalError,
  })

  assert.equal(waiting.awaitingConfirmation, true)
  assert.equal(calls.spawn.length, 1)
  assert.equal(runner.getFallbackLoad('run-1', 'codex'), 0, 'carga só anda no aceite')
  assert.equal(runner.agentFallbackAttempts.get('run-1:reviewer-1'), undefined)
  assert.equal(
    calls.terminal.some((event) => event.type === 'orchestration_agent_fallback'),
    false,
  )
  assert.equal(runner.listProviderSwitches()[0].kind, 'mid-task')

  const refused = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false })

  assert.equal(refused.outcome, 'refused')
  assert.equal(calls.spawn.length, 1, 'nenhum provedor foi trocado')
  const job = runner.getRun('run-1').agentJobs[0]
  assert.equal(job.status, 'error')
  assert.equal(job.error, originalError)
  assert.equal(calls.invoke.length, 1)
  assert.equal(runner.agentFallbackAttempts.get('run-1:reviewer-1'), undefined)
})

test('meio da tarefa: aceite re-spawna no destino e conta a tentativa', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: ({ event }) =>
      /Tarefa original do sub-agente/.test(event.prompt)
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: 'rate limit exceeded',
  })

  const accepted = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(accepted.outcome, 'accepted')
  assert.equal(accepted.spawned, true)
  assert.equal(calls.spawn.length, 2)
  assert.equal(calls.spawn[1].event.cliType, 'codex')
  assert.equal(runner.getFallbackLoad('run-1', 'codex'), 1)
  assert.equal(runner.agentFallbackAttempts.get('run-1:reviewer-1'), 1)
  assert.deepEqual(calls.records.map((record) => record.state), ['accepted'])
})

test('codex → codex-app-server e last-resort na mesma família não perguntam', async () => {
  const transport = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_APP_SERVER_MODEL, 'provider-fallback', { fallbackFromCliType: 'codex' }),
  })
  const viaTransport = await transport.runner.handleOrchestrationEvent(
    createSpawnEvent({ cliType: 'codex' }),
    createContext(),
  )
  assert.equal(viaTransport.awaitingConfirmation, undefined)
  assert.equal(transport.calls.spawn.length, 1)
  assert.equal(transport.calls.spawn[0].event.cliType, 'codex-app-server')

  const lastResort = createSwitchHarness({
    validateSpawnAgent: () => choice(CLAUDE_MODEL, 'last-resort', { fallbackFromCliType: 'claude' }),
  })
  await lastResort.runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  assert.equal(lastResort.calls.spawn.length, 1)
  assert.equal(lastResort.runner.listProviderSwitches().length, 0)
  assert.equal(
    lastResort.calls.chat.some((event) => event.type === 'provider_switch_request'),
    false,
  )
})

test('failExpiredRuns vence a decisão sem resposta como recusa', async () => {
  const { runner, calls, advance } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  advance(9 * 60 * 1000)
  runner.failExpiredRuns()
  assert.equal(runner.listProviderSwitches().length, 1, 'antes do prazo nada vence')

  advance(60 * 1000)
  const failedRuns = runner.failExpiredRuns()
  await flushAsync()

  assert.equal(failedRuns.length, 0, 'o run segue vivo; só a decisão venceu')
  assert.equal(runner.listProviderSwitches().length, 0)
  assert.equal(calls.spawn.length, 0, 'nenhum provedor foi trocado')
  const job = runner.getRun('run-1').agentJobs[0]
  assert.equal(job.status, 'error')
  assert.match(job.error, /sem resposta no prazo/)
  assert.deepEqual(
    calls.records.map((record) => [record.state, record.outcome]),
    [['refused', 'expired']],
  )
  const late = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })
  assert.equal(late.code, 'DECISION_NOT_PENDING')
  assert.equal(calls.spawn.length, 0)
})

test('aceite depois do prazo, antes da varredura, vence como recusa e não troca de provedor', async () => {
  const { runner, calls, advance } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  // 10 min 30 s: o prazo passou e a varredura (a cada 60 s) ainda não rodou.
  advance(10 * 60 * 1000 + 30 * 1000)
  const late = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })
  await flushAsync()

  assert.equal(late.ok, false)
  assert.equal(late.code, 'DECISION_NOT_PENDING')
  assert.match(late.message, /prazo/)
  assert.equal(calls.spawn.length, 0, 'sem resposta no prazo conta como recusa')
  assert.equal(runner.listProviderSwitches().length, 0)
  assert.deepEqual(
    calls.records.map((record) => [record.state, record.outcome]),
    [['refused', 'expired']],
  )
  const again = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })
  assert.equal(again.code, 'DECISION_NOT_PENDING')
  assert.equal(calls.spawn.length, 0)
})

test('o prazo da decisão não passa do prazo do run', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ limits: { maxRuntimeMinutes: 4 } }),
  )

  const request = calls.chat.find((event) => event.type === 'provider_switch_request')
  assert.equal(request.expiresAt, '2026-05-01T12:04:00.000Z')
})

test('resposta depois do fim do run devolve RUN_FINISHED e não roda nada', async () => {
  const { runner, calls, advance } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  advance(21 * 60 * 1000)
  const result = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.deepEqual({ ok: result.ok, code: result.code }, { ok: false, code: 'RUN_FINISHED' })
  assert.equal(calls.spawn.length, 0)
  assert.deepEqual(calls.records.map((record) => record.state), ['refused'])
})

test('cli:stop na conversa encerra o run que espera a troca; a próxima mensagem abre outro', async () => {
  let runCounter = 0
  const { runner, calls } = createSwitchHarness({
    idGenerator: () => `run-${(runCounter += 1)}`,
    validateSpawnAgent: ({ event }) =>
      event.agentId === 'reviewer-1'
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    { type: 'awaiting_agents', agentIds: ['reviewer-1'] },
    createContext({ runId: 'run-1' }),
  )

  assert.deepEqual(runner.stopRunsForThread('outra-thread'), [])
  const stopped = runner.stopRunsForThread('thread-codex-1')
  await flushAsync()

  assert.deepEqual(stopped.map((run) => run.runId), ['run-1'])
  const run = runner.getRun('run-1')
  assert.equal(run.status, 'failed', 'o run não fica pendurado até o timeout')
  assert.equal(run.error, 'Execução interrompida pela pessoa.')
  assert.equal(runner.listProviderSwitches().length, 0)
  assert.equal(calls.invoke.length, 0, 'a pessoa parou: o orquestrador não volta sozinho')
  assert.equal(calls.spawn.length, 0)
  const resolved = calls.chat.find((event) => event.type === 'provider_switch_resolved')
  assert.equal(resolved.outcome, 'cancelled')
  assert.equal(resolved.sessionId, 'session-codex-1')
  assert.deepEqual(
    calls.records.map((record) => [record.state, record.outcome]),
    [['refused', 'cancelled']],
  )
  assert.equal(
    calls.chat.some((event) => event.type === 'error'),
    false,
    'parar não é erro no chat',
  )
  assert.equal(runner.getRunByThreadId('thread-codex-1'), null)
  assert.deepEqual(runner.stopRunsForThread('thread-codex-1'), [], 'parar de novo não faz nada')

  const next = await runner.handleOrchestrationEvent(
    createSpawnEvent({ agentId: 'writer-1', prompt: 'Nova tarefa.' }),
    createContext({ originalPrompt: 'Nova mensagem' }),
  )
  assert.equal(next.run.runId, 'run-2', 'a nova mensagem não cai no run parado')
  assert.deepEqual(next.run.agentJobs.map((job) => job.agentId), ['writer-1'])
  assert.equal(next.run.originalPrompt, 'Nova mensagem')
})

test('cli:stop com outro sub-agente rodando: ele terminar não reinvoca o orquestrador', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: ({ event }) =>
      event.agentId === 'reviewer-1'
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.handleOrchestrationEvent(
    createSpawnEvent({ agentId: 'writer-1' }),
    createContext({ runId: 'run-1' }),
  )
  await runner.handleOrchestrationEvent(
    { type: 'awaiting_agents', agentIds: ['reviewer-1', 'writer-1'] },
    createContext({ runId: 'run-1' }),
  )

  const [stopped] = runner.stopRunsForThread('thread-codex-1')
  const writer = stopped.agentJobs.find((job) => job.agentId === 'writer-1')
  assert.deepEqual(
    { status: writer.status, threadId: writer.threadId },
    { status: 'running', threadId: 'thread-writer-1' },
    'quem chamou recebe a thread do sub-agente vivo para pará-lo',
  )
  assert.deepEqual(
    calls.terminal
      .filter((event) => event.type === 'orchestration_agent_result')
      .map((event) => [event.agentId, event.status]),
    [['reviewer-1', 'error'], ['writer-1', 'error']],
    'o painel de orquestração deixa de contar os sub-agentes parados como ativos',
  )

  const late = await runner.onAgentJobCompleted({ threadId: 'thread-writer-1', result: 'feito' })
  assert.equal(late.handled, false)
  assert.equal(calls.invoke.length, 0)
  assert.equal(runner.getRun('run-1').status, 'failed')
})

test('cli:stop: spawn_agent atrasado do turno reinvocado não roda nada nem vira erro no chat', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () => choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  runner.stopRunsForThread('thread-codex-1')
  const antes = { chat: calls.chat.length, spawn: calls.spawn.length }

  const late = await runner.handleOrchestrationEvent(
    createSpawnEvent({ agentId: 'writer-1' }),
    createContext({ runId: 'run-1', role: 'orchestrator' }),
  )

  assert.deepEqual({ ok: late.ok, ignored: late.ignored }, { ok: true, ignored: true })
  assert.deepEqual({ chat: calls.chat.length, spawn: calls.spawn.length }, antes)
  assert.equal(runner.getRun('run-1').error, 'Execução interrompida pela pessoa.')
  assert.equal(runner.getRunByThreadId('thread-codex-1'), null, 'o run parado não volta para a conversa')
})

test('fim do run (reset da thread) limpa as decisões dele', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  runner.resetThread('thread-codex-1')

  assert.equal(runner.listProviderSwitches().length, 0)
  const resolved = calls.chat.find((event) => event.type === 'provider_switch_resolved')
  assert.equal(resolved.outcome, 'run_finished')
  assert.equal(resolved.sessionId, 'session-codex-1')
  const late = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })
  assert.equal(late.code, 'DECISION_NOT_PENDING')
  assert.equal(calls.spawn.length, 0)
})

test('aceite com destino que mudou de família vira superseded e faz nova pergunta', async () => {
  let target = CODEX_MODEL
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(target, 'provider-fallback', { fallbackFromCliType: 'claude' }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  target = GEMINI_MODEL
  const result = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(result.ok, true)
  assert.equal(result.outcome, 'superseded')
  assert.equal(result.nextDecisionId, 'decision-2')
  assert.equal(calls.spawn.length, 0, 'aceitar Codex não autoriza rodar no Gemini')
  const pending = runner.listProviderSwitches()
  assert.deepEqual(
    pending.map((entry) => [entry.decisionId, entry.toCliType]),
    [['decision-2', 'gemini']],
  )
  assert.equal(calls.records.length, 0, 'superseded não é uma resposta registrada')

  await runner.resolveProviderSwitch({ decisionId: 'decision-2', accept: true })
  assert.equal(calls.spawn.length, 1)
  assert.equal(calls.spawn[0].event.cliType, 'gemini')
  assert.deepEqual(calls.records.map((record) => record.decisionId), ['decision-2'])
})

test('aceite quando o provedor original voltou roda nele, sem trocar', async () => {
  let target = CODEX_MODEL
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      target === CODEX_MODEL
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  target = CLAUDE_MODEL
  const result = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(result.outcome, 'superseded')
  assert.equal(calls.spawn.length, 1)
  assert.equal(calls.spawn[0].event.cliType, 'claude')
  assert.equal(runner.getRun('run-1').agentJobs[0].cliType, 'claude')
  assert.equal(calls.records.length, 0)
})

test('o motivo da troca sai redigido no chat e no registro', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', {
        fallbackFromCliType: 'claude',
        reason: 'Claude falhou: Authorization: Bearer abcdef123456 e sk-proj1234567890',
      }),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false })

  const request = calls.chat.find((event) => event.type === 'provider_switch_request')
  for (const text of [request.reason, calls.records[0].reason]) {
    assert.doesNotMatch(text, /abcdef123456|sk-proj1234567890/)
    assert.match(text, /\[oculto\]/)
  }
})

test('uma falha ao gravar o registro não trava a decisão', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: () =>
      choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' }),
    recordSwitchDecision: () => {
      throw new Error('disco cheio')
    },
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  const result = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(result.ok, true)
  assert.equal(calls.spawn.length, 1)
})

// ── Conta da cadeia no orquestrador (15/11/2026) ─────────────────────────────

const CLAUDE_LIMIT = "You're out of extra usage · resets 4:40pm"

/** Sub-agente que abre numa conta: o spawn devolve a conta e o modelo usados. */
function createAccountHarness({ accounts = ['claude-a', 'claude-b'], mode = 'chain', pick, ...options } = {}) {
  const picks = []
  let spawnCount = 0
  const labels = { 'claude-a': 'Claude Pessoal', 'claude-b': 'Claude Trabalho' }
  const harness = createSwitchHarness({
    validateSpawnAgent: ({ event }) =>
      /Tarefa original do sub-agente/.test(event.prompt)
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
    spawnAgent: async (params) => {
      harness.calls.spawn.push(params)
      const accountId = params.event.accountId ?? accounts[Math.min(spawnCount, accounts.length - 1)]
      spawnCount += 1
      return {
        ok: true,
        threadId: params.threadId,
        model: params.event.selectedModel ?? CLAUDE_MODEL,
        account: { accountId, label: labels[accountId] ?? accountId, mode },
      }
    },
    pickChainAccount: async (request) => {
      picks.push(request)
      return pick ? pick(request) : { accountId: 'claude-b', label: 'Claude Trabalho' }
    },
    ...options,
  })
  return { ...harness, picks }
}

test('limite numa conta da cadeia: o card pergunta pela próxima conta do mesmo provedor e o aceite reabre nela', async () => {
  const recordedErrors = []
  const { runner, calls, picks } = createAccountHarness()
  await runner.handleOrchestrationEvent(
    createSpawnEvent(),
    createContext({ modelAvailabilityRegistry: { recordError: (entry) => recordedErrors.push(entry) } }),
  )

  const waiting = await runner.onAgentJobCompleted({ runId: 'run-1', agentId: 'reviewer-1', error: CLAUDE_LIMIT })

  assert.equal(waiting.awaitingConfirmation, true)
  assert.deepEqual(picks, [{ cliType: 'claude', exclude: ['claude-a'] }])
  const [pergunta] = runner.listProviderSwitches()
  assert.equal(pergunta.kind, 'account')
  assert.equal(pergunta.fromAccountLabel, 'Claude Pessoal')
  assert.equal(pergunta.toAccountLabel, 'Claude Trabalho')
  assert.equal(pergunta.toCliType, 'claude')
  const card = calls.chat.find((event) => event.type === 'provider_switch_request')
  assert.equal(card.toAccountLabel, 'Claude Trabalho')
  // O limite é da conta: a disponibilidade global (Login do sistema) não muda.
  assert.deepEqual(recordedErrors, [])
  assert.equal(calls.spawn.length, 1, 'nada troca antes do sim')

  const accepted = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(accepted.outcome, 'accepted')
  assert.equal(accepted.spawned, true)
  assert.equal(calls.spawn.length, 2)
  assert.equal(calls.spawn[1].event.accountId, 'claude-b')
  assert.equal(calls.spawn[1].event.cliType, 'claude')
  assert.equal(calls.spawn[1].event.selectedModel, CLAUDE_MODEL)
  assert.deepEqual(
    calls.records.map((record) => [record.state, record.kind, record.fromAccountLabel, record.toAccountLabel]),
    [['accepted', 'account', 'Claude Pessoal', 'Claude Trabalho']],
  )
})

test('troca de conta recusada: o sub-agente falha com o erro original e nenhuma conta muda', async () => {
  const { runner, calls } = createAccountHarness()
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await runner.onAgentJobCompleted({ runId: 'run-1', agentId: 'reviewer-1', error: CLAUDE_LIMIT })

  const refused = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false })

  assert.equal(refused.outcome, 'refused')
  assert.equal(calls.spawn.length, 1)
  const job = runner.getRun('run-1').agentJobs[0]
  assert.equal(job.status, 'error')
  assert.equal(job.error, CLAUDE_LIMIT)
})

test('sem outra conta apta, ou em conta fixa, segue o fallback de provedor de sempre', async () => {
  const semOutra = createAccountHarness({ pick: () => null })
  await semOutra.runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await semOutra.runner.onAgentJobCompleted({ runId: 'run-1', agentId: 'reviewer-1', error: CLAUDE_LIMIT })
  assert.equal(semOutra.picks.length, 1)
  assert.equal(semOutra.runner.listProviderSwitches()[0].kind, 'mid-task')

  const fixa = createAccountHarness({ mode: 'pinned' })
  await fixa.runner.handleOrchestrationEvent(createSpawnEvent(), createContext())
  await fixa.runner.onAgentJobCompleted({ runId: 'run-1', agentId: 'reviewer-1', error: CLAUDE_LIMIT })
  assert.equal(fixa.picks.length, 0, 'conta escolhida à mão continua fixa')
  assert.equal(fixa.runner.listProviderSwitches()[0].kind, 'mid-task')
})

// ── Limite no turno do próprio orquestrador (22/12/2026) ─────────────────────

/** Turno 2 aberto numa conta, com o resultado do sub-agente já entregue. */
async function createReinvokedTurn({ turnMode = 'chain', ...options } = {}) {
  const harness = createAccountHarness({
    ...options,
    invokeOrchestrator: async (params) => {
      harness.calls.invoke.push(params)
      const accountId = params.accountId ?? 'claude-a'
      return {
        ok: true,
        threadId: `turno-${harness.calls.invoke.length}`,
        account: { accountId: turnMode === 'system' ? null : accountId, label: 'Claude Pessoal', mode: turnMode },
      }
    },
  })
  const context = createContext({ orchestratorModel: CLAUDE_MODEL })
  await harness.runner.handleOrchestrationEvent(createSpawnEvent(), context)
  await harness.runner.onAgentJobCompleted({ runId: 'run-1', agentId: 'reviewer-1', result: 'Sem riscos.' })
  const failTurn = (threadId = 'turno-1', error = CLAUDE_LIMIT) =>
    harness.runner.onOrchestratorTurnError({ runId: 'run-1', threadId, error })
  return { ...harness, failTurn }
}

test('limite no turno do orquestrador: o card pergunta e o aceite refaz só o turno, na outra conta', async () => {
  const { runner, calls, picks, failTurn } = await createReinvokedTurn()

  const waiting = await failTurn()

  assert.equal(waiting.awaitingConfirmation, true)
  assert.deepEqual(picks, [{ cliType: 'claude', exclude: ['claude-a'] }])
  const card = calls.chat.find((event) => event.type === 'provider_switch_request')
  assert.deepEqual(
    [card.kind, card.agentId, card.fromAccountLabel, card.toAccountLabel],
    ['account', 'orquestrador', 'Claude Pessoal', 'Claude Trabalho'],
  )
  assert.equal(calls.invoke.length, 1, 'nada troca antes do sim')

  const accepted = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(accepted.ok, true)
  assert.equal(accepted.outcome, 'accepted')
  assert.equal(calls.invoke.length, 2)
  assert.equal(calls.invoke[1].accountId, 'claude-b')
  assert.equal(calls.invoke[1].prompt, calls.invoke[0].prompt, 'o mesmo pedido, com os resultados')
  assert.match(calls.invoke[1].prompt, /Sem riscos\./)
  assert.equal(calls.invoke[1].run.currentTurn, 2, 'sem gastar outro turno')
  assert.equal(calls.invoke[1].run.turnRetry, 1, 'thread própria para a nova tentativa')
  assert.equal(calls.spawn.length, 1, 'os sub-agentes não rodam de novo')
  assert.equal(runner.getRun('run-1').status, 'running_orchestrator')

  // Um segundo limite, já na outra conta, não volta para a que falhou.
  await failTurn('turno-2')
  assert.deepEqual(picks[1].exclude, ['claude-a', 'claude-b'])
})

test('limite no turno do orquestrador: recusa ou prazo vencido falha a execução com o erro original', async () => {
  for (const settle of [
    (harness) => harness.runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false }),
    async (harness) => {
      harness.advance(11 * 60 * 1000)
      await harness.runner.expirePendingProviderSwitches()
    },
  ]) {
    const harness = await createReinvokedTurn()
    await harness.failTurn()
    await settle(harness)

    const run = harness.runner.getRun('run-1')
    assert.equal(run.status, 'failed')
    assert.ok(run.error.startsWith(CLAUDE_LIMIT), run.error)
    assert.equal(harness.calls.invoke.length, 1)
    const aviso = harness.calls.chat.find((event) => event.type === 'error')
    assert.equal(aviso.sessionId, 'session-codex-1', 'o aviso vai para o balão da resposta')
    assert.equal(aviso.message, run.error)
  }
})

test('erro no turno do orquestrador sem troca possível falha a execução na hora', async () => {
  for (const [options, error] of [
    [{ pick: () => null }, CLAUDE_LIMIT],
    [{ turnMode: 'pinned' }, CLAUDE_LIMIT],
    [{ turnMode: 'system' }, CLAUDE_LIMIT],
    [{}, 'A CLI encerrou com código 1.'],
  ]) {
    const { runner, calls, failTurn } = await createReinvokedTurn(options)
    await failTurn('turno-1', error)

    assert.equal(runner.getRun('run-1').status, 'failed')
    assert.equal(runner.getRun('run-1').error, error)
    assert.equal(calls.chat.filter((event) => event.type === 'error').length, 1)
    assert.equal(runner.listProviderSwitches().length, 0)
  }
})

test('erro repetido, de turno antigo ou de turno que já abriu sub-agente não mexe na execução', async () => {
  const { runner, calls, failTurn } = await createReinvokedTurn()
  assert.equal(await failTurn('turno-0'), null, 'turno antigo')
  await failTurn()
  assert.equal(await failTurn('turno-1', 'A CLI encerrou com código 1.'), null, 'a mesma resposta erra duas vezes')
  assert.equal(runner.getRun('run-1').status, 'running_orchestrator')
  assert.equal(calls.chat.filter((event) => event.type === 'provider_switch_request').length, 1)

  const delegou = await createReinvokedTurn()
  await delegou.runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'tester-1' }), createContext({ runId: 'run-1' }))
  assert.equal(await delegou.failTurn(), null)
  assert.equal(delegou.runner.getRun('run-1').status, 'running_orchestrator')
  assert.equal(delegou.calls.chat.some((event) => event.type === 'error'), false)
})

test('execução que já falhou não é cobrada de novo pela guarda de delegação', async () => {
  const invoked = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invoked.push(params)
      return { ok: true, threadId: `turno-${invoked.length}` }
    },
  })
  const context = createContext({ originalPrompt: 'Use sub-agentes para revisar o projeto.' })
  await runner.checkOrchestratorDoneWithoutSpawn({ threadId: 'thread-codex-1', context })
  assert.equal(invoked.length, 1)

  await runner.onOrchestratorTurnError({ runId: 'run-1', threadId: 'turno-1', error: 'A CLI encerrou com código 1.' })
  // O `done` que o processo ainda pode mandar depois do erro.
  await runner.checkOrchestratorDoneWithoutSpawn({ threadId: 'turno-1', context: { ...context, runId: 'run-1' } })

  assert.equal(runner.getRun('run-1').status, 'failed')
  assert.equal(invoked.length, 1)
})

// ── Teto de custo da execução (16/11/2026) ──────────────────────────────────

function costContext(overrides = {}) {
  return createContext({ limits: { maxCostUsd: 1, maxAgentsPerTurn: 6, maxTotalAgents: 10 }, ...overrides })
}

function createCostHarness() {
  return createSwitchHarness({ validateSpawnAgent: () => choice(CLAUDE_MODEL, 'best-available-model') })
}

test('teto de custo: o motivo escreve o dinheiro como o idioma do app', async (t) => {
  t.after(() => setAppLocale('pt-BR'))
  for (const [locale, motivo] of [
    ['pt-BR', 'O gasto informado desta execução chegou a US$ 1,20, e o teto é US$ 1,00.'],
    ['en', 'The reported spend of this run reached US$ 1.20, and the limit is US$ 1.00.'],
  ]) {
    setAppLocale(locale)
    const { runner } = createCostHarness()
    await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a1' }), costContext())
    runner.recordRunCost({ runId: 'run-1', cost: 1.2 })
    await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a2' }), costContext({ runId: 'run-1' }))
    assert.equal(runner.listProviderSwitches()[0].reason, motivo)
  }
})

test('teto de custo: abaixo dele abre normal; no teto o sub-agente espera a pergunta, uma só por execução', async () => {
  const { runner, calls } = createCostHarness()
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a1' }), costContext())
  assert.equal(calls.spawn.length, 1)

  runner.recordRunCost({ runId: 'run-1', cost: 0.7 })
  runner.recordRunCost({ runId: 'run-1', cost: undefined })
  runner.recordRunCost({ runId: 'run-1', cost: 0.5 })

  const waiting = await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a2' }), costContext({ runId: 'run-1' }))
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a3' }), costContext({ runId: 'run-1' }))

  assert.equal(waiting.awaitingConfirmation, true)
  assert.equal(calls.spawn.length, 1, 'nada abre no teto sem resposta')
  const pendentes = runner.listProviderSwitches()
  assert.equal(pendentes.length, 1, 'uma pergunta por execução')
  assert.equal(pendentes[0].kind, 'cost')
  assert.equal(pendentes[0].spentUsd, 1.2)
  assert.equal(pendentes[0].capUsd, 1)
  assert.equal(pendentes[0].unknownCostCount, 1)

  const accepted = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: true })

  assert.equal(accepted.outcome, 'accepted')
  assert.deepEqual(calls.spawn.map((call) => call.event.agentId), ['a1', 'a2', 'a3'])
  // "Continuar" libera mais um teto: a próxima pergunta vem em US$ 2,20.
  runner.recordRunCost({ runId: 'run-1', cost: 0.9 })
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a4' }), costContext({ runId: 'run-1' }))
  assert.equal(calls.spawn.length, 4)
  // O teto não é troca: não entra no registro de trocas.
  assert.deepEqual(calls.records, [])
})

test('teto de custo: "Parar" falha os que esperavam e os próximos falham sem perguntar de novo', async () => {
  const { runner, calls } = createCostHarness()
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a1' }), costContext())
  runner.recordRunCost({ runId: 'run-1', cost: 1 })
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a2' }), costContext({ runId: 'run-1' }))

  const refused = await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false })

  assert.equal(refused.outcome, 'refused')
  const job = runner.getRun('run-1').agentJobs.find((item) => item.agentId === 'a2')
  assert.equal(job.status, 'error')
  assert.match(job.error, /teto de custo \(US\$ 1,00 de US\$ 1,00\) pela pessoa/)

  const depois = await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a3' }), costContext({ runId: 'run-1' }))
  assert.equal(depois.ok, false)
  assert.equal(runner.listProviderSwitches().length, 0)
  assert.equal(calls.spawn.length, 1)
})

test('teto de custo: "Parar" com motivo vai ao orquestrador e ao registro', async () => {
  const { runner, calls } = createCostHarness()
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a1' }), costContext())
  runner.recordRunCost({ runId: 'run-1', cost: 1 })
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a2' }), costContext({ runId: 'run-1' }))

  await runner.resolveProviderSwitch({ decisionId: 'decision-1', accept: false, reason: 'já basta' })

  const job = runner.getRun('run-1').agentJobs.find((item) => item.agentId === 'a2')
  assert.match(job.error, /teto de custo[\s\S]*Motivo da recusa, escrito pela pessoa: já basta/)
  assert.deepEqual(calls.records.map((record) => [record.kind, record.refusalReason]), [['cost', 'já basta']])
})

test('sem teto configurado, o gasto não segura nenhum sub-agente', async () => {
  const { runner, calls } = createCostHarness()
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a1' }), createContext())
  runner.recordRunCost({ runId: 'run-1', cost: 50 })
  await runner.handleOrchestrationEvent(createSpawnEvent({ agentId: 'a2' }), createContext({ runId: 'run-1' }))
  assert.equal(calls.spawn.length, 2)
  assert.equal(runner.recordRunCost({ threadId: 'thread-desconhecida', cost: 1 }), null, 'resposta fora de execução não conta')
})

test('o código da CLI chega ao fallback do sub-agente: erro que não é da conta não troca de provedor', async () => {
  const { runner, calls } = createSwitchHarness({
    validateSpawnAgent: ({ event }) =>
      /Tarefa original do sub-agente/.test(event.prompt)
        ? choice(CODEX_MODEL, 'provider-fallback', { fallbackFromCliType: 'claude' })
        : choice(CLAUDE_MODEL, 'best-available-model'),
  })
  await runner.handleOrchestrationEvent(createSpawnEvent(), createContext())

  await runner.onAgentJobCompleted({
    runId: 'run-1',
    agentId: 'reviewer-1',
    error: "You're out of extra usage · resets 4:40pm",
    errorCode: 'max_output_tokens',
  })

  assert.equal(runner.listProviderSwitches().length, 0, 'sem pergunta de troca: o código diz que não é limite')
  assert.equal(calls.spawn.length, 1)
  assert.equal(runner.getRun('run-1').agentJobs[0].status, 'error')
})

test('guarda não abre segunda execução quando a pessoa dispensa ferramentas e agentes', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })
  const context = createContext({
    originalPrompt: 'Analise esta frase sem usar ferramentas e sem abrir outros agentes',
  })

  assert.equal(
    runner.shouldGuardOrchestratorDoneWithoutSpawn({ threadId: 'thread-codex-1', context }),
    false,
  )
  await runner.checkOrchestratorDoneWithoutSpawn({ threadId: 'thread-codex-1', context })
  assert.equal(invokeCalls.length, 0)
})

test('guarda reinvoca levando o pedido original e o formato do spawn_agent', async () => {
  const invokeCalls = []
  const runner = createTestRunner({
    invokeOrchestrator: async (params) => {
      invokeCalls.push(params)
      return { ok: true }
    },
  })

  await runner.checkOrchestratorDoneWithoutSpawn({
    threadId: 'thread-codex-1',
    context: createContext({ originalPrompt: 'Crie o arquivo PEDIDO-7' }),
  })

  // A reinvocação abre uma sessão nova: o que não for no prompt, o modelo não sabe.
  assert.match(invokeCalls[0].prompt, /PEDIDO-7/)
  assert.match(invokeCalls[0].prompt, /"type":"spawn_agent"/)
})
