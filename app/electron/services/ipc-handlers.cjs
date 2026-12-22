// Registra os handlers IPC do fluxo de execução/streaming de CLIs (envio de
// prompts, stop, reset e orquestração) e implementa o caminho one-shot de
// spawn. O catálogo/conta das CLIs oficiais vive em
// official-cli-account-ipc-handlers.cjs; o ciclo de vida de sessões
// persistentes vive em persistent-cli-session.cjs; helpers puros
// compartilhados vivem em cli-event-utils.cjs.
const { appText } = require('../core/app-locale.cjs')
const { app, ipcMain } = require('electron')
const { CliProcessManager, createAccountCliEnv, createCliEnv } = require('./cli-process-manager.cjs')
const {
  createChatAccountResolver,
  normalizeChatAccountSelection,
  providerForCliType,
} = require('./chat-account.cjs')
const { codexLaunchGate, openOnCodexTurn } = require('./codex-launch-gate.cjs')
const { classifyFailure } = require('./accounts/failure-taxonomy.cjs')
const {
  createCliExecutionPlan,
  getAdapterSpawnArgs,
} = require('./orchestrator/cli-execution-planner.cjs')
const {
  createModelAvailabilityRegistry,
  describeCliFailure,
} = require('./orchestrator/model-availability.cjs')
const {
  createOrchestrationModel,
  resolveOrchestrationSpawnModel,
  validateOrchestrationSpawnModel,
} = require('./orchestrator/spawn-model-selector.cjs')
const {
  getTerminalAdapter,
} = require('./providers/terminal-adapter-registry.cjs')
const { createJsonlLineReader } = require('./jsonl-line-reader.cjs')
const { acpMcpServers } = require('./mcp/gemini-home.cjs')
const { createJsonlOutputGuard } = require('./jsonl-output-guard.cjs')
const { logQaEvent } = require('./qa-logger.cjs')
const {
  createOrchestrationLimits,
  normalizeAvailableModels,
  normalizeOrchestrationSettings,
  resolveCliCwd,
  validateCliRequest,
} = require('./cli-request-policy.cjs')
const {
  createOrchestrationIpcBridge,
} = require('./orchestration/orchestration-ipc-bridge.cjs')
const {
  createOrchestrationRunner,
} = require('./orchestration/orchestration-runner.cjs')
const {
  startExpiredRunsSweeper,
} = require('./orchestration/expired-runs-sweeper.cjs')
const {
  REFUSAL_REASON_MAX_CHARS,
  buildProviderSwitchEventRecord,
} = require('./orchestration/provider-switch-record.cjs')
const {
  createAccountChainRepository,
} = require('./storage/account-chain-repository.cjs')
const {
  createErrorTerminalEvent,
  createOrchestrationTerminalEvent,
  createStartTerminalEvent,
  createStderrTerminalEvent,
  createTerminalEvents,
} = require('./terminal-event-formatter.cjs')
const {
  FIRST_VISIBLE_OUTPUT_TIMEOUT_MS,
  collectThreadFamily,
  createChunkDetails,
  createStdoutSummary,
  createExitErrorMessage,
  createModelSessionKey,
  createNoVisibleOutputMessage,
  createNonJsonStdoutMessage,
  createTextPreview,
  createToolLoopLimitMessage,
  createToolLoopProgressState,
  formatAdapterStderr,
  formatDuration,
  getAdapterStderrLevel,
  getPersistentCloseLogLevel,
  getRequiredString,
  handleOrchestrationPromise,
  isVisibleCliActivity,
  parseAdapterLine,
  shouldAbortForToolLoop,
  shouldAbortOnAdapterStderr,
  shouldSuppressAdapterStderr,
  shouldSuppressPersistentTrailingOutput,
  writeOneShotStdin,
} = require('./cli-event-utils.cjs')
const {
  createPersistentCliSessionManager,
} = require('./persistent-cli-session.cjs')
const { describeSpawnAccess } = require('./adapters/model-options.cjs')
const { checkChatThreadResume } = require('./chat-resume-plan.cjs')

const cliManager = new CliProcessManager()
const stoppedSessions = new Set()
const cliThreadSessions = new Map()
const terminalSessionParents = new Map()
const modelAvailabilityRegistry = createModelAvailabilityRegistry()
// Conta em que cada thread do chat rodou por último (Login do sistema = sem entrada).
const threadAccounts = new Map()
// Só estas CLIs perguntam antes de agir; as de uma resposta (codex exec, gemini) seguem com acesso total.
const PERMISSION_ASKING_CLI_TYPES = new Set(['claude', 'codex-app-server', 'gemini-acp'])

/** "Confirmar ações sensíveis" vale para este pedido? */
function confirmsSensitiveActions(settings, cliType) {
  if (settings?.requireConfirmationForSensitiveActions !== true || !PERMISSION_ASKING_CLI_TYPES.has(cliType)) {
    return false
  }
  // A opção geral vem ligada, e o padrão do Claude segue acesso total: ele só pergunta se a pessoa marcar.
  return cliType !== 'claude' || settings.requireConfirmationForClaude === true
}
let chatAccountResolver = null
let getAccountChainService = () => null
let getCliVersion = () => null
let terminalLogStore = null
let mcpRegistry = null

/**
 * O chat não tem escolha por agente: o Gemini (ACP) leva os MCPs marcados "em todo agente". O
 * `session/new` do ACP não tira ferramentas, então um MCP com trava (ferramentas fora da sessão, ou que
 * exige confirmação) fica de fora.
 */
function chatMcpContext(cliType, registry) {
  if (cliType !== 'gemini-acp' || !registry) return {}
  try {
    return { mcpServers: acpMcpServers(registry.resolve([]).filter((server) => !(server.ferramentasForaDaSessao?.length > 0 || server.confirmacao || server.exigeConfirmacao || server.ferramentasLiberadas?.length > 0) && !server.agentesSemSuporte?.includes('gemini')), registry.pastaDeAtalhos) }
  } catch {
    console.warn('[felixo] MCPs indisponíveis para o chat do Gemini.')
    return {}
  }
}

/**
 * Permissões do processo deste pedido. O turno que o app abre sozinho (guarda de delegação ou retorno
 * dos sub-agentes) só coordena: sem ferramentas, sem MCP, e o que a CLI ainda pedir vai à pessoa.
 * Sem escolha, as três flags de acesso ficam de fora e vale o padrão: acesso total (ou a variável FELIXO_*).
 */
function createSpawnPermissionContext({ role, settings, cliType, registry }) {
  const coordinatorOnly = role === 'orchestrator'
  // Seletor "Acesso" (menos que total). O turno que só coordena já é mais restrito que os dois níveis.
  const accessLevel = !coordinatorOnly && ['project', 'read'].includes(settings?.accessLevel) ? settings.accessLevel : null
  const confirms = confirmsSensitiveActions(settings, cliType)
  // Ligado, a CLI abre num modo que pergunta em vez de aprovar sozinha.
  const asks = coordinatorOnly || accessLevel !== null || confirms
  // Com a caixa do Claude marcada, "no projeto" também pergunta antes de gravar.
  const claudePermissionMode =
    accessLevel === 'read' ? 'plan' : accessLevel === 'project' && !confirms ? 'acceptEdits' : 'default'
  return {
    coordinatorOnly,
    confirmSensitiveActions: asks,
    ...(accessLevel ? { accessLevel } : {}),
    ...(asks ? { claudePermissionMode, codexFullAccess: 'off', geminiFullAccess: 'off' } : {}),
    ...(coordinatorOnly || accessLevel === 'read' ? {} : chatMcpContext(cliType, registry)),
  }
}

// O registro de decisões só existe depois que os handlers recebem o banco.
let recordPermissionRefusal = () => {}

const persistentSessions = createPersistentCliSessionManager({
  cliManager,
  stoppedSessions,
  sendTerminalEvents,
  sendCliEvent,
  recordModelAvailabilityEvent,
  recordPermissionRefusal: (decision) => recordPermissionRefusal(decision),
})

function registerCliIpcHandlers(getMainWindow, dependencies = {}) {
  terminalLogStore = dependencies.terminalLogStore ?? null
  mcpRegistry = dependencies.mcpRegistry ?? null
  getAccountChainService =
    typeof dependencies.getAccountChain === 'function' ? dependencies.getAccountChain : () => null
  getCliVersion = typeof dependencies.getCliVersion === 'function' ? dependencies.getCliVersion : () => null
  chatAccountResolver = dependencies.cliAccounts
    ? createChatAccountResolver({
        accounts: dependencies.cliAccounts,
        getChain: getAccountChainService,
        accountEnv: (providerId, profileEnv) => createAccountCliEnv({ providerId, profileEnv }),
        systemEnv: () => createCliEnv(),
      })
    : null

  ipcMain.handle('cli:terminal-logs:get', async () => {
    try {
      return {
        ok: true,
        sessions: terminalLogStore ? await terminalLogStore.getSessions() : [],
      }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : appText('Nao foi possivel carregar o historico completo da CLI.', 'Could not load the full CLI history.'),
        sessions: [],
      }
    }
  })

  ipcMain.handle('cli:terminal-logs:clear', async (_event, params) => {
    try {
      if (terminalLogStore) {
        await terminalLogStore.clear(params)
      }

      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : appText('Nao foi possivel limpar o historico da CLI.', 'Could not clear the CLI history.'),
      }
    }
  })

  ipcMain.handle('cli:send', (event, params) => {
    const targetWebContents = getTargetWebContents(getMainWindow, event.sender)

    return sendCliRequest(params, targetWebContents)
  })

  const recordSwitchDecision = createProviderSwitchRecorder(dependencies.database)
  recordPermissionRefusal = recordSwitchDecision
  const orchestrationRunner = createOrchestrationRunner({
    recordSwitchDecision,
    pickChainAccount: async ({ cliType, exclude }) => {
      const providerId = providerForCliType(cliType)
      const chain = getAccountChainService()
      if (!providerId || !chain?.pickAccount) return null
      try {
        const picked = await chain.pickAccount({ providerId, exclude })
        return picked?.ok ? { accountId: picked.accountId, label: picked.label ?? null } : null
      } catch {
        return null
      }
    },
    validateSpawnAgent: ({ event, context }) =>
      validateOrchestrationSpawnModel(event, context),
    spawnAgent: ({ run, event, threadId, context }) =>
      spawnOrchestrationAgent({
        run,
        event,
        threadId,
        context,
        sendCliRequest,
      }),
    invokeOrchestrator: async ({ run, prompt, context, accountId = null }) => {
      const threadId = getOrchestratorTurnThreadId(run)

      const result = await sendCliRequest(
        {
          sessionId: threadId,
          threadId,
          prompt,
          promptHint: run.originalPrompt,
          model: run.orchestratorModel,
          cwd: context.cwd,
          availableModels: context.availableModels,
          orchestratorSettings: context.orchestratorSettings,
        },
        context.targetWebContents,
        {
          role: 'orchestrator',
          runId: run.runId,
          parentThreadId: run.parentThreadId,
          originalPrompt: run.originalPrompt,
          promptHint: run.originalPrompt,
          orchestratorCliType: run.orchestratorCliType,
          orchestratorModel: run.orchestratorModel,
          availableModels: context.availableModels,
          orchestratorSettings: context.orchestratorSettings,
          limits: context.limits,
          accountSelection: context.accountSelection,
          // Troca de conta aceita no card: o turno refeito abre na conta confirmada.
          forcedAccountId: accountId,
        },
      )
      // É pela thread que o runner reconhece o erro deste turno.
      return { ...result, threadId }
    },
    sendChatEvent: (event) => {
      const context = orchestrationRunner.getRunContext(event.runId)
      sendCliEvent(context.targetWebContents, event)
    },
    emitTerminalEvent: (event) => {
      const context = orchestrationRunner.getRunContext(event.runId)
      sendTerminalEvents(context.targetWebContents, event.parentThreadId, [
        createOrchestrationTerminalEvent(event),
      ])
    },
  })
  const orchestrationBridge = createOrchestrationIpcBridge({
    runner: orchestrationRunner,
    abortStream: (sessionId) => {
      try {
        cliManager.kill(sessionId)
      } catch (error) {
        logQaEvent({
          level: 'warn',
          scope: 'cli:abort',
          sessionId,
          message: `Failed to abort orchestrator stream: ${
            error instanceof Error ? error.message : String(error)
          }`,
        })
      }
    },
  })

  /**
   * Resolve a conta do pedido (escolha do compositor, ou a conta já confirmada
   * numa troca por limite) e só então abre a CLI. O Codex numa conta entra na
   * mesma vez por perfil dos terminais e do painel: dois processos do mesmo
   * `CODEX_HOME` abertos juntos com o token velho colidem na renovação.
   */
  async function sendCliRequest(params, targetWebContents, orchestrationContext = {}) {
    const { forcedAccountId = null, ...context } = orchestrationContext
    const accountSelection = normalizeChatAccountSelection(params?.account ?? context.accountSelection)
    const cliType = params?.model?.cliType
    const account = chatAccountResolver
      ? await chatAccountResolver.resolve({ selection: accountSelection, cliType, accountId: forcedAccountId })
      : null
    const request = validateCliRequest(params)

    // Só numa conta: o Login do sistema do chat segue fora da vez, como antes.
    if (request.ok && account?.accountId && providerForCliType(cliType) === 'codex') {
      const cwd = request.projectCwd ?? resolveCliCwd()
      const reuses = persistentSessions.canReusePersistentSession(
        request.threadId,
        params.model,
        cwd,
        account?.accountId ?? null,
        createSpawnPermissionContext({
          role: context.role,
          settings: normalizeOrchestrationSettings(params?.orchestratorSettings ?? context.orchestratorSettings),
          cliType,
        }),
      )
      if (!reuses) {
        await openOnCodexTurn(codexLaunchGate, account.env, () => undefined)
      }
    }

    // A conversa nativa da thread só continua na pasta e na conta em que nasceu.
    const resume = request.ok
      ? checkChatThreadResume(getCliThreadSession(request.threadId, params.model), {
          cwd: request.projectCwd ?? resolveCliCwd(),
          accountId: account?.accountId ?? null,
        })
      : null

    const result = startCliRequest(params, targetWebContents, { ...context, accountSelection }, account)
    if (result?.ok === false) return result
    const withResume = resume ? { ...result, resume } : result
    if (!account) return withResume
    return {
      ...withResume,
      account: { accountId: account.accountId, label: account.label, mode: account.mode },
      ...(account.notice ? { accountNotice: account.notice } : {}),
    }
  }

  function startCliRequest(params, targetWebContents, orchestrationContext = {}, account = null) {
    const request = validateCliRequest(params)

    if (!request.ok) {
      logQaEvent({
        level: 'warn',
        scope: 'cli:send',
        sessionId:
          getRequiredString(params?.threadId) || getRequiredString(params?.sessionId),
        message: 'Rejected send request with invalid prompt or session.',
      })
      return { ok: false, message: request.message }
    }

    const {
      streamSessionId,
      threadId,
      prompt,
      resumePrompt,
      promptHint,
      promptInsertion,
      projectCwd,
    } = request
    const model = params?.model
    const cliType = model?.cliType
    const adapter = getTerminalAdapter(cliType)
    const availableModels = normalizeAvailableModels(
      params?.availableModels ?? orchestrationContext.availableModels,
    )
    const orchestratorSettings = normalizeOrchestrationSettings(
      params?.orchestratorSettings ?? orchestrationContext.orchestratorSettings,
    )

    if (!adapter) {
      logQaEvent({
        level: 'error',
        scope: 'cli:send',
        sessionId: threadId,
        message: 'No adapter configured for model.',
        details: {
          cliType,
          modelName: model?.name,
          command: model?.command,
        },
      })
      sendCliEvent(targetWebContents, {
        type: 'error',
        message: 'Modelo sem CLI compatível configurada.',
        sessionId: streamSessionId,
        threadId,
      }, cliType)
      return { ok: false, message: appText('Modelo sem CLI compatível configurada.', 'No compatible CLI configured for this model.') }
    }

    stoppedSessions.delete(threadId)

    const cwd = projectCwd ?? resolveCliCwd()
    const requestOrchestrationContext = {
      ...orchestrationContext,
      targetWebContents,
      streamSessionId,
      threadId,
      parentThreadId: orchestrationContext.parentThreadId ?? threadId,
      orchestratorCliType:
        orchestrationContext.orchestratorCliType ?? cliType,
      orchestratorModel: orchestrationContext.orchestratorModel ?? model,
      originalPrompt: orchestrationContext.originalPrompt ?? promptHint ?? prompt,
      direct: params?.direct === true,
      promptHint: orchestrationContext.promptHint ?? promptHint,
      availableModels,
      orchestratorSettings,
      modelAvailabilityRegistry,
      limits:
        orchestrationContext.limits ??
        createOrchestrationLimits(orchestratorSettings),
      model,
      cwd,
    }

    if (requestOrchestrationContext.parentThreadId !== threadId) {
      terminalSessionParents.set(threadId, requestOrchestrationContext.parentThreadId)
    }

    if (account?.accountId) threadAccounts.set(threadId, account)
    else threadAccounts.delete(threadId)
    if (account?.notice) {
      sendTerminalEvents(targetWebContents, threadId, [
        {
          source: 'system',
          kind: 'lifecycle',
          severity: 'warn',
          title: 'Conta da cadeia indisponível',
          chunk: account.notice,
        },
      ])
    }

    const threadSession = getCliThreadSession(threadId, model)
    const spawnContext = {
      cwd,
      model,
      threadId,
      providerSessionId: threadSession.providerSessionId,
      isContinuation: threadSession.hasStarted,
      cliVersion: getCliVersion(providerForCliType(cliType)),
      ...createSpawnPermissionContext({
        role: orchestrationContext.role,
        settings: orchestratorSettings,
        cliType,
        registry: mcpRegistry,
      }),
    }
    const executionPlan = createCliExecutionPlan({
      adapter,
      context: spawnContext,
      prompt,
      resumePrompt,
    })

    if (executionPlan.usesPersistentProcess) {
      return persistentSessions.sendPersistentCliRequest({
        adapter,
        targetWebContents,
        streamSessionId,
        threadId,
        prompt,
        resumePrompt,
        context: spawnContext,
        threadSession,
        cliType,
        model,
        cwd,
        orchestrationBridge,
        orchestrationContext: requestOrchestrationContext,
        promptInsertion,
        account,
      })
    }

    spawnContext.usesNativeResume = executionPlan.usesNativeResume
    const usesNativeResume = executionPlan.usesNativeResume
    const spawnPrompt = executionPlan.spawnPrompt
    const { command, args, stdinInput } =
      getAdapterSpawnArgs(adapter, spawnPrompt, spawnContext)
    const access = describeSpawnAccess(args, spawnContext)
    let didComplete = false
    let didEmitVisibleOutput = false
    let stderrOutput = ''
    let firstVisibleOutputTimer = null
    const toolLoopProgress = createToolLoopProgressState()
    const processStartedAt = Date.now()

    try {
      logQaEvent({
        level: 'info',
        scope: 'cli:spawn',
        sessionId: threadId,
        message: `Starting ${command}.`,
        details: {
          streamSessionId,
          cliType,
          modelName: model?.name,
          providerModel: model?.providerModel,
          reasoningEffort: model?.reasoningEffort,
          fastMode: model?.fastMode === true,
          command,
          args,
          access,
          stdin: Boolean(stdinInput),
          cwd,
          isContinuation: spawnContext.isContinuation,
          usesNativeResume,
          providerSessionId: spawnContext.providerSessionId,
          promptPreview: createTextPreview(spawnPrompt),
        },
      })
      sendTerminalEvents(targetWebContents, threadId, [
        createStartTerminalEvent({
          command,
          cliType,
          modelName: model?.name,
          cwd,
          isContinuation: spawnContext.isContinuation,
          usesNativeResume,
          providerSessionId: spawnContext.providerSessionId,
          promptHint: requestOrchestrationContext.promptHint ?? spawnPrompt,
          promptInsertion,
          accountLabel: account?.accountId ? account.label : null,
          access,
        }),
      ])
      const childProcess = cliManager.spawn(threadId, command, args, cwd, {
        openStdin: Boolean(stdinInput),
        ...(account?.env ? { env: account.env } : {}),
      })
      threadSession.hasStarted = true
      firstVisibleOutputTimer = setTimeout(() => {
        if (didComplete || didEmitVisibleOutput) {
          return
        }

        didComplete = true
        logQaEvent({
          level: 'warn',
          scope: 'cli:timeout',
          sessionId: threadId,
          message: `${command} produced no visible output in time.`,
          details: {
            streamSessionId,
            timeoutMs: FIRST_VISIBLE_OUTPUT_TIMEOUT_MS,
          },
        })
        sendTerminalEvents(targetWebContents, threadId, [
          createErrorTerminalEvent(
            createNoVisibleOutputMessage(command, FIRST_VISIBLE_OUTPUT_TIMEOUT_MS),
          ),
        ])
        dispatchCliEvent({
          type: 'error',
          message: createNoVisibleOutputMessage(
            command,
            FIRST_VISIBLE_OUTPUT_TIMEOUT_MS,
          ),
          sessionId: streamSessionId,
          threadId,
        })
        cliManager.kill(threadId)
      }, FIRST_VISIBLE_OUTPUT_TIMEOUT_MS)
      logQaEvent({
        level: 'info',
        scope: 'cli:process',
        sessionId: threadId,
        message: `Spawned ${command}.`,
        details: {
          streamSessionId,
          pid: childProcess.pid,
        },
      })
      const stdoutSummary = createStdoutSummary()
      const stdoutReader = createJsonlLineReader((line) => {
        stdoutSummary.noteLine(line)
        // Parado ou reiniciado: o que ainda sai antes de o processo morrer não vira evento.
        if (stoppedSessions.has(threadId)) return
        const { cliEvent, parseError } = parseAdapterLine(adapter, line)
        sendTerminalEvents(
          targetWebContents,
          threadId,
          createTerminalEvents({
            command,
            line,
            cliEvent,
            parseError,
            durationMs: Date.now() - processStartedAt,
          }),
        )

        if (!cliEvent) {
          return
        }

        if (cliEvent.providerSessionId) {
          threadSession.providerSessionId = cliEvent.providerSessionId
        }

        recordModelAvailabilityEvent({
          cliEvent,
          cliType,
          model,
          targetWebContents,
          threadId,
        })

        if (cliEvent.type === 'session') {
          return
        }

        if (cliEvent.type === 'done') {
          didComplete = true
          clearFirstVisibleOutputTimer()
        }

        if (shouldAbortForToolLoop(toolLoopProgress, cliEvent)) {
          abortForToolLoopGuard()
          return
        }

        if (isVisibleCliActivity(cliEvent)) {
          didEmitVisibleOutput = true
          clearFirstVisibleOutputTimer()
        }

        const orchestrationResult = orchestrationBridge.handleCliEvent({
          cliEvent,
          streamSessionId,
          threadId,
          context: requestOrchestrationContext,
        })
        handleOrchestrationPromise(orchestrationResult.promise)

        if (orchestrationResult.handled) {
          // A delegação continua em outra thread, e a sessão desta não vê a resposta final:
          // o próximo pedido da conversa vai com o histórico.
          threadSession.providerSessionId = null
          if (cliEvent.type === 'awaiting_agents' || cliEvent.type === 'final_answer') {
            didComplete = true
          }

          didEmitVisibleOutput = true
          clearFirstVisibleOutputTimer()
          return
        }

        sendCliEvent(targetWebContents, {
          ...cliEvent,
          sessionId: streamSessionId,
          threadId,
        }, cliType)
      })
      const flushStdout = () => stdoutReader.flush()
      const stdoutGuard = createJsonlOutputGuard(
        (chunk) => {
          stdoutSummary.noteChunk(chunk)
          stdoutReader.push(chunk)
        },
        (output) => {
          didComplete = true
          clearFirstVisibleOutputTimer()
          logQaEvent({
            level: 'warn',
            scope: 'cli:stdout',
            sessionId: threadId,
            message: `${command} produced non-JSON stdout.`,
            details: {
              streamSessionId,
              ...createChunkDetails(output),
            },
          })
          sendTerminalEvents(targetWebContents, threadId, [
            createErrorTerminalEvent(createNonJsonStdoutMessage(command, output)),
          ])
          sendCliEvent(targetWebContents, {
            type: 'error',
            message: createNonJsonStdoutMessage(command, output),
            sessionId: streamSessionId,
            threadId,
          }, cliType)
          cliManager.kill(threadId)
        },
      )

      childProcess.stdout.setEncoding('utf8')
      childProcess.stdout.on('data', (chunk) => {
        stdoutGuard.push(chunk)
      })
      childProcess.stdout.on('end', flushStdout)

      childProcess.stderr.setEncoding('utf8')
      childProcess.stderr.on('data', (chunk) => {
        if (shouldSuppressAdapterStderr(adapter, chunk)) {
          return
        }

        const stderrLevel = getAdapterStderrLevel(adapter, chunk)
        stderrOutput = `${stderrOutput}${chunk}`.slice(-4000)
        const formattedStderr = formatAdapterStderr(adapter, chunk)
        sendTerminalEvents(targetWebContents, threadId, [
          createStderrTerminalEvent(formattedStderr, stderrLevel),
        ])
        logQaEvent({
          level: stderrLevel,
          scope: 'cli:stderr',
          sessionId: threadId,
          message: `stderr from ${command}.`,
          details: {
            streamSessionId,
            ...createChunkDetails(chunk),
          },
        })

        if (shouldAbortOnAdapterStderr(adapter, chunk) && !didComplete) {
          didComplete = true
          clearFirstVisibleOutputTimer()
          dispatchCliEvent({
            type: 'error',
            message: formattedStderr,
            sessionId: streamSessionId,
            threadId,
          })
          cliManager.kill(threadId)
        }
      })

      childProcess.on('error', (error) => {
        didComplete = true
        clearFirstVisibleOutputTimer()
        logQaEvent({
          level: 'error',
          scope: 'cli:error',
          sessionId: threadId,
          message: `${command} process error.`,
          details: {
            streamSessionId,
            message: error.message,
          },
        })
        sendTerminalEvents(targetWebContents, threadId, [
          createErrorTerminalEvent(error.message),
        ])
        dispatchCliEvent({
          type: 'error',
          message: error.message,
          sessionId: streamSessionId,
          threadId,
        })
      })

      childProcess.on('close', (code, signal) => {
        clearFirstVisibleOutputTimer()
        flushStdout()
        logQaEvent({
          level: code && code !== 0 ? 'error' : 'info',
          scope: 'cli:close',
          sessionId: threadId,
          message: `${command} closed.`,
          details: {
            streamSessionId,
            pid: childProcess.pid,
            code,
            signal,
            didComplete,
            stdout: stdoutSummary.toDetails(),
            stderrPreview: createTextPreview(stderrOutput),
          },
        })

        if (stoppedSessions.delete(threadId)) {
          return
        }

        if (didComplete) {
          return
        }

        if (usesNativeResume && adapter.isResumeRefusal?.(code, stderrOutput)) {
          // A CLI não achou a conversa: o mesmo pedido volta como conversa nova, com o histórico.
          // O segundo não usa retomada, então não há laço.
          threadSession.providerSessionId = null
          threadSession.hasStarted = false
          sendTerminalEvents(targetWebContents, threadId, [
            {
              source: 'system',
              kind: 'lifecycle',
              severity: 'warn',
              title: appText('A CLI não achou a conversa anterior', "The CLI didn't find the previous conversation"),
              chunk: appText('O mesmo pedido foi refeito como conversa nova, com o histórico.', 'The same request was redone as a new conversation, with the history.'),
            },
          ])
          startCliRequest(params, targetWebContents, orchestrationContext, account)
          return
        }

        if (code && code !== 0) {
          sendTerminalEvents(targetWebContents, threadId, [
            createErrorTerminalEvent(
              createExitErrorMessage(command, code, signal, stderrOutput),
            ),
          ])
          dispatchCliEvent({
            type: 'error',
            message: createExitErrorMessage(command, code, signal, stderrOutput),
            sessionId: streamSessionId,
            threadId,
          })
          return
        }

        const elapsedMs = Date.now() - processStartedAt
        sendTerminalEvents(targetWebContents, threadId, [
          {
            source: 'system',
            kind: 'metrics',
            severity: 'info',
            title: 'Concluído',
            chunk: `Tempo: ${formatDuration(elapsedMs)}`,
            metadata: {
              durationMs: elapsedMs,
            },
          },
        ])
        const doneEvent = {
          type: 'done',
          sessionId: streamSessionId,
          threadId,
        }
        const orchestrationResult = orchestrationBridge.handleCliEvent({
          cliEvent: doneEvent,
          streamSessionId,
          threadId,
          context: requestOrchestrationContext,
        })
        handleOrchestrationPromise(orchestrationResult.promise)

        if (!orchestrationResult.handled) {
          sendCliEvent(targetWebContents, doneEvent, cliType)
        }
      })

      if (stdinInput && !writeOneShotStdin(childProcess, stdinInput)) {
        didComplete = true
        clearFirstVisibleOutputTimer()
        sendTerminalEvents(targetWebContents, threadId, [
          createErrorTerminalEvent(`${command} não aceitou entrada via stdin.`),
        ])
        dispatchCliEvent({
          type: 'error',
          message: `${command} não aceitou entrada via stdin.`,
          sessionId: streamSessionId,
          threadId,
        })
        cliManager.kill(threadId)
        return { ok: false, message: appText('Falha ao enviar prompt para a CLI.', 'Could not send the prompt to the CLI.') }
      }

      return { ok: true }
    } catch (error) {
      clearFirstVisibleOutputTimer()
      const message =
        error instanceof Error ? error.message : 'Falha ao iniciar processo CLI.'
      logQaEvent({
        level: 'error',
        scope: 'cli:spawn',
        sessionId: threadId,
        message: `Failed to start ${command}.`,
        details: {
          streamSessionId,
          message,
        },
      })
      sendTerminalEvents(targetWebContents, threadId, [
        createErrorTerminalEvent(message),
      ])
      sendCliEvent(targetWebContents, {
        type: 'error',
        message,
        sessionId: streamSessionId,
        threadId,
      }, cliType)
      return { ok: false, message }
    }

    function clearFirstVisibleOutputTimer() {
      if (!firstVisibleOutputTimer) {
        return
      }

      clearTimeout(firstVisibleOutputTimer)
      firstVisibleOutputTimer = null
    }

    function dispatchCliEvent(cliEvent) {
      recordModelAvailabilityEvent({
        cliEvent,
        cliType,
        model,
        targetWebContents,
        threadId,
      })

      const orchestrationResult = orchestrationBridge.handleCliEvent({
        cliEvent,
        streamSessionId,
        threadId,
        context: requestOrchestrationContext,
      })
      handleOrchestrationPromise(orchestrationResult.promise)

      if (!orchestrationResult.handled) {
        sendCliEvent(targetWebContents, cliEvent, cliType)
      }
    }

    function abortForToolLoopGuard() {
      if (didComplete) {
        return
      }

      didComplete = true
      clearFirstVisibleOutputTimer()
      const message = createToolLoopLimitMessage(command, toolLoopProgress.limit)

      logQaEvent({
        level: 'warn',
        scope: 'cli:loop_guard',
        sessionId: threadId,
        message: `${command} exceeded the tool loop guard.`,
        details: {
          streamSessionId,
          toolUsesWithoutText: toolLoopProgress.toolUsesWithoutText,
          maxToolUsesWithoutText: toolLoopProgress.limit,
        },
      })
      sendTerminalEvents(targetWebContents, threadId, [
        createErrorTerminalEvent(message),
      ])
      dispatchCliEvent({
        type: 'error',
        message,
        sessionId: streamSessionId,
        threadId,
      })
      cliManager.kill(threadId)
    }
  }

  ipcMain.handle('cli:orchestration-status', (_event, params) =>
    createOrchestrationStatusResponse(orchestrationRunner, params),
  )

  // Troca de provedor do orquestrador: a pessoa confirma ou recusa no chat.
  ipcMain.handle('cli:provider-switch:list', () =>
    createProviderSwitchListResponse(orchestrationRunner),
  )

  ipcMain.handle('cli:provider-switch:respond', (_event, params) =>
    respondToProviderSwitch(orchestrationRunner, params, persistentSessions),
  )

  ipcMain.handle('cli:stop', (event, params) => {
    const streamSessionId = getRequiredString(params?.sessionId)
    const threadId = getRequiredString(params?.threadId) || streamSessionId

    if (!streamSessionId || !threadId) {
      logQaEvent({
        level: 'warn',
        scope: 'cli:stop',
        message: 'Rejected stop request with invalid session.',
      })
      return { ok: false, message: appText('Sessão inválida.', 'Invalid session.') }
    }

    // Parar a conversa encerra o run dela (decisão do dono, 11/11/2026): a
    // pergunta de troca de provedor sai cancelada, nada reinvoca o
    // orquestrador e o turno reinvocado e os sub-agentes do run param junto.
    const stoppedRuns = orchestrationRunner.stopRunsForThread(threadId)
    const runThreadIds = collectRunProcessThreadIds(stoppedRuns, threadId)
    for (const stoppingThreadId of [threadId, ...runThreadIds]) {
      orchestrationBridge.discardThread(stoppingThreadId)
    }
    const killed = stopCliProcess(threadId)
    const killedRunThreadIds = runThreadIds.filter(stopCliProcess)
    const stopped = killed || stoppedRuns.length > 0
    const targetWebContents = getTargetWebContents(getMainWindow, event.sender)
    logQaEvent({
      level: stopped ? 'info' : 'warn',
      scope: 'cli:stop',
      sessionId: threadId,
      message: stopped ? 'Stop signal sent.' : 'No process found to stop.',
      details: {
        streamSessionId,
        stoppedRunIds: stoppedRuns.map((run) => run.runId),
        killedRunThreadIds,
      },
    })

    if (stopped) {
      for (const stoppedThreadId of [threadId, ...killedRunThreadIds]) {
        sendTerminalEvents(targetWebContents, stoppedThreadId, [
          {
            source: 'system',
            kind: 'lifecycle',
            severity: 'warn',
            title: 'Interrompido',
            chunk: 'Execução interrompida pelo usuário.',
          },
        ])
      }
      sendCliEvent(targetWebContents, {
        type: 'done',
        sessionId: streamSessionId,
        threadId,
        stopped: true,
      })
    }

    return { ok: stopped }
  })

  ipcMain.handle('cli:reset-thread', (event, params) => {
    const threadId = getRequiredString(params?.threadId)

    if (!threadId) {
      logQaEvent({
        level: 'warn',
        scope: 'cli:reset-thread',
        message: 'Rejected reset request with invalid thread.',
      })
      return { ok: false, message: 'Thread invalida.' }
    }

    const threadIds = collectThreadFamily(threadId, terminalSessionParents)
    const orchestrationReset = orchestrationRunner.resetThread(threadId)
    let hadThreadSession = false
    let hadPersistentSession = false
    let killed = false
    const killedThreadIds = []

    for (const resetThreadId of threadIds) {
      hadThreadSession = cliThreadSessions.delete(resetThreadId) || hadThreadSession
      hadPersistentSession =
        persistentSessions.hasPersistentSession(resetThreadId) || hadPersistentSession
      stoppedSessions.add(resetThreadId)
      orchestrationBridge.discardThread(resetThreadId)
      const didKill = persistentSessions.closePersistentSession(resetThreadId, {
        force: true,
      })

      if (didKill) {
        killed = true
        killedThreadIds.push(resetThreadId)
      } else {
        stoppedSessions.delete(resetThreadId)
      }
    }

    for (const resetThreadId of threadIds) {
      terminalSessionParents.delete(resetThreadId)
    }

    for (const [childThreadId, parentThreadId] of terminalSessionParents) {
      if (threadIds.includes(parentThreadId)) {
        terminalSessionParents.delete(childThreadId)
      }
    }

    const targetWebContents = getTargetWebContents(getMainWindow, event.sender)
    logQaEvent({
      level: 'info',
      scope: 'cli:reset-thread',
      sessionId: threadId,
      message: 'Thread reset requested.',
      details: {
        hadThreadSession,
        hadPersistentSession,
        killed,
        threadIds,
        killedThreadIds,
        orchestrationRunIds: orchestrationReset.runIds,
        failedOrchestrationRunIds: orchestrationReset.failedRunIds,
      },
    })

    if (hadThreadSession || hadPersistentSession || killed) {
      sendTerminalEvents(targetWebContents, threadId, [
        {
          source: 'system',
          kind: 'lifecycle',
          severity: 'info',
          title: 'Thread reiniciada',
          chunk:
            threadIds.length > 1
              ? 'A thread anterior e suas sessoes filhas foram encerradas e nao serao reutilizadas.'
              : 'A thread anterior foi encerrada e nao sera reutilizada.',
        },
      ])
    }

    return { ok: true, killed, threadIds }
  })

  // Sem este pulso, `maxRuntimeMinutes` só é verificado quando chega um
  // evento — e um run cujo sub-agente travou sem emitir `done` nem `error`
  // não gera evento nenhum, ficando preso em `waiting_agents` para sempre.
  const stopExpiredRunsSweeper = startExpiredRunsSweeper({
    failExpiredRuns: () => {
      // Pedido de permissão sem resposta em 10 min é negado na mesma varredura.
      persistentSessions.expirePermissionRequests()
      return orchestrationRunner.failExpiredRuns()
    },
    onError: (error) => {
      logQaEvent({
        level: 'warn',
        scope: 'orchestration:sweeper',
        message: `Falha ao expirar runs de orquestracao: ${error.message}`,
      })
    },
  })

  // Só com a saída confirmada: no `before-quit` a guarda de fechamento ainda pode cancelar.
  app.once('will-quit', () => {
    logQaEvent({
      level: 'info',
      scope: 'app',
      message: 'will-quit: killing all CLI processes.',
    })
    stopExpiredRunsSweeper()
    cliManager.killAll({ force: true })
  })
}

function getCliThreadSession(threadId, model) {
  const modelKey = createModelSessionKey(model)
  const currentSession = cliThreadSessions.get(threadId)

  if (currentSession?.modelKey === modelKey) {
    return currentSession
  }

  const nextSession = {
    modelKey,
    providerSessionId: null,
    hasStarted: false,
  }
  cliThreadSessions.set(threadId, nextSession)
  return nextSession
}

function recordModelAvailabilityEvent({
  cliEvent,
  cliType,
  model,
  targetWebContents,
  threadId,
}) {
  // Numa conta, o limite é da conta: a cadeia põe ela em espera e o Login do
  // sistema (que a disponibilidade global descreve) continua valendo.
  const account = threadAccounts.get(threadId)
  if (account?.accountId) {
    recordAccountFailure({ account, cliEvent, cliType, threadId })
    return null
  }

  const issue = modelAvailabilityRegistry.recordCliEvent({
    cliEvent,
    cliType,
    model,
  })

  if (!issue) {
    return null
  }

  logQaEvent({
    level: issue.status === 'limit_reached' ? 'warn' : 'error',
    scope: 'model:availability',
    sessionId: threadId,
    message: `Model availability changed: ${issue.status}.`,
    details: {
      cliType: issue.cliType,
      modelId: issue.modelId,
      modelName: issue.modelName,
      resetLabel: issue.resetLabel,
      expiresAt: issue.expiresAt,
      reason: issue.reason,
    },
  })
  sendTerminalEvents(targetWebContents, threadId, [
    {
      source: 'system',
      kind: 'lifecycle',
      severity: issue.status === 'limit_reached' ? 'warn' : 'error',
      title:
        issue.status === 'limit_reached'
          ? 'Limite detectado'
          : 'Modelo indisponivel',
      chunk: formatAvailabilityIssue(issue),
      metadata: compactAvailabilityIssue(issue),
    },
  ])

  return issue
}

function recordAccountFailure({ account, cliEvent, cliType, threadId }) {
  if (cliEvent?.type !== 'error' || typeof cliEvent.message !== 'string') return
  const providerId = providerForCliType(cliType)
  const chain = getAccountChainService()
  if (!providerId || !chain?.recordAccountFailure) return
  try {
    const failure = classifyFailure({
      text: cliEvent.message,
      origin: 'fluxo',
      providerId,
      code: cliEvent.failureCode,
      httpStatus: cliEvent.httpStatus,
    })
    chain.recordAccountFailure({
      accountId: account.accountId,
      providerId,
      sessionId: threadId,
      failure: { ...failure, evidence: cliEvent.message },
    })
  } catch (error) {
    logQaEvent({
      level: 'warn',
      scope: 'chat:account',
      sessionId: threadId,
      message: `Falha ao registrar a espera da conta: ${error instanceof Error ? error.message : String(error)}`,
    })
  }
}

function formatAvailabilityIssue(issue) {
  const target = issue.modelName
    ? `${issue.modelName} (${issue.cliType})`
    : issue.cliType
  const details = [`${target} marcado como ${issue.status}.`, issue.reason]

  if (issue.resetLabel) {
    details.push(`Reset informado: ${issue.resetLabel}.`)
  }

  return details.filter(Boolean).join('\n')
}

function compactAvailabilityIssue(issue) {
  return {
    status: issue.status,
    cliType: issue.cliType,
    modelId: issue.modelId,
    modelName: issue.modelName,
    resetLabel: issue.resetLabel,
    expiresAt: issue.expiresAt,
  }
}

function sendTerminalEvents(webContents, sessionId, events) {
  const parentThreadId = terminalSessionParents.get(sessionId)

  for (const event of events) {
    sendTerminalOutput(webContents, {
      sessionId,
      parentThreadId,
      ...event,
    })
  }
}

function sendTerminalOutput(webContents, event) {
  terminalLogStore?.append(event)

  if (!webContents || webContents.isDestroyed()) {
    return
  }

  webContents.send('cli:terminal-output', event)
}

/**
 * @param {string} [cliType] - CLI que produziu o evento. Com ela a taxonomia
 *   usa as frases do provedor, como o orquestrador; sem ela, só as genéricas.
 */
function sendCliEvent(webContents, event, cliType) {
  if (!webContents || webContents.isDestroyed()) {
    return
  }

  webContents.send('cli:stream', withCliFailure(event, cliType))
}

/**
 * Eventos de erro saem com a classe decidida aqui (`failure`), para o chat
 * não manter um classificador próprio. Os outros eventos passam intactos, e
 * uma classe já anexada não é trocada. A CLI vai junto para o chat e o
 * orquestrador concordarem nas frases do provedor ("Your access token could
 * not be refreshed" do Codex é login nos dois).
 */
function withCliFailure(event, cliType) {
  if (event?.type !== 'error' || event.failure) {
    return event
  }

  return {
    ...event,
    failure: describeCliFailure({
      message: event.message,
      cliType,
      code: event.failureCode,
      httpStatus: event.httpStatus,
    }),
  }
}

function getTargetWebContents(getMainWindow, fallbackWebContents) {
  const mainWindow =
    typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow

  if (mainWindow?.webContents && !mainWindow.webContents.isDestroyed()) {
    return mainWindow.webContents
  }

  return fallbackWebContents
}

// O turno 1 roda na thread da conversa; os reinvocados, cada um na sua.
function getOrchestratorTurnThreadId(run) {
  // Turno refeito ganha thread própria, como o respawn de sub-agente: o `close` atrasado do
  // processo anterior não pode passar pela nova tentativa.
  const retry = run.turnRetry ? `:fb${run.turnRetry}` : ''
  return `${run.runId}:orchestrator-turn-${run.currentTurn}${retry}`
}

/** Threads que podem ter processo vivo nos runs parados: turno e sub-agentes. */
function collectRunProcessThreadIds(runs, conversationThreadId) {
  return runs
    .flatMap((run) => [
      getOrchestratorTurnThreadId(run),
      ...run.agentJobs
        .filter((job) => job.status === 'running')
        .map((job) => job.threadId),
    ])
    .filter((threadId) => threadId && threadId !== conversationThreadId)
}

/** Para o processo da thread sem que o `close` dele vire erro ou `done`. */
function stopCliProcess(threadId) {
  stoppedSessions.add(threadId)

  // A conversa parada sai do mapa já: o pedido seguinte abre outro processo, sem escrever no que está morrendo.
  if (persistentSessions.closePersistentSession(threadId)) {
    return true
  }

  stoppedSessions.delete(threadId)
  return false
}

async function spawnOrchestrationAgent({
  run,
  event,
  threadId,
  context,
  sendCliRequest,
}) {
  const resolvedModel = event.selectedModel
    ? { ok: true, model: event.selectedModel }
    : resolveOrchestrationSpawnModel(event.cliType, context, event)

  if (resolvedModel.ok === false) {
    return resolvedModel
  }

  const result = await sendCliRequest(
    {
      sessionId: threadId,
      threadId,
      prompt: event.prompt,
      promptHint: event.prompt,
      model: resolvedModel.model,
      cwd: context.cwd,
    },
    context.targetWebContents,
    {
      role: 'agent',
      runId: run.runId,
      agentId: event.agentId,
      parentThreadId: run.parentThreadId,
      originalPrompt: run.originalPrompt,
      promptHint: event.prompt,
      orchestratorCliType: run.orchestratorCliType,
      orchestratorModel: run.orchestratorModel,
      availableModels: context.availableModels,
      orchestratorSettings: context.orchestratorSettings,
      limits: context.limits,
      accountSelection: context.accountSelection,
      // Troca de conta aceita no card: o respawn abre na conta confirmada.
      forcedAccountId: event.accountId ?? null,
    },
  )
  return result?.ok === false ? result : { ...result, model: resolvedModel.model }
}

// O main gera o id da decisão com randomUUID: qualquer outra coisa vinda do
// renderer é descartada antes de chegar ao runner.
const DECISION_ID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function createProviderSwitchListResponse(orchestrationRunner, sessions = persistentSessions) {
  // Mesma lista do card: trocas e teto de custo do orquestrador, e pedidos de permissão das CLIs.
  const requests = [...orchestrationRunner.listProviderSwitches(), ...sessions.listPermissionRequests()]
  const order = (request) => String(request?.requestedAt ?? '')
  return { ok: true, requests: requests.sort((left, right) => order(left).localeCompare(order(right))) }
}

/**
 * `cli:provider-switch:respond`: só valida o formato e repassa ao runner, que
 * decide (e é idempotente).
 */
async function respondToProviderSwitch(orchestrationRunner, params, sessions = persistentSessions) {
  const decisionId = typeof params?.decisionId === 'string' ? params.decisionId : ''
  const reason = params?.reason ?? ''
  const forSession = params?.forSession ?? false

  if (
    !DECISION_ID_PATTERN.test(decisionId) ||
    typeof params?.accept !== 'boolean' ||
    typeof forSession !== 'boolean' ||
    typeof reason !== 'string' ||
    reason.length > REFUSAL_REASON_MAX_CHARS
  ) {
    return {
      ok: false,
      code: 'INVALID_PARAMS',
      message: appText('Resposta de troca de provedor inválida.', 'Invalid provider switch answer.'),
    }
  }

  // O motivo só vale numa recusa.
  const refusal = !params.accept && reason.trim() ? { reason: reason.trim() } : {}

  // Pedido de permissão de uma CLI: quem responde é a sessão persistente dela.
  if (sessions.hasPermissionRequest(decisionId)) {
    // "Aprovar tudo desta sessão" só existe com um sim, e só para permissão.
    const session = params.accept && forSession ? { forSession } : {}
    return sessions.respondPermission({ decisionId, allow: params.accept, ...refusal, ...session })
  }

  const result = {
    ...(await orchestrationRunner.resolveProviderSwitch({
      decisionId,
      accept: params.accept,
      ...refusal,
    })),
  }
  // O run inteiro não atravessa o IPC: o renderer só precisa do desfecho.
  delete result.run
  return result
}

/**
 * Grava cada decisão de troca de provedor no registro de trocas da cadeia de
 * contas (`account_switch_events`, kind `provider_switch`). Sem banco (testes,
 * boot sem storage) a decisão segue valendo; só não fica registrada.
 */
function createProviderSwitchRecorder(database) {
  const repository = database ? createAccountChainRepository(database) : null

  return (decision) => {
    if (!repository) {
      return
    }

    try {
      repository.insertSwitchEvent(buildProviderSwitchEventRecord(decision))
    } catch (error) {
      logQaEvent({
        level: 'warn',
        scope: 'orchestration:provider-switch',
        message: `Falha ao registrar a troca de provedor: ${
          error instanceof Error ? error.message : String(error)
        }`,
        details: { decisionId: decision?.decisionId ?? null },
      })
    }
  }
}

function createOrchestrationStatusResponse(orchestrationRunner, params = {}) {
  const runId = getRequiredString(params?.runId)
  const threadId = getRequiredString(params?.threadId)

  if (runId) {
    const run = orchestrationRunner.getRun(runId)
    return run
      ? { ok: true, run }
      : { ok: false, message: appText('Run de orquestracao nao encontrado.', 'Orchestration run not found.') }
  }

  if (threadId) {
    const run = orchestrationRunner.getRunByThreadId(threadId)
    return run
      ? { ok: true, run }
      : { ok: false, message: appText('Run de orquestracao nao encontrado.', 'Orchestration run not found.') }
  }

  return {
    ok: true,
    runs: orchestrationRunner.listRuns(),
  }
}

module.exports = {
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
  getAdapterSpawnArgs,
  getPersistentCloseLogLevel,
  recordModelAvailabilityEvent,
  registerCliIpcHandlers,
  resolveOrchestrationSpawnModel,
  respondToProviderSwitch,
  sendCliEvent,
  spawnOrchestrationAgent,
  shouldAbortForToolLoop,
  shouldSuppressPersistentTrailingOutput,
}
