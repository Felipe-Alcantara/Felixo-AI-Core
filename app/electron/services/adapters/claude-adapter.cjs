const { createClaudeOptionArgs } = require('./model-options.cjs')
const {
  parseOrchestrationEvent,
  parseOrchestrationEventFromText,
} = require('./orchestration-events.cjs')

function getSpawnArgs(prompt, context = {}) {
  const args = [
    '--print',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
  ]

  args.push(...createClaudeOptionArgs(context))

  if (context.threadId) {
    args.push('--session-id', context.threadId)
  }

  args.push(prompt)

  return {
    command: 'claude',
    args,
  }
}

function getResumeArgs(prompt, context = {}) {
  const providerSessionId = context.providerSessionId ?? context.threadId

  if (!providerSessionId) {
    return getSpawnArgs(prompt, context)
  }

  return {
    command: 'claude',
    args: [
      '--print',
      '--output-format',
      'stream-json',
      '--verbose',
      '--include-partial-messages',
      ...createClaudeOptionArgs(context),
      '--resume',
      providerSessionId,
      prompt,
    ],
  }
}

function getPersistentSpawnArgs(context = {}) {
  const args = [
    '--print',
    '--input-format',
    'stream-json',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-partial-messages',
  ]

  args.push(...createClaudeOptionArgs(context))

  // "Confirmar ações sensíveis": o pedido de permissão sai no stdout e a resposta volta no stdin.
  if (context.confirmSensitiveActions === true) {
    args.push('--permission-prompt-tool', 'stdio')
  }

  if (context.providerSessionId) {
    args.push('--resume', context.providerSessionId)
  }

  return {
    command: 'claude',
    args,
  }
}

function createPersistentInput(prompt, context = {}) {
  // When reusing an existing process or delivering the prompt after the
  // readyForPrompt handshake, send the user message immediately.
  if (context.isReusingProcess || context.persistentPhase === 'prompt') {
    return {
      input: formatPersistentUserMessage(prompt),
      didStartSession: true,
      didSendPrompt: true,
    }
  }

  // Initial spawn: do NOT send the prompt yet. Claude Code CLI needs time
  // to initialise before it can accept stdin in --input-format stream-json
  // mode. Sending the prompt too early causes a race condition where the
  // data sits in the pipe buffer but Claude CLI ignores it, resulting in
  // the sub-agent starting without a user message. Instead, return an
  // empty write and wait for the session init event (readyForPrompt) to
  // deliver the prompt at the right time.
  return {
    input: '',
    didStartSession: true,
    didSendPrompt: false,
  }
}

function formatPersistentUserMessage(prompt) {
  return `${JSON.stringify({
    type: 'user',
    message: {
      role: 'user',
      content: [
        {
          type: 'text',
          text: prompt,
        },
      ],
    },
  })}\n`
}

function canResume(context = {}) {
  return Boolean(context.providerSessionId || context.threadId)
}

// Ferramenta → título do card, campo que a pessoa precisa ler e tipo no vocabulário do ACP.
const CLAUDE_TOOL_CARDS = {
  Bash: ['O Claude quer rodar um comando', 'command', 'execute'],
  PowerShell: ['O Claude quer rodar um comando', 'command', 'execute'],
  Edit: ['O Claude quer alterar um arquivo', 'file_path', 'edit'],
  Write: ['O Claude quer gravar um arquivo', 'file_path', 'edit'],
  NotebookEdit: ['O Claude quer alterar um notebook', 'notebook_path', 'edit'],
  WebFetch: ['O Claude quer abrir um endereço', 'url', 'fetch'],
}
const CLAUDE_FIELD_LABELS = { command: 'Comando', file_path: 'Arquivo', notebook_path: 'Arquivo', url: 'Endereço' }
const CLAUDE_INPUT_PREVIEW_CHARS = 2000

/** O que a pessoa lê no card. Ferramenta sem campo conhecido (MCP, por exemplo) mostra a entrada inteira. */
function describeToolRequest(toolName, input) {
  const [title, field, kind = 'other'] = CLAUDE_TOOL_CARDS[toolName] ?? [`O Claude quer usar a ferramenta ${toolName}`]
  if (typeof input[field] === 'string') {
    return { title, detail: `${CLAUDE_FIELD_LABELS[field]}: ${input[field]}`, kind }
  }
  const json = JSON.stringify(input)
  const detail = json.length > CLAUDE_INPUT_PREVIEW_CHARS ? `${json.slice(0, CLAUDE_INPUT_PREVIEW_CHARS)}… (cortado)` : json
  return { title, detail, kind }
}

/** O Claude espera resposta para todo `control_request`; sem ela o turno fica parado. */
function parseControlRequest(payload) {
  const request = payload.request ?? {}
  const respond = (response) =>
    `${JSON.stringify({ type: 'control_response', response: { request_id: payload.request_id, ...response } })}\n`

  if (request.subtype !== 'can_use_tool') {
    return {
      type: 'control',
      responseInput: respond({ subtype: 'error', error: 'O Felixo AI Core não atende este pedido.' }),
      notice: { title: 'Pedido do Claude recusado', detail: `O app não atende o pedido ${request.subtype}.` },
    }
  }

  const input = request.input && typeof request.input === 'object' ? request.input : {}
  const deny = (message) => respond({ subtype: 'success', response: { behavior: 'deny', message } })

  // A pergunta de opções espera a escolha, e o card só tem sim e não.
  if (request.tool_name === 'AskUserQuestion') {
    return {
      type: 'control',
      responseInput: deny('O app não mostra perguntas de opções aqui. Faça a pergunta em texto, na resposta.'),
    }
  }

  const refusal = 'A pessoa recusou este pedido no Felixo AI Core.'
  return {
    type: 'control',
    responseInput: respond({ subtype: 'success', response: { behavior: 'allow', updatedInput: input } }),
    permission: {
      ...describeToolRequest(request.tool_name, input),
      denyInput: deny(refusal),
      denyWithReason: (reason) => deny(`${refusal} Motivo: ${reason}`),
    },
  }
}

function parseLine(line) {
  const payload = JSON.parse(line)

  if (payload.type === 'control_request') {
    return parseControlRequest(payload)
  }

  const orchestrationEvent = parseOrchestrationEvent(payload)

  if (orchestrationEvent) {
    if (typeof payload.session_id === 'string') {
      orchestrationEvent.providerSessionId = payload.session_id
    }

    return orchestrationEvent
  }

  if (
    payload.type === 'system' &&
    payload.subtype === 'init' &&
    typeof payload.session_id === 'string'
  ) {
    return {
      type: 'session',
      providerSessionId: payload.session_id,
      readyForPrompt: true,
    }
  }

  if (payload.type === 'assistant' && payload.error) {
    return {
      type: 'error',
      message: extractClaudeAssistantText(payload) ?? 'Claude retornou um erro.',
      // Código da API (`rate_limit`, `billing_error`, `authentication_failed`…): a taxonomia decide por ele.
      ...(typeof payload.error === 'string' ? { failureCode: payload.error } : {}),
    }
  }

  if (payload.type === 'stream_event') {
    return parseStreamEvent(payload.event)
  }

  if (payload.type === 'result') {
    if (payload.is_error) {
      return {
        type: 'error',
        message:
          typeof payload.result === 'string' && payload.result
            ? payload.result
            : 'Claude retornou um erro.',
        providerSessionId:
          typeof payload.session_id === 'string' ? payload.session_id : undefined,
        // Status HTTP do erro da API, quando o Claude informa.
        ...(Number.isInteger(payload.api_error_status) ? { httpStatus: payload.api_error_status } : {}),
      }
    }

    const result = {
      type: 'done',
      cost: payload.total_cost_usd,
      duration: payload.duration_ms,
    }

    if (typeof payload.session_id === 'string') {
      result.providerSessionId = payload.session_id
    }

    return result
  }

  if (payload.type === 'error') {
    return {
      type: 'error',
      message: payload.message ?? 'Claude retornou um erro.',
    }
  }

  return null
}

function extractClaudeAssistantText(payload) {
  const content = payload?.message?.content

  if (!Array.isArray(content)) {
    return null
  }

  const text = content
    .map((block) => (block?.type === 'text' ? block.text : ''))
    .filter((value) => typeof value === 'string' && value.trim())
    .join('\n')
    .trim()

  return text || null
}

function parseStreamEvent(event) {
  if (!event || typeof event !== 'object') {
    return null
  }

  const delta = event.delta

  if (
    event.type === 'content_block_delta' &&
    delta?.type === 'text_delta' &&
    typeof delta.text === 'string'
  ) {
    const orchestrationEvent = parseOrchestrationEventFromText(delta.text)

    if (orchestrationEvent) {
      return orchestrationEvent
    }

    return {
      type: 'text',
      text: delta.text,
    }
  }

  if (
    event.type === 'content_block_start' &&
    event.content_block?.type === 'tool_use'
  ) {
    return {
      type: 'tool_use',
      tool: event.content_block.name ?? 'tool',
      input: JSON.stringify(event.content_block.input ?? {}),
    }
  }

  return null
}

module.exports = {
  canResume,
  createPersistentInput,
  // O Claude Code atual (2.1.332) só emite `system/init` depois da primeira mensagem.
  initFollowsFirstMessage: true,
  getPersistentSpawnArgs,
  getSpawnArgs,
  getResumeArgs,
  parseLine,
}
