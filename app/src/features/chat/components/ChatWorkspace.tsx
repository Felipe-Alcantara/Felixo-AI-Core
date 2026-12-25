import { translate } from '../../i18n/i18n-store'
import { useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGrid, PanelLeft } from 'lucide-react'
import { initialModels, ideaStarters } from '../data/models'
import {
  createAssistantMessage,
  createUserMessage,
  formatTime,
  initialMessages,
} from '../services/chat-service'
import { describeChatResumeNotice } from '../services/chat-resume-notice'
import {
  createCliPrompt,
  createOrchestrationPromptHint,
  resolveActiveProjectCwd,
  shouldUseLeanContextForCurrentPrompt,
  resolveChatTurnModel,
} from '../services/cli-prompt'
import {
  createNextMessageId,
  createSessionId,
  findLastAssistantMessageIndex,
  formatAwaitingAgentsStatus,
  formatOrchestrationRunStatus,
  formatOrchestrationStatusLabel,
  inferAvailabilityCliType,
  resolveErrorAvailabilityStatus,
} from '../services/stream-status'
import { createSystemDesignGuidesPromptBlock } from '../services/system-design-prompt'
import { useSystemDesignSettings } from '../../shared/system-design/useSystemDesignSettings'
import { useProjectGuides } from '../../shared/system-design/useProjectGuides'
import {
  createSuggestedExportFileName,
  exportChat,
} from '../services/chat-export'
import type { ExportFormat } from '../services/chat-export'
import {
  createChatSessionFromMessages,
  createChatSessionId,
  deleteChatSessionFromBackend,
  loadChatSessionsFromBackend,
  saveChatSessionToBackend,
} from '../services/chat-history-storage'
import {
  areModelsEquivalent,
  createModelDedupeKey,
  dedupeModels,
  deleteModelFromBackend,
  hasModelsBackendMigrationRun,
  loadModels,
  loadModelsFromBackend,
  markModelsBackendMigrationRun,
  preferModelForDedupe,
  saveModels,
  saveModelsToBackend,
} from '../services/model-storage'
import { createNoteFromMessages } from '../services/note-storage'
import {
  createGlobalMemoriesContextBlock,
  createModelCapabilityProfiles,
  createOrchestratorContextBlock,
  createSkillsContextBlock,
  loadInitialOrchestratorSettings,
  loadOrchestratorSettings,
  onOrchestratorSettingsPublished,
  saveOrchestratorSettings,
} from '../../shared/orchestrator/orchestrator-settings-storage'
import { AgentAccessBadge } from '../../shared/orchestrator/AgentAccessBadge'
import { buildDocsIndexForProject, type DocsIndexEntry } from '../services/project-storage'
import { useAppTheme } from '../../shared/theme/theme-context'
import type {
  AutomationDefinition,
  ChatMessage,
  ChatSession,
  ContextAttachment,
  Model,
  ModelAvailabilityStatus,
  ModelId,
  OrchestratorSettings,
  Project,
  ProjectNote,
  StreamEvent,
} from '../types'
import { useTerminalOutput } from '../hooks/useTerminalOutput'
import {
  createManualPromptInsertion,
  toPromptInsertionMetadata,
} from '../../shared/types/prompt-insertion'
import { useAutomations } from '../hooks/useAutomations'
import { useNotes } from '../hooks/useNotes'
import { withReplyLanguage } from '../../i18n/reply-language'
import { useI18n } from '../../i18n/useI18n'
import { useProjects } from '../hooks/useProjects'
import { useProviderSwitchRequests } from '../hooks/useProviderSwitchRequests'
import { useChatAccount } from '../hooks/useChatAccount'
import { formatProviderSwitchWaitingStatus } from '../services/provider-switch'
import { AutomationsModal } from './AutomationsModal'
import { AgentUsageLimitsModal } from './AgentUsageLimitsModal'
import { requestTerminalOnCanvas } from '../../canvas/services/pending-terminal'
import { ChatExportModal } from './ChatExportModal'
import { CodePanel } from './CodePanel'
import { ModelConfigModal } from './ModelConfigModal'
import { ModelManagerModal } from './ModelManagerModal'
import { NotesModal } from './NotesModal'
import { ProjectsModal } from './ProjectsModal'
import { ProviderSwitchRequestList } from './ProviderSwitchRequest'
import { AppSidebar } from './AppSidebar'
import { ChatThread } from './ChatThread'
import { Composer } from './Composer'
import { OrchestrationDashboardPanel } from './OrchestrationDashboardPanel'
import { QaLoggerPanel } from './QaLoggerPanel'
import { SkillsModal } from './SkillsModal'
import { TerminalPanel } from './TerminalPanel'
import { ExitPresence } from '../../shared/components/ExitPresence'

type ResetConversationThreadOptions = { resetProjectDiff?: boolean }

type ChatWorkspaceProps = {
  /** Switches back to the canvas screen. Omitted when chat is the only screen. */
  onBack?: () => void
}

export function ChatWorkspace({ onBack }: ChatWorkspaceProps) {
  // O `t` do hook, e não `translate()`: é ele que redesenha a tela quando o idioma troca.
  const { t } = useI18n()
  const [models, setModels] = useState<Model[]>(() => loadModels(initialModels))
  const [selectedModelId, setSelectedModelId] = useState<ModelId>(
    initialModels[0]?.id ?? '',
  )
  const [messages, setMessages] = useState<ChatMessage[]>(initialMessages)
  const [sessions, setSessions] = useState<ChatSession[]>([])
  // O tema é do app inteiro, não desta tela: quem guarda e aplica é o
  // ThemeProvider, para que a escolha valha também no canvas.
  const { theme } = useAppTheme()
  const {
    projects,
    activeProjectIds,
    activeProjects,
    addProjects,
    removeProject,
    updateProject,
    toggleProject,
  } = useProjects()
  const { notes, saveNote, deleteNote } = useNotes()
  const [orchestratorSettings, setOrchestratorSettings] =
    useState<OrchestratorSettings>(() => loadInitialOrchestratorSettings())
  const { automations, customAutomations, addCustomAutomation, removeCustomAutomation } =
    useAutomations()
  const [contextAttachments, setContextAttachments] = useState<ContextAttachment[]>([])
  const [input, setInput] = useState('')
  const [isModelManagerOpen, setIsModelManagerOpen] = useState(false)
  const [modelConfigTargetId, setModelConfigTargetId] = useState<ModelId | null>(null)
  const [isProjectsOpen, setIsProjectsOpen] = useState(false)
  const [isAutomationsOpen, setIsAutomationsOpen] = useState(false)
  const [isCodePanelOpen, setIsCodePanelOpen] = useState(false)
  const [isExportOpen, setIsExportOpen] = useState(false)
  const [isNotesOpen, setIsNotesOpen] = useState(false)
  const [isAgentUsageOpen, setIsAgentUsageOpen] = useState(false)
  const [isSkillsOpen, setIsSkillsOpen] = useState(false)
  const [activeSessionId, setActiveSessionId] = useState<string | null>(null)
  const [activeOrchestrationRunId, setActiveOrchestrationRunId] = useState<string | null>(null)
  const [orchestrationStatusText, setOrchestrationStatusText] = useState<string | null>(null)
  const providerSwitches = useProviderSwitchRequests()
  // Enquanto uma troca de provedor espera a pessoa, a linha de status diz isso
  // (a sondagem do run só enxergaria "aguardando sub-agentes").
  const statusLineText =
    formatProviderSwitchWaitingStatus(providerSwitches.requests) ?? orchestrationStatusText
  const [modelAvailability, setModelAvailability] = useState<
    Record<string, ModelAvailabilityStatus>
  >({})
  const [isSidebarOpen, setIsSidebarOpen] = useState(true)
  // A atividade da CLI nasce recolhida: aberta, ela ocupa um terço da tela
  // para dizer "aguardando execução". O trilho recolhido pulsa quando há
  // algo rodando, então fechada ela não esconde o que importa.
  const [isTerminalPanelOpen, setIsTerminalPanelOpen] = useState(false)
  const [isOrchestrationDashboardOpen, setIsOrchestrationDashboardOpen] = useState(false)
  const [isQaLoggerOpen, setIsQaLoggerOpen] = useState(false)
  const activeSessionIdRef = useRef<string | null>(null)
  const activeThreadIdRef = useRef<string | null>(null)
  const activeChatSessionIdRef = useRef<string | null>(null)
  const conversationThreadIdRef = useRef<string | null>(null)
  const conversationModelIdRef = useRef<ModelId | null>(null)
  const messagesRef = useRef(messages)
  const sessionsRef = useRef(sessions)
  // Conversas excluídas nesta tela. Salvar reativa a conversa no backend
  // (`chats:save` limpa o `archived_at`), então nenhum salvamento atrasado — o
  // debounce de 500ms, um streaming ainda chegando, a resposta de um save já em
  // voo — pode reescrever uma conversa que a pessoa acabou de excluir.
  const deletedChatSessionIdsRef = useRef<Set<string>>(new Set())
  // A conversa aberta por último. Vinda da busca (antiga ou arquivada), ela não
  // está em `sessions`, e sem ela o próximo save perderia a data de criação.
  const openedSessionRef = useRef<ChatSession | null>(null)
  const chatHistoryLoadedRef = useRef(false)
  const orchestratorSettingsLoadedRef = useRef(false)
  const orchestratorSettingsUserEditedRef = useRef(false)
  const orchestratorSettingsRef = useRef(orchestratorSettings)
  const modelsRef = useRef(models)
  const modelsUserEditedRef = useRef(false)
  const modelsBackendLoadedRef = useRef(false)
  const lastSentProjectIdsRef = useRef<Set<string>>(new Set())
  const messageThreadIdsRef = useRef<Map<string, string>>(new Map())
  // Preenchidos por um efeito a cada renderização, antes de qualquer evento ou salvamento.
  const streamHandlerRef = useRef<(event: StreamEvent) => void>(() => {})
  const persistSessionRef = useRef<(messagesToPersist: ChatMessage[]) => void>(() => {})
  const {
    sessions: terminalSessions,
    startSession: startTerminalSession,
    markSessionStatus: markTerminalSessionStatus,
    clearSessions: clearTerminalSessions,
    getCompleteSessions: getCompleteTerminalSessions,
  } = useTerminalOutput()

  const { state: systemDesignState } = useSystemDesignSettings()
  // Guias por projeto: os projetos ativos que trazem os próprios guias valem,
  // dentro deles, no lugar dos guias gerais.
  const activeProjectPaths = useMemo(() => activeProjects.map((project) => project.path), [activeProjects])
  const { projects: activeProjectGuides } = useProjectGuides(activeProjectPaths)

  const selectedModel = useMemo(
    () =>
      models.find((model) => model.id === selectedModelId) ??
      models[0] ??
      null,
    [models, selectedModelId],
  )
  // Conta do chat: trocável a qualquer momento; vale a partir da próxima mensagem.
  const chatAccount = useChatAccount(selectedModel?.cliType)
  // O texto que o envio mandaria agora, e o modelo da última resposta pedida.
  const draftContent =
    input.trim() || (contextAttachments.length > 0 ? 'Analise os anexos enviados.' : '')
  const [runningModel, setRunningModel] = useState<Model | null>(null)


  const [projectDocsIndexes, setProjectDocsIndexes] = useState<
    Record<string, { entries: DocsIndexEntry[]; docsPath: string }>
  >({})

  useEffect(() => {
    let cancelled = false

    async function rebuildIndexes() {
      const indexes: Record<string, { entries: DocsIndexEntry[]; docsPath: string }> = {}

      for (const project of activeProjects) {
        if (project.docsDirectory) {
          const result = await buildDocsIndexForProject(project)
          if (result && result.entries.length > 0 && !cancelled) {
            indexes[project.id] = result
          }
        }
      }

      if (!cancelled) setProjectDocsIndexes(indexes)
    }

    void rebuildIndexes()
    return () => { cancelled = true }
  }, [activeProjects])

  const meaningfulMessagesCount = useMemo(
    () => messages.filter((message) => message.content.trim()).length,
    [messages],
  )
  const suggestedExportFileName = useMemo(
    () => createSuggestedExportFileName(messages, 'markdown'),
    [messages],
  )

  const runtimeLabel = window.felixo?.versions.electron
    ? `Electron ${window.felixo.versions.electron}`
    : 'Web'

  useEffect(() => {
    messagesRef.current = messages
  }, [messages])

  useEffect(() => {
    sessionsRef.current = sessions
  }, [sessions])

  useEffect(() => {
    let cancelled = false

    loadChatSessionsFromBackend()
      .then((backendSessions) => {
        if (cancelled) {
          return
        }

        chatHistoryLoadedRef.current = true

        if (backendSessions !== null) {
          setSessions(backendSessions)
        }
      })
      .catch(() => {
        chatHistoryLoadedRef.current = true
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!messages.some((message) => message.content.trim())) {
      return
    }

    const saveTimer = window.setTimeout(() => {
      persistSessionRef.current(messages)
    }, 500)

    return () => window.clearTimeout(saveTimer)
    // Persist only when messages change; refs keep the active session fresh.
  }, [messages])

  useEffect(() => {
    orchestratorSettingsRef.current = orchestratorSettings
  }, [orchestratorSettings])

  useEffect(() => {
    modelsRef.current = models
    if (modelsBackendLoadedRef.current) {
      void saveModelsToBackend(models)
    }
  }, [models])

  useEffect(() => {
    let cancelled = false

    loadModelsFromBackend()
      .then((backendModels) => {
        if (cancelled || backendModels === null) {
          return
        }

        modelsBackendLoadedRef.current = true

        if (backendModels.length > 0) {
          if (modelsUserEditedRef.current) {
            void saveModelsToBackend(modelsRef.current)
            markModelsBackendMigrationRun()
            return
          }
          setModels(backendModels)
          markModelsBackendMigrationRun()
          return
        }

        if (
          !hasModelsBackendMigrationRun() &&
          modelsRef.current.length > 0
        ) {
          void saveModelsToBackend(modelsRef.current).then((saved) => {
            if (saved) {
              markModelsBackendMigrationRun()
            }
          })
          return
        }

        markModelsBackendMigrationRun()
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [])

  // As Configurações gravam por fora: sem isto o Chat seguiria com o valor velho.
  useEffect(() => onOrchestratorSettingsPublished(setOrchestratorSettings), [])

  useEffect(() => {
    let cancelled = false

    loadOrchestratorSettings()
      .then((settings) => {
        if (cancelled) {
          return
        }

        orchestratorSettingsLoadedRef.current = true

        if (orchestratorSettingsUserEditedRef.current) {
          void saveOrchestratorSettings(orchestratorSettingsRef.current)
          return
        }

        setOrchestratorSettings(settings)
      })
      .catch(() => {
        orchestratorSettingsLoadedRef.current = true
      })

    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!activeOrchestrationRunId || !window.felixo?.cli?.orchestrationStatus) {
      return
    }

    const pollStatus = () => {
      window.felixo?.cli
        ?.orchestrationStatus({ runId: activeOrchestrationRunId })
        .then((result) => {
          if (!result.ok || !result.run) {
            return
          }

          setOrchestrationStatusText(formatOrchestrationRunStatus(result.run))

          if (result.run.status === 'completed' || result.run.status === 'failed') {
            setActiveOrchestrationRunId(null)
          }
        })
        .catch(() => {})
    }

    pollStatus()
    const intervalId = window.setInterval(pollStatus, 1500)

    return () => window.clearInterval(intervalId)
  }, [activeOrchestrationRunId])

  useEffect(() => {
    return window.felixo?.cli?.onStream?.((event) => {
      streamHandlerRef.current(event)
    })
  }, [])

  useEffect(() => {
    if (!orchestratorSettingsLoadedRef.current) {
      return
    }

    if (!orchestratorSettingsUserEditedRef.current) {
      return
    }

    void saveOrchestratorSettings(orchestratorSettings)
  }, [orchestratorSettings])

  function sendMessage() {
    const content = draftContent

    if (!content || activeSessionIdRef.current) {
      return
    }

    if (!selectedModel) {
      setIsModelManagerOpen(true)
      return
    }

    if (selectedModel.cliType === 'unknown') {
      appendImmediateError(
        content,
        selectedModel,
        translate('chat.semTipoCli'),
      )
      setInput('')
      return
    }

    if (!window.felixo?.cli) {
      appendImmediateError(
        content,
        selectedModel,
        translate('chat.semBridge'),
      )
      setInput('')
      return
    }

    const sessionId = createSessionId()
    const promptInsertion = toPromptInsertionMetadata(
      createManualPromptInsertion(content, { autoSubmit: false }),
    )
    ensureActiveChatSessionId()
    const useLeanContext = shouldUseLeanContextForCurrentPrompt(content)
    const threadId = useLeanContext
      ? createSessionId()
      : getConversationThreadId(selectedModel)
    const cliCwd = useLeanContext
      ? undefined
      : resolveActiveProjectCwd(activeProjects)
    const prevIds = lastSentProjectIdsRef.current
    const added = activeProjects.filter((p) => !prevIds.has(p.id))
    const removed = [...prevIds]
      .filter((id) => !activeProjectIds.has(id))
      .map((id) => projects.find((p) => p.id === id))
      .filter(Boolean) as Project[]
    const projectDiff = { added, removed }
    lastSentProjectIdsRef.current = new Set(activeProjectIds)
    const orchestrationHint = createOrchestrationPromptHint(content, sessionId)
    const modelCapabilities = createModelCapabilityProfiles(
      models,
      orchestratorSettings,
      modelAvailability,
    )
    const baseContextBlock = createOrchestratorContextBlock(
      modelCapabilities,
      orchestratorSettings,
    )
    const systemDesignBlock = createSystemDesignGuidesPromptBlock({
      config: systemDesignState.config,
      documentsByGuide: systemDesignState.documentsByGuide,
      projects: activeProjectPaths
        .map((directory) => activeProjectGuides[directory])
        .filter((project): project is NonNullable<typeof project> => Boolean(project)),
    })
    const orchestrationContextBlock = systemDesignBlock
      ? `${baseContextBlock}\n\n${systemDesignBlock}`
      : baseContextBlock
    const globalMemoriesContextBlock = createGlobalMemoriesContextBlock(
      orchestratorSettings,
    )
    const skillsContextBlock = createSkillsContextBlock(orchestratorSettings)
    const messageAttachments = contextAttachments.map((attachment) => ({
      ...attachment,
    }))

    const cliPrompt = createCliPrompt(
      messages,
      content,
      models,
      selectedModel,
      activeProjects,
      projectDiff,
      messageAttachments,
      {
        orchestrationHint,
        orchestrationContextBlock,
        globalMemoriesContextBlock,
        skillsContextBlock,
        projectDocsIndexes,
      },
    )
    const resumePrompt = createCliPrompt(
      messages,
      content,
      models,
      selectedModel,
      activeProjects,
      projectDiff,
      messageAttachments,
      {
        includeHistory: false,
        orchestrationHint,
        orchestrationContextBlock,
        globalMemoriesContextBlock,
        skillsContextBlock,
        projectDocsIndexes,
      },
    )

    setMessages((currentMessages) => [
      ...currentMessages,
      createUserMessage(content, messageAttachments),
      createAssistantMessage(selectedModel, sessionId),
    ])
    setInput('')
    setContextAttachments([])
    messageThreadIdsRef.current.set(sessionId, threadId)
    startTerminalSession(threadId)
    setActiveStreamingSession(sessionId, threadId)

    // When the orchestration protocol is being injected, this CLI is acting
    // as the orchestrator-mor. Force the top-tier variant regardless of what
    // the Composer shows: a small variant on the orchestrator breaks routing
    // (it can't see the catalog, can't reason about delegation properly, etc).
    const effectiveModel = resolveChatTurnModel(selectedModel, content)
    setRunningModel(effectiveModel)

    window.felixo.cli
      .send({
        sessionId,
        threadId,
        prompt: cliPrompt,
        resumePrompt,
        promptHint: content,
        promptInsertion,
        model: effectiveModel,
        cwd: cliCwd,
        availableModels: models,
        orchestratorSettings,
        account: chatAccount.selection,
      })
      .then((result) => {
        // Ex.: nenhuma conta da cadeia estava apta e o pedido foi pelo Login do sistema.
        // O aviso de conta e o de retomada dividem o lugar do compositor.
        const resumeNotice = result.ok
          ? describeChatResumeNotice(result.resume, { command: effectiveModel.command, cwd: cliCwd })
          : null
        chatAccount.setNotice(
          result.ok ? ([result.accountNotice, resumeNotice].filter(Boolean).join(' ') || null) : null,
        )
        if (!result.ok) {
          markTerminalSessionStatus(threadId, 'error')
          completeAssistantMessage(
            sessionId,
            result.message ?? translate('chat.falhaIniciarCli'),
            'error',
          )
        }
      })
      .catch((error: unknown) => {
        markTerminalSessionStatus(threadId, 'error')
        completeAssistantMessage(
          sessionId,
          error instanceof Error ? error.message : translate('chat.falhaIniciarCli'),
          'error',
        )
      })
  }

  function resetChat() {
    persistCurrentSession(messagesRef.current)
    clearConversation()
  }

  /** Volta a tela para um chat novo sem salvar a conversa que estava aberta. */
  function clearConversation() {
    const backendThreadIds = collectKnownBackendThreadIds()

    setInput('')
    setContextAttachments([])
    stopStreaming()
    resetBackendThreads(backendThreadIds)
    setActiveStreamingSession(null)
    activeChatSessionIdRef.current = null
    activeSessionIdRef.current = null
    activeThreadIdRef.current = null
    setMessages(initialMessages)
    clearTerminalSessions({ ignoreSessionIds: backendThreadIds })
    clearOrchestrationStatus()
    resetConversationThread()
    lastSentProjectIdsRef.current = new Set()
    window.felixo?.qaLogger?.clear?.()
  }

  function saveCurrentSession() {
    persistCurrentSession(messagesRef.current)
  }

  function persistCurrentSession(messagesToPersist: ChatMessage[]) {
    const chatSessionId = ensureActiveChatSessionId()

    if (deletedChatSessionIdsRef.current.has(chatSessionId)) {
      return
    }

    const existingSession =
      sessionsRef.current.find((session) => session.id === chatSessionId) ??
      (openedSessionRef.current?.id === chatSessionId ? openedSessionRef.current : null)
    const session = createChatSessionFromMessages(
      chatSessionId,
      messagesToPersist,
      existingSession,
    )

    if (!session) {
      return
    }

    upsertChatSession(session)

    if (chatHistoryLoadedRef.current || window.felixo?.chats?.save) {
      void saveChatSessionToBackend(session).then((savedSession) => {
        if (savedSession) {
          upsertChatSession(savedSession)
        }
      })
    }
  }

  function ensureActiveChatSessionId() {
    if (!activeChatSessionIdRef.current) {
      activeChatSessionIdRef.current = createChatSessionId()
    }

    return activeChatSessionIdRef.current
  }

  function upsertChatSession(session: ChatSession) {
    if (deletedChatSessionIdsRef.current.has(session.id)) {
      return
    }

    setSessions((currentSessions) => {
      const nextSessions = [
        session,
        ...currentSessions.filter((item) => item.id !== session.id),
      ]

      return nextSessions.sort(
        (a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt),
      )
    })
  }

  function loadSession(session: ChatSession) {
    const backendThreadIds = collectKnownBackendThreadIds()

    saveCurrentSession()
    setInput('')
    setContextAttachments([])
    stopStreaming()
    resetBackendThreads(backendThreadIds)
    setActiveStreamingSession(null)
    clearOrchestrationStatus()
    resetConversationThread()
    activeChatSessionIdRef.current = session.id
    openedSessionRef.current = session
    // Reabrir pela busca uma conversa excluída nesta tela libera o save de novo.
    deletedChatSessionIdsRef.current.delete(session.id)
    setMessages(session.messages.map((message) => ({ ...message, isStreaming: false })))
  }

  /**
   * Exclui uma conversa do histórico. O backend arquiva (`archived_at`) em vez
   * de apagar as linhas; para a tela, ela sai da lista e, se estava aberta, a
   * tela volta para um chat novo — sem salvar, senão o save a reativaria.
   */
  async function deleteSession(session: ChatSession) {
    if (
      !window.confirm(
        translate('chat.excluirConversa.pergunta', { titulo: session.title }),
      )
    ) {
      return
    }

    // Marca antes de esperar o backend: um save atrasado da conversa aberta
    // que dispare durante a espera não pode desfazer a exclusão.
    deletedChatSessionIdsRef.current.add(session.id)
    const result = await deleteChatSessionFromBackend(session.id)
    const isOpen = activeChatSessionIdRef.current === session.id

    if (result.status === 'failed') {
      deletedChatSessionIdsRef.current.delete(session.id)
      // O save que a marca segurou durante a espera não volta sozinho.
      if (isOpen) {
        saveCurrentSession()
      }
      window.alert(result.message)
      return
    }

    setSessions((currentSessions) =>
      currentSessions.filter((item) => item.id !== session.id),
    )

    if (isOpen) {
      clearConversation()
    }
  }

  function addContextAttachments(attachments: ContextAttachment[]) {
    setContextAttachments((currentAttachments) => [
      ...currentAttachments,
      ...attachments.filter(
        (attachment) =>
          !currentAttachments.some(
            (currentAttachment) =>
              currentAttachment.path &&
              attachment.path &&
              currentAttachment.path === attachment.path,
          ),
      ),
    ])
  }

  function removeContextAttachment(attachmentId: string) {
    setContextAttachments((currentAttachments) =>
      currentAttachments.filter((attachment) => attachment.id !== attachmentId),
    )
  }

  function applyAutomation(automation: AutomationDefinition) {
    setInput((currentInput) => {
      const separator = currentInput.trim() ? '\n\n' : ''
      return withReplyLanguage(`${currentInput}${separator}${automation.prompt} `)
    })
    setIsAutomationsOpen(false)
  }

  function updateOrchestratorSettings(settings: OrchestratorSettings) {
    orchestratorSettingsUserEditedRef.current = true
    setOrchestratorSettings(settings)
  }

  function useNoteAsContext(note: ProjectNote) {
    addContextAttachments([
      {
        id: `note-${note.id}-${Date.now()}`,
        name: `Nota: ${note.title}`,
        type: 'text/markdown',
        size: new TextEncoder().encode(note.content).length,
        contentPreview: note.content,
      },
    ])
    setIsNotesOpen(false)
  }

  function createNoteFromCurrentChat() {
    if (meaningfulMessagesCount === 0) {
      return
    }

    saveNote(createNoteFromMessages(messages, models))
  }

  async function exportCurrentChat(
    format: ExportFormat,
    fileName: string,
  ) {
    const terminalSessionsForExport = await getCompleteTerminalSessions()
    const result = await exportChat({
      format,
      fileName,
      messages,
      models,
      activeProjects,
      attachments: contextAttachments,
      terminalSessions: terminalSessionsForExport,
    })
    if (!result.ok && !result.canceled) {
      window.alert(result.message ?? translate('chat.falhaExportar'))
      return
    }
    if (result.canceled) {
      return
    }
    setIsExportOpen(false)
  }

  function addModel(model: Model) {
    const existingModel = models.find((item) => areModelsEquivalent(item, model))

    if (existingModel) {
      const preferredModel = preferModelForDedupe(existingModel, model)

      stopStreaming()

      if (preferredModel !== existingModel) {
        setModels((currentModels) => {
          const nextModels = dedupeModels(
            currentModels.map((currentModel) =>
              areModelsEquivalent(currentModel, preferredModel)
                ? preferredModel
                : currentModel,
            ),
          )
          saveModels(nextModels)
          return nextModels
        })
      }

      setSelectedModelId(preferredModel.id)
      resetConversationThread({ resetProjectDiff: false })
      return
    }

    stopStreaming()
    setModels((currentModels) => {
      const nextModels = dedupeModels([...currentModels, model])
      saveModels(nextModels)
      return nextModels
    })
    setSelectedModelId(model.id)
    resetConversationThread({ resetProjectDiff: false })
  }

  function updateModel(updatedModel: Model) {
    stopStreaming()
    setModels((currentModels) => {
      const nextModels = dedupeModels(
        currentModels.map((model) =>
          model.id === updatedModel.id ? updatedModel : model,
        ),
      )
      saveModels(nextModels)
      return nextModels
    })

    if (updatedModel.id === selectedModelId) {
      resetConversationThread({ resetProjectDiff: false })
    }
  }

  function updateSelectedModelConfig(
    patch: Partial<Pick<Model, 'providerModel' | 'reasoningEffort' | 'fastMode'>>,
  ) {
    if (!selectedModel) {
      return
    }

    const updatedModel = { ...selectedModel }

    if ('providerModel' in patch) {
      const providerModel = patch.providerModel?.trim() ?? ''
      updatedModel.providerModel = providerModel || undefined
    }

    if ('reasoningEffort' in patch) {
      updatedModel.reasoningEffort = patch.reasoningEffort
    }

    if ('fastMode' in patch) {
      updatedModel.fastMode = patch.fastMode
    }

    updateModel(updatedModel)
  }

  function removeModel(modelToRemove: Model) {
    stopStreaming()
    resetConversationThread({ resetProjectDiff: false })
    modelsUserEditedRef.current = true
    if (modelsBackendLoadedRef.current) {
      void deleteModelFromBackend(modelToRemove.id)
    }
    setModels((currentModels) => {
      const modelToRemoveDedupeKey = createModelDedupeKey(modelToRemove)
      const nextModels = currentModels.filter(
        (model) =>
          model.id !== modelToRemove.id &&
          createModelDedupeKey(model) !== modelToRemoveDedupeKey,
      )
      saveModels(nextModels)

      if (!nextModels.some((model) => model.id === selectedModelId)) {
        setSelectedModelId(nextModels[0]?.id ?? '')
      }

      return nextModels
    })
  }

  function clearModels() {
    stopStreaming()
    setModels([])
    saveModels([])
    setSelectedModelId('')
    resetConversationThread({ resetProjectDiff: false })
  }

  function selectModel(modelId: ModelId) {
    if (modelId === selectedModelId) {
      return
    }

    setSelectedModelId(modelId)
    stopStreaming()
    resetConversationThread({ resetProjectDiff: false })
  }

  function openModelSettingsFor(modelId: ModelId) {
    setModelConfigTargetId(modelId)
  }

  function collectKnownBackendThreadIds() {
    return [
      conversationThreadIdRef.current,
      activeThreadIdRef.current,
      ...terminalSessions.flatMap((session) => [
        session.sessionId,
        session.parentThreadId ?? null,
      ]),
    ]
  }

  function resetBackendThreads(threadIds: Array<string | null | undefined>) {
    const uniqueThreadIds = new Set(
      threadIds.filter((threadId): threadId is string => Boolean(threadId)),
    )

    for (const threadId of uniqueThreadIds) {
      window.felixo?.cli?.resetThread?.({ threadId })
    }
  }

  function stopStreaming() {
    const sessionId = activeSessionIdRef.current
    const threadId = activeThreadIdRef.current

    if (!sessionId) {
      return
    }

    window.felixo?.cli
      ?.stop({ sessionId, threadId: threadId ?? undefined })
      .then((result) => {
        if (result.ok || activeSessionIdRef.current !== sessionId) {
          return
        }

        markTerminalSessionStatus(threadId ?? resolveThreadId(sessionId), 'stopped')
        completeAssistantMessage(sessionId, translate('chat.interrompida'), 'stopped')
      })
      .catch(() => {
        markTerminalSessionStatus(threadId ?? resolveThreadId(sessionId), 'error')
        completeAssistantMessage(sessionId, translate('chat.falhaInterromper'), 'error')
      })
  }

  function handleStreamEvent(event: StreamEvent) {
    // Pedidos e resoluções de troca de provedor são do useProviderSwitchRequests.
    if (event.type === 'provider_switch_request' || event.type === 'provider_switch_resolved') {
      return
    }

    if (event.type === 'spawn_agent') {
      setActiveOrchestrationRunId(event.runId ?? null)
      setOrchestrationStatusText(
        translate('chat.subagente', { id: event.agentId, cli: event.cliType }),
      )
      return
    }

    if (event.type === 'awaiting_agents') {
      setActiveOrchestrationRunId(event.runId ?? null)
      setOrchestrationStatusText(formatAwaitingAgentsStatus(event.agentIds.length))
      return
    }

    if (event.type === 'orchestration_status') {
      setActiveOrchestrationRunId(event.runId ?? null)
      setOrchestrationStatusText(formatOrchestrationStatusLabel(event.status))
      return
    }

    if (event.type === 'final_answer') {
      const eventThreadId = resolveEventThreadId(event)
      const parentThreadId = event.parentThreadId ?? resolveThreadId(event.sessionId)

      markTerminalSessionStatus(eventThreadId, 'completed')
      if (parentThreadId !== eventThreadId) {
        markTerminalSessionStatus(parentThreadId, 'completed')
      }
      completeAssistantMessage(event.sessionId, event.content, 'done')
      clearOrchestrationStatus()
      return
    }

    if (event.type === 'text') {
      appendAssistantText(event.sessionId, event.text, event.streamItemId)
      return
    }

    if (event.type === 'error') {
      updateModelAvailabilityFromError(event)
      markTerminalSessionStatus(resolveEventThreadId(event), 'error')
      completeAssistantMessage(event.sessionId, event.message, 'error')
      clearOrchestrationStatus()
      return
    }

    if (event.type === 'done') {
      markTerminalSessionStatus(
        resolveEventThreadId(event),
        event.stopped ? 'stopped' : 'completed',
      )
      completeAssistantMessage(
        event.sessionId,
        event.stopped ? translate('chat.interrompida') : '',
        event.stopped ? 'stopped' : 'done',
      )
      clearOrchestrationStatus()
    }
  }

  function clearOrchestrationStatus() {
    setActiveOrchestrationRunId(null)
    setOrchestrationStatusText(null)
  }

  function updateModelAvailabilityFromError(
    event: Extract<StreamEvent, { type: 'error' }>,
  ) {
    const status = resolveErrorAvailabilityStatus(event)

    if (!status) {
      return
    }

    const eventThreadId = resolveEventThreadId(event)
    const fallbackModel =
      eventThreadId === activeThreadIdRef.current ? selectedModel : null
    const cliType = inferAvailabilityCliType(event.message, fallbackModel)

    if (!cliType || cliType === 'unknown') {
      return
    }

    setModelAvailability((current) => ({
      ...current,
      [`cli:${cliType}`]: status,
      [cliType]: status,
    }))
  }

  function appendAssistantText(
    sessionId: string,
    text: string,
    streamItemId?: string,
  ) {
    setMessages((currentMessages) => {
      const targetIndex = findLastAssistantMessageIndex(currentMessages, sessionId)

      if (targetIndex === -1) {
        return currentMessages
      }

      const targetMessage = currentMessages[targetIndex]

      if (!text.trim() && !targetMessage.content) {
        return currentMessages
      }

      const isNewStreamItem =
        Boolean(streamItemId) &&
        Boolean(targetMessage.streamItemId) &&
        targetMessage.streamItemId !== streamItemId

      if (isNewStreamItem) {
        // O primeiro chunk de um streamItemId novo pode chegar vazio/só
        // espaço (comum em várias APIs de streaming). Sem este `return`
        // antecipado, o ramo de baixo grudava esse chunk na mensagem atual
        // e, junto, adotava o `streamItemId` novo nela — os chunks
        // seguintes (já com texto) então deixavam de abrir uma bolha nova,
        // porque `targetMessage.streamItemId` já tinha virado o novo id em
        // silêncio. Ignorar o chunk vazio aqui mantém o id antigo até que
        // texto de verdade chegue, e só então a bolha nova é criada.
        if (!text.trim()) {
          return currentMessages
        }

        if (!targetMessage.content.trim()) {
          return currentMessages.map((message, index) =>
            index === targetIndex
              ? {
                  ...message,
                  content: text,
                  streamItemId,
                  isStreaming: true,
                }
              : message,
          )
        }

        return [
          ...currentMessages.map((message) =>
            message.sessionId === sessionId
              ? { ...message, isStreaming: false }
              : message,
          ),
          {
            id: createNextMessageId(currentMessages),
            role: 'assistant',
            content: text,
            model: targetMessage.model,
            sessionId,
            streamItemId,
            isStreaming: true,
            createdAt: formatTime(),
          },
        ]
      }

      return currentMessages.map((message, index) =>
        index === targetIndex
          ? {
              ...message,
              content: `${message.content}${text}`,
              streamItemId: streamItemId ?? message.streamItemId,
              isStreaming: true,
            }
          : message,
      )
    })
  }

  function completeAssistantMessage(
    sessionId: string,
    content: string,
    status: 'done' | 'error' | 'stopped',
  ) {
    setMessages((currentMessages) => {
      const targetIndex = findLastAssistantMessageIndex(currentMessages, sessionId)

      if (targetIndex === -1) {
        return currentMessages
      }

      const hasSessionContent = currentMessages.some(
        (message) =>
          message.sessionId === sessionId &&
          message.role === 'assistant' &&
          message.content.trim(),
      )

      return currentMessages.map((message, index) => {
        if (message.sessionId !== sessionId || message.role !== 'assistant') {
          return message
        }

        const shouldApplyCompletionContent =
          index === targetIndex && (status !== 'done' || content || !hasSessionContent)

        return {
          ...message,
          content: shouldApplyCompletionContent
            ? createCompletedContent(message.content, content, status)
            : message.content,
          isStreaming: false,
        }
      })
    })

    if (activeSessionIdRef.current === sessionId) {
      setActiveStreamingSession(null)
    }

    messageThreadIdsRef.current.delete(sessionId)
  }

  function appendImmediateError(
    prompt: string,
    model: Model,
    message: string,
  ) {
    const sessionId = createSessionId()
    ensureActiveChatSessionId()

    setMessages((currentMessages) => [
      ...currentMessages,
      createUserMessage(prompt),
      {
        ...createAssistantMessage(model, sessionId),
        content: translate('chat.erroCom', { mensagem: message }),
        isStreaming: false,
      },
    ])
  }

  function setActiveStreamingSession(
    sessionId: string | null,
    threadId: string | null = null,
  ) {
    activeSessionIdRef.current = sessionId
    activeThreadIdRef.current = threadId
    setActiveSessionId(sessionId)
  }

  function getConversationThreadId(model: Model) {
    if (
      conversationThreadIdRef.current &&
      conversationModelIdRef.current === model.id
    ) {
      return conversationThreadIdRef.current
    }

    const threadId = createSessionId()
    conversationThreadIdRef.current = threadId
    conversationModelIdRef.current = model.id
    return threadId
  }

  function resetConversationThread(options: ResetConversationThreadOptions = {}) {
    const { resetProjectDiff = true } = options
    conversationThreadIdRef.current = null
    conversationModelIdRef.current = null
    if (resetProjectDiff) {
      lastSentProjectIdsRef.current = new Set()
    }
    messageThreadIdsRef.current.clear()
  }

  function resolveThreadId(sessionId: string) {
    if (activeSessionIdRef.current === sessionId && activeThreadIdRef.current) {
      return activeThreadIdRef.current
    }

    return messageThreadIdsRef.current.get(sessionId) ?? sessionId
  }

  function resolveEventThreadId(event: StreamEvent) {
    return event.threadId ?? resolveThreadId(event.sessionId)
  }

  function createCompletedContent(
    currentContent: string,
    nextContent: string,
    status: 'done' | 'error' | 'stopped',
  ) {
    if (status === 'done') {
      return (
        currentContent ||
        nextContent ||
        translate('chat.semResposta')
      )
    }

    const prefix = status === 'error' ? translate('chat.prefixoErro') : ''
    const formattedContent = `${prefix}${nextContent}`

    if (!currentContent) {
      return formattedContent
    }

    return `${currentContent}\n\n${formattedContent}`
  }

  // Depois das funções que ele guarda: antes delas, o acesso seria a uma variável ainda não declarada.
  useEffect(() => {
    streamHandlerRef.current = handleStreamEvent
    persistSessionRef.current = persistCurrentSession
  })

  const hasMessages = messages.length > 0
  const isStreaming = activeSessionId !== null
  // Durante a resposta vale o que foi enviado; antes, o que o envio vai decidir.
  const turnModel = isStreaming
    ? runningModel
    : selectedModel && draftContent
      ? resolveChatTurnModel(selectedModel, draftContent)
      : null

  return (
    <div
      data-theme={theme}
      className="flex h-full min-h-0 bg-(--color-app-bg) text-zinc-100"
    >
      <AppSidebar
        models={models}
        sessions={sessions}
        projects={projects}
        activeProjectIds={activeProjectIds}
        isOpen={isSidebarOpen}
        onNewIdea={resetChat}
        onOpenModelSettings={() => setIsModelManagerOpen(true)}
        onOpenProjects={() => setIsProjectsOpen(true)}
        onOpenAutomations={() => setIsAutomationsOpen(true)}
        onOpenSkills={() => setIsSkillsOpen(true)}
        onOpenCode={() => setIsCodePanelOpen(true)}
        onOpenExport={() => setIsExportOpen(true)}
        onOpenNotes={() => setIsNotesOpen(true)}
        onOpenAgentUsage={() => setIsAgentUsageOpen(true)}
        onToggleSidebar={() => setIsSidebarOpen(false)}
        onSelectSession={loadSession}
        onDeleteSession={(session) => void deleteSession(session)}
        onToggleProject={toggleProject}
        onOpenModelSettingsFor={openModelSettingsFor}
        onRemoveModel={removeModel}
      />

      <main className="flex min-w-0 flex-1 flex-col bg-(--color-main-bg)">
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            className={[
              'absolute left-4 top-4 text-zinc-500 max-sm:hidden',
              'transition-opacity duration-300',
              isSidebarOpen ? 'opacity-0 pointer-events-none' : 'opacity-100',
            ].join(' ')}
          >
            <button
              type="button"
              title={t('chat.abrirSidebar')}
              onClick={() => setIsSidebarOpen(true)}
              className="felixo-btn-icon rounded-sm p-0.5 hover:text-zinc-300"
            >
              <PanelLeft size={13} />
            </button>
          </div>
          <div className="absolute right-5 top-4 flex items-center gap-2 text-zinc-500 max-[920px]:right-4 max-sm:hidden">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                title={t('chat.voltarCanvas')}
                className="felixo-btn flex items-center gap-1.5 rounded-full border border-white/10 px-2.5 py-1 text-[11px] hover:text-zinc-300"
              >
                <LayoutGrid size={12} />
                Canvas
              </button>
            )}
            <AgentAccessBadge settings={orchestratorSettings} cliType={(turnModel ?? selectedModel)?.cliType} />
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-[11px]">
              {runtimeLabel}
            </span>
          </div>

          {hasMessages ? (
            <>
              <ChatThread models={models} messages={messages} />
              <ProviderSwitchRequestList
                requests={providerSwitches.requests}
                getCardState={providerSwitches.getCardState}
                onRespond={providerSwitches.respond}
                onDismiss={providerSwitches.dismiss}
              />
              {statusLineText && (
                <div className="flex shrink-0 items-center gap-2 border-t border-white/[0.07] bg-(--color-status-bg) px-5 py-2 text-[12px] text-zinc-400">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-(--color-warning)" />
                  <span className="min-w-0 truncate">{statusLineText}</span>
                </div>
              )}
              <Composer
                input={input}
                starters={ideaStarters}
                models={models}
                selectedModel={selectedModel}
                turnModel={turnModel}
                attachments={contextAttachments}
                onInputChange={setInput}
                onSelectModel={selectModel}
                onChangeModelConfig={updateSelectedModelConfig}
                onAddAttachments={addContextAttachments}
                onRemoveAttachment={removeContextAttachment}
                onSubmit={sendMessage}
                onStop={stopStreaming}
                isStreaming={isStreaming}
                chatAccount={chatAccount}
                accessLevel={orchestratorSettings.accessLevel}
                onChangeAccessLevel={(accessLevel) =>
                  updateOrchestratorSettings({ ...orchestratorSettings, accessLevel })
                }
              />
            </>
          ) : (
            <section className="min-h-0 flex-1 overflow-y-auto px-8 py-12 max-sm:px-4 max-sm:py-8 [@media(max-height:620px)]:py-6">
              <div className="mx-auto flex min-h-full w-full max-w-[760px] flex-col justify-center">
                <div className="felixo-chat-hero">
                  <img
                    src={`${import.meta.env.BASE_URL}brand/logos/png/felixo-cyber-cat-256.png`}
                    alt=""
                    aria-hidden
                    className="felixo-chat-hero-logo"
                  />
                  <span className="felixo-chat-hero-eyebrow">Felixo AI Core</span>
                  <h1>{t('chat.oQueConstruir')}</h1>
                </div>

                <ProviderSwitchRequestList
                  requests={providerSwitches.requests}
                  getCardState={providerSwitches.getCardState}
                  onRespond={providerSwitches.respond}
                  onDismiss={providerSwitches.dismiss}
                />

                <Composer
                  input={input}
                  starters={ideaStarters}
                  models={models}
                  selectedModel={selectedModel}
                  turnModel={turnModel}
                  attachments={contextAttachments}
                  variant="home"
                  onInputChange={setInput}
                  onSelectModel={selectModel}
                  onChangeModelConfig={updateSelectedModelConfig}
                  onAddAttachments={addContextAttachments}
                  onRemoveAttachment={removeContextAttachment}
                  onSubmit={sendMessage}
                  onStop={stopStreaming}
                  isStreaming={isStreaming}
                  chatAccount={chatAccount}
                  accessLevel={orchestratorSettings.accessLevel}
                  onChangeAccessLevel={(accessLevel) =>
                    updateOrchestratorSettings({ ...orchestratorSettings, accessLevel })
                  }
                />
              </div>
            </section>
          )}
        </div>

        {/* Faixa técnica: recolhida, Orquestração e QA Logger dividem ~36px;
            expandida, cada uma ocupa a largura toda. O vazio devolve espaço
            ao chat em vez de manter dois painéis grandes parados. */}
        <div className="felixo-tech-drawer">
        <OrchestrationDashboardPanel
          isOpen={isOrchestrationDashboardOpen}
          onToggleOpen={() =>
            setIsOrchestrationDashboardOpen((value) => !value)
          }
        />

        <QaLoggerPanel
          isOpen={isQaLoggerOpen}
          onToggleOpen={() => setIsQaLoggerOpen((value) => !value)}
        />
        </div>
      </main>

      <TerminalPanel
        sessions={terminalSessions}
        isOpen={isTerminalPanelOpen}
        onToggleOpen={() => setIsTerminalPanelOpen((value) => !value)}
        onClear={clearTerminalSessions}
      />

      <AutomationsModal
        isOpen={isAutomationsOpen}
        automations={automations}
        customAutomations={customAutomations}
        onClose={() => setIsAutomationsOpen(false)}
        onApplyAutomation={applyAutomation}
        onAddAutomation={addCustomAutomation}
        onRemoveAutomation={removeCustomAutomation}
      />

      <AgentUsageLimitsModal
        isOpen={isAgentUsageOpen}
        onClose={() => setIsAgentUsageOpen(false)}
        onOpenLogin={(terminal) => {
          requestTerminalOnCanvas(terminal)
          onBack?.()
        }}
      />

      <SkillsModal
        isOpen={isSkillsOpen}
        skills={orchestratorSettings.skills}
        onClose={() => setIsSkillsOpen(false)}
        onSaveSkills={(skills) =>
          updateOrchestratorSettings({
            ...orchestratorSettings,
            skills,
          })
        }
      />

      <CodePanel
        isOpen={isCodePanelOpen}
        projects={projects}
        activeProjectIds={activeProjectIds}
        onClose={() => setIsCodePanelOpen(false)}
      />

      <ExitPresence>
        {isNotesOpen && (
          <NotesModal
            isOpen={isNotesOpen}
            notes={notes}
            hasMessages={meaningfulMessagesCount > 0}
            onClose={() => setIsNotesOpen(false)}
            onSaveNote={saveNote}
            onDeleteNote={deleteNote}
            onUseAsContext={useNoteAsContext}
            onCreateFromChat={createNoteFromCurrentChat}
          />
        )}
      </ExitPresence>

      <ExitPresence>
        {isExportOpen && (
          <ChatExportModal
            isOpen={isExportOpen}
            messagesCount={meaningfulMessagesCount}
            suggestedFileName={suggestedExportFileName}
            onClose={() => setIsExportOpen(false)}
            onExport={exportCurrentChat}
          />
        )}
      </ExitPresence>

      <ModelManagerModal
        isOpen={isModelManagerOpen}
        models={models}
        onClose={() => setIsModelManagerOpen(false)}
        onAddModel={addModel}
        onClearModels={clearModels}
        onRemoveModel={removeModel}
      />

      <ExitPresence>
        {modelConfigTargetId && (
          <ModelConfigModal
            isOpen={true}
            model={models.find((m) => m.id === modelConfigTargetId) ?? models[0]}
            onClose={() => setModelConfigTargetId(null)}
            onUpdateModel={updateModel}
            chatAccount={chatAccount}
          />
        )}
      </ExitPresence>

      <ProjectsModal
        isOpen={isProjectsOpen}
        projects={projects}
        onClose={() => setIsProjectsOpen(false)}
        onAddProjects={addProjects}
        onRemoveProject={removeProject}
        onUpdateProject={updateProject}
      />

    </div>
  )
}
