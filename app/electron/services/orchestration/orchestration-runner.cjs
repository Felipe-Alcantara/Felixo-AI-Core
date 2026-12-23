const { randomUUID } = require('node:crypto')
const {
  OrchestrationLimitError,
  createOrchestrationStore,
} = require('./orchestration-store.cjs')
const {
  ORCHESTRATOR_PROMPT_PRESETS,
} = require('./orchestrator-prompt-presets.cjs')
const {
  detectAvailabilityIssue,
} = require('../orchestrator/model-availability.cjs')
const {
  applyVariantDefaults,
  getFallbackOrderForCliType,
  getProviderFamily,
  requiresProviderSwitchConfirmation,
} = require('../orchestrator/spawn-model-selector.cjs')
const { redactSecrets } = require('../official-cli-account-status.cjs')
const {
  declinesDelegation,
  requiresDelegation,
} = require('../orchestrator/delegation-policy.cjs')
const promptPresets = require('./orchestrator-prompt-presets.json')
const { appText } = require('../../core/app-locale.cjs')

const DEFAULT_MAX_AGENT_FALLBACK_ATTEMPTS = 2
// When several sub-agents fall back at the same time (e.g. a whole batch hits a
// rate-limit burst), avoid stampeding all of them onto the same provider. After
// this many redirects per cliType in a run, prefer the next provider in the
// fallback queue that still has spare capacity.
const DEFAULT_FALLBACK_LOAD_THRESHOLD = 2
// Prazo para a pessoa responder se o sub-agente pode trocar de provedor. Sem
// resposta, conta como recusa (decisão do dono). Não há timer próprio: quem
// vence as decisões é a varredura de `failExpiredRuns`, que já roda a cada
// 60 s (`expired-runs-sweeper.cjs`).
const PROVIDER_SWITCH_TIMEOUT_MS = 10 * 60 * 1000
// O motivo mostrado no card e gravado no registro de trocas vem do texto de
// erro da CLI: vai redigido e curto (o registro aceita até 400 caracteres).
const PROVIDER_SWITCH_REASON_MAX_CHARS = 300
// `agentId` da pergunta quando quem parou foi o próprio orquestrador (o renderer usa o mesmo valor).
const ORCHESTRATOR_AGENT_ID = 'orquestrador'
const PROVIDER_SWITCH_OUTCOMES = Object.freeze({
  accepted: 'accepted',
  refused: 'refused',
  expired: 'expired',
  cancelled: 'cancelled',
  runFinished: 'run_finished',
  superseded: 'superseded',
})

class OrchestrationRunner {
  constructor(options = {}) {
    this.store = options.store ?? createOrchestrationStore(options.storeOptions)
    this.spawnAgent = options.spawnAgent ?? noopSpawnAgent
    this.invokeOrchestrator =
      options.invokeOrchestrator ?? noopInvokeOrchestrator
    this.validateSpawnAgent = options.validateSpawnAgent ?? noopValidateSpawnAgent
    this.sendChatEvent = options.sendChatEvent ?? (() => {})
    this.emitTerminalEvent = options.emitTerminalEvent ?? (() => {})
    this.createThreadId =
      options.createThreadId ??
      ((run, event) => `${run.runId}:${event.agentId}`)
    this.now = options.now ?? (() => new Date())
    this.runContexts = new Map()
    this.threadAgentJobs = new Map()
    this.maxAgentFallbackAttempts =
      options.maxAgentFallbackAttempts ?? DEFAULT_MAX_AGENT_FALLBACK_ATTEMPTS
    this.fallbackLoadThreshold =
      options.fallbackLoadThreshold ?? DEFAULT_FALLBACK_LOAD_THRESHOLD
    this.agentFallbackAttempts = new Map()
    this.cliTypeFallbackLoad = new Map()
    this.delegationGuardAttempts = new Map()
    this.maxDelegationGuardAttempts = options.maxDelegationGuardAttempts ?? 1
    this.availabilitySubscriptions = new WeakMap()
    this.createDecisionId = options.createDecisionId ?? (() => randomUUID())
    this.recordSwitchDecision = options.recordSwitchDecision ?? (() => {})
    // Próxima conta apta da cadeia para o mesmo provedor (`{ accountId, label }` ou null).
    this.pickChainAccount = options.pickChainAccount ?? (async () => null)
    // `runId:agentId` → conta em que o sub-agente rodou, o modelo e as contas já tentadas.
    this.agentJobAccounts = new Map()
    // `runId` → turno reinvocado em aberto: thread, pedido enviado e conta. O pedido é guardado
    // porque depois de `advanceTurn` já não dá para recalculá-lo dos resultados.
    this.orchestratorTurns = new Map()
    // `runId` → gasto informado pelas CLIs (US$), respostas sem custo, teto liberado e "Parar".
    this.runCosts = new Map()
    this.providerSwitchTimeoutMs =
      options.providerSwitchTimeoutMs ?? PROVIDER_SWITCH_TIMEOUT_MS
    // Decisões de troca de provedor esperando a pessoa. Em memória, como o
    // store: um reinício do app apaga a pergunta sem executar nada.
    this.pendingProviderSwitches = new Map()
  }

  async handleOrchestrationEvent(event, context = {}) {
    if (!event || typeof event !== 'object') {
      return { handled: false, ok: false, message: appText('Evento invalido.', 'Invalid event.') }
    }

    // Turno ou sub-agente de um run já encerrado: o Parar encerra o run antes de o processo
    // morrer, e o que ainda chega não vira sub-agente novo nem erro no chat.
    const contextRun = context.runId ? this.store.get(context.runId) : null
    if (contextRun && !isRunActive(contextRun)) {
      return { handled: true, ok: true, ignored: true, run: contextRun }
    }

    if (event.type === 'spawn_agent') {
      return this.handleSpawnAgent(event, context)
    }

    if (event.type === 'awaiting_agents') {
      return this.handleAwaitingAgents(event, context)
    }

    if (event.type === 'final_answer') {
      return this.handleFinalAnswer(event, context)
    }

    return { handled: false, ok: true }
  }

  async handleSpawnAgent(event, context = {}) {
    let run = this.getOrCreateRun(event, context)

    try {
      this.assertRunNotTimedOut(run)
      const { resolvedModel, resolvedCliType, resolvedEvent, modelChoice } =
        this.resolveSpawnTarget(run, event)

      run = this.store.createAgentJob(run.runId, {
        agentId: event.agentId,
        cliType: resolvedCliType,
        prompt: event.prompt,
      })

      const threadId = this.createThreadId(run, event)
      const spawn = { event, threadId, resolvedModel, resolvedCliType, resolvedEvent, modelChoice }

      const costGate = await this.checkCostCap(run, spawn)
      if (costGate) {
        return costGate
      }

      return await this.continueSpawn(run, spawn)
    } catch (error) {
      return this.failRunFromError(run?.runId, error, context)
    }
  }

  /** O resto da abertura de um sub-agente, depois do teto de custo: troca de provedor ou spawn. */
  async continueSpawn(run, { event, threadId, resolvedModel, resolvedCliType, resolvedEvent, modelChoice }) {
    if (requiresProviderSwitchConfirmation(event.cliType, resolvedCliType)) {
      // O job fica `pending` enquanto a pessoa decide: o turno não fecha
      // (`areCurrentTurnJobsTerminal`) e o run espera, sem bloquear nada.
      this.emitModelChoice({ run, event, threadId, modelChoice })
      this.requestProviderSwitch({
        kind: 'initial',
        run,
        agentId: event.agentId,
        fromCliType: event.cliType,
        toCliType: resolvedCliType,
        toModel: resolvedModel,
        rule: modelChoice?.selectionRule,
        reason: modelChoice?.reason,
        payload: { event, threadId },
      })

      return {
        handled: true,
        ok: true,
        run: this.store.get(run.runId),
        awaitingConfirmation: true,
      }
    }

    return this.startSpawnedJob({
      run,
      event,
      resolvedEvent,
      resolvedCliType,
      threadId,
      modelChoice,
    })
  }

  // ── Teto de custo (decisão do dono, 16/11/2026) ──────────────────────────

  /** Teto da execução em US$ (`maxCostEstimate` das configurações); `null` sem teto. */
  costCapFor(runId) {
    const base = this.getRunContext(runId).limits?.maxCostUsd
    return typeof base === 'number' && Number.isFinite(base) && base > 0 ? base : null
  }

  getRunCost(runId) {
    let entry = this.runCosts.get(runId)
    if (!entry) {
      entry = { spentUsd: 0, unknownCount: 0, capUsd: null, refused: false }
      this.runCosts.set(runId, entry)
    }
    return entry
  }

  /**
   * Fim de uma resposta (turno do orquestrador ou sub-agente): soma o custo que
   * a CLI informou. Só o Claude informa; resposta sem custo conta como
   * desconhecida, e o card diz quantas ficaram de fora da soma.
   */
  recordRunCost({ threadId, runId = null, cost } = {}) {
    const id =
      runId ??
      this.threadAgentJobs.get(threadId)?.runId ??
      this.runContexts.get(threadId)?.runId ??
      null
    if (!id || !this.store.get(id)) {
      return null
    }

    const entry = this.getRunCost(id)
    if (typeof cost === 'number' && Number.isFinite(cost) && cost >= 0) {
      entry.spentUsd = roundUsd(entry.spentUsd + cost)
    } else {
      entry.unknownCount += 1
    }
    return entry
  }

  /**
   * Gasto no teto: o sub-agente não abre. Pergunta no chat "Continuar ou
   * Parar" (uma pergunta por execução; os sub-agentes que chegam enquanto ela
   * está aberta esperam a mesma resposta). Depois de "Parar", os próximos
   * falham sem perguntar de novo.
   */
  async checkCostCap(run, spawn) {
    const base = this.costCapFor(run.runId)
    if (!base) {
      return null
    }

    const cost = this.getRunCost(run.runId)
    const cap = cost.capUsd ?? base
    if (cost.spentUsd < cap) {
      return null
    }

    if (cost.refused) {
      const finished = await this.finishAgentJob({
        runId: run.runId,
        agentId: spawn.event.agentId,
        error: describeCostStop(cost, cap, 'refused'),
      })
      return { handled: true, ok: false, run: finished.run, message: describeCostStop(cost, cap, 'refused') }
    }

    const pending = [...this.pendingProviderSwitches.values()].find(
      (decision) => decision.kind === 'cost' && decision.runId === run.runId,
    )
    if (pending) {
      pending.payload.spawns.push(spawn)
    } else {
      this.requestProviderSwitch({
        kind: 'cost',
        run,
        agentId: spawn.event.agentId,
        fromCliType: spawn.resolvedCliType,
        toCliType: spawn.resolvedCliType,
        toModel: spawn.resolvedModel,
        rule: 'cost-cap',
        reason: appText(`O gasto informado desta execução chegou a ${formatUsd(cost.spentUsd)}, e o teto é ${formatUsd(cap)}.`, `The reported spend of this run reached ${formatUsd(cost.spentUsd, '.')}, and the limit is ${formatUsd(cap, '.')}.`),
        payload: { spawns: [spawn] },
        costInfo: { spentUsd: cost.spentUsd, capUsd: cap, unknownCostCount: cost.unknownCount },
      })
    }

    return {
      handled: true,
      ok: true,
      run: this.store.get(run.runId),
      awaitingConfirmation: true,
    }
  }

  /**
   * Resolve em que modelo/cliType o sub-agente rodaria. Lança quando nenhum
   * modelo serve, como o spawn sempre fez.
   */
  resolveSpawnTarget(run, event) {
    const spawnValidation = this.validateSpawnAgent({
      run,
      event,
      context: this.getRunContext(run.runId),
    })

    if (spawnValidation?.ok === false) {
      throw new OrchestrationLimitError(
        spawnValidation.message ?? appText('Modelo indisponivel para spawn.', 'Model unavailable for spawn.'),
        spawnValidation.code ?? 'SPAWN_MODEL_UNAVAILABLE',
      )
    }

    const resolvedModel = spawnValidation?.selectedModel ?? null
    const resolvedCliType =
      resolvedModel?.cliType ??
      spawnValidation?.modelChoice?.selectedCliType ??
      event.cliType
    const resolvedEvent = resolvedModel
      ? {
          ...event,
          requestedCliType: event.cliType,
          cliType: resolvedCliType,
          selectedModel: resolvedModel,
        }
      : event

    return {
      resolvedModel,
      resolvedCliType,
      resolvedEvent,
      modelChoice: spawnValidation?.modelChoice,
    }
  }

  /**
   * Inicia o processo do sub-agente de um job já criado. Usado no spawn direto
   * e no aceite de uma troca de provedor.
   */
  async startSpawnedJob({ run, event, resolvedEvent, resolvedCliType, threadId, modelChoice }) {
    const job = findAgentJob(run, event.agentId)

    if (job && job.cliType !== resolvedCliType) {
      // A revalidação no aceite pode ter escolhido outro cliType da mesma
      // família (ou o provedor original de volta).
      run = this.store.updateAgentJob(run.runId, event.agentId, (draft, now) => {
        draft.cliType = resolvedCliType
        draft.updatedAt = now
      })
    }

    this.emitTerminalEvent({
      type: 'orchestration_agent_spawn',
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      agentId: event.agentId,
      cliType: resolvedCliType,
      requestedCliType: event.cliType,
      threadId,
    })

    this.emitModelChoice({ run, event, threadId, modelChoice })

    const result = await this.spawnAgent({
      run,
      job: findAgentJob(run, event.agentId),
      threadId,
      event: resolvedEvent,
      context: this.getRunContext(run.runId),
    })

    if (result?.ok === false) {
      run = this.store.failAgentJob(run.runId, event.agentId, {
        error: result.message ?? appText('Falha ao iniciar sub-agente.', 'Failed to start the sub-agent.'),
      })
      return {
        handled: true,
        ok: false,
        run,
        message: result.message ?? appText('Falha ao iniciar sub-agente.', 'Failed to start the sub-agent.'),
      }
    }

    const childThreadId = result?.threadId ?? threadId
    this.rememberJobAccount(run.runId, event.agentId, result, resolvedEvent.selectedModel ?? null)
    run = this.store.startAgentJob(run.runId, event.agentId, {
      threadId: childThreadId,
    })
    this.threadAgentJobs.set(childThreadId, {
      runId: run.runId,
      agentId: event.agentId,
    })
    this.sendChatEvent({
      type: 'spawn_agent',
      agentId: event.agentId,
      cliType: resolvedCliType,
      prompt: event.prompt,
      sessionId: getResponseSessionId(run, this.getRunContext(run.runId)),
      threadId: run.parentThreadId,
      runId: run.runId,
    })

    return { handled: true, ok: true, run }
  }

  emitModelChoice({ run, event, threadId, modelChoice }) {
    if (!modelChoice) {
      return
    }

    this.emitTerminalEvent({
      type: 'orchestration_model_choice',
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      agentId: event.agentId,
      requestedCliType: event.cliType,
      threadId,
      ...modelChoice,
    })
  }

  async handleAwaitingAgents(event, context = {}) {
    let run = this.getOrCreateRun(event, context)

    try {
      this.assertRunNotTimedOut(run)
      run = this.store.markWaitingForAgents(run.runId, event.agentIds)

      this.emitTerminalEvent({
        type: 'orchestration_waiting_agents',
        runId: run.runId,
        parentThreadId: run.parentThreadId,
        agentIds: event.agentIds,
      })
      this.sendChatEvent({
        type: 'awaiting_agents',
        agentIds: event.agentIds,
        sessionId: getResponseSessionId(run, this.getRunContext(run.runId)),
        threadId: run.parentThreadId,
        runId: run.runId,
      })

      if (areCurrentTurnJobsTerminal(run)) {
        return this.reinvokeOrchestrator(run.runId)
      }

      return { handled: true, ok: true, run }
    } catch (error) {
      return this.failRunFromError(run?.runId, error, context)
    }
  }

  async handleFinalAnswer(event, context = {}) {
    let run = this.getOrCreateRun(event, context)

    try {
      this.assertRunNotTimedOut(run)

      const guardResult = await this.tryDelegationGuard({ run, context })
      if (guardResult?.rejected) {
        return guardResult
      }

      run = this.store.completeRun(run.runId, event.content)
      const runContext = this.getRunContext(run.runId)
      this.sendChatEvent({
        type: 'final_answer',
        content: event.content,
        sessionId: getResponseSessionId(run, runContext),
        threadId: context.threadId ?? run.parentThreadId,
        parentThreadId: run.parentThreadId,
        runId: run.runId,
      })
      this.forgetRunContext(run.runId)

      return { handled: true, ok: true, run }
    } catch (error) {
      return this.failRunFromError(run?.runId, error, context)
    }
  }

  async checkOrchestratorDoneWithoutSpawn({ threadId, context = {} } = {}) {
    // Called by the bridge when the orchestrator stream finishes (cliEvent
    // type=done) on the orchestrator thread. If no agent was spawned during
    // this turn AND the original prompt required delegation, the orchestrator
    // tried to answer directly with free text — re-invoke with the rejection
    // prompt to force delegation on the next turn.
    const run =
      this.getRunByThreadId(threadId) ??
      (context.originalPrompt
        ? this.getOrCreateRun(
            { type: 'final_answer' },
            { ...context, threadId },
          )
        : null)

    if (!run) {
      return null
    }

    return this.tryDelegationGuard({ run, context })
  }

  shouldGuardOrchestratorDoneWithoutSpawn({ threadId, context = {} } = {}) {
    const run = this.getRunByThreadId(threadId)
    const originalPrompt = run?.originalPrompt ?? context.originalPrompt ?? ''

    if (!requiresDelegation(originalPrompt) || declinesDelegation(originalPrompt)) {
      return false
    }

    if (run?.agentJobs?.length > 0) {
      return false
    }

    const runId =
      run?.runId ??
      context.runId ??
      this.runContexts.get(context.parentThreadId)?.runId ??
      this.runContexts.get(context.threadId)?.runId
    const attempts = runId
      ? this.delegationGuardAttempts.get(runId) ?? 0
      : 0

    return attempts < this.maxDelegationGuardAttempts
  }

  async tryDelegationGuard({ run, context }) {
    if (!isRunActive(run) || !Array.isArray(run.agentJobs) || run.agentJobs.length > 0) {
      return null
    }

    const originalPrompt = run.originalPrompt ?? context.originalPrompt ?? ''
    if (!requiresDelegation(originalPrompt) || declinesDelegation(originalPrompt)) {
      return null
    }

    const attempts = this.delegationGuardAttempts.get(run.runId) ?? 0
    if (attempts >= this.maxDelegationGuardAttempts) {
      // Already nudged once; let the orchestrator's final_answer through to
      // avoid infinite reinvoke loops if the LLM keeps refusing to delegate.
      return null
    }

    this.delegationGuardAttempts.set(run.runId, attempts + 1)

    this.emitTerminalEvent({
      type: 'orchestration_delegation_rejected',
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      attempt: attempts + 1,
      originalPrompt,
    })

    const rejectionPrompt = promptPresets?.delegationGuard?.rejectionPrompt
    if (!rejectionPrompt) {
      return null
    }

    // A reinvocação abre uma sessão nova, sem histórico: só com a cobrança, o modelo saía
    // procurando o pedido nos arquivos.
    const result = await this.invokeOrchestratorTurn(
      run,
      [
        rejectionPrompt,
        '',
        ...promptPresets.multiAgentProtocol.rules,
        '',
        promptPresets.agentResults.originalObjectiveHeading,
        originalPrompt,
      ].join('\n'),
    )

    if (result?.ok === false) {
      return this.failRunFromError(
        run.runId,
        new Error(result.message ?? appText('Falha ao re-invocar orquestrador apos guard.', 'Failed to re-invoke the orchestrator after the guard.')),
        this.getRunContext(run.runId),
      )
    }

    return { handled: true, ok: true, run, rejected: true }
  }

  async onAgentJobCompleted(params = {}) {
    const locatedJob =
      params.runId && params.agentId
        ? { runId: params.runId, agentId: params.agentId }
        : this.threadAgentJobs.get(params.threadId)

    if (!locatedJob) {
      return {
        handled: false,
        ok: false,
        message: appText('Agent job nao encontrado para a thread.', 'Agent job not found for the thread.'),
      }
    }

    let run = this.store.get(locatedJob.runId)

    try {
      this.assertRunNotTimedOut(run)

      if (params.error) {
        const fallback = await this.tryMidTaskFallback({
          run,
          locatedJob,
          error: params.error,
          errorCode: params.errorCode ?? null,
          errorHttpStatus: params.errorHttpStatus ?? null,
          partialOutput: params.partialOutput ?? params.result ?? '',
        })

        if (fallback?.respawned) {
          return { handled: true, ok: true, run: fallback.run, respawned: true }
        }

        // Esperando a pessoa decidir a troca de provedor: como num respawn, o
        // job segue `running` e não falha agora.
        if (fallback?.awaitingConfirmation) {
          return {
            handled: true,
            ok: true,
            run: fallback.run,
            respawned: false,
            awaitingConfirmation: true,
          }
        }
      }

      return await this.finishAgentJob({
        runId: locatedJob.runId,
        agentId: locatedJob.agentId,
        error: params.error,
        result: params.result,
      })
    } catch (error) {
      return this.failRunFromError(run?.runId, error, this.getRunContext(run?.runId))
    }
  }

  /**
   * Fecha o job com resultado ou erro e, se o turno inteiro terminou,
   * reinvoca o orquestrador com os resultados.
   */
  async finishAgentJob({ runId, agentId, error, result }) {
    const run = error
      ? this.store.failAgentJob(runId, agentId, { error })
      : this.store.completeAgentJob(runId, agentId, { result: result ?? '' })

    this.emitTerminalEvent({
      type: 'orchestration_agent_result',
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      agentId,
      status: error ? 'error' : 'completed',
      result: error ? null : result ?? '',
      error: error ?? null,
    })

    if (!areCurrentTurnJobsTerminal(run)) {
      return { handled: true, ok: true, run }
    }

    return this.reinvokeOrchestrator(run.runId)
  }

  async tryMidTaskFallback({ run, locatedJob, error, partialOutput, errorCode = null, errorHttpStatus = null }) {
    const errorMessage = stringifyAgentError(error)
    if (!errorMessage) {
      return null
    }

    // O job precisa ser localizado ANTES da detecção: `locatedJob` carrega
    // apenas { runId, agentId }, então ler o cliType dali daria sempre
    // undefined — e o provedor muda o resultado da classificação (um limite
    // do Claude é cli-wide, com cooldown próprio; sem cliType viraria um
    // limite de modelo, e o orquestrador tentaria outro modelo da mesma CLI
    // igualmente bloqueada).
    const job = findAgentJob(run, locatedJob.agentId)
    if (!job) {
      return null
    }

    const issue = detectAvailabilityIssue({
      message: errorMessage,
      cliType: job.cliType,
      code: errorCode,
      httpStatus: errorHttpStatus,
    })

    if (!issue) {
      return null
    }

    const attemptKey = `${locatedJob.runId}:${locatedJob.agentId}`
    const attempts = this.agentFallbackAttempts.get(attemptKey) ?? 0
    if (attempts >= this.maxAgentFallbackAttempts) {
      return null
    }

    const runContext = this.getRunContext(locatedJob.runId)
    const jobAccount = this.agentJobAccounts.get(attemptKey)

    // Numa conta, o limite é dela: a disponibilidade global descreve o Login do sistema.
    if (!jobAccount?.accountId && runContext.modelAvailabilityRegistry?.recordError) {
      runContext.modelAvailabilityRegistry.recordError({
        message: errorMessage,
        cliType: job.cliType,
        code: errorCode,
        httpStatus: errorHttpStatus,
      })
    }

    const continuationEvent = {
      type: 'spawn_agent',
      agentId: locatedJob.agentId,
      cliType: job.cliType,
      prompt: buildContinuationPrompt({
        originalPrompt: job.prompt,
        partialOutput,
        previousCliType: job.cliType,
        previousModelName: null,
      }),
    }
    const accountSwitch = await this.planAccountSwitch({ used: jobAccount, cliType: job.cliType, issue })

    if (accountSwitch) {
      const { used, next, triedAccountIds } = accountSwitch
      this.threadAgentJobs.delete(job.threadId)
      this.requestProviderSwitch({
        kind: 'account',
        run,
        agentId: locatedJob.agentId,
        fromCliType: job.cliType,
        toCliType: job.cliType,
        toModel: used.model,
        fromAccountLabel: used.label,
        toAccountLabel: next.label,
        rule: 'account-chain',
        reason: issue.reason ?? errorMessage,
        payload: {
          locatedJob,
          continuationEvent,
          originalError: error,
          reason: issue.reason ?? errorMessage,
          plan: {
            newModel: used.model,
            newCliType: job.cliType,
            accountId: next.accountId,
            triedAccountIds,
          },
        },
      })

      return { awaitingConfirmation: true, run: this.store.get(run.runId) }
    }

    const plan = this.planMidTaskFallback({ run, job, continuationEvent })

    if (!plan) {
      return null
    }

    const fallback = {
      locatedJob,
      continuationEvent,
      originalError: error,
      reason: issue.reason ?? errorMessage,
    }

    if (requiresProviderSwitchConfirmation(job.cliType, plan.newCliType)) {
      // A thread do processo que falhou é solta já: um `close` atrasado dele
      // não pode concluir nem falhar o job enquanto a pessoa decide.
      this.threadAgentJobs.delete(job.threadId)
      this.requestProviderSwitch({
        kind: 'mid-task',
        run,
        agentId: locatedJob.agentId,
        fromCliType: job.cliType,
        toCliType: plan.newCliType,
        toModel: plan.newModel,
        rule: plan.selectionRule,
        reason: fallback.reason,
        payload: fallback,
      })

      return { awaitingConfirmation: true, run: this.store.get(run.runId) }
    }

    return this.executeMidTaskFallback({ run, plan, ...fallback })
  }

  /**
   * Decide para onde o sub-agente que falhou iria (validação + espalhamento
   * de carga), sem efeito nenhum. `null` quando não há alternativa real.
   */
  planMidTaskFallback({ run, job, continuationEvent }) {
    const runContext = this.getRunContext(run.runId)
    const validation = this.validateSpawnAgent({
      run,
      event: continuationEvent,
      context: runContext,
    })

    if (!validation || validation.ok === false) {
      return null
    }

    const validatedModel = validation.selectedModel ?? null
    const validatedCliType = validatedModel?.cliType ?? job.cliType
    const selectionRule = validation.modelChoice?.selectionRule

    // If the selector could only offer the same cliType that just failed AND no
    // alternative was found via fallback rules, abort to avoid a noop respawn.
    if (validatedCliType === job.cliType && selectionRule !== 'last-resort') {
      const sameType = validatedModel?.cliType === job.cliType
      const noAlternative = !validation.modelChoice?.fallbackFromCliType
      if (sameType && noAlternative) {
        return null
      }
    }

    // Distribute simultaneous fallbacks across providers when possible. If the
    // cliType the selector picked is already saturated by recent re-spawns in
    // this run, walk the fallback queue for a less loaded alternative.
    const spreadChoice = this.pickSpreadFallbackModel({
      run,
      runContext,
      job,
      validatedModel,
      validatedCliType,
    })
    const newModel = spreadChoice.model

    return {
      newModel,
      newCliType: newModel?.cliType ?? validatedCliType,
      selectionRule,
      spreadFromCliType: spreadChoice.spreadFromCliType ?? null,
    }
  }

  /**
   * Re-spawna o sub-agente no destino do plano. A carga por cliType e o
   * contador de tentativas só andam aqui — numa troca de provedor, só depois
   * do aceite.
   */
  async executeMidTaskFallback({ run, plan, locatedJob, continuationEvent, reason }) {
    const job = findAgentJob(run, locatedJob.agentId)
    const attemptKey = `${locatedJob.runId}:${locatedJob.agentId}`
    const attempts = this.agentFallbackAttempts.get(attemptKey) ?? 0
    const { newModel, newCliType } = plan

    this.bumpFallbackLoad(run.runId, newCliType)

    this.agentFallbackAttempts.set(attemptKey, attempts + 1)

    this.emitTerminalEvent({
      type: 'orchestration_agent_fallback',
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      agentId: locatedJob.agentId,
      previousCliType: job.cliType,
      nextCliType: newCliType,
      nextModelId: newModel?.id ?? null,
      reason,
      attempt: attempts + 1,
      spreadFromCliType: plan.spreadFromCliType ?? null,
    })

    const resolvedEvent = {
      ...continuationEvent,
      requestedCliType: continuationEvent.cliType,
      cliType: newCliType,
      selectedModel: newModel,
      ...(plan.accountId ? { accountId: plan.accountId } : {}),
    }

    // Thread nova para a tentativa, em vez de reusar a do processo que acabou
    // de falhar. O anterior recebe SIGTERM com carência, então seu `close`
    // ainda pode emitir um erro depois — e enquanto o threadId antigo apontar
    // para este job, esse evento atrasado é indistinguível do resultado do
    // respawn: dispararia outro fallback ou marcaria como falho um job que a
    // nova tentativa ainda está executando.
    const fallbackThreadId = `${job.threadId}:fb${attempts + 1}`
    this.threadAgentJobs.delete(job.threadId)
    this.threadAgentJobs.set(fallbackThreadId, {
      runId: locatedJob.runId,
      agentId: locatedJob.agentId,
    })
    run = this.store.startAgentJob(locatedJob.runId, locatedJob.agentId, {
      threadId: fallbackThreadId,
    })

    const spawnResult = await this.spawnAgent({
      run,
      job,
      threadId: fallbackThreadId,
      event: resolvedEvent,
      context: this.getRunContext(locatedJob.runId),
    })

    if (spawnResult?.ok === false) {
      return null
    }

    this.rememberJobAccount(locatedJob.runId, locatedJob.agentId, spawnResult, newModel, plan.triedAccountIds ?? [])
    return { respawned: true, run }
  }

  /** Conta em que o sub-agente acabou de abrir (o resultado do spawn diz), para a troca por limite. */
  rememberJobAccount(runId, agentId, spawnResult, model, triedAccountIds = []) {
    const key = `${runId}:${agentId}`
    const account = spawnResult?.account
    if (!account?.accountId) {
      this.agentJobAccounts.delete(key)
      return
    }
    this.agentJobAccounts.set(key, {
      accountId: account.accountId,
      label: account.label ?? null,
      mode: account.mode,
      model: spawnResult.model ?? model ?? null,
      triedAccountIds,
    })
  }

  /**
   * Limite, login ou crédito numa conta da cadeia: a próxima conta apta do
   * mesmo provedor, para o card perguntar. `null` fora da cadeia, em conta
   * fixa, num limite só do modelo ou sem outra conta apta (aí segue o fallback
   * de provedor de sempre).
   */
  async planAccountSwitch({ used, cliType, issue }) {
    if (!used?.accountId || used.mode !== 'chain' || issue.scope === 'model') return null
    if (issue.status !== 'limit_reached' && issue.status !== 'no_login') return null
    const triedAccountIds = [...new Set([...(used.triedAccountIds ?? []), used.accountId])]
    let next = null
    try {
      next = await this.pickChainAccount({ cliType, exclude: triedAccountIds })
    } catch {
      next = null
    }
    if (!next?.accountId || triedAccountIds.includes(next.accountId)) return null
    return { used, next, triedAccountIds }
  }

  // ── Turno do próprio orquestrador ────────────────────────────────────────

  /** Invoca um turno e guarda o que é preciso para refazê-lo noutra conta. */
  async invokeOrchestratorTurn(run, prompt, { accountId = null, triedAccountIds = [] } = {}) {
    const result = await this.invokeOrchestrator({
      run,
      prompt,
      context: this.getRunContext(run.runId),
      ...(accountId ? { accountId } : {}),
    })

    if (result?.ok !== false) {
      this.orchestratorTurns.set(run.runId, {
        threadId: result?.threadId ?? null,
        prompt,
        account: result?.account ?? null,
        triedAccountIds,
      })
    }

    return result
  }

  /**
   * Erro num turno reinvocado (ou na cobrança de delegação): sem isto o run ficava parado até o
   * prazo. Limite ou login numa conta da cadeia pergunta pela próxima conta; o resto falha o run
   * na hora, com a mensagem original (decisão de 22/12/2026).
   */
  async onOrchestratorTurnError({ runId, threadId, error, errorCode = null, errorHttpStatus = null }) {
    const turn = this.orchestratorTurns.get(runId)
    // A mesma resposta pode errar duas vezes (a CLI e a saída do processo): só a primeira vale.
    if (!turn || turn.threadId !== threadId) {
      return null
    }
    this.orchestratorTurns.delete(runId)

    const run = this.store.get(runId)
    // Turno que já abriu sub-agente segue: o resultado dele chama o próximo turno.
    if (!isRunActive(run) || getCurrentTurnJobs(run).length > 0) {
      return null
    }

    const message = stringifyAgentError(error) || appText('O orquestrador retornou um erro.', 'The orchestrator returned an error.')
    const cliType = run.orchestratorCliType
    const issue = detectAvailabilityIssue({ message, cliType, code: errorCode, httpStatus: errorHttpStatus })
    const accountSwitch = issue
      ? await this.planAccountSwitch({
          used: { ...turn.account, triedAccountIds: turn.triedAccountIds },
          cliType,
          issue,
        })
      : null

    // A escolha da conta é assíncrona: a pessoa pode ter parado a conversa enquanto isso.
    if (!isRunActive(this.store.get(runId))) {
      return null
    }
    if (!accountSwitch) {
      return this.failRunFromError(runId, new Error(message), this.getRunContext(runId))
    }

    const { next, triedAccountIds } = accountSwitch
    this.requestProviderSwitch({
      kind: 'account',
      run,
      agentId: ORCHESTRATOR_AGENT_ID,
      fromCliType: cliType,
      toCliType: cliType,
      toModel: run.orchestratorModel,
      fromAccountLabel: turn.account.label,
      toAccountLabel: next.label,
      rule: 'account-chain',
      reason: issue.reason ?? message,
      payload: {
        orchestratorTurn: { prompt: turn.prompt, accountId: next.accountId, triedAccountIds },
        originalError: message,
      },
    })

    return { handled: true, ok: true, run, awaitingConfirmation: true }
  }

  /** "Trocar" aceito: o mesmo turno, com o mesmo pedido, na conta que o card mostrou. */
  async retryOrchestratorTurn(runId, { prompt, accountId, triedAccountIds }) {
    const run = this.store.retryTurn(runId)
    this.sendChatEvent({
      type: 'orchestration_status',
      status: 'running_orchestrator',
      sessionId: getResponseSessionId(run, this.getRunContext(runId)),
      threadId: run.parentThreadId,
      runId,
    })

    const result = await this.invokeOrchestratorTurn(run, prompt, { accountId, triedAccountIds })
    if (result?.ok === false) {
      throw new Error(result.message ?? appText('Falha ao re-invocar orquestrador.', 'Failed to re-invoke the orchestrator.'))
    }

    return { outcome: 'accepted', run, spawned: true }
  }

  // ── Troca de provedor com confirmação (decisão do dono) ──────────────────

  /**
   * Registra a pergunta e avisa o chat e o log de terminal. Não bloqueia: o
   * runner continua reagindo a eventos, e a resposta chega por
   * `resolveProviderSwitch` (ou vence pela varredura).
   */
  requestProviderSwitch({ kind, run, agentId, fromCliType, toCliType, toModel, rule, reason, payload, fromAccountLabel = null, toAccountLabel = null, costInfo = null }) {
    const nowMs = getTimeMs(this.now())
    const expiresAtMs = getProviderSwitchDeadlineMs(run, nowMs, this.providerSwitchTimeoutMs)
    const decision = {
      decisionId: this.createDecisionId(),
      kind,
      runId: run.runId,
      agentId,
      parentThreadId: run.parentThreadId,
      sessionId: getResponseSessionId(run, this.getRunContext(run.runId)),
      fromCliType,
      toCliType,
      toModelId: toModel?.id ?? null,
      toModelName: toModel?.name ?? null,
      fromAccountLabel,
      toAccountLabel,
      spentUsd: costInfo?.spentUsd ?? null,
      capUsd: costInfo?.capUsd ?? null,
      unknownCostCount: costInfo?.unknownCostCount ?? null,
      rule: rule ?? null,
      reason: createSwitchReason(reason),
      requestedAt: new Date(nowMs).toISOString(),
      expiresAt: new Date(expiresAtMs).toISOString(),
      expiresAtMs,
      payload,
    }

    this.pendingProviderSwitches.set(decision.decisionId, decision)

    const view = toPublicProviderSwitch(decision)
    this.emitTerminalEvent({
      ...view,
      type: 'orchestration_provider_switch_request',
    })
    this.sendChatEvent({
      ...view,
      type: 'provider_switch_request',
      threadId: run.parentThreadId,
    })

    return decision
  }

  /** Decisões esperando a pessoa, para o renderer recuperar ao montar. */
  listProviderSwitches() {
    return [...this.pendingProviderSwitches.values()]
      .map(toPublicProviderSwitch)
      .sort((left, right) => left.requestedAt.localeCompare(right.requestedAt))
  }

  /**
   * Resposta da pessoa. Idempotente: a decisão sai do mapa antes de qualquer
   * await, então um clique duplo ou um IPC repetido recebe
   * `DECISION_NOT_PENDING` e nunca gera um segundo spawn. Resposta depois do
   * prazo não espera a varredura: vence ali mesmo como recusa ("sem resposta
   * em 10 minutos conta como recusa").
   */
  async resolveProviderSwitch({ decisionId, accept, reason } = {}) {
    const decision = this.pendingProviderSwitches.get(decisionId)

    if (!decision) {
      return {
        ok: false,
        code: 'DECISION_NOT_PENDING',
        message: appText('Essa troca de provedor já foi respondida ou expirou.', 'That provider switch was already answered or expired.'),
      }
    }

    this.pendingProviderSwitches.delete(decisionId)
    const run = this.store.get(decision.runId)

    if (!isRunActive(run) || this.isRunTimedOut(run)) {
      this.closeProviderSwitch(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.runFinished,
        note: 'A orquestração terminou antes da resposta; nenhum provedor foi trocado.',
      })
      return {
        ok: false,
        code: 'RUN_FINISHED',
        message: appText('A orquestração já terminou; nenhum provedor foi trocado.', 'The orchestration has already finished; no provider was switched.'),
      }
    }

    if (decision.expiresAtMs <= getTimeMs(this.now())) {
      await this.settleRefusalSafely(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.expired,
        note: 'Sem resposta no prazo; conta como recusa e nenhum provedor foi trocado.',
      })
      return {
        ok: false,
        code: 'DECISION_NOT_PENDING',
        message: appText('O prazo desta troca de provedor venceu; nenhum provedor foi trocado.', 'The deadline for this provider switch passed; no provider was switched.'),
      }
    }

    try {
      const result =
        accept === true
          ? await this.acceptProviderSwitch(decision, run)
          : await this.refuseProviderSwitch(decision, {
              outcome: PROVIDER_SWITCH_OUTCOMES.refused,
              refusalReason: reason,
            })

      return { ok: true, decisionId, ...result }
    } catch (error) {
      const failed = this.failRunFromError(run.runId, error, this.getRunContext(run.runId))
      return { ok: false, code: 'RUN_FAILED', message: failed.message }
    }
  }

  async acceptProviderSwitch(decision, run) {
    if (decision.kind === 'cost') {
      // "Continuar" libera mais um teto inteiro: a pergunta volta quando o gasto chegar lá.
      const cost = this.getRunCost(run.runId)
      cost.capUsd = roundUsd(cost.spentUsd + (this.costCapFor(run.runId) ?? 0))
      this.closeProviderSwitch(decision, { outcome: PROVIDER_SWITCH_OUTCOMES.accepted })
      let current = run
      let spawned = false
      for (const spawn of decision.payload.spawns) {
        const result = await this.continueSpawn(this.store.get(run.runId) ?? current, spawn)
        current = result?.run ?? current
        spawned = spawned || result?.ok !== false
      }
      return { outcome: 'accepted', run: current, spawned }
    }

    if (decision.kind === 'account') {
      // Mesmo provedor e modelo: só a conta muda, e é a que a pessoa viu no card.
      // Se ela deixou de servir, o spawn cai no Login do sistema com aviso.
      this.closeProviderSwitch(decision, { outcome: PROVIDER_SWITCH_OUTCOMES.accepted })
      if (decision.payload.orchestratorTurn) {
        return this.retryOrchestratorTurn(run.runId, decision.payload.orchestratorTurn)
      }
      const respawn = await this.executeMidTaskFallback({
        run,
        ...decision.payload,
        plan: decision.payload.plan,
      })
      if (!respawn) {
        const finished = await this.finishAgentJob({
          runId: run.runId,
          agentId: decision.agentId,
          error: decision.payload.originalError,
        })
        return { outcome: 'accepted', run: finished.run, spawned: false }
      }
      return { outcome: 'accepted', run: respawn.run, spawned: true }
    }

    // Revalida: até 10 min se passaram, e a disponibilidade pode ter mudado.
    const target =
      decision.kind === 'initial'
        ? this.revalidateInitialSwitch(decision, run)
        : this.revalidateMidTaskSwitch(decision, run)

    if (!target) {
      return this.refuseProviderSwitch(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.refused,
        note: 'Aceita, mas a revalidação não achou modelo disponível; nenhum provedor foi trocado.',
      })
    }

    const stillSwitches = requiresProviderSwitchConfirmation(decision.fromCliType, target.cliType)

    if (
      stillSwitches &&
      getProviderFamily(target.cliType) !== getProviderFamily(decision.toCliType)
    ) {
      // O destino mudou de provedor: a resposta dada valia para outro. Nova
      // pergunta, sem executar nada.
      this.closeProviderSwitch(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.superseded,
        note: `O destino mudou para ${target.cliType}; a troca precisa de nova confirmação.`,
      })
      const next = this.requestProviderSwitch({
        kind: decision.kind,
        run,
        agentId: decision.agentId,
        fromCliType: decision.fromCliType,
        toCliType: target.cliType,
        toModel: target.model,
        rule: target.rule,
        reason: decision.reason,
        payload: decision.payload,
      })
      return { outcome: PROVIDER_SWITCH_OUTCOMES.superseded, nextDecisionId: next.decisionId }
    }

    this.closeProviderSwitch(
      decision,
      stillSwitches
        ? { outcome: PROVIDER_SWITCH_OUTCOMES.accepted }
        : {
            outcome: PROVIDER_SWITCH_OUTCOMES.superseded,
            note: 'O provedor original voltou a ficar disponível; seguiu sem trocar.',
          },
    )

    if (decision.kind === 'initial') {
      const started = await this.startSpawnedJob({
        run,
        event: decision.payload.event,
        resolvedEvent: target.resolvedEvent,
        resolvedCliType: target.cliType,
        threadId: decision.payload.threadId,
      })
      return { outcome: stillSwitches ? 'accepted' : 'superseded', run: started.run, spawned: started.ok }
    }

    const respawn = await this.executeMidTaskFallback({
      run,
      plan: target.plan,
      ...decision.payload,
    })

    if (!respawn) {
      const finished = await this.finishAgentJob({
        runId: run.runId,
        agentId: decision.agentId,
        error: decision.payload.originalError,
      })
      return { outcome: stillSwitches ? 'accepted' : 'superseded', run: finished.run, spawned: false }
    }

    return { outcome: stillSwitches ? 'accepted' : 'superseded', run: respawn.run, spawned: true }
  }

  revalidateInitialSwitch(decision, run) {
    let target
    try {
      target = this.resolveSpawnTarget(run, decision.payload.event)
    } catch {
      return null
    }

    return {
      cliType: target.resolvedCliType,
      model: target.resolvedModel,
      rule: target.modelChoice?.selectionRule,
      resolvedEvent: target.resolvedEvent,
    }
  }

  revalidateMidTaskSwitch(decision, run) {
    const job = findAgentJob(run, decision.agentId)
    if (!job) {
      return null
    }

    const plan = this.planMidTaskFallback({
      run,
      job,
      continuationEvent: decision.payload.continuationEvent,
    })

    return plan
      ? { cliType: plan.newCliType, model: plan.newModel, rule: plan.selectionRule, plan }
      : null
  }

  /**
   * Recusa (da pessoa ou por prazo): nenhum provedor é trocado. O spawn
   * inicial falha com o motivo; o meio da tarefa segue com o erro original.
   * O orquestrador recebe o resultado quando o turno fecha.
   */
  async refuseProviderSwitch(decision, { outcome, note, refusalReason }) {
    this.closeProviderSwitch(decision, { outcome, note, refusalReason })
    // Sem o turno do orquestrador não há quem siga: a execução termina com o erro dele.
    if (decision.payload.orchestratorTurn) {
      const failed = this.failRunFromError(
        decision.runId,
        new Error(describeRefusedSwitchError(decision, outcome)),
        this.getRunContext(decision.runId),
      )
      return { outcome, run: failed.run }
    }

    // O erro do job é o que volta ao orquestrador: é por ele que o motivo chega ao agente.
    const jobError = appendRefusalReason(describeRefusedSwitchError(decision, outcome), refusalReason)

    if (decision.kind === 'cost') {
      this.getRunCost(decision.runId).refused = true
      let finished = null
      for (const spawn of decision.payload.spawns) {
        finished = await this.finishAgentJob({
          runId: decision.runId,
          agentId: spawn.event.agentId,
          error: jobError,
        })
      }
      return { outcome, run: finished?.run ?? this.store.get(decision.runId) }
    }

    const finished = await this.finishAgentJob({
      runId: decision.runId,
      agentId: decision.agentId,
      error: jobError,
    })

    return { outcome, run: finished.run }
  }

  /**
   * Vence as decisões com prazo até `now` como recusa. Chamado pela varredura
   * de `failExpiredRuns`; devolve a promessa das recusas para quem quiser
   * esperar (os testes).
   */
  expirePendingProviderSwitches(now = this.now()) {
    const nowMs = getTimeMs(now)
    const due = [...this.pendingProviderSwitches.values()].filter(
      (decision) => decision.expiresAtMs <= nowMs,
    )

    return Promise.all(
      due.map((decision) => {
        this.pendingProviderSwitches.delete(decision.decisionId)
        return this.settleRefusalSafely(decision, {
          outcome: PROVIDER_SWITCH_OUTCOMES.expired,
          note: 'Sem resposta no prazo; conta como recusa e nenhum provedor foi trocado.',
        })
      }),
    )
  }

  /**
   * `cli:stop` na conversa encerra o run dela (decisão do dono, 11/11/2026):
   * as perguntas de troca saem canceladas, o run falha como interrompido e
   * nada o reinvoca depois, nem o timeout nem um sub-agente que termine. A
   * próxima mensagem da conversa abre um run novo.
   *
   * @returns {object[]} Os runs encerrados, para quem chamou parar os
   *   processos deles (turno reinvocado e sub-agentes).
   */
  stopRunsForThread(threadId) {
    const runIds = new Set()
    const contextRunId = this.runContexts.get(threadId)?.runId
    if (contextRunId) {
      runIds.add(contextRunId)
    }

    for (const decision of [...this.pendingProviderSwitches.values()]) {
      if (decision.parentThreadId !== threadId && !runIds.has(decision.runId)) {
        continue
      }

      this.pendingProviderSwitches.delete(decision.decisionId)
      runIds.add(decision.runId)
      this.closeProviderSwitch(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.cancelled,
        note: 'Execução interrompida pela pessoa; nenhum provedor foi trocado.',
      })
    }

    const stoppedRuns = []
    for (const runId of runIds) {
      if (isRunActive(this.store.get(runId))) {
        const run = this.store.failRun(runId, appText('Execução interrompida pela pessoa.', 'Run stopped by the user.'))
        stoppedRuns.push(run)
        // O painel de orquestração só muda com o resultado de cada sub-agente. Antes de
        // esquecer o contexto: é ele que guarda a janela.
        for (const job of run.agentJobs) {
          if (job.status === 'completed' || job.status === 'error') continue
          this.emitTerminalEvent({
            type: 'orchestration_agent_result',
            runId,
            parentThreadId: run.parentThreadId,
            agentId: job.agentId,
            status: 'error',
            error: run.error,
          })
        }
      }
      this.forgetRunContext(runId)
    }

    return stoppedRuns
  }

  async settleRefusalSafely(decision, options) {
    try {
      return await this.refuseProviderSwitch(decision, options)
    } catch (error) {
      return this.failRunFromError(decision.runId, error, this.getRunContext(decision.runId))
    }
  }

  /** Fim do run: as perguntas dele deixam de valer, sem mexer em job. */
  dropProviderSwitchesForRun(runId) {
    for (const decision of [...this.pendingProviderSwitches.values()]) {
      if (decision.runId !== runId) {
        continue
      }

      this.pendingProviderSwitches.delete(decision.decisionId)
      this.closeProviderSwitch(decision, {
        outcome: PROVIDER_SWITCH_OUTCOMES.runFinished,
        note: 'A orquestração terminou antes da resposta; nenhum provedor foi trocado.',
      })
    }
  }

  /**
   * Registra a decisão (quando é uma resposta de fato) e avisa chat e
   * terminal. `superseded` não vai ao registro: a pergunta nova que a
   * substitui é que terá a resposta.
   */
  closeProviderSwitch(decision, { outcome, note = null, refusalReason }) {
    const view = toPublicProviderSwitch(decision)
    const decidedAt = new Date(getTimeMs(this.now())).toISOString()

    // Teto de custo não é troca: só vai ao registro quando a pessoa deu um motivo.
    if (outcome !== PROVIDER_SWITCH_OUTCOMES.superseded && (decision.kind !== 'cost' || refusalReason)) {
      try {
        this.recordSwitchDecision({
          ...view,
          outcome,
          state: outcome === PROVIDER_SWITCH_OUTCOMES.accepted ? 'accepted' : 'refused',
          note,
          decidedAt,
          ...(refusalReason ? { refusalReason } : {}),
        })
      } catch {
        // O registro é auditoria: uma falha ao gravar não pode travar a
        // decisão da pessoa. Quem injeta o registro loga o erro.
      }
    }

    this.emitTerminalEvent({
      type: 'orchestration_provider_switch_resolved',
      decisionId: view.decisionId,
      runId: view.runId,
      parentThreadId: view.parentThreadId,
      agentId: view.agentId,
      fromCliType: view.fromCliType,
      toCliType: view.toCliType,
      outcome,
      note,
    })
    this.sendChatEvent({
      type: 'provider_switch_resolved',
      decisionId: view.decisionId,
      runId: view.runId,
      agentId: view.agentId,
      outcome,
      message: note,
      sessionId: view.sessionId,
      threadId: view.parentThreadId,
    })
  }

  pickSpreadFallbackModel({ run, runContext, job, validatedModel, validatedCliType }) {
    const validatedLoad = this.getFallbackLoad(run.runId, validatedCliType)

    if (validatedLoad < this.fallbackLoadThreshold) {
      return { model: applyVariantDefaults(validatedModel) }
    }

    // Selector's first choice is saturated; walk the precomputed fallback queue
    // looking for a less-loaded alternative on the same tier. We never pick a
    // worse tier (e.g. last-resort) just to spread load — quality stays first.
    const order = getFallbackOrderForCliType(job.cliType, runContext, {
      prompt: job.prompt,
    })
    const validatedTier = order.find(
      (entry) => entry.model.cliType === validatedCliType,
    )?.tier

    if (!validatedTier) {
      return { model: applyVariantDefaults(validatedModel) }
    }

    const sameTier = order.filter((entry) => entry.tier === validatedTier)
    const ranked = sameTier
      .map((entry) => ({
        entry,
        load: this.getFallbackLoad(run.runId, entry.model.cliType),
      }))
      .sort((left, right) => left.load - right.load)

    const best = ranked[0]
    if (!best || best.entry.model.cliType === validatedCliType) {
      return { model: applyVariantDefaults(validatedModel) }
    }

    return {
      model: applyVariantDefaults(best.entry.model),
      spreadFromCliType: validatedCliType,
    }
  }

  bumpFallbackLoad(runId, cliType) {
    if (!cliType) {
      return
    }
    const runLoads = this.cliTypeFallbackLoad.get(runId) ?? new Map()
    runLoads.set(cliType, (runLoads.get(cliType) ?? 0) + 1)
    this.cliTypeFallbackLoad.set(runId, runLoads)
  }

  getFallbackLoad(runId, cliType) {
    return this.cliTypeFallbackLoad.get(runId)?.get(cliType) ?? 0
  }

  async reinvokeOrchestrator(runId) {
    let run = this.store.get(runId)

    try {
      this.assertRunNotTimedOut(run)
      const prompt = createAgentResultsPrompt(run)
      run = this.store.advanceTurn(run.runId)

      this.emitTerminalEvent({
        type: 'orchestration_reinvoke',
        runId: run.runId,
        parentThreadId: run.parentThreadId,
        turn: run.currentTurn,
      })
      this.sendChatEvent({
        type: 'orchestration_status',
        status: 'running_orchestrator',
        sessionId: getResponseSessionId(run, this.getRunContext(run.runId)),
        threadId: run.parentThreadId,
        runId: run.runId,
      })

      const result = await this.invokeOrchestratorTurn(run, prompt)

      if (result?.ok === false) {
        return this.failRunFromError(
          run.runId,
          new Error(result.message ?? appText('Falha ao re-invocar orquestrador.', 'Failed to re-invoke the orchestrator.')),
          this.getRunContext(run.runId),
        )
      }

      return { handled: true, ok: true, run, prompt }
    } catch (error) {
      return this.failRunFromError(run?.runId, error, this.getRunContext(run?.runId))
    }
  }

  failExpiredRuns() {
    const failedRuns = []
    const now = this.now()

    for (const run of this.store.list()) {
      if (run.status === 'completed' || run.status === 'failed') {
        continue
      }

      if (!this.isRunTimedOut(run)) {
        continue
      }

      const failedRun = this.store.failRun(
        run.runId,
        appText('Timeout de orquestracao atingido.', 'Orchestration timeout reached.'),
      )
      failedRuns.push(failedRun)
      this.sendRunError(failedRun, appText('Timeout de orquestracao atingido.', 'Orchestration timeout reached.'))
      this.forgetRunContext(failedRun.runId)
    }

    // Depois dos runs: um run vencido já levou suas decisões junto. As
    // restantes vencem como recusa, sem timer próprio.
    void this.expirePendingProviderSwitches(now)

    return failedRuns
  }

  getRun(runId) {
    return this.store.get(runId)
  }

  listRuns() {
    return this.store.list()
  }

  getAgentJobByThreadId(threadId) {
    return this.threadAgentJobs.get(threadId) ?? null
  }

  getRunByThreadId(threadId) {
    const runId = this.runContexts.get(threadId)?.runId

    return runId ? this.store.get(runId) : null
  }

  getOrCreateRun(event, context = {}) {
    const existingRunId =
      context.runId ??
      this.runContexts.get(context.parentThreadId)?.runId ??
      this.runContexts.get(context.threadId)?.runId ??
      this.threadAgentJobs.get(context.threadId)?.runId

    if (existingRunId) {
      const existingRun = this.store.get(existingRunId)

      if (existingRun) {
        this.rememberRunContext(existingRun, context)
        return existingRun
      }
    }

    const parentThreadId =
      context.parentThreadId ?? context.threadId ?? event.threadId ?? event.sessionId
    const model = context.orchestratorModel ?? context.model ?? null
    const orchestratorCliType =
      context.orchestratorCliType ?? model?.cliType ?? context.cliType
    const run = this.store.create({
      runId: context.runId,
      parentThreadId,
      orchestratorCliType,
      orchestratorModel: model,
      originalPrompt: context.originalPrompt ?? context.prompt ?? '',
      limits: context.limits,
    })

    this.rememberRunContext(run, context)
    return run
  }

  rememberRunContext(run, context = {}) {
    const runContext = {
      ...this.getRunContext(run.runId),
      ...context,
      runId: run.runId,
      parentThreadId: run.parentThreadId,
      orchestratorCliType: run.orchestratorCliType,
      orchestratorModel: run.orchestratorModel,
      originalPrompt: run.originalPrompt,
    }
    runContext.responseSessionId =
      runContext.responseSessionId ??
      context.responseSessionId ??
      context.streamSessionId ??
      context.sessionId

    this.runContexts.set(run.runId, runContext)
    this.runContexts.set(run.parentThreadId, runContext)

    if (context.threadId) {
      this.runContexts.set(context.threadId, runContext)
    }

    this.subscribeAvailabilityChanges(run, runContext)
  }

  subscribeAvailabilityChanges(run, runContext) {
    const registry = runContext.modelAvailabilityRegistry
    if (!registry || typeof registry.subscribe !== 'function') {
      return
    }

    if (this.availabilitySubscriptions.has(registry)) {
      return
    }

    const unsubscribe = registry.subscribe((event) => {
      this.emitTerminalEvent({
        ...event,
        type: 'orchestration_model_availability',
        availabilityType: event.type,
        runId: run.runId,
        parentThreadId: run.parentThreadId,
      })
    })

    this.availabilitySubscriptions.set(registry, unsubscribe)
  }

  getRunContext(runId) {
    if (!runId) {
      return {}
    }

    return this.runContexts.get(runId) ?? {}
  }

  assertRunNotTimedOut(run) {
    if (this.isRunTimedOut(run)) {
      throw new OrchestrationLimitError(
        appText('Timeout de orquestracao atingido.', 'Orchestration timeout reached.'),
        'MAX_RUNTIME_REACHED',
      )
    }
  }

  isRunTimedOut(run) {
    if (!run?.createdAt || !run.maxRuntimeMinutes) {
      return false
    }

    const createdAtMs = Date.parse(run.createdAt)
    const nowMs = getTimeMs(this.now())

    return nowMs - createdAtMs > run.maxRuntimeMinutes * 60 * 1000
  }

  failRunFromError(runId, error, context = {}) {
    const message =
      error instanceof Error ? error.message : appText('Falha na orquestracao.', 'Orchestration failed.')

    if (!runId) {
      this.sendChatEvent({
        type: 'error',
        message,
        sessionId: context.streamSessionId ?? context.sessionId ?? '',
        threadId: context.parentThreadId ?? context.threadId,
      })

      return { handled: true, ok: false, message }
    }

    const run = this.store.failRun(runId, message)
    this.sendRunError(run, message, context)
    this.forgetRunContext(run.runId)

    return { handled: true, ok: false, run, message }
  }

  sendRunError(run, message, context = {}) {
    this.sendChatEvent({
      type: 'error',
      message,
      sessionId: getResponseSessionId(run, context),
      threadId: run.parentThreadId,
      runId: run.runId,
    })
  }

  resetThread(threadId) {
    const runIds = new Set()

    for (const run of this.store.list()) {
      if (
        run.parentThreadId === threadId ||
        run.agentJobs.some((job) => job.threadId === threadId)
      ) {
        runIds.add(run.runId)
      }
    }

    for (const context of this.runContexts.values()) {
      if (context?.parentThreadId === threadId || context?.threadId === threadId) {
        runIds.add(context.runId)
      }
    }

    for (const [jobThreadId, agentJob] of this.threadAgentJobs) {
      if (jobThreadId === threadId) {
        runIds.add(agentJob.runId)
      }
    }

    const failedRunIds = []

    for (const runId of runIds) {
      const run = this.store.get(runId)

      if (run && run.status !== 'completed' && run.status !== 'failed') {
        this.store.failRun(runId, appText('Thread resetada pelo usuario.', 'Thread reset by the user.'))
        failedRunIds.push(runId)
      }

      this.forgetRunContext(runId)
    }

    return {
      runIds: [...runIds],
      failedRunIds,
    }
  }

  forgetRunContext(runId) {
    // Antes de soltar o contexto: o aviso ao chat usa a janela guardada nele.
    this.dropProviderSwitchesForRun(runId)

    for (const key of this.agentJobAccounts.keys()) {
      if (key.startsWith(`${runId}:`)) {
        this.agentJobAccounts.delete(key)
      }
    }
    this.runCosts.delete(runId)
    this.orchestratorTurns.delete(runId)

    for (const [key, value] of this.runContexts) {
      if (value?.runId === runId) {
        this.runContexts.delete(key)
      }
    }

    for (const [threadId, agentJob] of this.threadAgentJobs) {
      if (agentJob?.runId === runId) {
        this.threadAgentJobs.delete(threadId)
      }
    }

    this.cliTypeFallbackLoad.delete(runId)
    this.delegationGuardAttempts.delete(runId)
    for (const key of this.agentFallbackAttempts.keys()) {
      if (key.startsWith(`${runId}:`)) {
        this.agentFallbackAttempts.delete(key)
      }
    }
  }
}

function createOrchestrationRunner(options) {
  return new OrchestrationRunner(options)
}

function createAgentResultsPrompt(run) {
  const { agentResults } = ORCHESTRATOR_PROMPT_PRESETS
  const jobs = getCurrentTurnJobs(run)
  const hasFailedJob = jobs.some((job) => job.status !== 'completed')
  const sections = jobs.map((job) => {
    const status =
      job.status === 'completed'
        ? agentResults.completedStatus
        : agentResults.errorStatus
    const content =
      job.status === 'completed'
        ? job.result || agentResults.missingResult
        : job.error || agentResults.missingError

    return [
      `--- Agente ${job.agentId} (${job.cliType}) ---`,
      agentResults.agentQuestionHeading,
      job.prompt || agentResults.missingQuestion,
      `Status: ${status}`,
      job.status === 'completed'
        ? agentResults.completedContentHeading
        : agentResults.errorContentHeading,
      content,
    ].join('\n')
  })

  const lines = [
    agentResults.continueFromOriginal,
    '',
    agentResults.finalInstructionsHeading,
    ...agentResults.finalAnswerRules,
  ]

  if (hasFailedJob) {
    lines.push(
      '',
      agentResults.failureGuidanceHeading,
      ...agentResults.failureGuidanceRules,
    )
  }

  lines.push(
    '',
    agentResults.originalObjectiveHeading,
    run.originalPrompt,
    '',
    agentResults.agentResultsHeading,
    '',
    sections.join('\n\n') || agentResults.noAgentResults,
  )

  return lines.join('\n')
}

function areCurrentTurnJobsTerminal(run) {
  const jobs = getCurrentTurnJobs(run)

  return (
    jobs.length > 0 &&
    jobs.every((job) => job.status === 'completed' || job.status === 'error')
  )
}

function getCurrentTurnJobs(run) {
  return run.agentJobs.filter((job) => job.turn === run.currentTurn)
}

function findAgentJob(run, agentId) {
  return run.agentJobs.find((job) => job.agentId === agentId) ?? null
}

function stringifyAgentError(error) {
  if (!error) {
    return ''
  }

  if (typeof error === 'string') {
    return error
  }

  if (typeof error === 'object') {
    return String(error.message ?? error.reason ?? '').trim()
  }

  return String(error)
}

function buildContinuationPrompt({
  originalPrompt,
  partialOutput,
  previousCliType,
  previousModelName,
}) {
  const previousLabel = previousModelName
    ? `${previousModelName} (${previousCliType})`
    : previousCliType
  const partial = String(partialOutput ?? '').trim()
  const partialBlock = partial
    ? `\n\nProgresso parcial do agente anterior antes da interrupção:\n"""\n${partial}\n"""`
    : ''

  return [
    `Tarefa original do sub-agente:\n"""\n${String(originalPrompt ?? '').trim()}\n"""`,
    `O modelo anterior (${previousLabel}) interrompeu por limite de uso ou autenticação. Continue a tarefa a partir do ponto em que ele parou. Se o progresso parcial estiver disponível, use-o como contexto; caso contrário, recomece da etapa que entender mais segura.${partialBlock}`,
  ].join('\n\n')
}

function isRunActive(run) {
  return Boolean(run) && run.status !== 'completed' && run.status !== 'failed'
}

// O prazo é o menor entre 10 min e o fim do próprio run: uma decisão não
// sobrevive ao run que a pediu.
function getProviderSwitchDeadlineMs(run, nowMs, timeoutMs) {
  const deadlineMs = nowMs + timeoutMs
  const createdAtMs = Date.parse(run?.createdAt ?? '')

  if (!Number.isFinite(createdAtMs) || !run?.maxRuntimeMinutes) {
    return deadlineMs
  }

  return Math.min(deadlineMs, createdAtMs + run.maxRuntimeMinutes * 60 * 1000)
}

function createSwitchReason(reason) {
  const text = redactSecrets(String(reason ?? ''))
    .replace(/\s+/g, ' ')
    .trim()

  if (!text) {
    return null
  }

  return text.length > PROVIDER_SWITCH_REASON_MAX_CHARS
    ? `${text.slice(0, PROVIDER_SWITCH_REASON_MAX_CHARS - 1)}…`
    : text
}

function toPublicProviderSwitch(decision) {
  return {
    decisionId: decision.decisionId,
    kind: decision.kind,
    runId: decision.runId,
    agentId: decision.agentId,
    parentThreadId: decision.parentThreadId,
    sessionId: decision.sessionId,
    fromCliType: decision.fromCliType,
    toCliType: decision.toCliType,
    toModelId: decision.toModelId,
    toModelName: decision.toModelName,
    fromAccountLabel: decision.fromAccountLabel ?? null,
    toAccountLabel: decision.toAccountLabel ?? null,
    spentUsd: decision.spentUsd ?? null,
    capUsd: decision.capUsd ?? null,
    unknownCostCount: decision.unknownCostCount ?? null,
    rule: decision.rule,
    reason: decision.reason,
    requestedAt: decision.requestedAt,
    expiresAt: decision.expiresAt,
  }
}

function roundUsd(value) {
  return Math.round(value * 1e6) / 1e6
}

function formatUsd(value, decimal = ',') {
  const digits = value > 0 && value < 0.01 ? 4 : 2
  return `US$ ${value.toFixed(digits).replace('.', decimal)}`
}

function describeCostStop(cost, cap, outcome) {
  const how = outcome === PROVIDER_SWITCH_OUTCOMES.expired ? 'sem resposta no prazo' : 'pela pessoa'
  return `Execução parada no teto de custo (${formatUsd(cost.spentUsd)} de ${formatUsd(cap)}) ${how}; o sub-agente não rodou.`
}

function describeRefusedSwitchError(decision, outcome) {
  if (decision.kind === 'cost') {
    return describeCostStop({ spentUsd: decision.spentUsd ?? 0 }, decision.capUsd ?? 0, outcome)
  }

  const isAccount = decision.kind === 'account'
  const route = isAccount
    ? `${decision.fromAccountLabel ?? 'conta'} → ${decision.toAccountLabel ?? 'conta'}`
    : `${decision.fromCliType} → ${decision.toCliType}`
  const what = isAccount ? 'Troca de conta' : 'Troca de provedor'
  const why =
    outcome === PROVIDER_SWITCH_OUTCOMES.expired
      ? `${what} ${route} sem resposta no prazo`
      : `${what} ${route} recusada pela pessoa`

  if (decision.kind === 'initial') {
    return `${why}; o sub-agente não rodou e nenhum provedor foi trocado.`
  }

  // Meio da tarefa: o orquestrador recebe o erro original do sub-agente,
  // com a nota do que aconteceu com a troca.
  const originalError = stringifyAgentError(decision.payload.originalError)
  const nothing = isAccount ? 'nenhuma conta foi trocada' : 'nenhum provedor foi trocado'
  return outcome === PROVIDER_SWITCH_OUTCOMES.refused
    ? originalError || `${why}.`
    : `${originalError}\n\n(${why}; ${nothing}.)`.trim()
}

function appendRefusalReason(message, refusalReason) {
  if (!refusalReason) return message
  return `${message}\n\nMotivo da recusa, escrito pela pessoa: ${redactSecrets(refusalReason)}`
}

function getResponseSessionId(run, context = {}) {
  return (
    context.responseSessionId ??
    context.streamSessionId ??
    context.sessionId ??
    run.runId
  )
}

function getTimeMs(value) {
  if (value instanceof Date) {
    return value.getTime()
  }

  return new Date(value).getTime()
}

async function noopSpawnAgent() {
  return { ok: true }
}

async function noopInvokeOrchestrator() {
  return { ok: true }
}

function noopValidateSpawnAgent() {
  return { ok: true }
}

module.exports = {
  OrchestrationRunner,
  PROVIDER_SWITCH_TIMEOUT_MS,
  areCurrentTurnJobsTerminal,
  createAgentResultsPrompt,
  createOrchestrationRunner,
}
