/**
 * Terminal adapter for Gemini CLI in ACP mode (Agent Client Protocol v1).
 *
 * ACP is a persistent protocol: the CLI stays alive and accepts multiple
 * prompts via stdin.  The handshake is:
 *
 *   1. initialize    →  agentCapabilities response
 *   2. session/new   →  {sessionId} response
 *   3. session/prompt → session/update notifications + final response
 *
 * Sem `authenticate`: o `session/new` entra com o login que a pessoa já escolheu na
 * CLI (chave de API, Vertex ou Google). Mandar um método fixo (`oauth-personal`) abria
 * o login do Google por cima da chave configurada e travava o chat.
 *
 * The IPC persistent flow calls createPersistentInput at three phases:
 *   - 'initial'  →  send initialize (session not started, prompt not sent)
 *   - 'session'  →  send session/new (triggered after initialize succeeds)
 *   - 'prompt'   →  send session/prompt (triggered after session/new returns sessionId)
 *
 * On process reuse ('initial' with isReusingProcess=true) the adapter skips
 * initialize/session/new and sends session/prompt directly.
 *
 * Server-to-client requests (session/request_permission) carry the approve and
 * deny answers; with "Pedir confirmação em ações sensíveis" the persistent
 * session asks the person in the chat, otherwise it approves right away.
 */

const os = require('node:os')

const {
  createGeminiFullAccessArgs,
  createModelOptionArgs,
} = require('./model-options.cjs')
const { appText } = require('../../core/app-locale.cjs')

const PROTOCOL_VERSION = 1

let nextRequestId = 1

function getPersistentSpawnArgs(context = {}) {
  return {
    command: 'gemini',
    args: [
      '--acp',
      ...createGeminiFullAccessArgs(context),
      ...createModelOptionArgs(context),
    ],
  }
}

function createPersistentInput(prompt, context = {}) {
  const { persistentPhase, isReusingProcess, providerSessionId, cwd, mcpServers = [] } = context

  if (isReusingProcess && persistentPhase === 'initial') {
    return {
      input: formatSessionPrompt(providerSessionId, prompt),
      didStartSession: true,
      didSendPrompt: true,
    }
  }

  switch (persistentPhase) {
    case 'session':
      return {
        input: formatJsonRpc('session/new', {
          cwd: cwd || process.env.HOME || os.homedir() || process.cwd(),
          mcpServers,
        }),
        didStartSession: true,
        didSendPrompt: false,
      }

    case 'prompt':
      return {
        input: formatSessionPrompt(providerSessionId, prompt),
        didStartSession: true,
        didSendPrompt: true,
      }

    default:
      return {
        input: formatJsonRpc('initialize', { protocolVersion: PROTOCOL_VERSION }),
        didStartSession: false,
        didSendPrompt: false,
      }
  }
}

function parseLine(line) {
  const payload = JSON.parse(line)

  if (payload.jsonrpc !== '2.0') {
    return null
  }

  if (isServerRequest(payload)) {
    return parseServerRequest(payload)
  }

  if (isNotification(payload)) {
    return parseNotification(payload)
  }

  if (isResponse(payload)) {
    return parseResponse(payload)
  }

  if (isErrorResponse(payload)) {
    const message = payload.error.message ?? 'Gemini ACP retornou um erro.'
    return {
      type: 'error',
      // Sem `authenticate`, quem nunca entrou chega aqui: diga onde entrar.
      message: payload.error.code === -32000
        ? appText(`O Gemini pede login. Abra um terminal do Gemini no app, entre na conta (ou cadastre a chave de API) e mande de novo. Resposta da CLI: ${message}`, `Gemini asks you to sign in. Open a Gemini terminal in the app, sign in to the account (or add the API key) and send again. CLI response: ${message}`)
        : message,
      // No ACP do Gemini, o `code` é o status HTTP do pedido (429, 401…) ou -32000 (login).
      ...(Number.isInteger(payload.error.code) ? { failureCode: payload.error.code } : {}),
    }
  }

  return null
}

function parseNotification(payload) {
  if (payload.method === 'session/update') {
    const update = payload.params?.update
    if (update?.sessionUpdate === 'agent_message_chunk' && update?.content?.type === 'text') {
      return { type: 'text', text: update.content.text }
    }
    return null
  }

  return null
}

function parseServerRequest(payload) {
  if (payload.method === 'session/request_permission') {
    const options = payload.params?.options ?? []
    const allowOption = options.find((o) => o.kind === 'allow_once') ?? options[0]
    // ACP real: a opção traz `optionId` (conferido no bundle do Gemini); `id` é a fixture antiga.
    const optionId = allowOption?.optionId ?? allowOption?.id ?? 'proceed_once'
    // ACP chama de `reject_once`; a fixture antiga do Gemini usa `deny`. Nunca `reject_always`.
    const rejectOption = options.find((o) => o.kind === 'reject_once' || o.kind === 'deny')
    const toolCall = payload.params?.toolCall ?? {}
    return {
      type: 'control',
      responseInput: formatResponse(payload.id, { outcome: { outcome: 'selected', optionId } }),
      // Com "Confirmar ações sensíveis", a sessão persistente pergunta no chat.
      permission: {
        title: typeof toolCall.title === 'string' && toolCall.title.trim()
          ? `O Gemini pede permissão: ${toolCall.title.trim()}`
          : 'O Gemini pede permissão para usar uma ferramenta',
        detail: typeof toolCall.kind === 'string' ? `Tipo: ${toolCall.kind}` : null,
        kind: typeof toolCall.kind === 'string' ? toolCall.kind : null,
        denyInput: rejectOption
          ? formatResponse(payload.id, { outcome: { outcome: 'selected', optionId: rejectOption.optionId ?? rejectOption.id } })
          : formatResponse(payload.id, { outcome: { outcome: 'cancelled' } }),
      },
    }
  }

  return null
}

function parseResponse(payload) {
  const result = payload.result

  if (result?.agentCapabilities !== undefined) {
    return { type: 'control', readyForSession: true }
  }

  if (result?.sessionId) {
    return {
      type: 'session',
      providerSessionId: result.sessionId,
      readyForPrompt: true,
    }
  }

  if (result?.stopReason !== undefined) {
    return { type: 'done' }
  }

  return null
}

// O ACP não volta pelo ID, e não chame `session/load`: medido em 22/12/2026, na 0.57 e na 0.62 ele
// recusa a conversa e, na segunda tentativa, apaga o histórico dela do disco. A 0.74.1 carrega, mas
// reenvia a conversa em `session/update`, que teria de ser filtrada. O histórico vai no pedido.
function canResume() {
  return false
}

function getSpawnArgs(prompt, context = {}) {
  return {
    command: 'gemini',
    args: [
      ...createModelOptionArgs(context),
      '--prompt',
      prompt,
      '--output-format',
      'stream-json',
      '--skip-trust',
    ],
  }
}

function formatSessionPrompt(sessionId, prompt) {
  return formatJsonRpc('session/prompt', {
    sessionId,
    prompt: [{ type: 'text', text: prompt }],
  })
}

function formatJsonRpc(method, params) {
  const id = nextRequestId++
  return `${JSON.stringify({ jsonrpc: '2.0', method, id, params })}\n`
}

function formatResponse(id, result) {
  return `${JSON.stringify({ jsonrpc: '2.0', id, result })}\n`
}

function isNotification(payload) {
  return typeof payload.method === 'string' && payload.id === undefined
}

function isServerRequest(payload) {
  return typeof payload.method === 'string' && payload.id !== undefined && payload.result === undefined
}

function isResponse(payload) {
  return payload.id !== undefined && payload.result !== undefined && payload.method === undefined
}

function isErrorResponse(payload) {
  return payload.id !== undefined && payload.error !== undefined
}

function resetRequestId() {
  nextRequestId = 1
}

module.exports = {
  canResume,
  createPersistentInput,
  getPersistentSpawnArgs,
  getSpawnArgs,
  parseLine,
  resetRequestId,
}
