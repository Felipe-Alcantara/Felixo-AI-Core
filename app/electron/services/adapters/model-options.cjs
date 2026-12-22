const { GOOGLE_SEM_CONFIRMACAO } = require('../claude-google-connectors.cjs')

const CODEX_REASONING_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh'])
// Mesma lista de `agent-launch-options.ts` (conferida no `claude --help` 2.1.285).
const CLAUDE_REASONING_EFFORTS = new Set(['low', 'medium', 'high', 'xhigh', 'max'])
const CLAUDE_PERMISSION_MODES = new Set([
  'default',
  'acceptEdits',
  'plan',
  'auto',
  'dontAsk',
  'bypassPermissions',
])
const CLAUDE_PERMISSION_MODE_ENV = 'FELIXO_CLAUDE_PERMISSION_MODE'
const CODEX_FULL_ACCESS_ENV = 'FELIXO_CODEX_FULL_ACCESS'
const GEMINI_FULL_ACCESS_ENV = 'FELIXO_GEMINI_FULL_ACCESS'
const DEFAULT_CLAUDE_PERMISSION_MODE = 'bypassPermissions'
// `coordinatorOnly` é o turno que o app abre sozinho: o orquestrador só responde texto. O Codex não tem
// como limitar a leitura à pasta (o sandbox read-only lê o disco todo), então perde o shell.
const CODEX_COORDINATOR_ARGS = [
  '--config', 'sandbox_mode="read-only"',
  '--config', 'approval_policy="on-request"',
  '--config', 'features.shell_tool=false',
]
// Seletor "Acesso" em "Só leitura": o Claude fica só com as ferramentas de ler arquivo, sem os MCPs da pessoa.
// A web fica de fora porque pede permissão, e nesse nível todo pedido é negado.
const CLAUDE_READ_ONLY_ARGS = ['--tools', 'Read,Glob,Grep', '--strict-mcp-config']
const CODEX_SANDBOX_BY_ACCESS = { project: 'workspace-write', read: 'read-only' }

/**
 * Modo fast do Codex: `service_tier = "priority"` (o Codex rotula o tier como
 * "Fast": mais rápido, mais uso do limite). Só é passado quando pedido — sem
 * o pedido, nada é enviado e vale o que a pessoa tem no `~/.codex/config.toml`.
 */
const CODEX_FAST_SERVICE_TIER = 'priority'

function createCodexServiceTierArgs(context = {}) {
  return context.model?.fastMode === true
    ? ['--config', createTomlStringConfig('service_tier', CODEX_FAST_SERVICE_TIER)]
    : []
}

function createCodexExecOptionArgs(context = {}) {
  const args = []
  const providerModel = getProviderModel(context)
  const reasoningEffort = getReasoningEffort(context, CODEX_REASONING_EFFORTS)

  args.push(...createCodexFullAccessArgs(context))

  if (providerModel) {
    args.push('--model', providerModel)
  }

  if (reasoningEffort) {
    args.push('--config', createTomlStringConfig('model_reasoning_effort', reasoningEffort))
  }

  args.push(...createCodexServiceTierArgs(context))

  return args
}

function createCodexConfigOptionArgs(context = {}) {
  const args = []
  const providerModel = getProviderModel(context)
  const reasoningEffort = getReasoningEffort(context, CODEX_REASONING_EFFORTS)

  if (context.coordinatorOnly === true) {
    args.push(...CODEX_COORDINATOR_ARGS)
  } else if (context.accessLevel === 'read') {
    args.push(...createCodexSandboxArgs('read-only'))
  } else if (context.confirmSensitiveActions === true) {
    // "Confirmar ações sensíveis": o Codex roda na pasta de trabalho e pede
    // aprovação para sair dela (rede, outra pasta, permissão extra). O pedido
    // vai ao chat em vez de ser aprovado sozinho.
    args.push(
      '--config',
      createTomlStringConfig('sandbox_mode', 'workspace-write'),
      '--config',
      createTomlStringConfig('approval_policy', 'on-request'),
    )
  } else if (isCodexFullAccessEnabled(context)) {
    args.push(
      '--config',
      createTomlStringConfig('sandbox_mode', 'danger-full-access'),
      '--config',
      createTomlStringConfig('approval_policy', 'never'),
    )
  }

  if (providerModel) {
    args.push('--config', createTomlStringConfig('model', providerModel))
  }

  if (reasoningEffort) {
    args.push('--config', createTomlStringConfig('model_reasoning_effort', reasoningEffort))
  }

  args.push(...createCodexServiceTierArgs(context))

  return args
}

function createModelOptionArgs(context = {}) {
  const providerModel = getProviderModel(context)

  return providerModel ? ['--model', providerModel] : []
}

function createGeminiFullAccessArgs(context = {}) {
  // Sem `--yolo`, o Gemini ACP pede permissão a cada ferramenta que muda algo.
  if (context.confirmSensitiveActions === true || context.coordinatorOnly === true) return []
  return isGeminiFullAccessEnabled(context) ? ['--yolo'] : []
}

function createClaudeOptionArgs(context = {}) {
  // `--tools` aceita vários valores: fica antes de outra opção, para não engolir o prompt.
  const args = context.coordinatorOnly === true
    ? ['--tools', '', '--strict-mcp-config']
    : context.accessLevel === 'read' ? [...CLAUDE_READ_ONLY_ARGS] : []
  // Sem tela, ninguém confirma um envio pelo Gmail nem uma mudança no Drive ou na Agenda do claude.ai.
  args.push(GOOGLE_SEM_CONFIRMACAO)
  const reasoningEffort = getReasoningEffort(context, CLAUDE_REASONING_EFFORTS)
  const permissionMode = getClaudePermissionMode(context)

  if (permissionMode) {
    args.push('--permission-mode', permissionMode)
  }

  args.push(...createModelOptionArgs(context))

  if (reasoningEffort) {
    args.push('--effort', reasoningEffort)
  }

  return args
}

function getClaudePermissionMode(context = {}) {
  if (context.coordinatorOnly === true) return 'default'
  // No modo que pergunta, o padrão (acesso total) e a variável de ambiente ficam de fora: só vale o que restringe.
  if (context.confirmSensitiveActions === true) {
    return ['acceptEdits', 'plan'].includes(context.claudePermissionMode) ? context.claudePermissionMode : 'default'
  }

  const value = getTrimmedString(
    context.claudePermissionMode ?? process.env[CLAUDE_PERMISSION_MODE_ENV],
  )

  if (value === 'off' || value === 'none') {
    return ''
  }

  return CLAUDE_PERMISSION_MODES.has(value)
    ? value
    : DEFAULT_CLAUDE_PERMISSION_MODE
}

// O que de fato saiu nos argumentos, para o registro da sessão: a variável FELIXO_* também reduz o acesso.
const FULL_ACCESS_ARGS = ['bypassPermissions', '--dangerously-bypass-approvals-and-sandbox', 'sandbox_mode="danger-full-access"', '--yolo']

function describeSpawnAccess(args, context = {}) {
  if (context.coordinatorOnly === true) return 'só coordena'
  if (context.accessLevel === 'read') return 'só leitura'
  if (context.accessLevel === 'project') return 'edita no projeto'
  if (args.some((arg) => FULL_ACCESS_ARGS.includes(arg))) return 'total'
  return context.confirmSensitiveActions === true ? 'pede confirmação' : 'reduzido'
}

function createCodexFullAccessArgs(context = {}) {
  if (context.coordinatorOnly === true) return [...CODEX_COORDINATOR_ARGS]
  // O `codex exec` não pergunta: o que sair do sandbox é negado.
  if (context.accessLevel) return createCodexSandboxArgs(CODEX_SANDBOX_BY_ACCESS[context.accessLevel])

  return isCodexFullAccessEnabled(context)
    ? ['--dangerously-bypass-approvals-and-sandbox']
    : []
}

function createCodexSandboxArgs(sandbox) {
  return [
    '--config', createTomlStringConfig('sandbox_mode', sandbox),
    '--config', createTomlStringConfig('approval_policy', 'never'),
  ]
}

function isCodexFullAccessEnabled(context = {}) {
  return isFullAccessEnabled(context.codexFullAccess, CODEX_FULL_ACCESS_ENV)
}

function isGeminiFullAccessEnabled(context = {}) {
  return isFullAccessEnabled(context.geminiFullAccess, GEMINI_FULL_ACCESS_ENV)
}

function isFullAccessEnabled(contextValue, envKey) {
  const value = getTrimmedString(contextValue ?? process.env[envKey]).toLowerCase()

  return !['0', 'false', 'off', 'no', 'never'].includes(value)
}

function getProviderModel(context = {}) {
  return getTrimmedString(context.model?.providerModel)
}

function getReasoningEffort(context = {}, allowedEfforts) {
  const value = getTrimmedString(context.model?.reasoningEffort)

  return allowedEfforts.has(value) ? value : ''
}

function createTomlStringConfig(key, value) {
  return `${key}="${escapeTomlString(value)}"`
}

function escapeTomlString(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"')
}

function getTrimmedString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

module.exports = {
  CLAUDE_PERMISSION_MODE_ENV,
  CODEX_FULL_ACCESS_ENV,
  GEMINI_FULL_ACCESS_ENV,
  createCodexFullAccessArgs,
  createClaudeOptionArgs,
  createCodexConfigOptionArgs,
  createCodexExecOptionArgs,
  createGeminiFullAccessArgs,
  createModelOptionArgs,
  describeSpawnAccess,
  getClaudePermissionMode,
  isCodexFullAccessEnabled,
  isGeminiFullAccessEnabled,
}
