// Tipos de modelo e orquestração moram em shared/ (usados pelo canvas e pelo
// chat). Importados para uso local e re-exportados para os imports existentes
// continuarem valendo.
import type {
  Model,
  ModelAvailabilityStatus,
  ModelId,
  OrchestrationCliType,
} from '../shared/types/models'
import type { TerminalOutputEvent } from '../shared/types/terminal-output'

export type {
  CliType,
  Model,
  ModelAvailabilityStatus,
  ModelCapabilityProfile,
  ModelFileSelection,
  ModelId,
  OrchestrationCliType,
  OrchestratorMode,
  OrchestratorSettings,
  ReasoningEffort,
  SkillPrompt,
} from '../shared/types/models'

// O tema deixou de ser da tela de chat e passou a ser do app; o alias fica
// para não quebrar quem já importava daqui.
export type { AppTheme } from '../shared/theme/theme-storage'

export type ProjectNote = {
  id: string
  title: string
  content: string
  projectIds: string[]
  createdAt: string
  updatedAt: string
}

// O evento de saída de terminal mora em shared/; re-exportado para os imports
// existentes continuarem valendo.
export type {
  TerminalOutputEvent,
  TerminalOutputKind,
} from '../shared/types/terminal-output'

export type RawOutputEvent = TerminalOutputEvent

type StreamEventBase = {
  sessionId: string
  threadId?: string
  parentThreadId?: string
  runId?: string
}

export type SpawnAgentStreamEvent = StreamEventBase & {
  type: 'spawn_agent'
  agentId: string
  cliType: OrchestrationCliType
  prompt: string
}

export type AwaitingAgentsStreamEvent = StreamEventBase & {
  type: 'awaiting_agents'
  agentIds: string[]
}

export type FinalAnswerStreamEvent = StreamEventBase & {
  type: 'final_answer'
  content: string
}

export type OrchestrationStatusStreamEvent = StreamEventBase & {
  type: 'orchestration_status'
  runId?: string
  status: OrchestrationRunStatus
}

export type OrchestrationStreamEvent =
  | SpawnAgentStreamEvent
  | AwaitingAgentsStreamEvent
  | FinalAnswerStreamEvent
  | OrchestrationStatusStreamEvent

export type OrchestrationRunStatus =
  | 'waiting_agents'
  | 'running_orchestrator'
  | 'completed'
  | 'failed'

export type OrchestrationAgentJobStatus =
  | 'pending'
  | 'running'
  | 'completed'
  | 'error'

export type OrchestrationAgentJob = {
  agentId: string
  cliType: OrchestrationCliType
  prompt: string
  status: OrchestrationAgentJobStatus
  threadId?: string | null
  result?: string | null
  error?: string | null
  turn?: number
  startedAt?: string | null
  completedAt?: string | null
  createdAt?: string
  updatedAt?: string
}

export type OrchestrationRun = {
  runId: string
  status: OrchestrationRunStatus
  parentThreadId: string
  orchestratorCliType: OrchestrationCliType
  orchestratorModel: Model | null
  originalPrompt: string
  currentTurn: number
  maxTurns: number
  maxAgentsPerTurn: number
  maxTotalAgents: number
  maxRuntimeMinutes: number
  agentJobs: OrchestrationAgentJob[]
  turns: Array<{
    turn: number
    agentIds: string[]
    orchestratorResponse?: string
  }>
  finalAnswer?: string | null
  error?: string | null
  createdAt: string
  updatedAt: string
}

/**
 * Classe de falha decidida no processo principal pela taxonomia única
 * (`electron/services/accounts/failure-taxonomy.cjs`).
 */
export type CliFailureClass =
  | 'limit'
  | 'billing'
  | 'auth'
  | 'network'
  | 'provider'
  | 'timeout'
  | 'cancelled'
  | 'unknown'

/**
 * O que o processo principal anexa a um evento de erro: a classe e o status
 * de disponibilidade que o orquestrador aplicou. O chat não reclassifica o
 * texto.
 */
export type CliErrorFailure = {
  failureClass: CliFailureClass
  availabilityStatus: Extract<ModelAvailabilityStatus, 'limit_reached' | 'no_login'> | null
}

/** Quando o orquestrador pediu a troca: no spawn ou no meio da tarefa. */
/**
 * `account`: mesmo provedor, outra conta da cadeia (limite numa conta no meio da tarefa).
 * `cost`: a execução chegou ao teto de custo; `permission`: a CLI pede permissão (ação sensível).
 */
export type ProviderSwitchDecisionKind = 'initial' | 'mid-task' | 'account' | 'cost' | 'permission'

/** Como uma pergunta de troca de provedor terminou (decidido no main). */
export type ProviderSwitchOutcome =
  | 'accepted'
  | 'refused'
  | 'expired'
  | 'cancelled'
  | 'run_finished'
  | 'superseded'

/**
 * Pergunta do orquestrador antes de rodar um sub-agente em outro provedor
 * (outra conta de cobrança). O processo principal decide e executa; o chat só
 * mostra e devolve a resposta da pessoa.
 */
export type ProviderSwitchRequest = {
  decisionId: string
  kind: ProviderSwitchDecisionKind
  runId: string
  agentId: string
  parentThreadId: string
  sessionId: string
  fromCliType: OrchestrationCliType
  toCliType: OrchestrationCliType
  toModelId: string | null
  toModelName: string | null
  /** Só na troca de conta: rótulos das contas de origem e de destino. */
  fromAccountLabel?: string | null
  toAccountLabel?: string | null
  /** Só no teto de custo: gasto informado, teto e respostas sem custo (US$). */
  spentUsd?: number | null
  capUsd?: number | null
  unknownCostCount?: number | null
  /** Só no pedido de permissão: o que a CLI quer fazer (comando, pasta, motivo). */
  permissionDetail?: string | null
  /** Só na permissão: o que o prazo de 10 min faz (aplica a recomendada segura, senão nega). */
  onTimeout?: 'allow' | 'deny'
  /** Só na permissão: o card pode oferecer "aprovar tudo desta sessão". */
  allowsSession?: boolean
  rule: string | null
  reason: string | null
  requestedAt: string
  expiresAt: string
}

export type ProviderSwitchRequestStreamEvent = ProviderSwitchRequest & {
  type: 'provider_switch_request'
  threadId?: string
}

export type ProviderSwitchResolvedStreamEvent = StreamEventBase & {
  type: 'provider_switch_resolved'
  decisionId: string
  agentId: string
  outcome: ProviderSwitchOutcome
  message: string | null
}

export type ProviderSwitchErrorCode =
  | 'DECISION_NOT_PENDING'
  | 'RUN_FINISHED'
  | 'RUN_FAILED'
  | 'INVALID_PARAMS'

export type ProviderSwitchRespondResult = {
  ok: boolean
  code?: ProviderSwitchErrorCode
  message?: string
  decisionId?: string
  outcome?: ProviderSwitchOutcome
  nextDecisionId?: string
  spawned?: boolean
}

export type StreamEvent =
  | (StreamEventBase & { type: 'text'; text: string; streamItemId?: string })
  | ProviderSwitchRequestStreamEvent
  | ProviderSwitchResolvedStreamEvent
  | (StreamEventBase & { type: 'tool_use'; tool: string; input: string })
  | (StreamEventBase & { type: 'tool_result'; output: string })
  | OrchestrationStreamEvent
  | {
      type: 'done'
      sessionId: string
      threadId?: string
      cost?: number
      duration?: number
      stopped?: boolean
    }
  | (StreamEventBase & {
      type: 'error'
      message: string
      failure?: CliErrorFailure
    })

// O tipo do log do backend mora em shared/; re-exportado para os imports
// existentes continuarem valendo.
export type { QaLogEntry, QaLogEntryInput } from '../shared/types/qa-log'

export type ChatMessage = {
  id: number
  role: 'assistant' | 'user'
  content: string
  attachments?: ContextAttachment[]
  model?: ModelId
  sessionId?: string
  streamItemId?: string
  isStreaming?: boolean
  createdAt: string
}

export type Project = {
  id: string
  name: string
  path: string
  instructions?: string
  docsDirectory?: string
}

export type ContextAttachment = {
  id: string
  name: string
  path?: string
  type: string
  size: number
  isDirectory?: boolean
  previewUrl?: string
  contentPreview?: string
}

export type ChatSession = {
  id: string
  title: string
  messages: ChatMessage[]
  createdAt: string
  updatedAt: string
  /** Excluída da lista: só chega pela busca. */
  archived?: boolean
}

// Os tipos do Felixo System Design moram em shared/ (usados pelo canvas e pelo
// chat); re-exportados aqui para os imports existentes continuarem valendo.
export type {
  SystemDesignConfig,
  SystemDesignConfigChange,
  SystemDesignDeliveredSource,
  SystemDesignGuide,
  SystemDesignGuideInput,
  SystemDesignProject,
  SystemDesignProjectChange,
  SystemDesignSyncRequest,
  SystemDesignSyncResult,
  SystemDesignSyncState,
  SystemDesignDocument,
  SystemDesignDocumentSummary,
} from '../shared/system-design/types'

// Automation types live in shared/ (used by chat and canvas); re-exported here
// so existing chat imports keep working.
export type {
  AutomationScope,
  AutomationDefinition,
} from '../shared/types/automations'

export type GitProjectSummary = {
  projectPath: string
  branch: string | null
  /** Branch remota rastreada ("origin/main"), ou null sem upstream. */
  upstream: string | null
  ahead: number
  behind: number
  /** Há um remoto `origin`, para onde "Publicar branch" envia. */
  hasOrigin: boolean
  /** Merge ou cherry-pick pela metade: o commit leva o stage inteiro. */
  merging: boolean
  statusLines: string[]
  diffStat: string
  recentCommits: string[]
  isClean: boolean
  error?: string
}

/** Um commit do `git:get-log` — see getCommitLog() in git-service.cjs. */
export type GitCommit = {
  hash: string
  shortHash: string
  author: string
  /** ISO 8601 estrito, como o git emite com `--date=iso-strict`. */
  date: string
  subject: string
  /** Descrição (corpo) do commit; vazia quando só há o título. */
  body: string
}

/** Um arquivo de um commit — see getCommitFiles() in git-service.cjs. */
export type GitCommitFile = {
  /** Letra do `--name-status`: A, M, D, R ou C. */
  status: string
  path: string
  /** Nome anterior, em renomeação ou cópia. */
  originalPath: string | null
}

/** Result of `git:read-file` — see readRepoFile() in git-service.cjs. */
export type GitRepoFile = {
  path: string
  size: number
  /** Conteúdo vazio quando `binary` ou `truncated`. */
  content: string
  binary: boolean
  /** Acima do limite de leitura; o conteúdo não veio. */
  truncated: boolean
}

/** Result of `git:get-file-diff` — see getFileDiff() in git-service.cjs. */
export type GitFileDiff = {
  path: string
  untracked: boolean
  diff: string
  /** Passou do limite de leitura; o diff não veio. */
  tooLarge?: boolean
}
