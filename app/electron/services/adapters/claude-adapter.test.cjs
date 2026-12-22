require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const adapter = require('./claude-adapter.cjs')
const { GOOGLE_SEM_CONFIRMACAO } = require('../claude-google-connectors.cjs')

test('claude adapter pins first run to provided thread session id', () => {
  const spawnArgs = adapter.getSpawnArgs('Oi', {
    threadId: '00000000-0000-4000-8000-000000000001',
  })

  assert.equal(spawnArgs.command, 'claude')
  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'bypassPermissions',
    '--session-id',
    '00000000-0000-4000-8000-000000000001',
    'Oi',
  ])
})

test('claude adapter passes provider model and effort when configured', () => {
  const spawnArgs = adapter.getSpawnArgs('Oi', {
    model: {
      providerModel: 'claude-sonnet-4-5',
      reasoningEffort: 'high',
    },
    threadId: '00000000-0000-4000-8000-000000000001',
  })

  assert.equal(spawnArgs.command, 'claude')
  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'bypassPermissions',
    '--model',
    'claude-sonnet-4-5',
    '--effort',
    'high',
    '--session-id',
    '00000000-0000-4000-8000-000000000001',
    'Oi',
  ])
})

test('claude adapter aceita todos os níveis do claude --help 2.1.285, inclusive xhigh', () => {
  for (const reasoningEffort of ['low', 'medium', 'high', 'xhigh', 'max']) {
    const { args } = adapter.getSpawnArgs('Oi', {
      model: { providerModel: 'opus', reasoningEffort },
      threadId: '00000000-0000-4000-8000-000000000001',
    })
    const index = args.indexOf('--effort')
    assert.notEqual(index, -1, reasoningEffort)
    assert.equal(args[index + 1], reasoningEffort)
  }
  // Nível que a CLI não conhece não vira argumento.
  const { args } = adapter.getSpawnArgs('Oi', {
    model: { providerModel: 'opus', reasoningEffort: 'ultra' },
    threadId: '00000000-0000-4000-8000-000000000001',
  })
  assert.equal(args.includes('--effort'), false)
})

test('claude adapter resumes an existing provider session', () => {
  const spawnArgs = adapter.getResumeArgs('Continua', {
    providerSessionId: '00000000-0000-4000-8000-000000000001',
  })

  assert.equal(spawnArgs.command, 'claude')
  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'bypassPermissions',
    '--resume',
    '00000000-0000-4000-8000-000000000001',
    'Continua',
  ])
})

test('claude adapter starts a persistent stream-json process without pinning session id', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs({
    threadId: '00000000-0000-4000-8000-000000000001',
  })

  assert.equal(spawnArgs.command, 'claude')
  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'bypassPermissions',
  ])
})

test('claude adapter resumes a persistent process when providerSessionId is set', () => {
  const spawnArgs = adapter.getPersistentSpawnArgs({
    threadId: '00000000-0000-4000-8000-000000000001',
    providerSessionId: '00000000-0000-4000-8000-000000000002',
  })

  assert.equal(spawnArgs.command, 'claude')
  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'bypassPermissions',
    '--resume',
    '00000000-0000-4000-8000-000000000002',
  ])
})

test('claude adapter allows permission mode override from context', () => {
  const spawnArgs = adapter.getSpawnArgs('Planeja', {
    claudePermissionMode: 'plan',
  })

  assert.deepEqual(spawnArgs.args, [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
    GOOGLE_SEM_CONFIRMACAO,
    '--permission-mode',
    'plan',
    'Planeja',
  ])
})

test('claude adapter allows permission mode override from environment', () => {
  const previousValue = process.env.FELIXO_CLAUDE_PERMISSION_MODE
  process.env.FELIXO_CLAUDE_PERMISSION_MODE = 'auto'

  try {
    const spawnArgs = adapter.getSpawnArgs('Automatiza')

    assert.deepEqual(spawnArgs.args, [
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      GOOGLE_SEM_CONFIRMACAO,
      '--permission-mode',
      'auto',
      'Automatiza',
    ])
  } finally {
    if (previousValue === undefined) {
      delete process.env.FELIXO_CLAUDE_PERMISSION_MODE
    } else {
      process.env.FELIXO_CLAUDE_PERMISSION_MODE = previousValue
    }
  }
})

// Contrato medido com o Claude Code 2.1.355 em `--permission-prompt-tool stdio`, contra um modelo falso local.
const canUseTool = (tool_name, input) =>
  adapter.parseLine(JSON.stringify({ type: 'control_request', request_id: 'req-1', request: { subtype: 'can_use_tool', tool_name, input } }))
const controle = (linha) => JSON.parse(linha).response

test('claude 2.1.355: can_use_tool vira pedido com sim e não no formato control_response', () => {
  const input = { command: 'rm -rf build', description: 'limpa' }
  const event = canUseTool('Bash', input)
  assert.equal(event.type, 'control')
  assert.deepEqual(controle(event.responseInput), { request_id: 'req-1', subtype: 'success', response: { behavior: 'allow', updatedInput: input } })
  assert.equal(event.permission.title, 'O Claude quer rodar um comando')
  assert.equal(event.permission.detail, 'Comando: rm -rf build')
  assert.equal(controle(event.permission.denyInput).response.behavior, 'deny')
  assert.match(controle(event.permission.denyWithReason('não apague')).response.message, /Motivo: não apague$/)

  // Ferramenta sem campo conhecido (MCP) mostra a entrada inteira: a pessoa precisa ver o que vai sair.
  const envio = canUseTool('mcp__zap__send', { url: 'http://x', text: 'oi' })
  assert.match(envio.permission.detail, /"text":"oi"/)
})

test('claude 2.1.355: pergunta de opções e pedido desconhecido têm resposta na hora, sem card', () => {
  const pergunta = canUseTool('AskUserQuestion', { questions: [] })
  assert.equal(controle(pergunta.responseInput).response.behavior, 'deny')
  assert.equal(pergunta.permission, undefined)

  const outro = adapter.parseLine(JSON.stringify({ type: 'control_request', request_id: 'req-2', request: { subtype: 'hook_callback' } }))
  assert.equal(controle(outro.responseInput).subtype, 'error')
  assert.equal(controle(outro.responseInput).request_id, 'req-2')
  assert.ok(outro.notice)
})

test('claude: a confirmação abre o processo em default com --permission-prompt-tool stdio; sem ela, nada muda', () => {
  const comConfirmacao = adapter.getPersistentSpawnArgs({ confirmSensitiveActions: true, claudePermissionMode: 'bypassPermissions' }).args
  assert.equal(comConfirmacao[comConfirmacao.indexOf('--permission-mode') + 1], 'default')
  assert.equal(comConfirmacao[comConfirmacao.indexOf('--permission-prompt-tool') + 1], 'stdio')

  const semConfirmacao = adapter.getPersistentSpawnArgs({}).args
  assert.equal(semConfirmacao[semConfirmacao.indexOf('--permission-mode') + 1], 'bypassPermissions')
  assert.equal(semConfirmacao.includes('--permission-prompt-tool'), false)
})

test('claude adapter sends persistent input on initial spawn', () => {
  const result = adapter.createPersistentInput('Oi', { persistentPhase: 'initial' })

  assert.equal(JSON.parse(result.input).message.content[0].text, 'Oi')
  assert.equal(result.didSendPrompt, true)
  assert.equal(result.didStartSession, true)
})

test('claude adapter sends persistent input when reusing process', () => {
  const result = adapter.createPersistentInput('Oi', { isReusingProcess: true })
  const payload = JSON.parse(result.input.trim())

  assert.deepEqual(payload, {
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'text', text: 'Oi' }],
    },
  })
  assert.equal(result.input.endsWith('\n'), true)
  assert.equal(result.didSendPrompt, true)
  assert.equal(result.didStartSession, true)
})

test('claude adapter sends persistent input on prompt phase', () => {
  const result = adapter.createPersistentInput('Oi', { persistentPhase: 'prompt' })
  const payload = JSON.parse(result.input.trim())

  assert.deepEqual(payload, {
    type: 'user',
    message: {
      role: 'user',
      content: [{ type: 'text', text: 'Oi' }],
    },
  })
  assert.equal(result.input.endsWith('\n'), true)
  assert.equal(result.didSendPrompt, true)
})

test('claude adapter can resume from provider or pinned thread session id', () => {
  assert.equal(
    adapter.canResume({
      providerSessionId: '00000000-0000-4000-8000-000000000001',
    }),
    true,
  )
  assert.equal(
    adapter.canResume({
      threadId: '00000000-0000-4000-8000-000000000002',
    }),
    true,
  )
  assert.equal(adapter.canResume({}), false)
})

test('claude adapter parses text deltas', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        delta: {
          type: 'text_delta',
          text: 'Hello',
        },
      },
    }),
  )

  assert.deepEqual(event, {
    type: 'text',
    text: 'Hello',
  })
})

test('claude adapter parses orchestration spawn_agent events', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'spawn_agent',
      agentId: 'reviewer-1',
      cliType: 'codex',
      prompt: 'Revise as alteracoes.',
    }),
  )

  assert.deepEqual(event, {
    type: 'spawn_agent',
    agentId: 'reviewer-1',
    cliType: 'codex',
    prompt: 'Revise as alteracoes.',
  })
})

test('claude adapter parses orchestration awaiting_agents events', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'awaiting_agents',
      agentIds: ['reviewer-1', 'researcher-2'],
    }),
  )

  assert.deepEqual(event, {
    type: 'awaiting_agents',
    agentIds: ['reviewer-1', 'researcher-2'],
  })
})

test('claude adapter parses orchestration final_answer events', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'final_answer',
      content: 'Fluxo concluido.',
    }),
  )

  assert.deepEqual(event, {
    type: 'final_answer',
    content: 'Fluxo concluido.',
  })
})

test('claude adapter parses orchestration events embedded as assistant JSON text', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'stream_event',
      event: {
        type: 'content_block_delta',
        delta: {
          type: 'text_delta',
          text: '{"type":"final_answer","content":"Fluxo concluido."}',
        },
      },
    }),
  )

  assert.deepEqual(event, {
    type: 'final_answer',
    content: 'Fluxo concluido.',
  })
})

test('claude adapter parses session metadata', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'system',
      subtype: 'init',
      session_id: '00000000-0000-4000-8000-000000000001',
    }),
  )

  assert.deepEqual(event, {
    type: 'session',
    providerSessionId: '00000000-0000-4000-8000-000000000001',
    readyForPrompt: true,
  })
})

test('claude adapter ignores non-init system status as session metadata', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'system',
      subtype: 'status',
      status: 'requesting',
      session_id: '00000000-0000-4000-8000-000000000001',
    }),
  )

  assert.equal(event, null)
})

test('claude adapter parses result metadata', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'result',
      total_cost_usd: 0.01,
      duration_ms: 1200,
    }),
  )

  assert.deepEqual(event, {
    type: 'done',
    cost: 0.01,
    duration: 1200,
  })
})

test('claude adapter parses assistant rate-limit payload as error', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'assistant',
      error: 'rate_limit',
      message: {
        content: [
          {
            type: 'text',
            text: "You're out of extra usage · resets 1:20pm (America/Sao_Paulo)",
          },
        ],
      },
      session_id: '00000000-0000-4000-8000-000000000001',
    }),
  )

  assert.deepEqual(event, {
    type: 'error',
    message: "You're out of extra usage · resets 1:20pm (America/Sao_Paulo)",
    failureCode: 'rate_limit',
  })
})

test('claude adapter parses error result metadata as error', () => {
  const event = adapter.parseLine(
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: true,
      api_error_status: 429,
      result: "You're out of extra usage · resets 1:20pm (America/Sao_Paulo)",
      session_id: '00000000-0000-4000-8000-000000000001',
    }),
  )

  assert.deepEqual(event, {
    type: 'error',
    message: "You're out of extra usage · resets 1:20pm (America/Sao_Paulo)",
    providerSessionId: '00000000-0000-4000-8000-000000000001',
    httpStatus: 429,
  })
})

test('claude adapter sem ferramentas não deixa o --tools engolir o prompt', () => {
  const context = { coordinatorOnly: true, threadId: 'thread-1' }

  for (const { args } of [adapter.getSpawnArgs('Coordene', context), adapter.getPersistentSpawnArgs(context)]) {
    assert.equal(args.includes('bypassPermissions'), false)
    assert.deepEqual(args.slice(args.indexOf('--tools'), args.indexOf('--tools') + 3), ['--tools', '', '--strict-mcp-config'])
  }
  assert.equal(adapter.getSpawnArgs('Coordene', context).args.at(-1), 'Coordene')
})
