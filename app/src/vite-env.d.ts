/// <reference types="vite/client" />

import type { DirectoryEntry } from './features/canvas/components/tools/folder-view'
import type { AgentDailySummaryData } from './features/canvas/services/agent-daily-summary'
import type { AgentSchedule, AgentScheduleNotice } from './features/canvas/services/agent-schedule'
import type { N8nActionResult, N8nExecutionsResult, N8nFailure, N8nProgress, N8nStatus } from './features/settings/topicos/n8n-types'
import type {
  AutomationDefinition,
  GitCommit,
  GitFileDiff,
  GitProjectSummary,
  GitCommitFile,
  GitRepoFile,
  ChatSession,
  Model,
  OrchestratorSettings,
  OrchestrationRun,
  Project,
  ProjectNote,
  OrchestrationStreamEvent,
  ProviderSwitchRequest,
  ProviderSwitchRespondResult,
  QaLogEntry,
  QaLogEntryInput,
  StreamEvent,
  SystemDesignConfig,
  SystemDesignConfigChange,
  SystemDesignDocument,
  SystemDesignDocumentSummary,
  SystemDesignProject,
  SystemDesignProjectChange,
  SystemDesignSyncRequest,
  SystemDesignSyncResult,
  TerminalOutputEvent,
} from './features/chat/types'
import type { PromptInsertionMetadata } from './features/shared/types/prompt-insertion'
import type {
  AgentKind,
  AgentPermissions,
  CanvasAgentBrowserRequest,
  CanvasAgentWebpageActRequest,
  CanvasAgentWebpageActSession,
  CanvasAgentWebpageInspectRequest,
  CanvasAgentQuestion,
  CanvasAgentReview,
  CanvasAgentLaunchRequest,
  CanvasAgentScriptRequest,
  UserScript,
  UserScriptRun,
  CanvasRoutine,
  CanvasRoutineRequest,
  CanvasSystemChange,
  CanvasSystemRequest,
  CanvasGithubRequest,
  CanvasAgentLaunchTask,
  CanvasImageArtifact,
  CanvasMediaArtifact,
  CanvasNodeData,
  CanvasAgentInputRequest,
  FetchAllActionResult,
  FetchAllAgentRequest,
  FetchAllPlan,
  FetchAllProgress,
  FetchAllScanScope,
  FetchAllSettings,
} from './features/canvas/types'
import type {
  CliAccount,
  CliAccountAuthKind,
  CliAccountRemoveOptions,
  CliAccountRemoveResult,
} from './features/shared/types/cli-accounts'
import type { AccountChainBridge } from './features/shared/types/account-chain'
import type { CloudSessionBridge } from './features/shared/types/cloud-session'
import type { ClaudeApiBridge } from './features/shared/types/claude-api'
import type { PhoneSessionsBridge } from './features/shared/types/phone-sessions'
import type { CliPluginsBridge } from './features/shared/types/cli-plugins'
import type { AndroidDeviceBridge } from './features/shared/types/android-device'
import type { ExternalOpenFailure } from './features/shared/links/link-open-failure'
import type { GpuPreference, GpuPreferenceStatus } from './features/shared/graphics/gpu-preference'
import type { HardwareProfile } from './features/shared/performance/performance-suggestion'
import type { PromptInsertionMetadata } from './features/shared/types/prompt-insertion'
import type { ClaudeCostHistoryResult } from './features/shared/agent-usage/claude-cost'
import type { UsageStatsResult } from './features/shared/agent-usage/usage-stats'
import type { AiPricingResult } from './features/shared/agent-usage/ai-pricing'
import type {
  ClaudeConfigOption,
  ClaudeTerminalDefaultsChange,
  ClaudeTerminalDefaultsState,
} from './features/shared/types/claude-terminal-defaults'
import type {
  AgentUsageAccount,
  AgentUsageSessionBatch,
  ExternalClaudeSession,
  AgentUsageSessionReading,
  AgentUsageDashboard,
  AgentUsageProgress,
  ClaudeStatuslineState,
  AgentUsageMutationResult,
} from './features/shared/agent-usage/agent-usage'
import type {
  NotionCachedTasksResult,
  NotionConnection,
  NotionDatabaseResult,
  NotionListResult,
  NotionSchemaProperty,
  NotionTask,
  NotionTaskContentResult,
  NotionTasksResult,
} from './features/shared/types/notion'

type DetectedRepo = { name: string; path: string }

type PersistedCanvasEdge = {
  id: string
  source: string
  target: string
  createdAt?: string
  updatedAt?: string
}

type PersistedCanvasNode = {
  id: string
  type:
    | 'terminal'
    | 'note'
    | 'group'
    | 'file'
    | 'webpage'
    | 'notionTasks'
    | 'n8nExecutions'
    | 'drawing'
    | 'excalidrawDrawing'
    | 'diagram'
    | 'cloud-session'
    | 'claude-api'
    | 'phone-session'
  parentId?: string | null
  position: { x: number; y: number }
  width?: number | null
  height?: number | null
  data: Record<string, unknown>
  createdAt?: string
  updatedAt?: string
}
type CanvasSkill = {
  id: string
  name: string
  description: string
  /** Absolute path to the skill file the agent should read/use. */
  path: string
}
type AgentModelCatalog = Record<
  string,
  {
    models?: string[]
    labels?: Record<string, string>
    effortLevels?: Record<string, string[]>
    discoveredAt?: string
  }
> & { discoveredAt?: string }
type AgentModelStatus = {
  origem: 'descoberta' | 'cache' | 'fixa'
  motivo: string | null
  discoveredAt: string | null
}

type CliStreamEvent = StreamEvent | OrchestrationStreamEvent

/** Mesma forma de `src/features/chat/services/chat-account.ts`. */
type ChatAccountSelection =
  | { mode: 'system' }
  | { mode: 'chain' }
  | { mode: 'pinned'; accountId: string }

/** Diagnóstico da CLI `notion-tasks` (ver electron/services/notion-agent-env.cjs). `installed: null` = existe, mas não rodou. */
type NotionCliStatus = {
  installed: boolean | null
  activeProfile: string | null
  version: string | null
  minVersion: string
  outdated: boolean
  installHint: string
}

type CliInvokeResult = {
  ok: boolean
  message?: string
}

type TerminalLogChunk = TerminalOutputEvent & {
  id: number
  createdAt: string
}

type TerminalLogSession = {
  sessionId: string
  parentThreadId?: string
  chunks: TerminalLogChunk[]
  status: 'running' | 'completed' | 'error' | 'stopped'
  startedAt: string
  updatedAt: string
  outputSize: number
  totalChunkCount: number
  droppedChunkCount: number
  visibleChars: number
  historyAvailable: boolean
  /** O teto do arquivo da execução já descartou o começo desta sessão. */
  historyTruncated?: boolean
  startMetadata?: TerminalOutputEvent['metadata']
}

type TerminalLogsResult = CliInvokeResult & {
  sessions?: TerminalLogSession[]
}

type OpeniaInterface = {
  key: string
  name: string
  description: string
  ecosystem: string
  command: string
  homepage: string
  modelPrefix: string
  supportsModelSelection: boolean
  modelSelection: 'automatic' | 'inside'
  supportsSubscription: boolean
  isCodeAgent: boolean
  emoji: string
}

type OpeniaModel = {
  id: string
  vendor: string
  name: string
  completionPrice: number
  created?: number
  expirationDate?: string
}

/** Modelo do catálogo PÚBLICO do OpenRouter com saída de imagem (o Openia não informa capacidade). */
type OpeniaImageModel = {
  id: string
  vendor: string
  name: string
  inputModalities: string[]
  outputModalities: string[]
}

/** Preço da imagem gerada, segundo os fornecedores do modelo no OpenRouter: por imagem ou por token de imagem. */
type OpeniaImagePricing = { unit: 'image' | 'token'; minUsd: number; maxUsd: number }

type OpeniaImageState = 'pending' | 'success' | 'error' | 'cancelled' | 'unknown'

/** Resultado de uma geração: artefatos já gravados, ou um código fixo com mensagem fixa (nunca texto do filho). */
type OpeniaImageResult =
  | { ok: true; requestId: string; state: 'success'; artifacts: CanvasImageArtifact[] }
  | { ok: false; requestId?: string; state?: OpeniaImageState; code: string; message: string }

type SaveAttachmentResult = CliInvokeResult & {
  filePath?: string
  fileName?: string
  type?: string
  size?: number
}

type ReadImageAttachmentResult = CliInvokeResult & {
  dataUrl?: string
  type?: string
  size?: number
}

type PickImageResult = CliInvokeResult &
  Partial<CanvasImageArtifact> & {
    canceled?: boolean
    type?: string
  }

type SaveGeneratedImageResult = CliInvokeResult & {
  artifact?: CanvasImageArtifact
} & Partial<CanvasImageArtifact>

type PickedContextAttachment = {
  id: string
  name: string
  path: string
  type: string
  size: number
  isDirectory?: boolean
}

type PickContextResult = CliInvokeResult & {
  canceled?: boolean
  attachments?: PickedContextAttachment[]
}

/** Andamento da instalação automática das CLIs de IA. */
type CliSetupStatus = {
  state: 'disabled' | 'idle' | 'checking' | 'installing' | 'done' | 'error'
  message: string
  updatedAt: string
  clis?: Array<{
    id: string
    name: string
    state: 'present' | 'pending' | 'installing' | 'installed' | 'failed' | 'skipped' | 'deferred'
    message?: string
  }>
  /** O que mudou de versão na rodada, na cópia do app ou no npm global do sistema. */
  updates?: Array<{
    id: string
    name: string
    scope: 'app' | 'sistema'
    from: string | null
    to: string
  }>
}

type UpdateStatus = {
  state:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'available'
    | 'downloading'
    | 'downloaded'
    | 'error'
  message: string
  updatedAt: string
  reason?: string
  version?: string
  progress?: number
  /** A atualização baixa sozinha? Falso: ela espera o "Baixar agora" das Configurações. */
  autoDownload?: boolean
  /** Fim da última verificação que chegou ao servidor (ISO); não muda quando a verificação falha. */
  lastCheckedAt?: string
}

type CliOrchestrationStatusResult = CliInvokeResult & {
  run?: OrchestrationRun
  runs?: OrchestrationRun[]
}

type OfficialCliCatalogItem = {
  id: string
  name: string
  provider: string
  command: string
  detected: boolean
  version?: string | null
  minimumVersion?: string | null
  outdated?: boolean
  path?: string | null
  error?: string | null
  installCommand: string
  loginCommand: string
  statusCommand?: string
  switchAccountCommand?: string
  supportsAccountSwitch?: boolean
  isLauncher?: boolean
  sourceOfTruth?: string
  modelSelection?: string
  installRequiresConfirmation?: boolean
  installUrl: string
  authUrl: string
  models: Model[]
}

type OfficialCliCatalogResult = CliInvokeResult & {
  clis?: OfficialCliCatalogItem[]
}

type OfficialCliInstallResult = CliInvokeResult & {
  cli?: OfficialCliCatalogItem
  models?: Model[]
  requiresConfirmation?: boolean
  /** True quando o pip recusou por PEP 668 e a instalação repetiu sozinha com --break-system-packages. */
  retriedWithBreakSystemPackages?: boolean
  /** Quantas vezes a instalação foi repetida sozinha porque a conexão falhou. */
  networkRetries?: number
  stdout?: string
  stderr?: string
}

type OfficialCliLoginResult = CliInvokeResult & {
  command?: string
  args?: string[]
  manualCommand?: string
}

/**
 * Identidade só aparece quando a própria CLI a imprime. Campo ausente
 * significa "a CLI não informa", nunca "não há conta".
 */
type OfficialCliAccountStatusResult = CliInvokeResult & {
  authStatus?: 'logged_in' | 'logged_out' | 'unknown'
  method?: string
  account?: string
  plan?: string
  organization?: string
  statusCommand?: string
  /** Saída da CLI já redigida no processo principal. */
  output?: string
}

/** Terminal vivo que roda a CLI cuja conta será trocada. */
type OfficialCliAccountSession = {
  sessionId: string
  elementId: string | null
  cwd: string
  startedAt: number | null
}

type OfficialCliAccountSessionsResult = CliInvokeResult & {
  sessions?: OfficialCliAccountSession[]
}

type OfficialCliSwitchAccountResult = OfficialCliLoginResult & {
  /** A troca foi recusada por falta de confirmação explícita. */
  requiresConfirmation?: boolean
  /** O logout foi executado; a conta anterior já não está autenticada. */
  loggedOut?: boolean
}

/** Política de automação do tutorial, decidida no main (`electron/core/onboarding-automation.cjs`). */
type OnboardingAutomation = {
  autoOpen: boolean
  reason: 'produto' | 'devtools' | 'devtools-opt-in'
}

/** Leitura do estado do tutorial; linha corrompida vem com `corrupted: true`, revisão 0 e `value: null`. */
type OnboardingReadResult =
  | {
      ok: true
      revision: number
      value: unknown
      corrupted: boolean
      /** Versão do app: só contexto gravado, nunca decide nada. */
      appVersion: string | null
      automation: OnboardingAutomation
    }
  | { ok: false; message: string }

/** Compare-and-set: `applied: false` traz o valor atual para o evento ser reaplicado sobre ele. */
type OnboardingWriteResult =
  | { ok: true; applied: true; revision: number }
  | { ok: true; applied: false; revision: number; value: unknown; corrupted: boolean }
  | { ok: false; message: string }

type PtyHostStatus = {
  ok: boolean
  message?: string
  enabled?: boolean
  /** Quanto a cópia fora da pasta de instalação ocupa. */
  sizeBytes?: number
  progress?: { done: number; total: number } | null
  problem?: string
  /** Terminais abertos no serviço agora. */
  sessions?: number
}

declare global {
  interface Window {
    felixo?: {
      platform: string
      versions: {
        chrome?: string
        electron?: string
        node?: string
      }
      devtools?: {
        capturePage: () => Promise<string>
        mainEval: (expression: string) => Promise<unknown>
        /** True only in the isolated interaction smoke; no real CLI is spawned. */
        mockPty?: boolean
        /** `FELIXO_DEVTOOLS_ONBOARDING=1`: a automação quer ver a primeira abertura. */
        onboarding?: boolean
      }
      windowFocus?: {
        onChange: (callback: (focused: boolean) => void) => () => void
      }
      /** Zoom da janela do app (Ctrl+=/−/0): 1 sem zoom. Converte DIP da janela em pixels CSS. */
      windowZoom?: {
        getFactor: () => number
        /** Um passo para cima, para baixo ou volta a 100%; o main grava o valor. */
        apply: (action: 'in' | 'out' | 'reset') => void
      }
      /** Tela cheia da janela principal: sem barra de tarefas, título nem menu. */
      windowFullScreen?: {
        get: () => Promise<boolean>
        toggle: () => void
        onChanged: (callback: (cheia: boolean) => void) => () => void
      }
      /** Aviso de um link que não abriu (`external-links:open-failed`). */
      externalLinks?: {
        onOpenFailed: (callback: (failure: ExternalOpenFailure) => void) => () => void
      }
      getFilePath?: (file: File) => string
      /** Versão empacotada do app (a do CI, não a do package.json versionado). */
      getVersion?: () => Promise<string>
      /** Reinicia o app (`app:relaunch`); com terminal vivo exige `confirmed: true` depois de avisar quantos serão encerrados. */
      relaunch?: (request?: { confirmed?: boolean }) => Promise<{
        ok: boolean
        needsConfirmation?: boolean
        liveTerminals?: number
        message?: string
      }>
      performanceRecovery?: {
        status: () => Promise<boolean>
        acknowledge: () => Promise<void>
      }
      graphics?: {
        getConfig: () => Promise<{
          ok: boolean
          config?: {
            mode: 'auto' | 'hardware' | 'software'
            softwareRenderingActive: boolean
            automatic: boolean
            automaticLowEnd: boolean
            reason: string
            source: string
            platform: string
            totalMemoryBytes: number | null
            cpuCount: number | null
            persistedMode: 'auto' | 'hardware' | 'software' | null
            /** Sugestão pendente, detectada num boot anterior por sinal real de GPU — null quando não há nenhuma. */
            recommendation: {
              reason: 'gpu-feature-disabled' | 'gpu-process-crashed'
              disabledFeatures: string[]
              detectedAt: string | null
            } | null
            /** Escolha da placa de vídeo; ver `electron/services/gpu-preference-session.cjs`. */
            gpu?: GpuPreferenceStatus
          }
          message?: string
        }>
        setMode: (mode: 'auto' | 'hardware' | 'software') => Promise<{
          ok: boolean
          mode?: 'auto' | 'hardware' | 'software'
          requiresRestart?: boolean
          message?: string
        }>
        /** Descarta a recomendação pendente sem mudar o modo gráfico. */
        dismissRecommendation: () => Promise<{ ok: boolean }>
        /** Salva a placa de vídeo para a próxima abertura. */
        setGpuPreference?: (preference: GpuPreference) => Promise<{
          ok: boolean
          preference?: GpuPreference
          requiresRestart?: boolean
          message?: string
        }>
        /** A pessoa leu o aviso de volta automática para Automático. */
        acknowledgeGpuFallback?: () => Promise<{ ok: boolean }>
        /** Avisa quando a placa volta sozinha para Automático no meio da sessão. */
        onGpuPreferenceChange?: (callback: (gpu: GpuPreferenceStatus) => void) => () => void
      }
      hardware?: {
        /** CPUs lógicas e se a máquina está na classe em que o Modo Performance foi medido. */
        getProfile: () => Promise<HardwareProfile>
      }
      /** Adição do n8n (`electron/services/n8n/`): instância oficial pelo Docker ou por URL. */
      n8n?: {
        status: () => Promise<{ ok: boolean; status?: N8nStatus; busy?: boolean; message?: string }>
        install: (request: { confirmed: boolean }) => Promise<N8nActionResult>
        enableExternalRunners: (request: { confirmed: boolean }) => Promise<N8nActionResult>
        /** Copia o volume de dados e recria os contêineres na versão do app. */
        update: (request: { confirmed: boolean }) => Promise<N8nActionResult>
        /** Download das imagens em andamento; `null` quando acaba. Devolve o cancelamento da inscrição. */
        onProgress: (callback: (progresso: N8nProgress | null) => void) => () => void
        start: () => Promise<N8nActionResult>
        stop: () => Promise<N8nActionResult>
        setAutostart: (ligado: boolean) => Promise<N8nActionResult>
        uninstall: () => Promise<N8nActionResult>
        deleteData: (request: { confirmed: boolean }) => Promise<N8nActionResult>
        connectUrl: (url: string) => Promise<N8nActionResult>
        disconnect: () => Promise<N8nActionResult>
        openEditor: (request?: { workflowId?: string; executionId?: string }) => Promise<N8nActionResult>
        executions: (request?: { workflowId?: string }) => Promise<N8nExecutionsResult>
        /** Liga a checagem periódica das falhas no main; `true` de novo consulta na hora. */
        watchFailures: (ligado: boolean) => Promise<{ ok: boolean }>
        onFailures: (callback: (falhas: N8nFailure[]) => void) => () => void
        retryExecution: (request: { id: string; confirmed: boolean }) => Promise<N8nActionResult>
        stopExecution: (request: { id: string; confirmed: boolean }) => Promise<N8nActionResult>
        setApiKey: (key: string) => Promise<N8nActionResult>
        clearApiKey: () => Promise<N8nActionResult>
        setMcpToken: (token: string) => Promise<N8nActionResult>
        clearMcpToken: () => Promise<N8nActionResult>
      }
      /** Cópia dos segredos no cofre do sistema (`electron/services/vault-mirror.cjs`): só modo e contagens. */
      vault?: {
        status: () => Promise<
          | { copia: false }
          | { copia: true; modo: 'nativo' | 'reserva' | null; disponivel: boolean; areas: Record<string, number | null> | null; erro?: string }
        >
      }
      /** Estado do tutorial do canvas no SQLite do main (`electron/services/onboarding-ipc-handlers.cjs`). */
      onboarding?: {
        read(): Promise<OnboardingReadResult>
        write(request: { expectedRevision: number; value: unknown }): Promise<OnboardingWriteResult>
        /** Preferência "Abrir o tutorial sozinho"; a leitura do estado a aplica a partir da próxima abertura do app. */
        getAutoOpen?: () => Promise<{ ok: boolean; autoOpen?: boolean }>
        setAutoOpen?: (enabled: boolean) => Promise<{ ok: boolean; autoOpen?: boolean; message?: string }>
      }
      /** "Ao fechar a janela": esconder na bandeja ou encerrar (`electron/core/close-behavior.cjs`). */
      closeBehavior?: {
        get: () => Promise<{ ok: boolean; behavior?: 'tray' | 'quit'; supported?: boolean }>
        set: (behavior: 'tray' | 'quit') => Promise<{ ok: boolean; behavior?: 'tray' | 'quit'; supported?: boolean; message?: string }>
      }
      /** "Manter os agentes vivos quando o app atualiza ou trava" (`electron/services/pty-host-keeper.cjs`). */
      ptyHost?: {
        status: () => Promise<PtyHostStatus>
        setEnabled: (enabled: boolean) => Promise<PtyHostStatus>
      }
      /** "Depois de atualizar, continuar os agentes sozinho" (`electron/core/continue-after-update.cjs`). */
      agentsAfterUpdate?: {
        get: () => Promise<CliInvokeResult & { enabled?: boolean; continueNow?: boolean }>
        set: (enabled: boolean) => Promise<CliInvokeResult & { enabled?: boolean; continueNow?: boolean }>
        done: () => Promise<CliInvokeResult & { enabled?: boolean; continueNow?: boolean }>
      }
      routines?: {
        list: () => Promise<CliInvokeResult & { rotinas?: CanvasRoutine[] }>
        remove: (id: string) => Promise<CliInvokeResult & { rotinas?: CanvasRoutine[] }>
        setPaused: (id: string, pausada: boolean) => Promise<CliInvokeResult & { rotinas?: CanvasRoutine[] }>
      }
      systemRecipes?: {
        history: () => Promise<CliInvokeResult & { mudancas?: CanvasSystemChange[] }>
        undo: (id: string) => Promise<CliInvokeResult & { mudancas?: CanvasSystemChange[] }>
      }
      autostart?: {
        getConfig: () => Promise<{
          ok: boolean
          /** `supported: false` no Linux — o Electron não tem API nativa lá. */
          /** `warning`: o app atual roda de uma pasta temporária do sistema. */
          config?: { supported: boolean; enabled: boolean; warning?: string; warningCode?: string }
        }>
        setEnabled: (enabled: boolean) => Promise<{
          ok: boolean
          /** Código da `message`, para a tela traduzir. */
          code?: string
          supported: boolean
          enabled: boolean
          message?: string
        }>
      }
      cli?: {
        send: (params: {
          sessionId: string
          threadId?: string
          prompt: string
          resumePrompt?: string
          promptHint?: string
          promptInsertion?: PromptInsertionMetadata
          model: Model
          cwd?: string
          availableModels?: Model[]
          orchestratorSettings?: OrchestratorSettings
          /** Conta do chat; o processo principal resolve a de cada pedido. Ausente = Login do sistema. */
          account?: ChatAccountSelection
          /** Resposta direta, fora da orquestração do chat (caixa Perguntar). */
          direct?: boolean
        }) => Promise<
          CliInvokeResult & {
            account?: { accountId: string | null; label: string; mode: 'system' | 'pinned' | 'chain' }
            /** Por que o pedido foi pelo Login do sistema (ex.: nenhuma conta da cadeia apta). */
            accountNotice?: string
            /** A thread recomeçou por pasta ou conta diferente da em que nasceu; sem ID da conversa. */
            resume?: { reasons: Array<'cwd-mismatch' | 'account-mismatch'>; previousCwd: string }
          }
        >
        stop: (params: {
          sessionId: string
          threadId?: string
        }) => Promise<CliInvokeResult>
        resetThread: (params: {
          threadId: string
        }) => Promise<CliInvokeResult & { killed?: boolean }>
        listOfficial: () => Promise<OfficialCliCatalogResult>
        installOfficial: (params: {
          id: string
          confirmed?: boolean
        }) => Promise<OfficialCliInstallResult>
        cancelInstallOfficial: (params: { id: string }) => Promise<CliInvokeResult>
        openOfficialLogin: (params: {
          id: string
        }) => Promise<OfficialCliLoginResult>
        getOfficialAccountStatus: (params: {
          id: string
        }) => Promise<OfficialCliAccountStatusResult>
        getOfficialAccountSessions: (params: {
          id: string
        }) => Promise<OfficialCliAccountSessionsResult>
        switchOfficialAccount: (params: {
          id: string
          confirmed: boolean
        }) => Promise<OfficialCliSwitchAccountResult>
        orchestrationStatus: (params?: {
          runId?: string
          threadId?: string
        }) => Promise<CliOrchestrationStatusResult>
        /** Trocas de provedor esperando a pessoa (para recuperar ao montar). */
        listProviderSwitches: () => Promise<
          CliInvokeResult & { requests?: ProviderSwitchRequest[] }
        >
        respondProviderSwitch: (params: {
          decisionId: string
          accept: boolean
          /** Motivo de uma recusa (até 300 caracteres). */
          reason?: string
          /** Num sim a uma permissão: vale para os próximos pedidos desta sessão da CLI. */
          forSession?: boolean
        }) => Promise<ProviderSwitchRespondResult>
        getTerminalLogs: () => Promise<TerminalLogsResult>
        clearTerminalLogs: (params?: {
          ignoreSessionIds?: string[]
        }) => Promise<CliInvokeResult>
        onStream: (callback: (event: CliStreamEvent) => void) => () => void
        onRawOutput: (callback: (event: TerminalOutputEvent) => void) => () => void
        onTerminalOutput: (callback: (event: TerminalOutputEvent) => void) => () => void
      }
      openia?: {
        listInterfaces: () => Promise<CliInvokeResult & { interfaces?: OpeniaInterface[] }>
        listModels: (params?: { refresh?: boolean }) => Promise<CliInvokeResult & { models?: OpeniaModel[] }>
        keyStatus: () => Promise<CliInvokeResult & { configured?: boolean; active?: string | null }>
        setKey: (params: { name?: string; key: string }) => Promise<CliInvokeResult & { configured?: boolean }>
        listImageModels: () => Promise<CliInvokeResult & { code?: string; models?: OpeniaImageModel[] }>
        imagePricing: (params: { model: string }) => Promise<CliInvokeResult & { code?: string; pricing?: OpeniaImagePricing }>
        generateImage: (params: { prompt: string; model: string; requestId?: string }) => Promise<OpeniaImageResult>
        cancelImage: (params: { requestId: string }) => Promise<CliInvokeResult & { cancelled?: boolean }>
        /** Estado de um pedido; em erro/cancelamento traz a mesma mensagem fixa que `generateImage` daria. */
        imageStatus: (params: { requestId: string }) => Promise<
          CliInvokeResult & { requestId?: string; state?: OpeniaImageState; code?: string; count?: number }
        >
      }
      pty?: {
        /** Sessões que continuaram vivas no serviço de terminais; só existe quando ele está em jogo. */
        survivors?: () => Promise<{ ok: boolean; sessionIds: string[] }>
        /** Terminais com processo vivo (`canvas:<bloco>`) e a conversa conhecida de cada um, para o modo texto. */
        liveSessions?: () => Promise<{ ok: boolean; sessions?: { sessionId: string; lastOutputAt: number | null; agentSession?: unknown }[] }>
        spawn: (params: {
          sessionId: string
          command?: string
          args?: string[]
          cwd?: string
          cols?: number
          rows?: number
          reuseExisting?: boolean
          /** Interpreter to try when `command` isn't installed (Windows `py`/`python`). */
          fallbackCommand?: string
          /** Keeps the terminal interactive after the command exits (run-a-file). */
          keepShellOpen?: boolean
          /** Claude Code: mantém a saída no buffer normal (rolagem), sem o alternate screen. */
          classicScreen?: boolean
          accountId?: string
          /** Id da conexão Notion do app: o main põe o token dela em NOTION_TOKEN só neste terminal. */
          notionConnectionId?: string
          /** Claude para nas ações de risco; sem conseguir ligar as regras, o main não abre o terminal. */
          confirmRisky?: boolean
          /** Claude limitado a `felixo sistema`; sem conseguir ligar as regras, o main não abre o terminal. */
          systemRecipesOnly?: boolean
          /** Sessão do GitHub: 'default' (global), 'system' ou id; o main monta o ambiente. */
          githubSessionChoice?: string
          /** MCPs do registro para este terminal; o main resolve comando e segredo. */
          mcpIds?: string[]
          /** Provider of the CLI; validated against the account in the main process. */
          providerId?: string
          /** Nome do bloco; o terminal o recebe em FELIXO_TERMINAL_ROLE. */
          blockRole?: string
          /** Fixa (padrão) ou da cadeia de contas; `chain` exige conta. */
          accountMode?: 'pinned' | 'chain'
          /**
           * Ticket de uso único devolvido por `accountChain.confirm`. Só o bloco
           * criado pela cadeia o leva; o main recusa ticket inexistente, vencido,
           * de outra conta ou já usado por outra sessão.
           */
          chainTicket?: string
        }) => Promise<
          CliInvokeResult & {
            sessionId?: string
            reused?: boolean
            /** Reanexo que trouxe só a cauda do replay: o começo está no arquivo em disco. */
            replayTruncated?: boolean
            /**
             * `PTY_SESSION_ACCOUNT_MISMATCH`: a sessão viva deste bloco nasceu em outra conta.
             * `CHAIN_TICKET_REFUSED`: o ticket da cadeia não vale para este spawn.
             */
            code?: string
          }
        >
        write: (params: {
          sessionId: string
          data: string
          /** Identidade do prompt que este Enter envia (sem o texto), para o registro de sessões. */
          insertion?: PromptInsertionMetadata
          /** Tecla que o app aperta sozinho (aceite de tela da CLI): fora do registro. */
          automatic?: boolean
        }) => Promise<CliInvokeResult & { delivered?: boolean }>
        resize: (params: {
          sessionId: string
          cols: number
          rows: number
        }) => Promise<CliInvokeResult & { applied?: boolean }>
        kill: (params: {
          sessionId: string
          force?: boolean
        }) => Promise<CliInvokeResult & { killed?: boolean }>
        onData: (
          callback: (event: { sessionId: string; data: string }) => void,
        ) => () => void
        onExit: (
          callback: (event: {
            sessionId: string
            exitCode: number
            signal?: number
          }) => void,
        ) => () => void
        onSession: (callback: (event: {
          ptySessionId: string
          version: 1
          provider: 'codex' | 'claude' | 'gemini'
          cwd: string
          capturedAt: number
          source?: string
          /** Conta própria em que a conversa nasceu; ausente = login do sistema. */
          accountId?: string
          /** Versão da CLI no processo que gravou a conversa; ausente = não se sabia. */
          cliVersion?: string
        }) => void) => () => void
        /**
         * Versão instalada de cada CLI de agente (claude, codex, gemini), lida
         * pelo processo principal com `<cli> --version` e tempo-limite, e
         * guardada por alguns minutos. `null` = não respondeu ou não existe.
         */
        cliVersions?: () => Promise<CliInvokeResult & { versions?: Record<string, string | null> }>
        /**
         * Conversas da pasta do bloco (`folder`) e das outras pastas da mesma
         * conta (`account`), da mais recente para a mais antiga, só com ID,
         * pasta, data (`modifiedAt`, ms) e nome curto (`title`, até 60 letras).
         */
        listSessions?: (params: {
          command?: string
          cwd?: string
          accountId?: string
          providerId?: string
        }) => Promise<CliInvokeResult & {
          folder?: Array<{ sessionId: string; cwd: string; modifiedAt: number; title?: string }>
          account?: Array<{ sessionId: string; cwd: string; modifiedAt: number; title?: string }>
        }>
        /**
         * Página do arquivo em disco da saída do PTY (14 dias), do fim para o
         * começo: a próxima página passa o `start` desta como `before`.
         * Offsets em bytes; `firstOffset` é o começo do que ainda está guardado.
         */
        /** Pausa (true) ou retoma o PTY: o xterm acumulou saída demais (`terminal-flow-control.ts`). */
        flow?: (params: { sessionId: string; paused: boolean }) => Promise<CliInvokeResult & { changed?: boolean }>
        /** A conversa do Claude daquele terminal, lida do arquivo da CLI. `ok: false` sem arquivo legível. */
        readConversation?: (params: { sessionId: string }) => Promise<
          CliInvokeResult & { text?: string; truncated?: boolean }
        >
        readArchive?: (params: { sessionId: string; before?: number; maxBytes?: number }) => Promise<
          CliInvokeResult & { text?: string; start?: number; end?: number; total?: number; firstOffset?: number }
        >
        /** Apaga o Histórico arquivado de todos os terminais ("Limpar o canvas" com a caixa marcada). */
        clearArchive?: () => Promise<CliInvokeResult>
      }
      projects?: {
        pickFolder: () => Promise<string | null>
        detectRepos: (folderPath: string) => Promise<DetectedRepo[]>
        openFolder: (folderPath: string) => Promise<CliInvokeResult>
        /** Seletor nativo para navegar numa pasta sem cadastrá-la; `path: null` é cancelar. */
        pickBrowseFolder: () => Promise<CliInvokeResult & { path?: string | null }>
        thumbnail: (params: {
          rootPath: string
          path: string
        }) => Promise<CliInvokeResult & { dataUrl?: string }>
        list: () => Promise<
          CliInvokeResult & { projects?: unknown[]; openedFolders?: string[] }
        >
        save: (project: Project) => Promise<CliInvokeResult>
        delete: (projectId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
        loadActiveIds: () => Promise<
          CliInvokeResult & { projectIds?: unknown[] | null }
        >
        saveActiveIds: (
          projectIds: string[],
        ) => Promise<CliInvokeResult & { projectIds?: unknown[] }>
        buildDocsIndex: (params: {
          projectPath: string
          docsDirectory: string
        }) => Promise<
          CliInvokeResult & {
            entries?: { filename: string; summary: string }[]
            docsPath?: string
          }
        >
        listDirectory: (params: {
          rootPath: string
          subPath?: string
        }) => Promise<
          CliInvokeResult & {
            path?: string
            relativePath?: string
            entries?: DirectoryEntry[]
          }
        >
      }
      notes?: {
        list: () => Promise<CliInvokeResult & { notes?: unknown[] }>
        save: (note: ProjectNote) => Promise<CliInvokeResult>
        delete: (noteId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      notion?: {
        listConnections: () => Promise<NotionListResult>
        saveConnection: (input: {
          id?: string
          label: string
          profileId?: string
          token?: string
        }) => Promise<CliInvokeResult & { connection?: NotionConnection }>
        removeConnection: (connectionId: string) => Promise<
          CliInvokeResult & { removed?: boolean }
        >
        testConnection: (connectionId: string) => Promise<
          CliInvokeResult & { connection?: NotionConnection; identity?: string | null }
        >
        listDatabases: (input: {
          connectionId: string
          query?: string
        }) => Promise<NotionDatabaseResult>
        listTasks: (input: {
          connectionId: string
          databaseId?: string
          dataSourceId?: string
          search?: string
          status?: 'all' | 'open' | 'done'
          /** Lê a database inteira (até 20.000 linhas); sem isto a carga para em 2.000. */
          complete?: boolean
        }) => Promise<NotionTasksResult>
        /** Leitura local instantânea (sem rede) — o lado "stale" do SWR. */
        getCachedTasks: (input: {
          connectionId: string
          databaseId?: string
          dataSourceId?: string
          search?: string
          status?: 'all' | 'open' | 'done'
        }) => Promise<NotionCachedTasksResult>
        getTaskContent: (input: {
          connectionId: string
          pageId: string
        }) => Promise<NotionTaskContentResult>
        createTask: (input: {
          connectionId: string
          databaseId?: string
          dataSourceId?: string
          task: {
            title: string
            completed?: boolean
            status?: string
            dueDate?: string
            priority?: string
            text?: string
          }
        }) => Promise<CliInvokeResult & { task?: NotionTask; schema?: Record<string, NotionSchemaProperty>; dataSourceId?: string; conflict?: boolean }>
        updateTask: (input: {
          connectionId: string
          pageId: string
          databaseId?: string
          dataSourceId?: string
          changes: Partial<Pick<NotionTask, 'title' | 'completed' | 'status' | 'dueDate' | 'priority' | 'text'>>
          /**
           * O `updatedAt` da tarefa como a pessoa a viu antes de editar.
           * Quando informado, o processo principal recusa o PATCH (sem
           * sobrescrever) se a versão remota mudou desde então.
           */
          expectedUpdatedAt?: string | null
        }) => Promise<
          CliInvokeResult & {
            task?: NotionTask
            schema?: Record<string, NotionSchemaProperty>
            dataSourceId?: string
            /** true quando a versão remota mudou e o PATCH foi recusado — `task` aqui é a versão remota atual, não o resultado da edição. */
            conflict?: boolean
          }
        >
        archiveTask: (input: {
          connectionId: string
          pageId: string
          databaseId?: string
          dataSourceId?: string
        }) => Promise<CliInvokeResult & { id?: string; archived?: boolean; dataSourceId?: string }>
        /** Diagnóstico da CLI `notion-tasks` (sem token): instalada? antiga? com perfil ativo que ainda venceria o token do app? */
        cliStatus: () => Promise<CliInvokeResult & { cli?: NotionCliStatus }>
        /** Instala ou atualiza a CLI pelo pipx; só chamar depois de a pessoa confirmar. */
        installCli: () => Promise<CliInvokeResult & { cli?: NotionCliStatus }>
      }
      canvas?: {
        list: () => Promise<CliInvokeResult & { nodes?: PersistedCanvasNode[] }>
        save: (
          node: PersistedCanvasNode,
        ) => Promise<CliInvokeResult & { node?: PersistedCanvasNode }>
        delete: (nodeId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
        clear: () => Promise<
          CliInvokeResult & {
            nodesDeleted?: number
            edgesDeleted?: number
            filesDeleted?: number
          }
        >
        exportBundle: (state: {
          nodes: PersistedCanvasNode[]
          edges: PersistedCanvasEdge[]
          /** Leva a cauda do arquivo em disco de cada terminal (opção do menu). */
          includeTerminalOutput?: boolean
        }) => Promise<CliInvokeResult & { bundle?: unknown }>
        validateImport: (content: string) => Promise<
          CliInvokeResult & {
            nodeCount?: number
            edgeCount?: number
            fileCount?: number
          }
        >
        importBundle: (content: string) => Promise<
          CliInvokeResult & {
            nodes?: PersistedCanvasNode[]
            edges?: PersistedCanvasEdge[]
            filesImported?: number
          }
        >
        listEdges: () => Promise<CliInvokeResult & { edges?: PersistedCanvasEdge[] }>
        saveEdge: (
          edge: PersistedCanvasEdge,
        ) => Promise<CliInvokeResult & { edge?: PersistedCanvasEdge }>
        deleteEdge: (edgeId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
        getFileLinkPrompt: () => Promise<
          CliInvokeResult & { prompt?: string | null }
        >
        setFileLinkPrompt: (prompt: string | null) => Promise<CliInvokeResult>
        getFileBootstrapPrompt: () => Promise<
          CliInvokeResult & { prompt?: string | null }
        >
        setFileBootstrapPrompt: (prompt: string | null) => Promise<CliInvokeResult>
        getQualityStandard: () => Promise<
          CliInvokeResult & {
            prompt?: string | null
            enabled?: boolean
            workflowEnabled?: boolean
            workflowNotionEnabled?: boolean
          }
        >
        setQualityStandard: (params: {
          prompt?: string
          enabled?: boolean
          workflowEnabled?: boolean
          workflowNotionEnabled?: boolean
        }) => Promise<CliInvokeResult>
        getSkills: () => Promise<CliInvokeResult & { skills?: CanvasSkill[] }>
        setSkills: (
          skills: CanvasSkill[],
        ) => Promise<CliInvokeResult & { skills?: CanvasSkill[] }>
        listAvailableSkills: () => Promise<
          CliInvokeResult & {
            skills?: CanvasSkill[]
            communityEnabled?: boolean
            /** Skills do sistema tiradas da lista dos agentes, como gravadas. */
            hiddenBuiltinIds?: string[]
            /** As ocultas com nome e origem, para o painel poder restaurar. */
            hiddenSkills?: CanvasSkill[]
          }
        >
        setSkillsSettings: (params: {
          communityEnabled?: boolean
          hiddenBuiltinIds?: string[]
        }) => Promise<CliInvokeResult>
        onAgentBrowserOpen: (
          callback: (data: { requestId?: string; url: string; profileId?: string; reuse?: boolean }) => void,
        ) => () => void
        listBrowserRequests: () => Promise<
          CliInvokeResult & { requests?: CanvasAgentBrowserRequest[] }
        >
        /**
         * `destino: null` recusa. `url` e `perfil` são o que o cartão mostrou:
         * o main só executa se o pedido gravado ainda for esse. A URL aberta é
         * a do pedido gravado, nunca uma daqui.
         */
        decideBrowserRequest: (params: {
          id: string
          destino: 'externo' | 'embutido' | null
          url: string
          perfil?: string
          /** Sem clique, porque a pessoa já liberou: o main confere de novo antes de atender. */
          automatico?: boolean
        }) => Promise<CliInvokeResult & { resolved?: { estado: string } | null }>
        onBrowserRequests: (
          callback: (data: { requests: CanvasAgentBrowserRequest[] }) => void,
        ) => () => void
        listWebpageInspectRequests: () => Promise<
          CliInvokeResult & { requests?: CanvasAgentWebpageInspectRequest[] }
        >
        /** `aprovar: false` recusa. O main só olha se for um <webview> da janela. */
        decideWebpageInspectRequest: (params: {
          id: string
          aprovar: boolean
          idDoElemento: string
          tipo: 'captura' | 'dom' | 'logs' | 'estrutura' | 'rede'
          webContentsId?: number
          /** O endereço que a pessoa leu no cartão: se a página mudou depois, o pedido não é atendido. */
          endereco?: string
          /** Sem clique, porque a pessoa já liberou: o main confere de novo antes de atender. */
          automatico?: boolean
        }) => Promise<CliInvokeResult & { resolved?: { estado: string } | null }>
        onWebpageInspectRequests: (
          callback: (data: { requests: CanvasAgentWebpageInspectRequest[] }) => void,
        ) => () => void
        listWebpageActRequests: () => Promise<
          CliInvokeResult & { requests?: CanvasAgentWebpageActRequest[] }
        >
        /** Aprovar abre a sessão curta do bloco; `confirmarCampo` vale só para o campo sensível do pedido. */
        decideWebpageActRequest: (params: {
          id: string
          aprovar: boolean
          idDoElemento: string
          tipo: 'clicar' | 'digitar' | 'rolar' | 'tecla'
          webContentsId?: number
          /** O endereço que a pessoa leu no cartão: se a página mudou depois, o pedido não é atendido. */
          endereco?: string
          confirmarCampo?: boolean
          /** Sem clique, porque a pessoa já liberou: o main confere de novo antes de atender. */
          automatico?: boolean
        }) => Promise<CliInvokeResult & { resolved?: { estado: string } | null }>
        onWebpageActRequests: (
          callback: (data: { requests: CanvasAgentWebpageActRequest[] }) => void,
        ) => () => void
        listWebpageActSessions: () => Promise<
          CliInvokeResult & { sessions?: CanvasAgentWebpageActSession[] }
        >
        endWebpageActSession: (params: { idDoElemento: string }) => Promise<CliInvokeResult>
        onWebpageActSessions: (
          callback: (data: { sessions: CanvasAgentWebpageActSession[] }) => void,
        ) => () => void
        listWriteRequests: () => Promise<
          CliInvokeResult & { requests?: CanvasAgentInputRequest[] }
        >
        resolveWriteRequest: (params: {
          id: string
          aceito: boolean
          /** Sem clique, porque a pessoa já liberou: o main confere de novo antes de atender. */
          automatico?: boolean
        }) => Promise<
          CliInvokeResult & {
            resolved?: CanvasAgentInputRequest | null
            resultado?: { ok: boolean; id?: string; type?: string; message?: string }
            /** Só no envio aceito: o rótulo do bloco que pediu. */
            remetente?: string
          }
        >
        /** Diz ao processo principal se o envio aceito chegou ao terminal. */
        reportSendDelivery: (params: {
          id: string
          entregue: boolean
          message?: string
        }) => Promise<CliInvokeResult>
        onWriteRequests: (
          callback: (data: { requests: CanvasAgentInputRequest[] }) => void,
        ) => () => void
        /** A pessoa respondeu depois de o comando do agente desistir de esperar. */
        onRequestAnswered: (callback: (answer: { id: string; nodeId: string; aceito: boolean }) => void) => () => void
        listQuestions: () => Promise<CliInvokeResult & { requests?: CanvasAgentQuestion[] }>
        answerQuestion: (params: {
          id: string
          indice: number | null
        }) => Promise<
          CliInvokeResult & {
            resolved?: CanvasAgentQuestion | null
            resultado?: { ok: boolean; indice?: number; label?: string }
          }
        >
        onQuestions: (
          callback: (data: { requests: CanvasAgentQuestion[] }) => void,
        ) => () => void
        listReviews: () => Promise<CliInvokeResult & { reviews?: CanvasAgentReview[] }>
        releaseReview: (params: {
          id: string
        }) => Promise<CliInvokeResult & { reviews?: CanvasAgentReview[] }>
        onReviews: (callback: (data: { reviews: CanvasAgentReview[] }) => void) => () => void
        listAgentLaunches: () => Promise<CliInvokeResult & { requests?: CanvasAgentLaunchRequest[] }>
        decideAgentLaunch: (params: {
          id: string
          aceitar: boolean
          /** A pessoa mandou abrir mesmo com o "Teto de custo" atingido. */
          acimaDoTeto?: boolean
          /** Sem clique, porque a pessoa já liberou: o main confere de novo antes de atender. */
          automatico?: boolean
        }) => Promise<
          CliInvokeResult & {
            resolved?: CanvasAgentLaunchRequest | null
            abrir?: CanvasAgentLaunchTask[]
            recusadas?: { titulo: string; motivo: string }[]
          }
        >
        listAgentScripts: () => Promise<CliInvokeResult & { requests?: CanvasAgentScriptRequest[] }>
        decideAgentScript: (params: { id: string; aceitar: boolean }) => Promise<CliInvokeResult & { resolved?: CanvasAgentScriptRequest | null }>
        onAgentScripts: (callback: (data: { requests: CanvasAgentScriptRequest[] }) => void) => () => void
        listRoutineRequests: () => Promise<CliInvokeResult & { requests?: CanvasRoutineRequest[] }>
        decideRoutineRequest: (params: { id: string; aceitar: boolean }) => Promise<CliInvokeResult>
        onRoutineRequests: (callback: (data: { requests: CanvasRoutineRequest[] }) => void) => () => void
        listSystemRequests: () => Promise<CliInvokeResult & { requests?: CanvasSystemRequest[] }>
        decideSystemRequest: (params: { id: string; aceitar: boolean }) => Promise<CliInvokeResult>
        onSystemRequests: (callback: (data: { requests: CanvasSystemRequest[] }) => void) => () => void
        listGithubRequests: () => Promise<CliInvokeResult & { requests?: CanvasGithubRequest[] }>
        decideGithubRequest: (params: {
          id: string
          decisao: 'aprovar' | 'liberar' | 'recusar'
        }) => Promise<CliInvokeResult & { resolved?: unknown }>
        onGithubRequests: (callback: (data: { requests: CanvasGithubRequest[] }) => void) => () => void
        planAgentLaunch: (params: {
          count: number
          /** Vagas de "Agentes por rodada" que o lote ainda ocupa (a fila). */
          ocupadas?: number
        }) => Promise<CliInvokeResult & { abrir?: number; ids?: string[]; esgotado?: boolean }>
        onAgentLaunches: (
          callback: (data: { requests: CanvasAgentLaunchRequest[] }) => void,
        ) => () => void
        onNodeUpdated: (
          callback: (data: { id: string; data: CanvasNodeData }) => void,
        ) => () => void
        /** Imagem gerada, ou áudio/vídeo novo na pasta vigiada de um agente. */
        onImageGenerated: (
          callback: (artifact: CanvasImageArtifact | CanvasMediaArtifact) => void,
        ) => () => void
      }
      canvasFiles?: {
        list: () => Promise<CliInvokeResult & { files?: string[] }>
        read: (params: {
          name: string
        }) => Promise<CliInvokeResult & { name?: string; content?: string }>
        write: (params: {
          name: string
          content: string
        }) => Promise<CliInvokeResult & { name?: string }>
        resolve: (params: {
          name: string
        }) => Promise<CliInvokeResult & { name?: string; path?: string }>
        watch: (params: { name: string }) => Promise<CliInvokeResult>
        unwatch: (params: { name: string }) => Promise<CliInvokeResult>
        onChanged: (
          callback: (event: { name: string }) => void,
        ) => () => void
      }
      /** Contextos imutáveis e temporários entregues aos terminais de agentes. */
      contextFiles?: {
        write: (params: {
          sessionId: string
          kind?: string
          source?: string
          terminal?: string
          terminalId?: string
          agent?: string
          /** Body-free prompt provenance; content is never sent as metadata. */
          insertion?: PromptInsertionMetadata
          content: string
        }) => Promise<
          CliInvokeResult & {
            name?: string
            bytes?: number
            path?: string
            /**
             * Caminho absoluto do shim `felixo` desta instância. O nome nu do
             * comando pode ser sequestrado por uma função de shell de outra
             * ferramenta no `.bashrc`/`.zshrc` da pessoa (vence o PATH em
             * bash/zsh); o caminho absoluto ignora essa resolução.
             */
            commandPath?: string
          }
        >
        markPathTyped: (params: {
          sessionId: string
          names?: string[]
          artifactIds?: string[]
          terminal?: string
          terminalId?: string
          agent?: string
        }) => Promise<CliInvokeResult & { marked?: number }>
        release: (params: { sessionId: string }) => Promise<CliInvokeResult & { removed?: number }>
        /** Como foi cada `felixo context read` que um agente rodou. */
        onReadStatus?: (
          callback: (event: { sessionId: string; name: string; failed: boolean }) => void,
        ) => () => void
      }
      /**
       * Arquivos de texto que já existem no disco, abertos num bloco do canvas.
       * Ao contrário de `canvasFiles`, o bloco não é dono do arquivo — só aponta
       * para ele, então nada é criado nem apagado por aqui.
       */
      textFiles?: {
        /** Abre o seletor nativo; escolher é o que autoriza o caminho. */
        pick: () => Promise<
          CliInvokeResult & { canceled?: boolean; path?: string; name?: string }
        >
        /** Autoriza um arquivo alcançado por dentro de um projeto registrado. */
        openInProject: (params: {
          path: string
        }) => Promise<CliInvokeResult & { path?: string; name?: string }>
        /** Arquivo (na linha) ou pasta dentro de um projeto registrado ou já escolhido. */
        openInVsCode?: (params: { path: string; line?: number }) => Promise<CliInvokeResult>
        /** Nome do editor com a ponte no ar nesta pasta, ou `null`. */
        ideWindow?: (params: { folder: string }) => Promise<CliInvokeResult & { ide?: string | null }>
        read: (params: {
          path: string
        }) => Promise<
          CliInvokeResult & { path?: string; name?: string; content?: string }
        >
        write: (params: {
          path: string
          content: string
        }) => Promise<CliInvokeResult & { path?: string }>
        /** URL `app://` opaca, tocável em partes, de um áudio/vídeo autorizado. */
        mediaUrl: (params: {
          path: string
        }) => Promise<CliInvokeResult & { url?: string; mimeType?: string }>
        /** Abre um áudio/vídeo autorizado no aplicativo padrão do sistema. */
        openInSystem?: (params: { path: string }) => Promise<CliInvokeResult>
        /** Editor de terminal a usar: `$VISUAL`/`$EDITOR`, senão o primeiro do PATH. */
        resolveEditor: () => Promise<
          CliInvokeResult & { editor?: { command: string; args: string[] } }
        >
        watch: (params: { path: string }) => Promise<CliInvokeResult>
        unwatch: (params: { path: string }) => Promise<CliInvokeResult>
        onChanged: (callback: (event: { path: string }) => void) => () => void
      }
      automations?: {
        list: () => Promise<
          CliInvokeResult & { automations?: AutomationDefinition[] }
        >
        save: (
          automation: AutomationDefinition,
        ) => Promise<CliInvokeResult & { automation?: AutomationDefinition }>
        delete: (
          automationId: string,
        ) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      /** Aviso do sistema operacional (notificação, barra de tarefas, Dock) com o app fora de foco. */
      /** Janelas de outros programas encaixadas na mesa (`services/window-dock/`). */
      windowDock?: {
        /**
         * `picker`: quem escolhe a janela da imagem ao vivo é o seletor do sistema (Wayland).
         * `accessibility`: só no macOS, se o Felixo tem a permissão de Acessibilidade.
         * `extension`: só no GNOME com Wayland, o estado da extensão que deixa mover janela.
         */
        availability: () => Promise<{ available: boolean; reason?: string; picker?: boolean; accessibility?: boolean; extension?: 'active' | 'inactive' | 'missing' }>
        /** Instala ou remove a extensão do GNOME; o processo principal pede a confirmação. */
        gnomeExtension: (action: 'install' | 'remove') => Promise<{ ok: boolean; message?: string }>
        requestPermission: () => Promise<{ granted: boolean }>
        openPermission: () => Promise<void>
        list: () => Promise<{ ok: boolean; windows?: { id: string; title: string; app: string; unavailable?: string }[]; message?: string }>
        liveSources: () => Promise<{ ok: boolean; windows?: { id: string; title: string }[]; message?: string }>
        liveChoose: (id?: string) => Promise<void>
        liveRaise: (id: string) => Promise<{ ok: boolean; message?: string }>
        sync: (state: { windows: { id: string; rect: { x: number; y: number; width: number; height: number } | null }[]; shortcut: string }) => Promise<{ shortcutOk: boolean }>
        onEvent: (
          callback: (event: { type: 'closed'; id: string } | { type: 'size'; id: string; tooBig: boolean } | { type: 'failed'; id: string; message: string } | { type: 'host-hidden' }) => void,
        ) => () => void
      }
      desktopAttention?: {
        notify: (payload: { title: string; body: string; nodeId?: string; whileFocused?: boolean }) => Promise<{ shown: boolean }>
        setUnread: (count: number) => Promise<{ count: number }>
        onOpen: (callback: (payload: { nodeId: string }) => void) => () => void
      }
      /** Agendamento de agentes: o main só avisa no horário; o envio é do renderer, no clique. */
      agentSchedule?: {
        list: () => Promise<CliInvokeResult & { schedules?: AgentSchedule[] }>
        save: (
          input: Omit<AgentSchedule, 'runs'>,
        ) => Promise<CliInvokeResult & { schedule?: AgentSchedule }>
        remove: (nodeId: string) => Promise<CliInvokeResult & { removed?: boolean }>
        pending: () => Promise<CliInvokeResult & { notices?: AgentScheduleNotice[] }>
        confirm: (
          noticeId: string,
        ) => Promise<CliInvokeResult & { run?: { nodeId: string; prompt: string } | null }>
        dismiss: (noticeId: string) => Promise<CliInvokeResult & { dismissed?: boolean }>
        onDue: (callback: (notice: AgentScheduleNotice) => void) => () => void
      }
      /** O que cada tipo de agente faz dentro do app sem perguntar. */
      agentPermissions?: {
        list: () => Promise<CliInvokeResult & { permissoes?: AgentPermissions }>
        set: (params: { agente: AgentKind; acoes: string[]; liberar: boolean }) => Promise<CliInvokeResult & { permissoes?: AgentPermissions }>
        onChanged: (callback: (permissoes: AgentPermissions) => void) => () => void
      }
      /** Janelas fixas de aprovação (12h e 18h): o main avisa quando uma abre. */
      approvalWindows?: {
        onWindow: (callback: (window: { slotAt: number }) => void) => () => void
      }
      models?: {
        list: () => Promise<CliInvokeResult & { models?: Model[] }>
        save: (model: Model) => Promise<CliInvokeResult & { model?: Model }>
        delete: (modelId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      speech?: {
        getConfig: () => Promise<
          CliInvokeResult & {
            config?: {
              baseUrl: string
              model: string
              language: string
              keyConfigured: boolean
              keyRequired: boolean
            }
          }
        >
        saveConfig: (config: { baseUrl: string; model: string; language: string }) => Promise<
          CliInvokeResult & {
            config?: {
              baseUrl: string
              model: string
              language: string
              keyConfigured: boolean
              keyRequired: boolean
            }
          }
        >
        setKey: (key: string) => Promise<CliInvokeResult>
        clearKey: () => Promise<CliInvokeResult>
        transcribe: (params: {
          audio: Uint8Array
          mimeType: string
        }) => Promise<CliInvokeResult & { text?: string }>
        getMicrophoneStatus: () => Promise<
          CliInvokeResult & { status?: string; platform?: string }
        >
        requestMicrophone: () => Promise<CliInvokeResult & { status?: string; platform?: string }>
      }
      webviewProfiles?: {
        list: () => Promise<CliInvokeResult & { profiles?: Record<string, unknown>[] }>
        save: (
          profile: Record<string, unknown>,
        ) => Promise<CliInvokeResult & { profile?: Record<string, unknown> }>
        delete: (profileId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      webviewPopups?: {
        onBlocked: (callback: (payload: { webContentsId: number; max: number }) => void) => () => void
      }
      /** Página Web mudando de janela: guarda o histórico do guest antes de o `<webview>` sair. */
      webviewHistory?: {
        keep: (webContentsId: number) => boolean
      }
      userscripts?: {
        list: () => Promise<CliInvokeResult & { scripts?: UserScript[] }>
        setActive: (params: { id: string; ativo: boolean }) => Promise<CliInvokeResult & { scripts?: UserScript[] }>
        remove: (params: { id: string }) => Promise<CliInvokeResult & { scripts?: UserScript[] }>
        ranIn: (params: { webContentsId: number }) => Promise<CliInvokeResult & { scripts?: UserScriptRun[] }>
        onRan: (callback: (payload: { webContentsId: number; scripts: UserScriptRun[] }) => void) => () => void
      }
      webviewPermissions?: {
        pending: () => Promise<CliInvokeResult & { pending?: unknown[] }>
        respond: (params: { id: string; allow: boolean }) => Promise<CliInvokeResult>
        list: (params: { profileId?: string }) => Promise<CliInvokeResult & { decisions?: unknown[] }>
        revoke: (params: {
          profileId: string
          origin: string
          permission?: string
        }) => Promise<CliInvokeResult & { removed?: number }>
        onPending: (callback: (pending: unknown) => void) => () => void
        onChanged: (callback: () => void) => () => void
      }
      /** Comandos das janelas destacadas (abertas pelo window.open do renderer). */
      auxWindows?: {
        /** Arrasto de uma destacada: onde soltar para encaixá-la (px da principal); null quando acaba. */
        onDockHint?: (callback: (dica: import('./features/shared/janelas/AlvoDeEncaixe').DicaDeEncaixe | null) => void) => () => void
        capabilities: () => Promise<{ onTop: boolean; motivo: string }>
        setOnTop: (id: string, onTop: boolean) => Promise<boolean>
        focus: (id: string) => Promise<boolean>
        /** Põe a tela do canvas maximizada na área útil do monitor; false no Wayland ou sem monitor. */
        place: (id: string, displayId: number) => Promise<boolean>
        /** Tela cheia só da tela do canvas `id` (no Windows, maximizar); sem `valor`, só lê. Devolve o estado. */
        fullScreen: (id: string, valor?: boolean) => Promise<boolean>
        /** Monitores (nome, orientação, escala) e se o app consegue escolher o monitor da janela. */
        listScreens: () => Promise<{
          displays: Array<{
            id: number
            label: string
            bounds: { x: number; y: number; width: number; height: number }
            workArea: { x: number; y: number; width: number; height: number }
            scaleFactor: number
            rotation: number
            internal: boolean
            primary: boolean
            orientation: 'vertical' | 'horizontal' | 'quadrado'
          }>
          principalDisplayId: number | null
          placement: boolean
          motivo: string
        }>
        /** Modo contínuo: a área de desenho de cada janela do canvas e os monitores, em DIP. */
        screenLayout?: () => Promise<import('./features/canvas/services/canvas-continuous').ScreenLayout>
        onScreenLayout?: (callback: (layout: import('./features/canvas/services/canvas-continuous').ScreenLayout) => void) => () => void
        showMain: () => Promise<boolean>
      }
      /** Sessões do GitHub por conta; o token nunca chega ao renderer. */
      githubSessions?: {
        /** Contas (das CLIs ou do GitHub) mudaram; devolve como parar de escutar. */
        onChanged?: (callback: () => void) => () => void
        list: () => Promise<
          | {
              ok: true
              sessions: import('./features/shared/types/github-sessions').GithubSession[]
              globalSessionId: string | null
              gh: { installed: boolean }
            }
          | { ok: false; message: string }
        >
        login: () => Promise<
          | { ok: true; session: import('./features/shared/types/github-sessions').GithubSession }
          | { ok: false; message: string; cancelled?: boolean }
        >
        onLoginCode: (callback: (payload: { code: string; url: string }) => void) => () => void
        cancelLogin: () => Promise<{ ok: true }>
        setGlobal: (id: string | null) => Promise<{ ok: boolean; message?: string }>
        updateCommitIdentity: (
          id: string,
          identity: { commitName: string; commitEmail: string },
        ) => Promise<{
          ok: boolean
          session?: import('./features/shared/types/github-sessions').GithubSession
          message?: string
        }>
        logout: (
          id: string,
          options: { confirmed?: boolean; acknowledgedSessionIds?: string[] },
        ) => Promise<{
          ok: boolean
          requiresConfirmation?: boolean
          sessions?: { sessionId: string; cwd: string | null }[]
          message?: string
        }>
        installGh: () => Promise<{ ok: boolean; message: string }>
      }
      /** Ferramentas que os presets podem exigir. */
      agentTools?: {
        list: () => Promise<CliInvokeResult & { tools?: { id: string; name: string }[] }>
        check: (ids: string[]) => Promise<CliInvokeResult & { results?: import('./features/canvas/services/preset-launch').RequirementResult[] }>
      }
      /** Registro central de MCPs. Valor de segredo só vai em `save`; nenhuma resposta o traz. */
      mcp?: {
        list: () => Promise<
          CliInvokeResult & {
            servers?: import('./features/canvas/services/mcp-servers').McpServer[]
            nasClis?: import('./features/canvas/services/mcp-servers').McpCliStatus | null
          }
        >
        /** Lê as configurações das CLIs; nada é alterado nelas. */
        scanExisting: () => Promise<
          CliInvokeResult & {
            candidatos?: import('./features/canvas/services/mcp-servers').McpExisting[]
            falhas?: string[]
            lidos?: number
          }
        >
        importExisting: (key: string) => Promise<CliInvokeResult>
        /** Cota do mês do Context7; só há números com a chave guardada no app. */
        context7Uso?: () => Promise<CliInvokeResult & Partial<import('./features/canvas/components/tools/Context7Uso').Context7UsoDados>>
        codexLogin: (id: string, accountId: string | null) => Promise<CliInvokeResult & { cancelled?: boolean }>
        cancelCodexLogin: (id: string) => Promise<CliInvokeResult>
        onCodexLoginUrl: (callback: (entry: { id: string; url: string }) => void) => () => void
        save: (
          server: import('./features/canvas/services/mcp-servers').McpServerInput,
          secrets?: Record<string, string>,
        ) => Promise<CliInvokeResult & { server?: import('./features/canvas/services/mcp-servers').McpServer }>
        remove: (id: string) => Promise<CliInvokeResult & { removed?: boolean }>
        health: () => Promise<CliInvokeResult & { servidores?: import('./features/canvas/services/mcp-saude').McpSaude[] }>
        checkHealth: (id: string) => Promise<CliInvokeResult & { servidores?: import('./features/canvas/services/mcp-saude').McpSaude[] }>
        restartServer: (id: string) => Promise<CliInvokeResult & { servidores?: import('./features/canvas/services/mcp-saude').McpSaude[] }>
        serverLog: (id: string) => Promise<CliInvokeResult & { log?: string }>
        accountHealth: () => Promise<CliInvokeResult & { contas?: import('./features/canvas/services/mcp-saude').McpConta[] }>
        /** Storybook do projeto da pasta; `null` quando ela não tem Storybook. */
        storybook: (cwd: string) => Promise<CliInvokeResult & { storybook?: { pasta: string; porta: number; estado: 'pronto' | 'fechado' | 'porta-ocupada' | 'sem-addon' } | null }>
        onHealthChanged: (callback: (servidores: import('./features/canvas/services/mcp-saude').McpSaude[]) => void) => () => void
      }
      /** "Meus domínios" .br: consulta no máximo diária e avisos de vencimento. */
      dominios?: {
        conferir: () => Promise<import('./features/canvas/services/dominios').DominiosResposta>
        adicionar: (nome: string) => Promise<import('./features/canvas/services/dominios').DominiosResposta>
        remover: (dominio: string) => Promise<import('./features/canvas/services/dominios').DominiosResposta>
        marcarVisto: (dominio: string, chave: string) => Promise<import('./features/canvas/services/dominios').DominiosResposta>
      }
      /** Catálogo curado: `prepare` instala arquivos, `test` confere, `finish` cadastra; `discard` cancela. */
      mcpCatalog?: {
        list: () => Promise<CliInvokeResult & { items?: import('./features/canvas/services/mcp-catalog').McpCatalogItem[] }>
        /** `aceite`: versão das regras que a pessoa marcou, nas entradas que pedem. */
        prepare: (id: string, opcoes?: { variante?: string; aceite?: number }) => Promise<CliInvokeResult & { cancelled?: boolean }>
        /** Abre o seletor do sistema; `pasta` nula quando a pessoa fecha sem escolher. */
        pickFolder: (id: string) => Promise<CliInvokeResult & { pasta?: string | null }>
        /** Login por código: resolve quando a pessoa termina no site da Microsoft. */
        login: (id: string, conta: string) => Promise<CliInvokeResult & { conta?: string; cancelled?: boolean }>
        cancelLogin: (id: string) => Promise<CliInvokeResult>
        onCode: (callback: (entry: import('./features/canvas/services/mcp-catalog').McpLoginCode) => void) => () => void
        test: (
          id: string,
          secrets: Record<string, string>,
          /**
           * `conexaoNotion`: id da conexão do bloco Tarefas cuja chave o MCP do Notion reaproveita;
           * `bancoNotion`: link do database de tarefas do Felixo Notion MCP.
           */
          opcoes?: { usarSenhaDoObs?: boolean; somenteLeitura?: boolean; projeto?: string; alterar?: boolean; conexaoNotion?: string; podeEscrever?: boolean; bancoNotion?: string },
        ) => Promise<CliInvokeResult & { health?: import('./features/canvas/services/mcp-catalog').McpHealth }>
        finish: (
          id: string,
          secrets: Record<string, string>,
          opcoes?: { emTodoAgente?: boolean; usarSenhaDoObs?: boolean; somenteLeitura?: boolean; projeto?: string; alterar?: boolean; conexaoNotion?: string; podeEscrever?: boolean; bancoNotion?: string },
        ) => Promise<CliInvokeResult & { server?: import('./features/canvas/services/mcp-servers').McpServer }>
        discard: (id: string) => Promise<CliInvokeResult>
        uninstall: (id: string) => Promise<CliInvokeResult & { foraDoApp?: string[]; aviso?: string }>
        onLog: (callback: (entry: { id: string; text: string }) => void) => () => void
        search: (
          query: string,
          cursor?: string,
        ) => Promise<CliInvokeResult & { resultados?: import('./features/canvas/services/mcp-catalog').McpSearchResult[]; proximo?: string | null }>
        draft: (name: string) => Promise<CliInvokeResult & { item?: import('./features/canvas/services/mcp-catalog').McpCatalogItem }>
        updates: () => Promise<CliInvokeResult & { updates?: import('./features/canvas/services/mcp-catalog').McpUpdate[] }>
      }
      /** Gmail do claude.ai nos agentes: `comEnvio` falso (padrão) é só leitura e rascunho. */
      gmail?: {
        getComEnvio: () => Promise<CliInvokeResult & { comEnvio?: boolean }>
        setComEnvio: (comEnvio: boolean) => Promise<CliInvokeResult & { comEnvio?: boolean }>
      }
      /** Drive e Agenda do claude.ai: nomes das contas do Claude em que cada um já está conectado. */
      google?: {
        contasConectadas: () => Promise<CliInvokeResult & { contas?: { drive: string[]; agenda: string[] } }>
      }
      /** GitHub MCP: `escrita` é o cadastro à parte "GitHub (também criar issues e PRs)". */
      githubMcp?: {
        status: () => Promise<CliInvokeResult & { conectado?: boolean; escrita?: boolean }>
        setWrite: (ligar: boolean) => Promise<CliInvokeResult & { conectado?: boolean; escrita?: boolean }>
      }
      /** OBS MCP instalado: testa a conexão; `lerSenha` busca antes a senha atual no arquivo do OBS. */
      obsMcp?: {
        check: (lerSenha: boolean) => Promise<CliInvokeResult & { health?: import('./features/canvas/services/mcp-catalog').McpHealth }>
      }
      /** Add-on do Blender (`blender` e `blender-oficial`): instalar no Blender do computador e testar. */
      blenderMcp?: {
        installAddon: (id: string) => Promise<CliInvokeResult & { aviso?: string }>
        check: (id: string) => Promise<CliInvokeResult & { health?: import('./features/canvas/services/mcp-catalog').McpHealth }>
      }
      /** YouTube: login do Google com o projeto da pessoa; o renderer nunca vê o arquivo nem o token. */
      youtubeMcp?: {
        login: (outroArquivo: boolean) => Promise<CliInvokeResult & { health?: import('./features/canvas/services/mcp-catalog').McpHealth }>
        check: () => Promise<CliInvokeResult & { health?: import('./features/canvas/services/mcp-catalog').McpHealth }>
        cancel: () => Promise<CliInvokeResult>
      }
      /** Remotion sem MCP: o projeto de vídeo criado pelo app e a prévia dele (remotion-projeto.cjs). */
      remotion?: {
        estado: () => Promise<CliInvokeResult & { pasta?: string | null; renderiza?: boolean; criando?: boolean; studio?: string | null }>
        criar: (empresaGrande: boolean) => Promise<CliInvokeResult & { pasta?: string }>
        cancelar: () => Promise<CliInvokeResult>
        abrirStudio: () => Promise<CliInvokeResult & { url?: string }>
        pararStudio: () => Promise<CliInvokeResult>
        abrirPasta: () => Promise<CliInvokeResult>
        onProgresso: (callback: (texto: string) => void) => () => void
      }
      agentPresets?: {
        list: () => Promise<CliInvokeResult & { presets?: Record<string, unknown>[] }>
        save: (
          preset: Record<string, unknown>,
        ) => Promise<CliInvokeResult & { preset?: Record<string, unknown> }>
        delete: (presetId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      agentModels?: {
        /** Lista guardada de uma conta (`accountId` vazio = login do sistema), sem consultar nada. */
        getAccount?: (request: { providerId: string; accountId: string }) => Promise<{ ok: boolean; entry?: AgentModelCatalog[string] | null }>
        /** Consulta a fonte da conta (Codex: cache da conta; Claude: initialize) e guarda. */
        refreshAccount?: (request: { providerId: string; accountId: string }) => Promise<{ ok: boolean; entry?: AgentModelCatalog[string] | null; motivo?: string }>
        get: () => Promise<CliInvokeResult & { catalog?: AgentModelCatalog }>
        refresh: () => Promise<
          CliInvokeResult & {
            catalog?: AgentModelCatalog
            agents?: Record<string, AgentModelStatus>
          }
        >
      }
      cliAccounts?: {
        /** Contas (das CLIs ou do GitHub) mudaram; devolve como parar de escutar. */
        onChanged?: (callback: () => void) => () => void
        list: (providerId?: string) => Promise<{
          ok: boolean
          accounts?: CliAccount[]
          secretStorage?: { ok: boolean; reason: string | null }
          message?: string
        }>
        create: (params: { providerId: string; label: string; authKind?: CliAccountAuthKind }) => Promise<{
          ok: boolean
          account?: CliAccount
          message?: string
        }>
        remove: (
          accountId: string,
          options?: CliAccountRemoveOptions,
        ) => Promise<CliAccountRemoveResult>
        rename: (params: { accountId: string; label: string }) => Promise<{
          ok: boolean
          account?: CliAccount
          message?: string
        }>
        setSecret: (params: { accountId: string; secret: string }) => Promise<{
          ok: boolean
          message?: string
        }>
        /** `available: false` para chave de API ou endereço próprio; `''` é o Login do sistema. */
        claudeRemoteControl?: (accountId: string) => Promise<CliInvokeResult & { available?: boolean }>
      }
      /**
       * Cadeia de contas (§2.5 do plano). Opcional: numa versão sem o serviço,
       * a UI mostra a cadeia como indisponível e nada troca de conta.
       */
      accountChain?: AccountChainBridge
      /**
       * Agente na nuvem (`claude --cloud`). Opcional: numa versão sem o
       * serviço, o cartão mostra o recurso como indisponível.
       */
      cloudSession?: CloudSessionBridge
      phoneSessions?: PhoneSessionsBridge
      claudeApi?: ClaudeApiBridge
      claudeTerminalDefaults?: {
        get: () => Promise<
          { ok: true; options: ClaudeConfigOption[] } & ClaudeTerminalDefaultsState | { ok: false; message: string }
        >
        set: (
          change: ClaudeTerminalDefaultsChange,
        ) => Promise<({ ok: true } & ClaudeTerminalDefaultsState) | { ok: false; message: string }>
      }
      /** Plugins e extensões das CLIs por conta; ausente numa versão sem o serviço. */
      cliPlugins?: CliPluginsBridge
      /** Celular Android (adb e scrcpy); ausente fora do app. */
      androidDevice?: AndroidDeviceBridge
      agentUsage?: {
        list: () => Promise<AgentUsageDashboard>
        refresh: () => Promise<AgentUsageDashboard>
        setSchedulerState: (
          consumerId: 'canvas-panel' | 'chat-modal',
          state: { visible: boolean; performanceMode: boolean },
        ) => void
        /** Só a consulta desta conta; vale o id de qualquer login dela. */
        refreshAccount: (accountId: string) => Promise<AgentUsageDashboard>
        /** Abandona a rodada travada (encerra a consulta) e refaz do zero. */
        reconnect: () => Promise<AgentUsageDashboard>
        /** Só para conta sem login neste computador; as outras saem em Configurações. */
        removeAccount: (accountId: string) => Promise<AgentUsageMutationResult>
        consumeResetCredit: (params: {
          accountId: string
          creditId: string
        }) => Promise<AgentUsageMutationResult>
        claudeStatuslineStatus: () => Promise<ClaudeStatuslineState>
        enableClaudeStatusline: () => Promise<ClaudeStatuslineState>
        disableClaudeStatusline: () => Promise<ClaudeStatuslineState>
        /** Custo equivalente por dia, projeto e modelo, lido das conversas locais. */
        claudeCostHistory: (params?: { days?: number }) => Promise<ClaudeCostHistoryResult>
        /** Sessões com tokens e tempo de trabalho por dia e modelo, do registro do app. */
        usageStats: () => Promise<UsageStatsResult>
        /** Preços de modelos e assinaturas (online ou a tabela embutida) e a cotação do dólar. */
        aiPricing: (params?: { force?: boolean }) => Promise<AiPricingResult>
        onChanged: (
          callback: (dashboard: AgentUsageDashboard) => void,
        ) => () => void
        onAccountChanged: (
          callback: (account: AgentUsageAccount) => void,
        ) => () => void
        onProgress: (
          callback: (progress: AgentUsageProgress) => void,
        ) => () => void
        listSessions: () => Promise<AgentUsageSessionReading[]>
        listExternalSessions: () => Promise<ExternalClaudeSession[]>
        onSessionsChanged: (
          callback: (batch: AgentUsageSessionBatch) => void,
        ) => () => void
      }
      systemDesign?: {
        getConfig: () => Promise<
          CliInvokeResult & { config?: SystemDesignConfig }
        >
        saveConfig: (
          change: SystemDesignConfigChange,
        ) => Promise<CliInvokeResult & { config?: SystemDesignConfig }>
        listDocuments: (request?: { guideKey?: string }) => Promise<
          CliInvokeResult & { documents?: SystemDesignDocumentSummary[] }
        >
        getDocument: (
          path: string,
          guideKey?: string,
        ) => Promise<
          CliInvokeResult & { document?: SystemDesignDocument }
        >
        sync: (request?: SystemDesignSyncRequest) => Promise<CliInvokeResult & SystemDesignSyncResult>
        resetCache: () => Promise<
          CliInvokeResult & { cleared?: number; config?: SystemDesignConfig }
        >
        resolveProject?: (
          directory: string,
        ) => Promise<CliInvokeResult & { project?: SystemDesignProject }>
        saveProject?: (
          root: string,
          change: SystemDesignProjectChange,
        ) => Promise<CliInvokeResult & { project?: SystemDesignProject }>
      }
      chats?: {
        list: (params?: {
          limit?: number
          query?: string
        }) => Promise<CliInvokeResult & { sessions?: unknown[] }>
        save: (session: ChatSession) => Promise<
          CliInvokeResult & { session?: unknown }
        >
        delete: (chatId: string) => Promise<CliInvokeResult & { deleted?: boolean }>
      }
      files?: {
        pickContext: (params: {
          mode: 'files' | 'directory'
        }) => Promise<PickContextResult>
        readImageAttachment: (params: {
          path: string
          name?: string
          type?: string
        }) => Promise<ReadImageAttachmentResult>
        pickImage: () => Promise<PickImageResult>
        openImage: (params: { path: string }) => Promise<CliInvokeResult>
        saveImageCopy: (params: {
          path: string
        }) => Promise<CliInvokeResult & { canceled?: boolean; filePath?: string }>
        duplicateImage: (params: {
          path: string
          name?: string
          prompt?: string
          model?: string
          createdAt?: string
          cost?: number
          requestId?: string
          temporary?: boolean
        }) => Promise<SaveGeneratedImageResult>
        removeGeneratedImage: (params: {
          path: string
        }) => Promise<CliInvokeResult & { deleted?: boolean }>
        saveAttachment: (params: {
          name: string
          type: string
          data: ArrayBuffer
        }) => Promise<SaveAttachmentResult>
        /**
         * Saves whatever image the OS clipboard holds. Used when the paste
         * event reached the renderer without the bitmap, which happens with
         * several Linux screenshot tools.
         */
        saveClipboardImage: () => Promise<SaveAttachmentResult>
        saveTextFile: (params: {
          defaultPath: string
          /** O diálogo começa na pasta Downloads; sem isto, o sistema escolhe a pasta. */
          inDownloads?: boolean
          content: string
          filters?: Array<{ name: string; extensions: string[] }>
        }) => Promise<CliInvokeResult & { canceled?: boolean; filePath?: string }>
        /** Monta um .xlsx de uma planilha no processo principal e grava onde o "Salvar como" indicar. */
        saveXlsxFile: (params: {
          defaultPath: string
          sheetName: string
          headers: string[]
          rows: Array<Array<string | number>>
        }) => Promise<CliInvokeResult & { canceled?: boolean; filePath?: string; truncatedCells?: number }>
        /** Grava vários arquivos de texto numa pasta escolhida; nunca sobrescreve (nome ocupado vira `nome-2.ext`). */
        saveTextFolder: (params: {
          files: Array<{ name: string; content: string }>
        }) => Promise<
          CliInvokeResult & { canceled?: boolean; folderPath?: string; fileNames?: string[] }
        >
      }
      agentSessionLog?: {
        /** CSV ou JSON das sessões de agente do período (ISO), sem texto de prompt. */
        export: (params: {
          from?: string
          to?: string
          format?: 'csv' | 'json'
        }) => Promise<CliInvokeResult & { content?: string; format?: 'csv' | 'json' }>
        /** Relatório da sessão do período (ISO): horas ativas, pausas de mais de 30 min e tempo por frente. */
        report: (params: {
          from?: string
          to?: string
          timeZone?: string
        }) => Promise<CliInvokeResult & { markdown?: string; report?: unknown }>
        /** Resumo do período (ISO) por pessoa responsável, lido do registro de sessões. */
        dailySummary: (params: { from?: string; to?: string }) => Promise<
          CliInvokeResult & { summary?: AgentDailySummaryData }
        >
      }
      settings?: {
        loadOrchestrator: () => Promise<
          CliInvokeResult & { settings?: unknown | null }
        >
        saveOrchestrator: (
          settings: OrchestratorSettings,
        ) => Promise<CliInvokeResult>
        setLocale?: (locale: 'pt-BR' | 'en') => void
        setTheme?: (theme: string) => void
        /** O espelho do tema no processo principal (`app.theme`): só para recuperar a escolha quando o localStorage chega vazio. */
        getTheme?: () => Promise<string | null>
        /** O espelho dos temas importados (`app.customThemes`), com a mesma finalidade. */
        setCustomThemes?: (themes: unknown[]) => void
        getCustomThemes?: () => Promise<unknown[]>
        /** "Voltar ao tema padrão" no menu Exibir ou no atalho; devolve a função que para de ouvir. */
        onResetTheme?: (callback: () => void) => () => void
      }
      updates?: {
        getStatus: () => Promise<CliInvokeResult & { status?: UpdateStatus }>
        check: () => Promise<
          CliInvokeResult & { status?: UpdateStatus; updateInfo?: unknown }
        >
        install: () => Promise<CliInvokeResult & { status?: UpdateStatus }>
        /** Baixa a atualização encontrada quando "baixar automaticamente" está desligado. */
        download?: () => Promise<CliInvokeResult & { status?: UpdateStatus }>
        setAutoDownload?: (enabled: boolean) => Promise<CliInvokeResult & { status?: UpdateStatus }>
        onStatus: (callback: (status: UpdateStatus) => void) => () => void
      }
      /**
       * Instalação automática das CLIs de IA, em segundo plano na primeira
       * abertura do app instalado.
       */
      cliSetup?: {
        getStatus: () => Promise<CliInvokeResult & { status?: CliSetupStatus }>
        retry: () => Promise<CliInvokeResult & { status?: CliSetupStatus }>
        /** "Instalar e atualizar as CLIs sozinho", gravado no processo principal. */
        getAutoInstall?: () => Promise<CliInvokeResult & { enabled?: boolean }>
        setAutoInstall?: (enabled: boolean) => Promise<CliInvokeResult & { enabled?: boolean }>
        /**
         * Só lê: explica por que cada CLI não é vista, sem instalar nada.
         * `supportText` e `effectivePath` já saem minimizados (sem usuário,
         * URL ou segredo).
         */
        diagnose: () => Promise<
          CliInvokeResult & {
            diagnoses?: Array<{
              id: string
              name: string
              status: 'ready' | 'unavailable'
              cause: string | null
              recommendInstall: boolean
              nextAction: { kind: string; text: string }
            }>
            /** PATH com que as CLIs foram procuradas, em ordem e já minimizado. */
            effectivePath?: Array<{ position: number; origin: string; path: string }>
            supportText?: string
          }
        >
        onStatus: (callback: (status: CliSetupStatus) => void) => () => void
      }
      /** `.fxcanvas` aberto pelo sistema; o main lê o arquivo, o renderer não passa caminho. */
      fileOpen?: {
        getPending: () => Promise<
          ({ name: string } & ({ content: string } | { error: string })) | null
        >
        onOpened: (callback: () => void) => () => void
      }
      /** Pergunta rápida: `--pergunta` na linha de comando e a pasta onde a CLI roda. */
      quickQuestion?: {
        getPending: () => Promise<boolean>
        folder: () => Promise<string>
        onOpen: (callback: () => void) => () => void
      }
      git?: {
        getSummary: (params: {
          projectPath: string
        }) => Promise<{
          ok: boolean
          message?: string
          summary?: GitProjectSummary
        }>
        /** Repositórios da conta (`accountId`: id da sessão, `system` ou `default`). */
        cloneListGithub: (params: { accountId: string }) => Promise<
          CliInvokeResult & { repositories?: { name: string; url: string; private: boolean }[] }
        >
        /** O `origin` dos projetos que o app já conhece. */
        cloneListKnown: () => Promise<CliInvokeResult & { repositories?: { name: string; url: string }[] }>
        /** Valida o endereço e o destino; `target` é o caminho que seria criado. */
        clonePreview: (params: { url: string; parentDir: string }) => Promise<
          CliInvokeResult & { name?: string; target?: string | null }
        >
        clone: (params: { url: string; parentDir: string; accountId: string }) => Promise<
          CliInvokeResult & { path?: string; name?: string }
        >
        listFiles: (params: {
          projectPath: string
        }) => Promise<{
          ok: boolean
          message?: string
          tree?: {
            projectPath: string
            files: string[]
            total: number
            truncated: boolean
          }
        }>
        listBranches: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          branches?: string[]
          current?: string | null
        }>
        worktreeInspect: (params: {
          projectPath: string
          name: string
        }) => Promise<{
          ok: boolean
          message?: string
          currentBranch?: string
          defaultBranch?: string
          branch?: string
          path?: string
          warning?: string
        }>
        worktreeCreate: (params: {
          projectPath: string
          name: string
          base: 'head' | 'default'
        }) => Promise<
          { ok: boolean; message?: string; warnings?: string[] } & Partial<
            import('./features/canvas/types').TerminalWorktree
          >
        >
        worktreeStatus: (params: {
          worktree: import('./features/canvas/types').TerminalWorktree
        }) => Promise<{ ok: boolean; message?: string; exists?: boolean; changes?: number; ahead?: number | null }>
        worktreeDiff: (params: {
          worktree: import('./features/canvas/types').TerminalWorktree
        }) => Promise<{ ok: boolean; message?: string; diff?: string; truncated?: boolean; untracked?: string[] }>
        worktreeMerge: (params: {
          worktree: import('./features/canvas/types').TerminalWorktree
        }) => Promise<{ ok: boolean; message?: string; commits?: number }>
        worktreeRemove: (params: {
          worktree: import('./features/canvas/types').TerminalWorktree
          force?: boolean
        }) => Promise<{ ok: boolean; message?: string; removed?: boolean; reason?: 'dirty' | 'live' }>
        createBranch: (params: { projectPath: string; branch: string }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        resolveFolder: (params: { folderPath: string }) => Promise<{
          ok: boolean
          message?: string
          /** Raiz do repositório que contém a pasta, ou `null` quando não há git. */
          root?: string | null
        }>
        init: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          summary?: GitProjectSummary
        }>
        getCommit: (params: { projectPath: string; hash: string }) => Promise<{
          ok: boolean
          message?: string
          files?: GitCommitFile[]
        }>
        getCommitDiff: (params: {
          projectPath: string
          hash: string
          filePath: string
          originalPath?: string
        }) => Promise<{
          ok: boolean
          message?: string
          diff?: GitFileDiff
        }>
        fetch: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        switchBranch: (params: { projectPath: string; branch: string }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        getLog: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          commits?: GitCommit[]
        }>
        push: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        pull: (params: { projectPath: string }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        discardFile: (params: {
          projectPath: string
          filePath: string
          originalPath?: string
          untracked?: boolean
        }) => Promise<{
          ok: boolean
          message?: string
          summary?: GitProjectSummary
        }>
        readFile: (params: { projectPath: string; filePath: string }) => Promise<{
          ok: boolean
          message?: string
          file?: GitRepoFile
        }>
        stageAll: (params: {
          projectPath: string
        }) => Promise<{
          ok: boolean
          message?: string
          summary?: GitProjectSummary
        }>
        unstageAll: (params: {
          projectPath: string
        }) => Promise<{
          ok: boolean
          message?: string
          summary?: GitProjectSummary
        }>
        commit: (params: {
          projectPath: string
          message: string
          description?: string
          /** Só estes arquivos entram; sem a lista, vai o que está no stage. */
          files?: string[]
        }) => Promise<{
          ok: boolean
          message?: string
          output?: string
          summary?: GitProjectSummary
        }>
        getFileDiff: (params: {
          projectPath: string
          filePath: string
          originalPath?: string
          untracked?: boolean
        }) => Promise<{
          ok: boolean
          message?: string
          diff?: GitFileDiff
        }>
      }
      fetchAll?: {
        getState: () => Promise<{
          ok: boolean
          phase?: FetchAllProgress['phase']
          busy?: boolean
          plan?: FetchAllPlan | null
          scanMode?: string
        }>
        getSettings: () => Promise<{
          ok: boolean
          message?: string
          settings?: FetchAllSettings
        }>
        saveSettings: (settings: FetchAllSettings) => Promise<{
          ok: boolean
          message?: string
          settings?: FetchAllSettings
        }>
        /** Seletor nativo de pastas; cancelar devolve `paths` vazio. Não grava nada. */
        pickRoots: (params?: { title?: string }) => Promise<{
          ok: boolean
          message?: string
          paths?: string[]
        }>
        getScope: () => Promise<{
          ok: boolean
          message?: string
          scope?: FetchAllScanScope
        }>
        scan: (params?: {
          useCache?: boolean
          confirmUnconfiguredScope?: boolean
          scopeKey?: string
        }) => Promise<{
          ok: boolean
          message?: string
          cancelled?: boolean
          needsScopeConfirmation?: boolean
          scope?: FetchAllScanScope
          plan?: FetchAllPlan
          scanMode?: string
        }>
        execute: (params?: { autoCommit?: boolean }) => Promise<{
          ok: boolean
          message?: string
          results?: FetchAllActionResult[]
          reportPath?: string
        }>
        cancel: () => Promise<{ ok: boolean; cancelled: boolean }>
        ignorePath: (params: { path: string }) => Promise<{
          ok: boolean
          message?: string
          settings?: FetchAllSettings
          plan?: FetchAllPlan | null
        }>
        unignorePath: (params: { path: string }) => Promise<{
          ok: boolean
          message?: string
          settings?: FetchAllSettings
        }>
        onProgress: (callback: (progress: FetchAllProgress) => void) => () => void
        listRequests: () => Promise<{
          ok: boolean
          message?: string
          requests?: FetchAllAgentRequest[]
        }>
        resolveRequest: (params: { id: string; aceito: boolean }) => Promise<{
          ok: boolean
          message?: string
          resolved?: FetchAllAgentRequest | null
          resultado?: {
            ok: boolean
            message?: string
            results?: FetchAllActionResult[]
            reportPath?: string
          }
        }>
        onRequests: (
          callback: (data: { requests: FetchAllAgentRequest[] }) => void,
        ) => () => void
      }
      qaLogger?: {
        getEntries: () => Promise<QaLogEntry[]>
        clear: () => Promise<CliInvokeResult>
        log: (entry: QaLogEntryInput) => Promise<QaLogEntry>
        onEntry: (callback: (entry: QaLogEntry) => void) => () => void
        onCleared: (callback: () => void) => () => void
        /** Botão "Reportar problema": versão, SO, últimas entradas e estado das CLIs, já redigido — pronto pra anexar numa task. */
        buildReport: () => Promise<{ ok: boolean; filePath: string; report: unknown }>
      }
    }
  }
}

export {}
