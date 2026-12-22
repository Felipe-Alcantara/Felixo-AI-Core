// Gerencia o ciclo de vida de processos CLI persistentes (spawn, reuso,
// entrega de prompt, timers de idle/timeout e encerramento). O estado das
// sessões vive dentro do factory; integrações com o restante do main process
// (envio de eventos, disponibilidade de modelos, kill de processos) chegam
// por injeção de dependência.
const { appText } = require('../core/app-locale.cjs')
const {
  choosePersistentPrompt,
  normalizePersistentInput,
} = require('./orchestrator/cli-execution-planner.cjs')
const { randomUUID } = require('node:crypto')
const { describeSpawnAccess } = require('./adapters/model-options.cjs')
const { createJsonlLineReader } = require('./jsonl-line-reader.cjs')
const { createJsonlOutputGuard } = require('./jsonl-output-guard.cjs')
const { logQaEvent } = require('./qa-logger.cjs')
const {
  createErrorTerminalEvent,
  createStartTerminalEvent,
  createStderrTerminalEvent,
  createTerminalEvents,
} = require('./terminal-event-formatter.cjs')
const {
  DEFERRED_PROMPT_FALLBACK_MS,
  FIRST_VISIBLE_OUTPUT_TIMEOUT_MS,
  PERSISTENT_SESSION_IDLE_TIMEOUT_MS,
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
  getAdapterStderrLevel,
  getPersistentCloseLogLevel,
  handleOrchestrationPromise,
  isVisibleCliActivity,
  parseAdapterLine,
  shouldAbortForToolLoop,
  shouldAbortOnAdapterStderr,
  shouldSuppressAdapterStderr,
  shouldSuppressPersistentTrailingOutput,
} = require('./cli-event-utils.cjs')

/** Mesmo prazo das trocas do orquestrador: sem resposta, o pedido é negado. */
const PERMISSION_TIMEOUT_MS = 10 * 60 * 1000
// Tipos de ferramenta (campo `kind` do ACP; o Codex manda `execute`/`edit`) que o prazo
// pode permitir sozinho mesmo sendo a recomendada. Qualquer outro tipo, ou sem tipo,
// pode apagar, mover, enviar ou rodar algo irreversível: o prazo nega.
const SAFE_AUTO_ALLOW_KINDS = new Set(['read', 'search', 'think'])

/** Com que permissões o processo nasceu: mudou qualquer uma, ele é aberto de novo. */
function accessKey(context) {
  return [
    context?.coordinatorOnly === true,
    context?.confirmSensitiveActions === true,
    context?.accessLevel,
    context?.claudePermissionMode,
  ].join()
}

function createPersistentCliSessionManager({
  cliManager,
  stoppedSessions,
  sendTerminalEvents,
  sendCliEvent,
  recordModelAvailabilityEvent,
  recordPermissionRefusal = () => {},
  now = () => Date.now(),
  createDecisionId = () => randomUUID(),
}) {
  const persistentCliSessions = new Map()
  // Pedidos de permissão da CLI esperando a pessoa (`decisionId` → pedido).
  const pendingPermissions = new Map()

  function sendPersistentCliRequest({
    adapter,
    targetWebContents,
    streamSessionId,
    threadId,
    prompt,
    resumePrompt,
    context,
    threadSession,
    cliType,
    model,
    cwd,
    orchestrationBridge,
    orchestrationContext,
    promptInsertion,
    account = null,
  }) {
    const accountId = account?.accountId ?? null
    const existingSession = getReusablePersistentSession(threadId, model, cwd, accountId, context)
    const isReusingProcess = Boolean(existingSession)
    const spawnPrompt = choosePersistentPrompt({
      adapter,
      isReusingProcess,
      context,
      prompt,
      resumePrompt,
    })
    let persistentSession = existingSession

    if (persistentSession?.activeRun) {
      return { ok: false, message: appText('A CLI ainda está processando esta conversa.', 'The CLI is still processing this conversation.') }
    }

    try {
      if (!persistentSession) {
        persistentSession = startPersistentCliSession({
          adapter,
          targetWebContents,
          threadId,
          context,
          threadSession,
          cliType,
          model,
          cwd,
          streamSessionId,
          account,
        })
      } else {
        persistentSession.targetWebContents = targetWebContents
        persistentSession.threadSession = threadSession
        clearPersistentIdleTimer(persistentSession)
      }

      const { command } = persistentSession
      const processStartedAt = Date.now()
      const run = {
        streamSessionId,
        startedAt: processStartedAt,
        prompt: spawnPrompt,
        context,
        didStartSession: false,
        didSendPrompt: false,
        didComplete: false,
        didEmitVisibleOutput: false,
        firstVisibleOutputTimer: null,
        toolLoopProgress: createToolLoopProgressState(),
        stderrOutput: '',
        // Recusas com motivo dadas neste turno (ver `respondPermission`).
        refusals: [],
        orchestrationContext,
        orchestrationBridge,
      }

      persistentSession.activeRun = run
      persistentSession.lastRunFinalEvent = null

      logQaEvent({
        level: 'info',
        scope: isReusingProcess ? 'cli:persistent-write' : 'cli:persistent-spawn',
        sessionId: threadId,
        message: isReusingProcess
          ? `Sending prompt to persistent ${command}.`
          : `Starting persistent ${command}.`,
        details: {
          streamSessionId,
          cliType,
          modelName: model?.name,
          providerModel: model?.providerModel,
          reasoningEffort: model?.reasoningEffort,
          fastMode: model?.fastMode === true,
          command,
          args: persistentSession.args,
          access: persistentSession.access,
          cwd,
          isContinuation: context.isContinuation,
          isReusingProcess,
          providerSessionId: context.providerSessionId,
          promptPreview: createTextPreview(spawnPrompt),
        },
      })

      sendTerminalEvents(targetWebContents, threadId, [
        createStartTerminalEvent({
          command,
          cliType,
          modelName: model?.name,
          cwd,
          isContinuation: context.isContinuation,
          usesPersistentProcess: true,
          reusedProcess: isReusingProcess,
          providerSessionId: context.providerSessionId,
          promptHint: orchestrationContext.promptHint ?? spawnPrompt,
          promptInsertion,
          accountLabel: accountId ? account.label : null,
          access: persistentSession.access,
        }),
      ])

      run.firstVisibleOutputTimer = setTimeout(() => {
        if (run.didComplete || run.didEmitVisibleOutput) {
          return
        }

        failPersistentRun(
          persistentSession,
          createNoVisibleOutputMessage(command, FIRST_VISIBLE_OUTPUT_TIMEOUT_MS),
          {
            logScope: 'cli:timeout',
            level: 'warn',
            details: {
              streamSessionId,
              timeoutMs: FIRST_VISIBLE_OUTPUT_TIMEOUT_MS,
            },
          },
        )
        closePersistentSession(threadId)
      }, FIRST_VISIBLE_OUTPUT_TIMEOUT_MS)

      const persistentInput = normalizePersistentInput(adapter.createPersistentInput(spawnPrompt, {
        ...context,
        isReusingProcess,
        streamSessionId,
        persistentPhase: 'initial',
      }))
      run.didStartSession = persistentInput.didStartSession
      run.didSendPrompt = persistentInput.didSendPrompt

      if (!cliManager.write(threadId, persistentInput.input)) {
        failPersistentRun(persistentSession, `${command} não aceitou entrada via stdin.`)
        closePersistentSession(threadId)
        return { ok: false, message: appText('Falha ao enviar prompt para a CLI persistente.', 'Could not send the prompt to the persistent CLI.') }
      }

      threadSession.hasStarted = true
      return { ok: true }
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Falha ao iniciar processo CLI persistente.'

      logQaEvent({
        level: 'error',
        scope: 'cli:persistent-spawn',
        sessionId: threadId,
        message: 'Failed to use persistent CLI process.',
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
      })
      closePersistentSession(threadId, { force: true })
      return { ok: false, message }
    }
  }

  function startPersistentCliSession({
    adapter,
    targetWebContents,
    threadId,
    context,
    threadSession,
    cliType,
    model,
    cwd,
    streamSessionId,
    account = null,
  }) {
    const { command, args } = adapter.getPersistentSpawnArgs(context)
    const childProcess = cliManager.spawn(threadId, command, args, cwd, {
      openStdin: true,
      // Sem conta, o `cliManager` usa o Login do sistema.
      ...(account?.env ? { env: account.env } : {}),
    })
    const persistentSession = {
      adapter,
      args,
      childProcess,
      cliType,
      command,
      cwd,
      idleTimer: null,
      modelKey: createModelSessionKey(model),
      // A conta faz parte da sessão: o processo nasceu com o ambiente dela.
      accountId: account?.accountId ?? null,
      // Idem as permissões: com confirmação ou "Acesso" reduzido, a CLI abriu sem acesso total.
      accessKey: accessKey(context),
      confirmSensitive: context?.confirmSensitiveActions === true,
      readOnly: context?.accessLevel === 'read',
      // Registro da sessão: o modo com que este processo abriu.
      access: describeSpawnAccess(args, context),
      // "Aprovar tudo desta sessão": vive só na memória deste processo, nada é gravado.
      approveAll: false,
      // O Claude informa o custo acumulado do processo; a resposta vale a diferença.
      cumulativeCost: 0,
      modelName: model?.name,
      targetWebContents,
      threadId,
      threadSession,
      activeRun: null,
      lastRunFinalEvent: null,
      stdoutSummary: createStdoutSummary(),
    }

    persistentCliSessions.set(threadId, persistentSession)

    logQaEvent({
      level: 'info',
      scope: 'cli:process',
      sessionId: threadId,
      message: `Spawned persistent ${command}.`,
      details: {
        streamSessionId,
        pid: childProcess.pid,
      },
    })

    const stdoutReader = createJsonlLineReader((line) => {
      handlePersistentStdoutLine(persistentSession, line)
    })
    const stdoutGuard = createJsonlOutputGuard(
      (chunk) => {
        persistentSession.stdoutSummary.noteChunk(chunk)
        stdoutReader.push(chunk)
      },
      (output) => {
        failPersistentRun(
          persistentSession,
          createNonJsonStdoutMessage(command, output),
          {
            logScope: 'cli:stdout',
            level: 'warn',
            details: createChunkDetails(output),
          },
        )
        closePersistentSession(threadId)
      },
    )

    childProcess.stdout.setEncoding('utf8')
    childProcess.stdout.on('data', (chunk) => {
      stdoutGuard.push(chunk)
    })
    childProcess.stdout.on('end', () => stdoutReader.flush())

    childProcess.stderr.setEncoding('utf8')
    childProcess.stderr.on('data', (chunk) => {
      handlePersistentStderr(persistentSession, chunk)
    })

    childProcess.on('error', (error) => {
      failPersistentRun(
        persistentSession,
        error instanceof Error ? error.message : 'Falha no processo CLI persistente.',
        {
          logScope: 'cli:error',
          level: 'error',
          details: {
            message: error instanceof Error ? error.message : String(error),
          },
        },
      )
      closePersistentSession(threadId, { force: true })
    })

    childProcess.on('close', (code, signal) => {
      stdoutReader.flush()
      handlePersistentClose(persistentSession, code, signal)
    })

    return persistentSession
  }

  function handlePersistentStdoutLine(persistentSession, line) {
    const { adapter, command, threadId, threadSession } = persistentSession
    const activeRun = persistentSession.activeRun
    const streamSessionId = activeRun?.streamSessionId
    const durationMs = Date.now() - (activeRun?.startedAt ?? Date.now())

    persistentSession.stdoutSummary.noteLine(line)
    // Parado ou reiniciado: o que ainda sai antes de o processo morrer não vira evento.
    if (persistentSession.closedByApp || stoppedSessions.has(threadId)) return

    const { cliEvent, parseError } = parseAdapterLine(adapter, line)

    if (!cliEvent) {
      sendTerminalEvents(
        persistentSession.targetWebContents,
        threadId,
        createTerminalEvents({
          command,
          line,
          cliEvent,
          parseError,
          durationMs,
        }),
      )
      return
    }

    if (cliEvent.providerSessionId) {
      threadSession.providerSessionId = cliEvent.providerSessionId
    }

    if (cliEvent.type === 'done' && typeof cliEvent.cost === 'number' && Number.isFinite(cliEvent.cost)) {
      cliEvent.cost = takeResponseCost(persistentSession, cliEvent.cost)
    }

    recordModelAvailabilityEvent({
      cliEvent,
      cliType: persistentSession.cliType,
      model: activeRun?.context?.model,
      targetWebContents: persistentSession.targetWebContents,
      threadId,
    })

    if (cliEvent.type === 'session') {
      sendTerminalEvents(
        persistentSession.targetWebContents,
        threadId,
        createTerminalEvents({
          command,
          line,
          cliEvent,
          durationMs,
        }),
      )
    }

    const approvedBySession = Boolean(
      cliEvent.permission && persistentSession.approveAll && allowsSessionApproval(persistentSession, cliEvent.permission),
    )
    // Em "Só leitura" não há o que perguntar: o que a CLI pedir é negado aqui.
    const refusedByAccess = Boolean(cliEvent.permission && persistentSession.readOnly)
    if (cliEvent.permission && persistentSession.confirmSensitive && !approvedBySession && !refusedByAccess) {
      holdPermissionRequest(persistentSession, cliEvent)
    } else if (cliEvent.responseInput) {
      const { permission } = cliEvent
      cliManager.write(
        threadId,
        refusedByAccess
          ? permission.denyWithReason?.('O acesso escolhido é só leitura.') ?? permission.denyInput
          : cliEvent.responseInput,
      )
      // Recusa que o app deu sozinho, ou sim dado para a sessão toda: a pessoa precisa ver.
      const notice = approvedBySession || refusedByAccess
        ? {
            title: refusedByAccess ? 'Recusado: acesso só leitura' : 'Permitido por "aprovar tudo desta sessão"',
            detail: [permission.title, permission.detail].filter(Boolean).join('\n'),
          }
        : cliEvent.notice
      if (notice) {
        sendTerminalEvents(persistentSession.targetWebContents, threadId, [
          { source: 'system', kind: 'lifecycle', severity: 'warn', title: notice.title, chunk: notice.detail },
        ])
      }
    }

    if (cliEvent.readyForSession && activeRun && !activeRun.didStartSession) {
      writeNextPersistentInput(persistentSession, activeRun, {
        persistentPhase: 'session',
      })
      return
    }

    if (cliEvent.readyForPrompt && activeRun && !activeRun.didSendPrompt) {
      clearDeferredPromptFallback(activeRun)
      writeNextPersistentInput(persistentSession, activeRun, {
        providerSessionId: threadSession.providerSessionId,
        persistentPhase: 'prompt',
      })
      return
    }

    scheduleDeferredPromptFallback(persistentSession, activeRun)

    if (cliEvent.type === 'control' || cliEvent.type === 'session') {
      return
    }

    if (!activeRun) {
      if (shouldSuppressPersistentTrailingOutput(
        persistentSession.lastRunFinalEvent,
        cliEvent,
      )) {
        logQaEvent({
          level: 'debug',
          scope: 'cli:persistent-trailing-output',
          sessionId: threadId,
          message: `Persistent ${command} emitted a trailing final event after request completion.`,
          details: {
            cliEventType: cliEvent.type,
          },
        })
        return
      }

      logQaEvent({
        level: 'warn',
        scope: 'cli:persistent-orphan-output',
        sessionId: threadId,
        message: `Persistent ${command} emitted output without an active request.`,
        details: {
          cliEventType: cliEvent.type,
        },
      })
      sendTerminalEvents(
        persistentSession.targetWebContents,
        threadId,
        createTerminalEvents({
          command,
          line,
          cliEvent,
          durationMs,
        }),
      )
      return
    }

    sendTerminalEvents(
      persistentSession.targetWebContents,
      threadId,
      createTerminalEvents({
        command,
        line,
        cliEvent,
        durationMs,
      }),
    )

    if (isVisibleCliActivity(cliEvent)) {
      activeRun.didEmitVisibleOutput = true
      clearPersistentRunTimer(activeRun)
    }

    // Turno fechado com recusa explicada: o motivo abre o turno seguinte do mesmo pedido,
    // e o `done` só chega à tela quando o agente responder a ele.
    if (cliEvent.type === 'done' && activeRun.refusals.length > 0) {
      sendRefusalReasons(persistentSession, activeRun)
      return
    }

    if (cliEvent.type === 'done') {
      activeRun.didComplete = true
      clearPersistentRunTimer(activeRun)
      clearDeferredPromptFallback(activeRun)
    }

    if (cliEvent.type === 'error') {
      activeRun.didComplete = true
      clearPersistentRunTimer(activeRun)
      clearDeferredPromptFallback(activeRun)
    }

    if (shouldAbortForToolLoop(activeRun.toolLoopProgress, cliEvent)) {
      failPersistentRun(
        persistentSession,
        createToolLoopLimitMessage(command, activeRun.toolLoopProgress.limit),
        {
          logScope: 'cli:loop_guard',
          level: 'warn',
          details: {
            streamSessionId,
            toolUsesWithoutText: activeRun.toolLoopProgress.toolUsesWithoutText,
            maxToolUsesWithoutText: activeRun.toolLoopProgress.limit,
          },
        },
      )
      closePersistentSession(threadId)
      return
    }

    const orchestrationResult = activeRun.orchestrationBridge?.handleCliEvent({
      cliEvent,
      streamSessionId: activeRun.streamSessionId,
      threadId,
      context: activeRun.orchestrationContext,
    })
    handleOrchestrationPromise(orchestrationResult?.promise)

    if (orchestrationResult?.handled) {
      if (
        cliEvent.type === 'awaiting_agents' ||
        cliEvent.type === 'final_answer' ||
        cliEvent.type === 'done'
      ) {
        activeRun.didComplete = true
        clearPersistentRunTimer(activeRun)
        clearDeferredPromptFallback(activeRun)
        rememberPersistentFinalEvent(persistentSession, activeRun, cliEvent)
        persistentSession.activeRun = null
        schedulePersistentIdleTimer(persistentSession)
      }

      return
    }

    sendCliEvent(persistentSession.targetWebContents, {
      ...cliEvent,
      sessionId: activeRun.streamSessionId,
      threadId,
    })

    if (cliEvent.type === 'done') {
      rememberPersistentFinalEvent(persistentSession, activeRun, cliEvent)
      persistentSession.activeRun = null
      schedulePersistentIdleTimer(persistentSession)
      return
    }

    if (cliEvent.type === 'error') {
      rememberPersistentFinalEvent(persistentSession, activeRun, cliEvent)
      persistentSession.activeRun = null
      closePersistentSession(threadId)
    }
  }

  function sendRefusalReasons(persistentSession, activeRun) {
    const { targetWebContents, threadId, threadSession } = persistentSession
    activeRun.prompt = activeRun.refusals
      .splice(0)
      .map(({ title, reason }) => `A pessoa recusou este pedido: ${title}\nMotivo da recusa: ${reason}`)
      .join('\n\n')
    sendTerminalEvents(targetWebContents, threadId, [
      {
        source: 'system',
        kind: 'lifecycle',
        severity: 'info',
        title: 'Motivo da recusa enviado ao agente',
      },
    ])
    // Separa a resposta já dada da que responde ao motivo, pelo mesmo caminho do texto da CLI
    // (o de um sub-agente não vai à tela).
    const separator = { type: 'text', text: '\n\n' }
    const orchestrated = activeRun.orchestrationBridge?.handleCliEvent({
      cliEvent: separator,
      streamSessionId: activeRun.streamSessionId,
      threadId,
      context: activeRun.orchestrationContext,
    })
    if (!orchestrated?.handled) {
      sendCliEvent(targetWebContents, { ...separator, sessionId: activeRun.streamSessionId, threadId })
    }
    writeNextPersistentInput(persistentSession, activeRun, {
      providerSessionId: threadSession.providerSessionId,
      persistentPhase: 'initial',
    })
  }

  function writeNextPersistentInput(persistentSession, activeRun, contextOverrides = {}) {
    const { adapter, command, threadId } = persistentSession
    const nextInput = normalizePersistentInput(adapter.createPersistentInput(
      activeRun.prompt,
      {
        ...activeRun.context,
        ...contextOverrides,
        isReusingProcess: true,
        streamSessionId: activeRun.streamSessionId,
      },
    ))

    activeRun.didStartSession = activeRun.didStartSession || nextInput.didStartSession
    activeRun.didSendPrompt = activeRun.didSendPrompt || nextInput.didSendPrompt

    if (cliManager.write(threadId, nextInput.input)) {
      return true
    }

    failPersistentRun(persistentSession, `${command} não aceitou entrada via stdin.`)
    closePersistentSession(threadId)
    return false
  }

  function handlePersistentStderr(persistentSession, chunk) {
    const { adapter, command, threadId } = persistentSession

    if (shouldSuppressAdapterStderr(adapter, chunk)) {
      return
    }

    const stderrLevel = getAdapterStderrLevel(adapter, chunk)
    const formattedStderr = formatAdapterStderr(adapter, chunk)
    const activeRun = persistentSession.activeRun

    if (activeRun) {
      activeRun.stderrOutput = `${activeRun.stderrOutput}${chunk}`.slice(-4000)
    }

    sendTerminalEvents(persistentSession.targetWebContents, threadId, [
      createStderrTerminalEvent(formattedStderr, stderrLevel),
    ])
    logQaEvent({
      level: stderrLevel,
      scope: 'cli:stderr',
      sessionId: threadId,
      message: `stderr from persistent ${command}.`,
      details: createChunkDetails(chunk),
    })

    if (shouldAbortOnAdapterStderr(adapter, chunk) && activeRun && !activeRun.didComplete) {
      failPersistentRun(persistentSession, formattedStderr)
      closePersistentSession(threadId)
    }
  }

  function handlePersistentClose(persistentSession, code, signal) {
    const { command, threadId } = persistentSession
    const activeRun = persistentSession.activeRun
    const didComplete = activeRun?.didComplete ?? true

    clearPersistentIdleTimer(persistentSession)
    if (persistentCliSessions.get(threadId) === persistentSession) {
      // O card de um processo morto não pode sobrar: a resposta iria para o processo seguinte.
      dropPermissionRequests(threadId)
      persistentCliSessions.delete(threadId)
    }
    logQaEvent({
      level: getPersistentCloseLogLevel({ code, didComplete }),
      scope: 'cli:close',
      sessionId: threadId,
      message: `Persistent ${command} closed.`,
      details: {
        pid: persistentSession.childProcess.pid,
        code,
        signal,
        didComplete,
        stdout: persistentSession.stdoutSummary.toDetails(),
        stderrPreview: createTextPreview(activeRun?.stderrOutput ?? ''),
      },
    })

    // Encerrado pelo app (parar, reiniciar, trocar de conta): o fechamento chega depois, às vezes com a
    // conversa já em outro processo, e não é falha do pedido novo.
    if (persistentSession.closedByApp || stoppedSessions.has(threadId)) {
      clearPersistentRunTimer(activeRun)
      clearDeferredPromptFallback(activeRun)
      persistentSession.activeRun = null
      if (!persistentCliSessions.has(threadId)) stoppedSessions.delete(threadId)
      return
    }

    if (!activeRun || activeRun.didComplete) {
      return
    }

    clearPersistentRunTimer(activeRun)
    clearDeferredPromptFallback(activeRun)
    const message =
      code && code !== 0
        ? createExitErrorMessage(command, code, signal, activeRun.stderrOutput)
        : `${command} encerrou antes de concluir a resposta.`

    sendTerminalEvents(persistentSession.targetWebContents, threadId, [
      createErrorTerminalEvent(message),
    ])
    dispatchPersistentCliEvent(persistentSession, {
      type: 'error',
      message,
      sessionId: activeRun.streamSessionId,
      threadId,
    })
    persistentSession.activeRun = null
  }

  function failPersistentRun(persistentSession, message, options = {}) {
    const { command, threadId } = persistentSession
    const activeRun = persistentSession.activeRun
    const streamSessionId = activeRun?.streamSessionId

    if (activeRun) {
      activeRun.didComplete = true
      clearPersistentRunTimer(activeRun)
      clearDeferredPromptFallback(activeRun)
      rememberPersistentFinalEvent(persistentSession, activeRun, {
        type: 'error',
        message,
      })
    }

    logQaEvent({
      level: options.level ?? 'error',
      scope: options.logScope ?? 'cli:persistent',
      sessionId: threadId,
      message: `${command} persistent request failed.`,
      details: {
        streamSessionId,
        ...(options.details ?? {}),
      },
    })
    sendTerminalEvents(persistentSession.targetWebContents, threadId, [
      createErrorTerminalEvent(message),
    ])

    if (streamSessionId) {
      dispatchPersistentCliEvent(persistentSession, {
        type: 'error',
        message,
        sessionId: streamSessionId,
        threadId,
      })
    }

    persistentSession.activeRun = null
  }

  function rememberPersistentFinalEvent(persistentSession, activeRun, cliEvent) {
    if (!persistentSession || !activeRun || !cliEvent) {
      return
    }

    persistentSession.lastRunFinalEvent = {
      type: cliEvent.type,
      message: typeof cliEvent.message === 'string' ? cliEvent.message : '',
      streamSessionId: activeRun.streamSessionId,
      endedAt: Date.now(),
    }
  }

  function dispatchPersistentCliEvent(persistentSession, cliEvent) {
    const { threadId } = persistentSession
    const activeRun = persistentSession.activeRun

    recordModelAvailabilityEvent({
      cliEvent,
      cliType: persistentSession.cliType,
      model: activeRun?.context?.model,
      targetWebContents: persistentSession.targetWebContents,
      threadId,
    })

    if (!activeRun) {
      sendCliEvent(persistentSession.targetWebContents, cliEvent)
      return
    }

    const orchestrationResult = activeRun.orchestrationBridge?.handleCliEvent({
      cliEvent,
      streamSessionId: activeRun.streamSessionId,
      threadId,
      context: activeRun.orchestrationContext,
    })
    handleOrchestrationPromise(orchestrationResult?.promise)

    if (!orchestrationResult?.handled) {
      sendCliEvent(persistentSession.targetWebContents, cliEvent)
    }
  }

  /** O processo vivo da thread serve a este pedido? Sem efeito colateral. */
  function canReusePersistentSession(threadId, model, cwd, accountId = null, context = {}) {
    const persistentSession = persistentCliSessions.get(threadId)
    return Boolean(
      persistentSession &&
        cliManager.has(threadId) &&
        persistentSession.modelKey === createModelSessionKey(model) &&
        persistentSession.cwd === cwd &&
        (persistentSession.accountId ?? null) === accountId &&
        persistentSession.accessKey === accessKey(context),
    )
  }

  function getReusablePersistentSession(threadId, model, cwd, accountId = null, context = {}) {
    const persistentSession = persistentCliSessions.get(threadId)

    if (!persistentSession) {
      return null
    }

    if (!cliManager.has(threadId)) {
      dropPermissionRequests(threadId)
      persistentCliSessions.delete(threadId)
      return null
    }

    // Trocar de conta no meio da conversa fecha o processo da conta anterior.
    if (
      persistentSession.modelKey !== createModelSessionKey(model) ||
      persistentSession.cwd !== cwd ||
      (persistentSession.accountId ?? null) !== accountId ||
      persistentSession.accessKey !== accessKey(context)
    ) {
      closePersistentSession(threadId, { force: true })
      return null
    }

    return persistentSession
  }

  function schedulePersistentIdleTimer(persistentSession) {
    clearPersistentIdleTimer(persistentSession)
    persistentSession.idleTimer = setTimeout(() => {
      logQaEvent({
        level: 'info',
        scope: 'cli:persistent-idle',
        sessionId: persistentSession.threadId,
        message: `Closing idle persistent ${persistentSession.command}.`,
        details: {
          idleTimeoutMs: PERSISTENT_SESSION_IDLE_TIMEOUT_MS,
        },
      })
      closePersistentSession(persistentSession.threadId)
    }, PERSISTENT_SESSION_IDLE_TIMEOUT_MS)
  }

  function clearPersistentIdleTimer(persistentSession) {
    if (!persistentSession?.idleTimer) {
      return
    }

    clearTimeout(persistentSession.idleTimer)
    persistentSession.idleTimer = null
  }

  function clearPersistentRunTimer(run) {
    if (!run?.firstVisibleOutputTimer) {
      return
    }

    clearTimeout(run.firstVisibleOutputTimer)
    run.firstVisibleOutputTimer = null
  }

  // Fallback: if the CLI never sends system/init (e.g. --print mode), deliver
  // the prompt after a while so we don't deadlock waiting for it.
  function scheduleDeferredPromptFallback(persistentSession, activeRun) {
    if (activeRun && !activeRun.didSendPrompt && !activeRun.deferredPromptFallbackTimer) {
      const { threadId, threadSession } = persistentSession
      const { streamSessionId } = activeRun
      activeRun.deferredPromptFallbackTimer = setTimeout(() => {
        activeRun.deferredPromptFallbackTimer = null
        if (!activeRun.didSendPrompt && !activeRun.didComplete) {
          logQaEvent({
            level: 'info',
            scope: 'cli:deferred-prompt-fallback',
            sessionId: threadId,
            message: `Sending deferred prompt via fallback (no system/init received within ${DEFERRED_PROMPT_FALLBACK_MS}ms).`,
            details: { streamSessionId },
          })
          writeNextPersistentInput(persistentSession, activeRun, {
            providerSessionId: threadSession.providerSessionId,
            persistentPhase: 'prompt',
          })
        }
      }, DEFERRED_PROMPT_FALLBACK_MS)
    }
  }

  function clearDeferredPromptFallback(run) {
    if (!run?.deferredPromptFallbackTimer) {
      return
    }

    clearTimeout(run.deferredPromptFallbackTimer)
    run.deferredPromptFallbackTimer = null
  }

  function closePersistentSession(threadId, options = {}) {
    const persistentSession = persistentCliSessions.get(threadId)
    dropPermissionRequests(threadId)

    if (persistentSession) {
      clearPersistentIdleTimer(persistentSession)
      clearPersistentRunTimer(persistentSession.activeRun)
      // Sem isto, um fallback de prompt agendado sobrevive ao fechamento e
      // dispara depois: escreve num stdin já morto, o write falha e a UI
      // recebe um erro espúrio segundos depois de a thread ter sido parada.
      clearDeferredPromptFallback(persistentSession.activeRun)
      persistentCliSessions.delete(threadId)
      persistentSession.closedByApp = true
    }

    return cliManager.kill(threadId, options)
  }

  function hasPersistentSession(threadId) {
    return persistentCliSessions.has(threadId)
  }

  // ── Custo e pedidos de permissão ─────────────────────────────────────────

  /** Custo desta resposta a partir do total acumulado; total menor que o anterior é processo novo. */
  function takeResponseCost(persistentSession, total) {
    const previous = persistentSession.cumulativeCost ?? 0
    persistentSession.cumulativeCost = total
    return total >= previous ? Math.round((total - previous) * 1e9) / 1e9 : total
  }

  /**
   * "Confirmar ações sensíveis": o pedido da CLI fica parado até a pessoa
   * responder no card do chat (mesmo card e mesmo IPC das trocas do
   * orquestrador). Esperar a pessoa não é travamento: o prazo de "sem saída
   * visível" sai, e vale o de 10 minutos, que aplica a recomendada (e nega se não houver, ou se for destrutiva).
   */
  function holdPermissionRequest(persistentSession, cliEvent) {
    const { threadId } = persistentSession
    const activeRun = persistentSession.activeRun
    const orchestration = activeRun?.orchestrationContext ?? {}
    const requestedAtMs = now()
    const parentThreadId = orchestration.parentThreadId ?? threadId
    const decision = {
      decisionId: createDecisionId(),
      kind: 'permission',
      runId: orchestration.runId ?? '',
      agentId: orchestration.agentId ?? 'conversa',
      parentThreadId,
      sessionId: activeRun?.streamSessionId ?? threadId,
      fromCliType: persistentSession.cliType,
      toCliType: persistentSession.cliType,
      toModelId: null,
      toModelName: persistentSession.modelName ?? null,
      rule: 'cli-permission',
      reason: cliEvent.permission.title,
      permissionDetail: cliEvent.permission.detail ?? null,
      requestedAt: new Date(requestedAtMs).toISOString(),
      expiresAt: new Date(requestedAtMs + PERMISSION_TIMEOUT_MS).toISOString(),
      expiresAtMs: requestedAtMs + PERMISSION_TIMEOUT_MS,
      threadId,
      // `approveInput` próprio: quando, sem perguntar, o app recusaria.
      approveInput: cliEvent.permission.approveInput ?? cliEvent.responseInput,
      denyInput: cliEvent.permission.denyInput,
      denyWithReason: cliEvent.permission.denyWithReason,
      recommendedAllow: cliEvent.permission.recommendedAllow === true,
      permissionKind: cliEvent.permission.kind ?? null,
      onTimeout: willAllowOnTimeout(cliEvent.permission) ? 'allow' : 'deny',
      allowsSession: allowsSessionApproval(persistentSession, cliEvent.permission),
      targetWebContents: persistentSession.targetWebContents,
    }
    pendingPermissions.set(decision.decisionId, decision)

    if (activeRun) {
      activeRun.didEmitVisibleOutput = true
      clearTimeout(activeRun.firstVisibleOutputTimer)
      activeRun.firstVisibleOutputTimer = null
    }

    sendTerminalEvents(decision.targetWebContents, threadId, [
      {
        source: 'system',
        kind: 'lifecycle',
        severity: 'warn',
        title: 'Pedido de permissão',
        chunk: [decision.reason, decision.permissionDetail].filter(Boolean).join('\n'),
      },
    ])
    sendCliEvent(decision.targetWebContents, {
      ...toPublicPermission(decision),
      type: 'provider_switch_request',
      threadId: parentThreadId,
    })
  }

  /**
   * "Aprovar tudo desta sessão" não cobre a pergunta que só uma pessoa responde (`approveInput`
   * próprio) nem o turno que o app abre sozinho.
   */
  function allowsSessionApproval(persistentSession, permission) {
    return permission.approveInput === undefined && persistentSession.activeRun?.context?.coordinatorOnly !== true
  }

  /** Só a recomendada de uma ação sem risco de dano vale sozinha no prazo. */
  function willAllowOnTimeout(permission) {
    return permission.recommendedAllow === true && SAFE_AUTO_ALLOW_KINDS.has(permission.kind)
  }

  function toPublicPermission(decision) {
    const {
      threadId: _threadId,
      approveInput: _approveInput,
      denyInput: _denyInput,
      denyWithReason: _denyWithReason,
      targetWebContents: _targetWebContents,
      expiresAtMs: _expiresAtMs,
      recommendedAllow: _recommendedAllow,
      permissionKind: _permissionKind,
      ...view
    } = decision
    return view
  }

  function hasPermissionRequest(decisionId) {
    return pendingPermissions.has(decisionId)
  }

  function listPermissionRequests() {
    return [...pendingPermissions.values()].map(toPublicPermission)
  }

  /**
   * Resposta da pessoa (ou do prazo): escreve o "sim" ou o "não" no stdin da CLI. Idempotente.
   * Nem o Codex app-server nem o ACP levam texto na recusa: o `reason` fica guardado no turno e
   * segue como a próxima mensagem quando ele fechar.
   */
  function respondPermission({ decisionId, allow, outcome = null, reason = '', forSession = false }) {
    const decision = pendingPermissions.get(decisionId)
    if (!decision) {
      return { ok: false, code: 'DECISION_NOT_PENDING', message: 'Esse pedido já foi respondido ou expirou.' }
    }
    pendingPermissions.delete(decisionId)
    const finalOutcome = outcome ?? (allow ? 'accepted' : 'refused')
    const refusalReason = allow ? '' : reason
    // Quem aceita texto na própria recusa (Claude) recebe o motivo ali, sem turno a mais.
    const denial = refusalReason ? decision.denyWithReason?.(refusalReason) : null
    const answered = cliManager.write(decision.threadId, allow ? decision.approveInput : (denial ?? decision.denyInput))
    const persistentSession = persistentCliSessions.get(decision.threadId)
    const activeRun = persistentSession?.activeRun
    const approvesSession = Boolean(allow && forSession && decision.allowsSession && persistentSession)
    if (approvesSession) persistentSession.approveAll = true
    const willSendReason = Boolean(!denial && refusalReason && answered && activeRun && !activeRun.didComplete)
    if (willSendReason) {
      activeRun.refusals.push({ title: decision.reason, reason: refusalReason })
    }
    if (refusalReason) {
      recordPermissionRefusal({
        ...toPublicPermission(decision),
        state: 'refused',
        refusalReason,
        decidedAt: new Date(now()).toISOString(),
      })
    }
    let message =
      finalOutcome === 'expired'
        ? allow
          ? 'Aplicada por falta de resposta: a opção recomendada (permitir).'
          : decision.recommendedAllow
            ? 'Sem resposta no prazo: a recomendada era permitir, mas a ação pode ser destrutiva ou irreversível; foi negada.'
            : 'Sem resposta no prazo: a permissão foi negada (não havia opção recomendada).'
        : allow
          ? approvesSession
            ? 'Permissão dada. Os próximos pedidos desta sessão passam sem perguntar, até ela encerrar.'
            : 'Permissão dada.'
          : 'Permissão negada.'
    if (refusalReason) {
      message += willSendReason
        ? ' O motivo vai ao agente assim que ele terminar esta resposta.'
        : denial && answered
          ? ' O motivo foi ao agente junto da recusa.'
          : ' O motivo ficou no registro, mas a CLI já não pôde recebê-lo.'
    }
    if (finalOutcome === 'expired') {
      logQaEvent({
        level: 'info',
        scope: 'cli:permission-expired',
        sessionId: decision.threadId,
        message: `${message} (${decision.reason})`,
      })
    }
    sendCliEvent(decision.targetWebContents, {
      type: 'provider_switch_resolved',
      decisionId,
      runId: decision.runId,
      agentId: decision.agentId,
      outcome: finalOutcome,
      message,
      sessionId: decision.sessionId,
      threadId: decision.parentThreadId,
    })
    if (approvesSession) {
      sendTerminalEvents(decision.targetWebContents, decision.threadId, [
        { source: 'system', kind: 'lifecycle', severity: 'warn', title: 'Aprovar tudo desta sessão', chunk: message },
      ])
      // O que já esperava nesta sessão segue junto: a pessoa acabou de dizer sim a tudo.
      for (const other of [...pendingPermissions.values()]) {
        if (other.threadId === decision.threadId && other.allowsSession) {
          respondPermission({ decisionId: other.decisionId, allow: true })
        }
      }
    }
    return answered
      ? { ok: true, decisionId, outcome: finalOutcome }
      : { ok: false, code: 'RUN_FINISHED', message: 'A CLI já não está esperando esta resposta.' }
  }

  /**
   * Varredura de 60 s: pedido sem resposta em 10 minutos aplica a opção
   * recomendada do pedido, se for de um tipo sem risco de dano (`SAFE_AUTO_ALLOW_KINDS`).
   * Sem `permission.recommendedAllow === true`, ou com ação destrutiva, nega.
   */
  function expirePermissionRequests(nowMs = now()) {
    for (const decision of [...pendingPermissions.values()]) {
      if (decision.expiresAtMs <= nowMs) {
        respondPermission({
          decisionId: decision.decisionId,
          allow: decision.onTimeout === 'allow',
          outcome: 'expired',
        })
      }
    }
  }

  function dropPermissionRequests(threadId) {
    for (const decision of [...pendingPermissions.values()]) {
      if (decision.threadId !== threadId) continue
      pendingPermissions.delete(decision.decisionId)
      sendCliEvent(decision.targetWebContents, {
        type: 'provider_switch_resolved',
        decisionId: decision.decisionId,
        runId: decision.runId,
        agentId: decision.agentId,
        outcome: 'run_finished',
        message: 'A CLI parou antes da resposta.',
        sessionId: decision.sessionId,
        threadId: decision.parentThreadId,
      })
    }
  }

  return {
    canReusePersistentSession,
    closePersistentSession,
    expirePermissionRequests,
    hasPermissionRequest,
    hasPersistentSession,
    listPermissionRequests,
    respondPermission,
    sendPersistentCliRequest,
  }
}

module.exports = {
  createPersistentCliSessionManager,
}
