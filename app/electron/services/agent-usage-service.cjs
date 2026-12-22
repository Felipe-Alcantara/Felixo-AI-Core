'use strict'

const os = require('node:os')
const { randomUUID } = require('node:crypto')
const {
  listOfficialCliCatalog,
  runBufferedCommand,
} = require('./official-cli-service.cjs')
const { createAccountCliEnv, createCliEnv } = require('./cli-process-manager.cjs')
const {
  getAgentUsageSource,
  listAgentUsageSources,
} = require('./agent-usage-sources.cjs')
const {
  classifyFailureReason,
  classifyUsageCapability,
  describeAvailability,
  normalizeMetrics,
  normalizeTimestamp,
  sampleHasMetrics,
} = require('./agent-usage-model.cjs')
const {
  mergeAuthIdentity,
  parseAgentAuth,
  parseAgentUsage,
} = require('./agent-usage-report.cjs')
const { runLocalProbe } = require('./agent-usage-local-probes.cjs')
const {
  belongsTo,
  findSystemLogins,
  groupUsageLogins,
  linkLogin,
  syncUsageLogins,
} = require('./agent-usage-accounts.cjs')
const {
  createAgentUsageRepository,
} = require('./storage/agent-usage-repository.cjs')
const { mapWithConcurrency } = require('./bounded-concurrency.cjs')
const { getRateLimitDetails } = require('./agent-usage-backoff.cjs')
const { parseVersionFromOutput } = require('../core/cli-detector.cjs')
const { compareCliVersions } = require('./cli-auto-install-plan.cjs')

const COMMAND_TIMEOUT_MS = 30_000
/**
 * Prazo do comando de login (`codex login status`, `claude auth status --json`),
 * que só lê a credencial local. Uma CLI travada segura uma das vias do Atualizar
 * até ele vencer. Não desce para menos: o pior caso medido foi 6 s (primeira
 * execução do `codex`, a frio) e o plano estimava até 12 s na máquina de 2c/4t.
 */
const LOGIN_TIMEOUT_MS = 15_000
/**
 * Quantas contas o Atualizar consulta ao mesmo tempo. A consulta ao vivo de uma
 * conta logada sobe uma CLI inteira: medido em 22/12/2026, de 186 a 232 MB
 * (`claude -p /usage`) e ~145 MB (app-server do Codex). Com todas as contas em
 * paralelo, 50 pediam perto de 10 GB de uma vez. Quatro deixam o pior caso em
 * ~0,9 GB e mantêm o caso comum (o login de cada CLI mais algumas contas com
 * perfil) correndo junto, como antes. Uma rodada de 4 contas a mais ocupa um
 * lote a mais: ver o orçamento de latência em
 * `docs/projeto/POLITICA-PERFORMANCE.md`.
 */
const REFRESH_MAX_CONCURRENCY = 4
/**
 * Teto da rodada inteira de atualização. Cada comando já tinha o seu limite,
 * mas a consulta ao vivo é uma função injetada que só RECEBE `timeoutMs` —
 * se ela nunca resolver, nada a encerrava, e o `refreshPromise` compartilhado
 * prendia o botão Atualizar até o app ser reiniciado (task "reconectar o
 * monitor quando o Claude dessincroniza", 05/10/2026). Cabe nele uma conta no
 * pior caso: login (LOGIN_TIMEOUT_MS) mais a consulta ao vivo do Claude
 * (`liveTimeoutMs` da fonte).
 */
const REFRESH_DEADLINE_MS = 90_000
/** Depois do teto, quanto esperar a rodada assentar antes de soltar o botão. */
const REFRESH_SETTLE_GRACE_MS = 5_000
const STALE_AFTER_MS = 15 * 60 * 1000
/**
 * Por quanto tempo o catálogo de CLIs (um `--version` por CLI, ~3 s medidos em
 * 15/10/2026) vale para o `list()` e para a releitura do watcher. É a mesma
 * janela em que o painel reaproveita a última coleta ao abrir (decisão do
 * Felipe, 15/10/2026): sem ela, a abertura "direta" ainda esperava o catálogo.
 * A coleta (`refresh()`, o Atualizar) sempre lê o catálogo de novo.
 */
const CATALOG_REUSE_MS = 5 * 60 * 1000
const CLI_QUERY_FAILED_MESSAGE =
  'A consulta da CLI falhou; o estado desta rodada não está disponível.'
const LOGGED_OUT_MESSAGE =
  'A CLI informa que não há uma sessão autenticada, então não há uso a mostrar.'
const NO_NUMBER_YET_MESSAGE =
  'Esta conta ainda não tem número: abra um terminal nela para a CLI registrar o uso.'

/**
 * Orquestra a coleta das fontes de uso sem transportar credenciais ao
 * renderer. A consulta é deduplicada por provider: duas janelas ou dois
 * terminais pedindo atualização ao mesmo tempo compartilham a mesma rodada.
 */
function createAgentUsageService({
  database,
  repository = createAgentUsageRepository(database),
  now = () => Date.now(),
  runCommand = runBufferedCommand,
  listCatalog = listOfficialCliCatalog,
  probe = runLocalProbe,
  // Consultas ao vivo por capacidade declarada. Pode ser uma função única
  // (compatibilidade com testes/fonte única) ou um mapa como
  // `{ 'claude-status': queryClaudeUsage, 'codex-rate-limits': ... }`.
  // Cada conta ainda recebe o ambiente do próprio perfil.
  queryLiveUsage = null,
  // Consulta opcional aos resets bancados do Codex (ver
  // codex-account-rate-limits.cjs) — só chamada pra fontes que declaram
  // `resetCreditsQuery`. Estritamente leitura; nunca consome um reset.
  queryResetCredits = null,
  // Ação explícita do botão "Usar reset". Só é chamada depois da confirmação
  // no renderer e depois de conferir, no processo principal, que o crédito
  // pertence à última leitura disponível desta conta.
  consumeResetCreditQuery = null,
  // Observador opcional de falha da consulta ao vivo. Existe porque o sintoma
  // "às vezes falha, mais no Mac" (task Limites) não tinha nenhum rastro
  // gravado — sem isso, a próxima falha real também vira "sem motivo
  // aparente" em vez de virar evidência. Nunca recebe saída crua do PTY, só
  // a mensagem já redigida que a consulta produz.
  onLiveQueryFailure = null,
  // Contas com login próprio. Cada uma tem pasta de credencial separada, então
  // a quota delas é lida da pasta delas — não do login do sistema.
  listProfiles = () => [],
  // Quem está logado em cada pasta, lido do arquivo que a própria CLI guarda (`readLocalIdentity`), sem
  // abrir processo. Desligado por padrão: sem injeção, nada lê a pasta pessoal de quem roda os testes.
  readIdentity = () => null,
  refreshDeadlineMs = REFRESH_DEADLINE_MS,
  // Teto de consultas em voo na rodada (ver REFRESH_MAX_CONCURRENCY).
  maxConcurrent = REFRESH_MAX_CONCURRENCY,
} = {}) {
  let refreshPromise = null
  let lastRefreshAt = null
  let externalOperationsInFlight = 0
  let externalOperationsPeak = 0
  let externalProcessesStarted = 0
  let externalProviderRequestsStarted = 0
  // Cada rodada ganha um número. Só a rodada corrente grava amostras: uma
  // rodada abandonada (teto ou Reconectar) que termine depois nunca
  // sobrescreve o resultado de uma mais nova.
  let generation = 0
  let currentRound = null
  // Atualizações de uma conta só (`refreshAccount`): uma por consulta distinta,
  // e as rodadas delas, para a rodada completa poder cancelá-las.
  const accountRefreshes = new Map()
  const accountRounds = new Set()
  // Último catálogo lido e quando; ver CATALOG_REUSE_MS.
  let lastCatalog = null
  let catalogRead = null
  // Leitura local de identidade do último `sync`: evita reler os arquivos a cada consulta do painel.
  let identityReadings = new Map()
  const measurementsNow = new Map()
  // O que a pessoa pediu para atualizar e ainda não terminou; as telas mostram o mesmo andamento.
  const progress = { done: 0, total: 0, pending: new Set() }
  const listeners = new Set()

  function trackExternalOperation(operation, { process = false, request = false } = {}) {
    if (typeof operation !== 'function') {
      return operation
    }

    return async (...args) => {
      if (process) externalProcessesStarted += 1
      if (request) externalProviderRequestsStarted += 1
      externalOperationsInFlight += 1
      externalOperationsPeak = Math.max(
        externalOperationsPeak,
        externalOperationsInFlight,
      )
      try {
        return await operation(...args)
      } finally {
        externalOperationsInFlight = Math.max(0, externalOperationsInFlight - 1)
      }
    }
  }

  const trackedRunCommand = trackExternalOperation(runCommand, { process: true })
  const trackedQueryResetCredits = trackExternalOperation(queryResetCredits, {
    process: true,
    request: true,
  })
  const trackedQueryLiveUsage =
    typeof queryLiveUsage === 'function'
      ? trackExternalOperation(queryLiveUsage, { process: true, request: true })
      : queryLiveUsage && typeof queryLiveUsage === 'object'
        ? Object.fromEntries(
            Object.entries(queryLiveUsage).map(([key, operation]) => [
              key,
              trackExternalOperation(operation, { process: true, request: true }),
            ]),
          )
        : queryLiveUsage

  /** Avisa quem desenha (IPC): `progress`, `login` (uma conta mudou) ou `dashboard` (a lista mudou). */
  function emit(event) {
    for (const listener of listeners) {
      try {
        listener(event)
      } catch {
        // Quem escuta nunca derruba a coleta.
      }
    }
  }

  /** As contas cadastradas mudaram (nova, renomeada ou removida). */
  function announceAccountsChanged() {
    emit({ type: 'dashboard' })
  }

  function subscribe(listener) {
    listeners.add(listener)
    return () => listeners.delete(listener)
  }

  function describeProgress() {
    return { done: progress.done, total: progress.total, pending: [...progress.pending] }
  }

  function startProgress(loginIds, { restart = progress.pending.size === 0 } = {}) {
    if (restart) {
      progress.done = progress.total = 0
      progress.pending.clear()
    }
    for (const id of loginIds) {
      if (!progress.pending.has(id)) progress.total += 1
      progress.pending.add(id)
    }
    emit({ type: 'progress', progress: describeProgress() })
  }

  function finishProgress(loginIds) {
    let changed = false
    for (const id of loginIds) {
      if (progress.pending.delete(id)) {
        progress.done += 1
        changed = true
      }
    }
    if (changed) emit({ type: 'progress', progress: describeProgress() })
  }

  function rememberCatalog(catalog) {
    lastCatalog = { catalog, readAt: now() }
    return catalog
  }

  function isCatalogRecent() {
    const age = lastCatalog ? now() - lastCatalog.readAt : Number.NaN
    return age >= 0 && age < CATALOG_REUSE_MS
  }

  function readCatalogNow() {
    catalogRead ??= readCatalog(listCatalog)
      .then(rememberCatalog)
      .finally(() => {
        catalogRead = null
      })
    return catalogRead
  }

  function syncLogins(catalog) {
    const { rows, readings } = syncUsageLogins({
      catalog,
      repository,
      nowIso: nowIso(now),
      profiles: listProfiles(),
      readIdentity,
    })
    identityReadings = readings
    return rows
  }

  function describeAccounts(rows, catalog) {
    const profileIds = new Set(listProfiles().map((profile) => profile.id))
    const providers = buildProviders(catalog, rows)
    const usageSourceById = new Map(providers.map((provider) => [provider.id, provider.usageSource]))
    const accounts = groupUsageLogins({
      rows,
      readings: identityReadings,
      repository,
      isProfile: (id) => profileIds.has(id),
    }).map((account) => buildDashboardAccount(account, { now, usageSource: usageSourceById.get(account.providerId) }))
    return { providers, accounts }
  }

  function dashboardOf(catalog) {
    return {
      ok: true,
      ...describeAccounts(repository.listAccounts(), catalog),
      refreshedAt: lastRefreshAt,
      progress: describeProgress(),
    }
  }

  /**
   * O painel com o que já se sabe. O catálogo (um `--version` por CLI, ~3 s) não segura a abertura: com
   * contas gravadas, a lista sai na hora e a detecção chega depois, num aviso.
   */
  async function list() {
    if (!isCatalogRecent()) {
      const reading = readCatalogNow()
      if (repository.listAccounts().length === 0) {
        await reading
      } else {
        const known = JSON.stringify(lastCatalog?.catalog ?? null)
        void reading.then((catalog) => {
          if (JSON.stringify(catalog) !== known) emit({ type: 'dashboard' })
        })
      }
    }
    const catalog = lastCatalog?.catalog ?? null
    syncLogins(catalog ?? [])
    return dashboardOf(catalog)
  }

  async function refresh() {
    if (refreshPromise) {
      return refreshPromise
    }

    const round = { id: ++generation, controller: new AbortController(), reason: null }
    currentRound = round
    // A rodada completa lê todas as contas de novo: a leitura de uma conta só
    // que ainda esteja em voo ficou redundante e gravaria por cima da nova.
    for (const accountRound of accountRounds) {
      abortRound(accountRound, 'superseded')
    }

    const promise = withDeadline(round, refreshInternal(round)).finally(() => {
      if (refreshPromise === promise) {
        refreshPromise = null
      }
    })
    refreshPromise = promise
    return promise
  }

  /** Teto de tempo da rodada, completa ou de uma conta só. */
  function withDeadline(round, work) {
    const deadlineTimer = setTimeout(() => abortRound(round, 'deadline'), refreshDeadlineMs)
    // Sem unref de propósito: o teto PRECISA disparar mesmo que nada mais mantenha
    // o loop vivo (foi o que reprovou o CI). O timer é limpo quando a rodada
    // termina, então não vaza.

    // Rede de segurança para um passo que ignore o cancelamento (o catálogo,
    // um runCommand injetado): passado o teto e a folga, o botão é solto com
    // o painel atual em vez de ficar preso na promessa.
    const safety = new Promise((resolve) => {
      const timer = setTimeout(async () => {
        abortRound(round, 'deadline')
        finishProgress(round.loginIds ?? [])
        resolve({ ...(await list()), refreshError: deadlineMessage() })
      }, refreshDeadlineMs + REFRESH_SETTLE_GRACE_MS)
      work.finally(() => clearTimeout(timer)).catch(() => {})
    })

    return Promise.race([work, safety]).finally(() => clearTimeout(deadlineTimer))
  }

  /**
   * "Reconectar": abandona a rodada em andamento (cancelando as consultas
   * dela, que encerram o processo descartável) e começa outra do zero. É a
   * saída que antes exigia reiniciar o app.
   */
  async function reconnect() {
    if (currentRound) {
      abortRound(currentRound, 'reconnect')
    }
    refreshPromise = null
    return refresh()
  }

  function abortRound(round, reason) {
    if (round.controller.signal.aborted) return
    round.reason = reason
    round.controller.abort()
  }

  function deadlineMessage() {
    return `A consulta não respondeu em ${Math.round(refreshDeadlineMs / 1000)} s; a rodada foi encerrada e o processo da consulta, cancelado. Atualize de novo quando quiser.`
  }

  async function refreshInternal(round) {
    // O catálogo é relido a cada coleta, mas não segura o começo dela quando já existe um.
    const catalogReading = readCatalogNow()
    const rows = syncLogins(lastCatalog?.catalog ?? (await catalogReading))
    const profileIds = new Set(listProfiles().map((profile) => profile.id))
    // O login do sistema na frente; as demais, da consulta mais antiga para a mais nova.
    const consultas = orderByOldestQuery(queriesOf(rows), ({ targetAccountId }) =>
      profileIds.has(targetAccountId) ? lastQueriedAt(targetAccountId) : -1,
    )
    const loginIds = consultas.map((consulta) => consulta.targetAccountId)
    round.loginIds = loginIds
    startProgress(loginIds, { restart: true })

    try {
      // No máximo `maxConcurrent` CLIs abertas por vez. Depois do cancelamento
      // (teto de tempo ou Reconectar) a fila não abre CLI nenhuma: as contas que
      // não chegaram a ser consultadas recebem a mensagem do cancelamento.
      // Cada conta é gravada e avisada assim que responde: a lenta não segura as outras.
      await mapWithConcurrency(consultas, maxConcurrent, async (consulta) => {
        const snapshot = await collectSnapshot(consulta, round)
        // Rodada abandonada pelo Reconectar: uma mais nova já está valendo.
        if (round.id !== generation) return
        saveSnapshot(snapshot)
        finishProgress([consulta.targetAccountId])
      })
    } finally {
      if (round.id === generation) finishProgress(loginIds)
    }

    if (round.id === generation) lastRefreshAt = nowIso(now)
    return dashboardOf(await catalogReading)
  }

  /** Quando este login foi consultado pela última vez (0 = nunca). O que o teto de tempo cortou não conta. */
  function lastQueriedAt(loginId) {
    const sample = repository.listSamples(loginId, { limit: 10 }).find((item) => !item.metadata.cutByDeadline)
    return Date.parse(sample?.collectedAt ?? '') || 0
  }

  /** As consultas dos logins: a pasta de cada perfil e o login do sistema de cada CLI. */
  function queriesOf(rows) {
    const profileById = new Map(listProfiles().map((profile) => [profile.id, profile]))
    const isProfile = (id) => profileById.has(id)
    const systemLogins = findSystemLogins({ rows, isProfile, repository })
    return rows
      .filter((row) => isProfile(row.id) || systemLogins.has(row.id))
      // Fonte que só responde dentro da sessão (Gemini): não há o que consultar, e o painel já diz isso.
      .filter((row) => classifyUsageCapability(getAgentUsageSource(row.providerId)) !== 'interactive-only')
      .map((row) => ({
        providerId: row.providerId,
        targetAccountId: row.id,
        probeOptions: profileById.get(row.id)?.probeOptions,
        profileEnv: profileById.get(row.id)?.profileEnv,
      }))
  }

  /**
   * A consulta de um login dentro de uma rodada. Cancelada
   * (teto, Reconectar, rodada nova), nem abre CLI: devolve o erro do cancelamento.
   */
  function collectSnapshot(consulta, round) {
    const { signal } = round.controller
    const abortMessage = () => {
      if (round.reason === 'reconnect') {
        return 'A consulta foi cancelada pelo Reconectar.'
      }
      if (round.reason === 'paused') {
        return 'A consulta agendada foi pausada porque o painel deixou de estar ativo.'
      }
      return deadlineMessage()
    }
    return signal.aborted
      ? createAbortedSnapshot({ ...consulta, now, message: abortMessage() })
      : collectProviderSnapshot({
          ...consulta,
          runCommand: trackedRunCommand,
          now,
          probe,
          queryLiveUsage: trackedQueryLiveUsage,
          onLiveQueryFailure,
          queryResetCredits: trackedQueryResetCredits,
          onExternalProviderRequest: () => {
            externalProviderRequestsStarted += 1
          },
          signal,
          abortMessage,
          scheduled: round.scheduled === true,
          complete: round.id === null && round.scheduled !== true,
        })
  }

  function saveSnapshot(snapshot) {
    const login = repository.getAccount(snapshot.targetAccountId)
    // Conta removida com a consulta em voo: não há onde gravar.
    if (!login) return
    const { accountId, relinked } = linkLoginOf(login, snapshot.auth)
    repository.saveSample(
      createLoginSample({
        snapshot,
        accountId,
        previous: relinked ? null : repository.getLatestSample(accountId),
        providerVersion:
          lastCatalog?.catalog.find((item) => item.id === snapshot.providerId)?.version ?? null,
      }),
    )
    emit({ type: 'login', accountId, relinked })
  }

  function linkLoginOf(row, auth) {
    const profileIds = new Set(listProfiles().map((profile) => profile.id))
    return linkLogin({
      row,
      auth,
      rows: repository.listAccounts(),
      isProfile: (id) => profileIds.has(id),
      repository,
      nowIso: nowIso(now),
    })
  }

  /**
   * "Atualizar" de uma conta só: consulta o login dela, uma CLI aberta em vez de uma por conta. O id pode
   * ser o de qualquer login da conta.
   *
   * Não mexe em `refreshedAt`, que é a hora da última rodada completa.
   */
  async function refreshAccount(
    accountId,
    { signal: callerSignal, scheduled = false } = {},
  ) {
    const id = requireString(accountId, 'ID da conta de agente inválido.')

    if (callerSignal?.aborted) {
      return list()
    }

    if (!repository.getAccount(id)) {
      throw new Error('Conta de agente não encontrada.')
    }

    // A rodada completa em andamento já lê esta conta.
    if (refreshPromise) {
      return refreshPromise
    }

    // Dois cliques na mesma conta viram uma consulta só.
    const running = accountRefreshes.get(id)
    if (running) {
      return running
    }

    const round = {
      id: null,
      startedAt: generation,
      controller: new AbortController(),
      reason: null,
      loginIds: [id],
      scheduled: scheduled === true,
    }
    accountRounds.add(round)
    const abortFromCaller = () => abortRound(round, 'paused')
    callerSignal?.addEventListener('abort', abortFromCaller, { once: true })
    if (!round.scheduled) startProgress([id])
    const promise = withDeadline(round, refreshAccountInternal(round, id)).finally(() => {
      callerSignal?.removeEventListener('abort', abortFromCaller)
      accountRounds.delete(round)
      if (accountRefreshes.get(id) === promise) {
        accountRefreshes.delete(id)
      }
      // Uma rodada completa que começou depois é dona do andamento desta conta.
      if (!round.scheduled && round.startedAt === generation) finishProgress([id])
    })
    accountRefreshes.set(id, promise)
    return promise
  }

  async function refreshAccountInternal(round, id) {
    if (!isCatalogRecent()) void readCatalogNow()
    const consulta = queriesOf(repository.listAccounts()).find((item) => item.targetAccountId === id)

    if (consulta) {
      const snapshot = await collectSnapshot(consulta, round)
      // Uma rodada completa (ou o Reconectar) começou depois: ela lê esta conta de
      // novo, e gravar aqui poderia cobrir uma leitura mais nova com uma mais velha.
      if (round.startedAt === generation && round.reason !== 'paused') {
        saveSnapshot(snapshot)
      }
    }

    return dashboardOf(lastCatalog?.catalog ?? null)
  }

  /** Tira do painel uma linha sem login (conta de uma versão antiga); as que têm login saem em Configurações. */
  async function removeAccount(accountId) {
    const id = requireString(accountId, 'ID da conta de agente inválido.')

    if (!repository.archiveAccount(id)) {
      throw new Error('Conta de agente não encontrada.')
    }

    return {
      ok: true,
      removed: true,
      dashboard: await list(),
    }
  }

  /**
   * Resgata um crédito de reset para uma conta específica.
   *
   * O renderer nunca recebe o ambiente do perfil. Para contas isoladas, o
   * mesmo perfil que produziu a leitura é usado no consumo; para a conta do
   * sistema, o ambiente fica vazio e a CLI usa o login padrão.
   */
  async function consumeResetCredit({ accountId, creditId } = {}) {
    const normalizedAccountId = requireString(
      accountId,
      'ID da conta de agente inválido.',
    )
    const normalizedCreditId = requireOpaqueId(
      creditId,
      'ID do reset inválido.',
    )
    const account = findAccount(normalizedAccountId)

    if (!account) {
      throw new Error('Conta de agente não encontrada.')
    }

    const source = getAgentUsageSource(account.providerId)
    if (!source?.resetCreditsQuery || typeof consumeResetCreditQuery !== 'function') {
      throw new Error('Este provider não permite usar resets pelo painel.')
    }

    const credits = account.latestSample?.metadata?.statusDetails?.usageCredits?.credits
    const credit = Array.isArray(credits)
      ? credits.find((item) => item?.id === normalizedCreditId)
      : null

    if (!credit || credit.status !== 'available') {
      throw new Error(
        'Este reset não está mais disponível. Atualize os limites antes de tentar novamente.',
      )
    }

    // O crédito é usado pelo mesmo login que o leu.
    const profile = listProfiles().find((item) => item.id === account.latestSample.accountId)
    let result
    try {
      result = await consumeResetCreditQuery({
        env: profile?.profileEnv ?? {},
        creditId: normalizedCreditId,
        timeoutMs: COMMAND_TIMEOUT_MS,
      })
    } catch {
      result = { ok: false, message: 'Não foi possível usar o reset do Codex.' }
    }

    // Uma resposta negativa também merece releitura: outro terminal pode ter
    // resgatado o crédito entre a renderização e o clique.
    const dashboard = await refresh()

    return {
      ok: result?.ok === true,
      consumed: result?.consumed === true,
      outcome: result?.outcome ?? null,
      message:
        result?.message ??
        (result?.ok === true
          ? 'Reset aplicado com sucesso.'
          : 'Não foi possível usar o reset.'),
      dashboard,
    }
  }

  /**
   * Releitura barata, só do arquivo que a CLI escreve, usada pelos fallbacks
   * locais (e pelo watcher). O Claude usa o `/status` ao vivo na rodada
   * explícita; esta função não substitui aquela consulta.
   *
   * Para acompanhar o consumo enquanto ele muda, relemos só o arquivo e
   * trocamos os números; conta, plano e estado de login continuam sendo os da
   * última rodada completa, que é o que eles são.
   *
   * Devolve `null` quando não há medição nova. Leitura nova com os mesmos
   * números, a mesma fonte e a mesma identidade é uma confirmação (`kind:
   * 'confirmed'`): avança o `measuredAt` da última amostra em vez de gravar
   * outra igual. Números novos gravam amostra (`kind: 'sample'`). Quem chama
   * monta a conta para a tela com `describeAccount`, só se for avisar.
   *
   * `reading` + `accountId` (captura por terminal): a leitura já vem pronta e o dono é a conta
   * do terminal, sem adivinhar identidade. Conta que não é deste provider devolve `null`, e uma
   * leitura mais velha que a última medição da conta (terminal parado que acordou) não regrava.
   */
  async function refreshLocal(providerId, { reading = null, accountId = null } = {}) {
    const source = getAgentUsageSource(providerId)

    if (!source?.localProbe) {
      return null
    }

    const local = reading ?? probe(source.localProbe)

    if (!local?.metrics?.length) {
      return null
    }

    const rows = repository.listAccounts().filter((row) => row.providerId === providerId)
    const profileIds = new Set(listProfiles().map((profile) => profile.id))
    const systemLogins = findSystemLogins({ rows, isProfile: (id) => profileIds.has(id), repository })
    const login = rows.find((row) => (accountId ? row.id === accountId : systemLogins.has(row.id)))
    // Leitura do login do sistema sem dizer de quem é, com mais de uma conta que pode ser: fica sem dono.
    const uncertain = !accountId && !local.identity && rows.filter((row) => !profileIds.has(row.id)).length > 1

    if (!login || uncertain) {
      return null
    }

    const { accountId: targetId, relinked } = linkLoginOf(
      login,
      mergeAuthIdentity(providerId, { authStatus: 'unknown' }, { identity: local.identity }),
    )
    const target = repository.getAccount(targetId)
    const previous = belongsTo(repository.getLatestSample(target.id), target)

    if (reading && isOlderThanLastMeasurement(previous, local.collectedAt)) {
      return null
    }
    const localSource = getLocalUsageSource(providerId, source)

    if (isSameLocalReading(previous, local, { sourceKind: localSource.kind, identityKey: target.identityKey })) {
      const measuredAt = local.collectedAt ?? null
      if (!measuredAt || measuredAt === (previous.metadata?.measuredAt ?? null)) {
        return null
      }
      // A cadeia de contas decide pela medição atual: a confirmação mantém a amostra "current".
      repository.updateSampleMetadata(previous.id, { ...previous.metadata, measuredAt })
      return { ok: true, kind: 'confirmed', accountId: target.id }
    }

    // O número prova que há sessão: a falha ou a falta de login da consulta anterior não valem mais.
    const {
      failureReason: _failure,
      rateLimited: _limited,
      retryAfterMs: _retry,
      cutByDeadline: _cut,
      ...known
    } = previous?.metadata ?? {}

    repository.saveSample({
      id: randomUUID(),
      accountId: target.id,
      status: 'current',
      sourceKind: localSource.kind,
      sourceLabel: localSource.label,
      sourceCommand: source.auth?.label ?? null,
      sourceUrl: localSource.docsUrl ?? null,
      collectedAt: nowIso(now),
      metrics: local.metrics,
      observedIdentityKey: target.identityKey,
      observedIdentityDisplay: target.identityDisplay,
      errorMessage: null,
      metadata: {
        // Autenticação e plano vêm da última rodada completa: esta leitura não
        // consultou a CLI e não tem como saber que eles mudaram.
        ...known,
        ...(known.authStatus === 'logged_out' ? { authStatus: 'logged_in' } : {}),
        measuredAt: local.collectedAt ?? undefined,
      },
    })

    return { ok: true, kind: 'sample', accountId: target.id, relinked }
  }

  /**
   * A entrada de uma conta como o painel a recebe (a mesma do `list`), para
   * avisar a tela de uma conta só em vez de remontar e reenviar o painel inteiro
   * (2 consultas por conta, ~35 KB de JSON) a cada resposta do Claude.
   */
  async function describeAccount(accountId) {
    return findAccount(accountId)
  }

  /** A conta real que tem este login, como o painel a recebe. */
  function findAccount(loginId) {
    const providerId = repository.getAccount(loginId)?.providerId
    if (!providerId) return null
    const rows = repository.listAccounts().filter((row) => row.providerId === providerId)
    return (
      describeAccounts(rows, lastCatalog?.catalog ?? null).accounts.find(
        (account) => account.id === loginId || account.logins.some((login) => login.id === loginId),
      ) ?? null
    )
  }

  /**
   * A última medição boa da conta real deste login, para a cadeia de contas: vale a que outro login da
   * mesma conta trouxe, e uma consulta que falhou depois não a apaga.
   */
  function getLatestMeasurement(loginId) {
    const row = repository.getAccount(loginId)
    if (!row) return repository.getLatestSample(loginId)
    // A cadeia pergunta por todas as contas de uma vez, na mesma volta: agrupa uma vez por provider e
    // esquece em seguida, para nunca responder com medição velha.
    if (measurementsNow.size === 0) queueMicrotask(() => measurementsNow.clear())
    if (!measurementsNow.has(row.providerId)) {
      const rows = repository.listAccounts().filter((item) => item.providerId === row.providerId)
      const { accounts } = describeAccounts(rows, lastCatalog?.catalog ?? null)
      measurementsNow.set(
        row.providerId,
        new Map(accounts.flatMap((account) => account.logins.map((login) => [login.id, account.lastKnownSample]))),
      )
    }
    return measurementsNow.get(row.providerId).get(loginId) ?? repository.getLatestSample(loginId)
  }

  function getExternalOperationMetrics() {
    return {
      inFlight: externalOperationsInFlight,
      peak: externalOperationsPeak,
      processesStarted: externalProcessesStarted,
      providerRequestsStarted: externalProviderRequestsStarted,
    }
  }

  function resetExternalOperationMetrics() {
    externalOperationsPeak = externalOperationsInFlight
    externalProcessesStarted = 0
    externalProviderRequestsStarted = 0
  }

  return {
    announceAccountsChanged,
    getExternalOperationMetrics,
    getLatestMeasurement,
    subscribe,
    getDashboard: list,
    list,
    reconnect,
    refresh,
    refreshAccount,
    refreshLocal,
    describeAccount,
    resetExternalOperationMetrics,
    removeAccount,
    consumeResetCredit,
  }
}

function getLocalUsageSource(providerId, source) {
  if (providerId === 'codex') {
    return {
      ...source.usage,
      kind: 'local-execution',
      label: 'Codex rollout da sessão (fallback local)',
      docsUrl: 'https://developers.openai.com/codex/cli',
    }
  }

  if (providerId !== 'claude') {
    return source.usage
  }

  return {
    ...source.usage,
    kind: 'assisted-event',
    label: 'Claude Code status line (fallback local)',
    docsUrl: 'https://code.claude.com/docs/en/statusline',
  }
}

function isOlderThanLastMeasurement(previous, collectedAt) {
  const last = Date.parse(previous?.metadata?.measuredAt ?? '')
  const incoming = Date.parse(collectedAt ?? '')
  return Number.isFinite(last) && Number.isFinite(incoming) && incoming < last
}

/**
 * A leitura repete a última amostra: mesma fonte, mesma identidade, mesmos
 * números. O horário da medição fica de fora de propósito — o script da
 * status line do Claude grava um `measuredAt` novo a cada execução, e exigir o
 * mesmo horário fazia 96% das amostras do Claude serem cópias (15/10/2026).
 */
function isSameLocalReading(previous, local, { sourceKind, identityKey }) {
  return Boolean(
    previous &&
      previous.status === 'current' &&
      previous.sourceKind === sourceKind &&
      (previous.observedIdentityKey ?? null) === (identityKey ?? null) &&
      JSON.stringify(previous.metrics) === JSON.stringify(normalizeMetrics(local.metrics)),
  )
}

async function collectProviderSnapshot({
  providerId,
  runCommand,
  now,
  probe,
  probeOptions,
  profileEnv = {},
  targetAccountId,
  queryLiveUsage,
  onLiveQueryFailure,
  queryResetCredits,
  onExternalProviderRequest = () => {},
  signal = new AbortController().signal,
  abortMessage = () => 'A consulta foi cancelada.',
  scheduled = false,
  // Só o "Atualizar" de uma conta lê tudo; a tela do /status do Codex leva ~11 s por conta.
  complete = false,
}) {
  const source = getAgentUsageSource(providerId)
  const collectedAt = nowIso(now)

  if (!source) {
    return {
      providerId,
      source: createFallbackSource(providerId),
      collectedAt,
      commandOk: false,
      auth: { authStatus: 'unknown' },
      metrics: [],
      queryFailed: true,
    }
  }

  // A conta com login próprio confere o login com o mesmo ambiente com que o
  // terminal dela nasce (sem as chaves de API herdadas do app): senão o painel
  // diria "logado" por causa de uma chave do ambiente que o terminal não vê,
  // e a cadeia de contas reaproveitaria essa amostra como prova de login.
  const { local, result, safeOutput, auth } = await checkAccountAuth({
    providerId,
    source,
    runCommand,
    probe,
    probeOptions,
    signal,
    env: createAccountCliEnv({ providerId, profileEnv }),
  })

  // A rodada foi cancelada com o comando de login em voo: o resultado dele é
  // "cancelado", não uma falha da CLI, e nada mais deve abrir para esta conta.
  if (signal.aborted) {
    return createAbortedSnapshot({ providerId, targetAccountId, now, message: abortMessage() })
  }

  if (!source.auth) {
    return {
      providerId,
      source,
      targetAccountId,
      collectedAt,
      measuredAt: local?.collectedAt ?? null,
      commandOk: true,
      auth,
      metrics: local?.metrics ?? [],
      queryFailed: false,
    }
  }

  // Uma fonte ao vivo nunca mistura arquivo/statusline antigo com a rodada
  // atual: se a consulta falhar, o sample vira erro e o painel pode mostrar
  // explicitamente o último valor conhecido. A consulta `usage-command` usa
  // o comando oficial da própria fonte; as demais vêm do mapa injetado.
  const liveQueryFunction = resolveLiveQuery(queryLiveUsage, source.liveQuery)
  const liveQueryEnabled =
    source.liveQuery === 'usage-command' || Boolean(liveQueryFunction)
  let liveResult = null
  let liveDurationMs = null
  if (
    liveQueryEnabled &&
    result?.ok === true &&
    auth.authStatus !== 'logged_out'
  ) {
    if (source.liveQuery === 'usage-command') {
      liveResult = await runLiveUsageCommand({
        source,
        providerId,
        runCommand,
        onExternalProviderRequest,
        profileEnv,
        now,
        signal,
      })
      if (signal.aborted) {
        liveResult = { ok: false, message: `${source.name}: ${abortMessage()}` }
      }
    } else if (liveQueryFunction) {
      const startedAt = Number(now())
      try {
        liveResult = await untilAborted(
          liveQueryFunction({
            env: profileEnv,
            cwd: os.tmpdir(),
            timeoutMs: source.liveTimeoutMs ?? COMMAND_TIMEOUT_MS,
            signal,
            scheduled,
            readScreen: complete,
          }),
          signal,
          () => ({ ok: false, message: `${source.name}: ${abortMessage()}` }),
        )
      } catch (error) {
        const rateLimit = getRateLimitDetails(error?.message, Number(now()))
        liveResult = {
          ok: false,
          message: `A consulta ao vivo de ${source.name} falhou.`,
          ...rateLimit,
        }
      }
      liveDurationMs = Math.max(0, Number(now()) - startedAt)
    }
  }

  // O Codex devolve quota e créditos bancados na mesma leitura do app-server.
  // O caminho separado continua como fallback para testes/fontes que só
  // declaram `resetCreditsQuery`; nunca abrimos dois processos para a mesma
  // conta quando a leitura ao vivo já trouxe os resets.
  const resetCreditsQueryEnabled =
    Boolean(source.resetCreditsQuery) &&
    typeof queryResetCredits === 'function' &&
    !liveQueryEnabled
  let resetCreditsResult = null
  if (
    resetCreditsQueryEnabled &&
    result?.ok === true &&
    auth.authStatus !== 'logged_out'
  ) {
    try {
      resetCreditsResult = await untilAborted(
        queryResetCredits({
          env: profileEnv,
          timeoutMs: COMMAND_TIMEOUT_MS,
          signal,
        }),
        signal,
        () => ({ ok: false }),
      )
    } catch {
      resetCreditsResult = { ok: false }
    }
  }

  // Algumas CLIs devolvem quota na própria saída de auth; quando não devolvem,
  // vale o comando de uso declarado pela fonte, e só então a leitura local.
  // A exceção é a consulta live: ela tem precedência e não aceita fallback
  // silencioso para uma leitura velha.
  const authMetrics =
    result?.ok === true ? parseAgentUsage(providerId, safeOutput).metrics : []
  const commandMetrics = liveQueryEnabled
    ? liveResult?.ok === true
      ? liveResult.metrics ?? []
      : []
    : authMetrics.length > 0
      ? authMetrics
      : await runUsageCommand({ source, providerId, runCommand, profileEnv, signal })
  const metrics = liveQueryEnabled
    ? commandMetrics
    : commandMetrics.length > 0
      ? commandMetrics
      : local?.metrics ?? []
  // A mensagem da consulta ao vivo vem de um adaptador (ou de um PTY): redigida na
  // fronteira, antes de ir ao QA Logger e à amostra, e não só pelo normalizador.
  const liveMessage = liveResult?.message ? redactOutput(liveResult.message) : null
  const liveRateLimit = getRateLimitDetails(liveMessage, Number(now()))
  const rateLimited = liveResult?.rateLimited === true || liveRateLimit.rateLimited
  const retryAfterMs = Number.isSafeInteger(liveResult?.retryAfterMs)
    ? liveResult.retryAfterMs
    : liveRateLimit.retryAfterMs
  const liveQueryFailed =
    liveQueryEnabled &&
    auth.authStatus !== 'logged_out' &&
    liveResult !== null &&
    liveResult.ok !== true

  // O observador vale para toda consulta ao vivo (Codex, Claude e comandos
  // declarados por fonte), não só para o PTY do Claude. `message` já é uma
  // string estática produzida pelo adaptador; nunca registramos stdout/stderr.
  if (liveQueryFailed && typeof onLiveQueryFailure === 'function') {
    try {
      onLiveQueryFailure({
        providerId,
        targetAccountId,
        platform: process.platform,
        message: liveMessage,
      })
    } catch {
      // Ver comentário acima: observador nunca pode quebrar a coleta.
    }
  }

  const snapshotSource = liveQueryEnabled
    ? {
        ...source,
        usage: {
          ...source.usage,
          kind: 'live-query',
        },
      }
    : source

  // `claude auth status` e `codex login status` saem com código 1 justamente
  // quando não há sessão, e ainda dizem isso na saída: sessão ausente é a
  // resposta, não falha da consulta (que pintaria a conta de erro).
  const queryFailed =
    (result?.ok !== true && auth.authStatus !== 'logged_out') || liveQueryFailed

  return {
    providerId,
    source: snapshotSource,
    targetAccountId,
    collectedAt,
    // Quando o número vem de um arquivo, medição e leitura são momentos
    // diferentes. Os dois são guardados: `collectedAt` ordena as amostras da
    // rodada e `measuredAt` é o que envelhece o valor — sem isso um rate limit
    // de três horas atrás apareceria como se fosse de agora.
    complete,
    liveDurationMs,
    measuredAt: liveQueryEnabled
      ? liveResult?.measuredAt ?? liveResult?.collectedAt ?? null
      : commandMetrics.length === 0
        ? local?.collectedAt ?? null
        : null,
    commandOk: result?.ok === true,
    auth,
    metrics,
    queryFailed,
    queryErrorMessage: liveQueryFailed ? liveMessage : null,
    // Só o teto cancela uma rodada que grava: a próxima começa por quem ficou sem resposta.
    cutByDeadline: queryFailed && signal.aborted,
    rateLimited,
    retryAfterMs,
    failureReason:
      queryFailed || auth.authStatus === 'logged_out'
        ? classifyFailureReason({
            authStatus: auth.authStatus,
            errorCode: result?.errorCode,
            timedOut: result?.timedOut,
            aborted: signal.aborted,
            // Já redigidos: a saída do comando de login e a mensagem do adaptador.
            text: `${safeOutput}\n${liveMessage ?? ''}`,
          })
        : null,
    statusDetails: mergeStatusDetails({
      liveDetails: liveResult?.ok === true ? liveResult.details ?? null : null,
      resetCreditsResult,
    }),
  }
}

/**
 * Checagem de login de uma conta: o comando de auth da fonte (`codex login
 * status`, `claude auth status --json`, `openia key status --json`) e o probe
 * local de identidade, que só lê arquivo. Não roda a consulta ao vivo de uso,
 * que é cara (sobe a CLI de novo e vai à API de uso).
 *
 * É o pedaço que o painel e a elegibilidade da cadeia de contas compartilham:
 * os dois leem o login do mesmo jeito, então uma amostra recente do painel
 * vale como checagem.
 *
 * - O stdout é interpretado mesmo com `ok: false`: `claude auth status` sai
 *   com código 1 quando não há login e imprime o JSON mesmo assim.
 * - A saída é redigida antes de qualquer parser; `safeOutput` nunca sai do
 *   processo principal.
 * - Fonte sem comando de auth (hoje o Gemini) não roda nada: `result` vem
 *   `null` e o login fica `unknown`.
 *
 * @returns {Promise<{ source: object | null, local: object | null, result: object | null, safeOutput: string, auth: object, durationMs: number }>}
 */
async function checkAccountAuth({
  providerId,
  source = getAgentUsageSource(providerId),
  runCommand = runBufferedCommand,
  probe = runLocalProbe,
  probeOptions,
  env = createCliEnv(),
  // Fonte lenta para subir declara o próprio prazo (Antigravity, e a chamada
  // ao modelo do Gemini na cadeia); as outras usam o prazo de login.
  timeoutMs = source?.auth?.timeoutMs ?? LOGIN_TIMEOUT_MS,
  clock = () => Date.now(),
  signal,
}) {
  const startedAt = clock()

  if (!source) {
    return {
      source: null,
      local: null,
      result: null,
      safeOutput: '',
      auth: { authStatus: 'unknown' },
      durationMs: 0,
    }
  }

  // Leitura de arquivo que a CLI já escreveu: não custa processo nem rede, e é
  // o único caminho de quota em fontes que não respondem número por comando.
  const local = source.localProbe ? probe(source.localProbe, probeOptions) : null

  if (!source.auth) {
    return {
      source,
      local,
      result: null,
      safeOutput: '',
      auth: mergeAuthIdentity(providerId, { authStatus: 'unknown' }, local),
      durationMs: Math.max(0, clock() - startedAt),
    }
  }

  let result
  try {
    result = await runCommand({
      command: source.auth.command,
      args: [...source.auth.args],
      cwd: os.homedir(),
      env,
      timeoutMs,
      signal,
    })
  } catch {
    result = { ok: false }
  }

  // A saída é reduzida antes de qualquer parser. O snapshot nunca retorna a
  // saída crua para outro módulo que não seja o parser de campos permitidos.
  const safeOutput = redactOutput(
    `${result?.stdout ?? ''}\n${result?.stderr ?? ''}`,
  )

  const auth = mergeAuthIdentity(
    providerId,
    parseAgentAuth(providerId, safeOutput),
    local,
  )

  return {
    source,
    local,
    result: result ?? { ok: false },
    safeOutput,
    auth,
    durationMs: Math.max(0, clock() - startedAt),
  }
}

/**
 * Espera `promise`, mas resolve com `onAbort()` assim que `signal` for
 * abortado — a consulta pode ignorar o cancelamento, a rodada não espera por
 * ela. Rejeição continua rejeição (os `try/catch` de quem chama tratam).
 */
function untilAborted(promise, signal, onAbort) {
  if (signal.aborted) return Promise.resolve(onAbort())
  return new Promise((resolve, reject) => {
    const abort = () => resolve(onAbort())
    signal.addEventListener('abort', abort, { once: true })
    Promise.resolve(promise).then(
      (value) => {
        signal.removeEventListener('abort', abort)
        resolve(value)
      },
      (error) => {
        signal.removeEventListener('abort', abort)
        reject(error)
      },
    )
  })
}

function mergeStatusDetails({ liveDetails, resetCreditsResult }) {
  const details =
    liveDetails && typeof liveDetails === 'object' && !Array.isArray(liveDetails)
      ? { ...liveDetails }
      : {}

  if (resetCreditsResult?.ok === true) {
    details.usageCredits = {
      availableCount: resetCreditsResult.availableCount,
      credits: Array.isArray(resetCreditsResult.credits)
        ? resetCreditsResult.credits
        : [],
    }
  }

  return Object.keys(details).length > 0 ? details : null
}

/**
 * Roda o comando de uso quando a fonte declara um diferente do de
 * autenticação — o caso do `openia statusline`, que consulta o saldo da conta
 * com a chave que o próprio launcher guarda.
 *
 * A falha aqui não derruba a rodada: sem métrica, o painel mostra o estado de
 * autenticação e a limitação, como em qualquer fonte sem número.
 */
async function runUsageCommand({ source, providerId, runCommand, profileEnv = {}, signal }) {
  if (source.usage.kind !== 'cli-command' || !source.usage.command) {
    return []
  }

  let result
  try {
    result = await runCommand({
      command: source.usage.command,
      args: [...(source.usage.args ?? [])],
      cwd: os.homedir(),
      env: createAccountCliEnv({ providerId, profileEnv }),
      timeoutMs: COMMAND_TIMEOUT_MS,
      signal,
    })
  } catch {
    return []
  }

  if (result?.ok !== true) {
    return []
  }

  return parseAgentUsage(
    providerId,
    redactOutput(`${result.stdout ?? ''}\n${result.stderr ?? ''}`),
  ).metrics
}

async function runLiveUsageCommand({
  source,
  providerId,
  runCommand,
  onExternalProviderRequest = () => {},
  profileEnv = {},
  now,
  signal,
}) {
  const run = (args) =>
    runCommand({
      command: source.usage.command,
      args,
      cwd: os.homedir(),
      env: createAccountCliEnv({ providerId, profileEnv }),
      timeoutMs: source.usage.timeoutMs ?? COMMAND_TIMEOUT_MS,
      signal,
    })
  let result
  try {
    // Fonte com versão mínima: sem a versão conferida, o comando de uso não roda.
    const check = source.usage.minVersion ? await run(['--version']) : null
    if (check?.ok === true) {
      const order = compareCliVersions(parseVersionFromOutput(check.stdout), source.usage.minVersion)
      if (order === null || order < 0) {
        return { ok: true, collectedAt: null, measuredAt: null, metrics: [], details: null, message: null }
      }
    }
    if (check && check.ok !== true) {
      result = check
    } else {
      onExternalProviderRequest()
      result = await run([...(source.usage.args ?? [])])
    }
  } catch (error) {
    const rateLimit = getRateLimitDetails(error?.message, Number(now()))
    return {
      ok: false,
      collectedAt: null,
      measuredAt: null,
      metrics: [],
      details: null,
      message: `A consulta ao uso ao vivo de ${source.name} falhou.`,
      ...rateLimit,
    }
  }

  if (result?.ok !== true) {
    const rateLimit = getRateLimitDetails(
      `${result?.message ?? ''}\n${result?.stdout ?? ''}\n${result?.stderr ?? ''}`,
      Number(now()),
    )
    return {
      ok: false,
      collectedAt: null,
      measuredAt: null,
      metrics: [],
      details: null,
      message: `A consulta ao uso ao vivo de ${source.name} falhou.`,
      ...rateLimit,
    }
  }

  const metrics = parseAgentUsage(
    providerId,
    redactOutput(`${result.stdout ?? ''}\n${result.stderr ?? ''}`),
  ).metrics
  const measuredAt = nowIso(now)

  return {
    ok: true,
    collectedAt: measuredAt,
    measuredAt,
    metrics,
    details: null,
    message: null,
  }
}

function resolveLiveQuery(queryLiveUsage, liveQueryName) {
  if (typeof queryLiveUsage === 'function') {
    return queryLiveUsage
  }

  if (!queryLiveUsage || typeof queryLiveUsage !== 'object' || !liveQueryName) {
    return null
  }

  return typeof queryLiveUsage[liveQueryName] === 'function'
    ? queryLiveUsage[liveQueryName]
    : null
}

/**
 * A amostra de um login. Ela é sempre dele: foi a pasta dele que produziu a resposta, então não há
 * identidade a adivinhar.
 */
function createLoginSample({ snapshot, accountId, previous, providerVersion }) {
  const { source, auth } = snapshot
  const measured =
    !snapshot.queryFailed && source.usage.kind !== 'unsupported' && auth.authStatus !== 'logged_out'
  const hasMetrics = measured && sampleHasMetrics(snapshot)

  return {
    id: randomUUID(),
    accountId,
    // Sem sessão, ou com a CLI sem número a dar, é ausência de dado, não falha: erro é só a consulta que quebrou.
    status: snapshot.queryFailed ? 'error' : hasMetrics ? 'current' : 'unavailable',
    sourceKind: source.usage.kind,
    sourceLabel: source.usage.label,
    sourceCommand: source.auth?.label ?? null,
    sourceUrl: source.usage.docsUrl ?? null,
    collectedAt: snapshot.collectedAt,
    metrics: hasMetrics ? snapshot.metrics : [],
    observedIdentityKey: auth.identityKey ?? null,
    observedIdentityDisplay: auth.identityDisplay ?? null,
    errorMessage: describeMissingNumber({ snapshot, hasMetrics }),
    metadata: {
      authStatus: auth.authStatus,
      method: auth.method,
      plan: auth.plan,
      organization: auth.organization,
      // É o que a cadeia de contas usa para avisar que a conta pode estar cobrando
      // por uso. Só o fato: o nome da fonte (`ANTHROPIC_API_KEY`) o normalizador descarta como segredo.
      apiKeySource: auth.apiKeySource ? true : undefined,
      limitation: source.usage.limitation,
      measuredAt: snapshot.measuredAt ?? undefined,
      liveDurationMs: snapshot.liveDurationMs ?? undefined,
      providerVersion: providerVersion ?? undefined,
      failureReason: snapshot.failureReason ?? undefined,
      rateLimited: snapshot.rateLimited === true ? true : undefined,
      cutByDeadline: snapshot.cutByDeadline === true ? true : undefined,
      retryAfterMs:
        Number.isSafeInteger(snapshot.retryAfterMs) && snapshot.retryAfterMs > 0
          ? snapshot.retryAfterMs
          : undefined,
      statusDetails: measured ? keepSlowDetails(snapshot, previous) : undefined,
    },
  }
}

function describeMissingNumber({ snapshot, hasMetrics }) {
  if (snapshot.queryFailed) return snapshot.queryErrorMessage ?? CLI_QUERY_FAILED_MESSAGE
  if (hasMetrics) return null
  if (snapshot.source.usage.kind === 'unsupported') return snapshot.source.usage.limitation
  if (snapshot.auth.authStatus === 'logged_out') return LOGGED_OUT_MESSAGE
  // Com versão mínima, o que explica a falta de número é a limitação, não "abra um terminal".
  return snapshot.source.usage.minVersion ? snapshot.source.usage.limitation : NO_NUMBER_YET_MESSAGE
}

/**
 * A rodada rápida (de fundo ou de todas as contas) lê menos que a de uma conta só: o que ela não trouxe
 * (modelos, histórico, tela do /status) continua valendo, em vez de sumir dos detalhes a cada 30 s. O
 * aviso de bloqueio vem em toda rodada: ausente, ele acabou.
 */
function keepSlowDetails(snapshot, previous) {
  const fresh = snapshot.statusDetails
  const before = previous?.metadata?.statusDetails
  if (snapshot.complete || !before) return fresh ?? undefined
  const { blockingWarning: _ended, ...kept } = before
  return {
    ...kept,
    ...fresh,
    ...(kept.account ? { account: { ...kept.account, ...fresh?.account } } : {}),
    ...(kept.lines ? { screen: kept.screen } : {}),
  }
}

function buildDashboardAccount(account, { now, usageSource }) {
  const latestSample = normalizeDashboardSample(account.latestSample, now)

  return {
    ...account,
    latestSample,
    lastKnownSample: normalizeDashboardSample(account.lastKnownSample, now),
    // A capability estática da fonte somada ao resultado da última rodada.
    availability: describeAvailability({
      capability: usageSource?.capability,
      limitation: usageSource?.limitation,
      latestSample,
    }),
  }
}

function buildProviders(catalog, accounts) {
  const catalogById = new Map((catalog ?? []).map((item) => [item.id, item]))
  const sourceProviders = listAgentUsageSources()
  const knownIds = new Set(sourceProviders.map((source) => source.id))

  return [
    ...sourceProviders.map((source) => {
      const detected = catalogById.get(source.id)
      return {
        id: source.id,
        name: detected?.name ?? source.name,
        provider: detected?.provider ?? source.provider,
        command: detected?.command ?? source.command,
        // `null`: a detecção ainda não respondeu nesta execução do app.
        detected: catalog ? detected?.detected === true : null,
        version: detected?.version ?? null,
        usageSource: {
          kind: source.usage.kind,
          label: source.usage.label,
          docsUrl: source.usage.docsUrl ?? null,
          limitation: source.usage.limitation,
          capability: classifyUsageCapability(source),
          scheduledRefresh: source.scheduledRefresh ?? 'none',
        },
      }
    }),
    ...accounts
      .filter((account) => !knownIds.has(account.providerId))
      .map((account) => ({
        id: account.providerId,
        name: account.providerId,
        provider: account.providerId,
        command: account.providerId,
        detected: false,
        version: null,
        usageSource: {
          kind: 'unsupported',
          label: 'Fonte não catalogada',
          docsUrl: null,
          limitation: 'Este provider ainda não tem fonte de uso configurada.',
          capability: 'unsupported',
          scheduledRefresh: 'none',
        },
      }))
      .filter((provider, index, all) =>
        all.findIndex((candidate) => candidate.id === provider.id) === index,
      ),
  ]
}

function normalizeDashboardSample(sample, now) {
  if (!sample) {
    return null
  }

  // O que envelhece é a medição. Reler um arquivo antigo não rejuvenesce o
  // número que estava escrito nele.
  const measuredAt = sample.metadata?.measuredAt ?? sample.collectedAt

  if (sample.status === 'current' && isOlderThan(measuredAt, now, STALE_AFTER_MS)) {
    return { ...sample, status: 'stale' }
  }

  return sample
}

function isOlderThan(value, now, thresholdMs) {
  const timestamp = Date.parse(value)
  const current = Number(now())
  return Number.isFinite(timestamp) && Number.isFinite(current)
    ? current - timestamp > thresholdMs
    : false
}

async function readCatalog(listCatalog) {
  try {
    const result = await listCatalog()
    if (Array.isArray(result)) {
      return result
    }
    if (Array.isArray(result?.clis)) {
      return result.clis
    }
  } catch {
    // O painel ainda consegue informar as fontes e limitações sem detecção.
  }

  return []
}

/**
 * Resultado de uma conta que a rodada cancelada não consultou (ou cujo comando
 * foi cancelado em voo): vira amostra de erro com a mensagem do cancelamento,
 * e a última leitura conhecida continua a valer no painel.
 */
function createAbortedSnapshot({ providerId, targetAccountId, now, message }) {
  return {
    providerId,
    source: getAgentUsageSource(providerId) ?? createFallbackSource(providerId),
    targetAccountId,
    collectedAt: nowIso(now),
    commandOk: false,
    auth: { authStatus: 'unknown' },
    metrics: [],
    queryFailed: true,
    queryErrorMessage: message,
    // O Reconectar descarta a rodada antes de gravar: o que chega aqui é o teto de 90 s.
    failureReason: 'timeout',
    cutByDeadline: true,
  }
}

/**
 * Fila da rodada completa: quem foi consultado há mais tempo primeiro. Com a ordem fixa, o teto de
 * tempo cortava sempre as mesmas contas. `queriedAt` devolve ms; o empate mantém a ordem recebida.
 */
function orderByOldestQuery(consultas, queriedAt) {
  return consultas
    .map((consulta) => ({ consulta, at: queriedAt(consulta) }))
    .sort((a, b) => a.at - b.at)
    .map(({ consulta }) => consulta)
}

function createFallbackSource(providerId) {
  return {
    id: providerId,
    name: providerId,
    provider: providerId,
    command: providerId,
    auth: null,
    usage: {
      kind: 'unsupported',
      label: 'Fonte não catalogada',
      docsUrl: null,
      limitation: 'Este provider ainda não tem fonte de uso configurada.',
    },
  }
}

function redactOutput(value) {
  // Importação tardia evita duplicar a implementação de redaction nos
  // parsers e mantém a garantia na fronteira do comando.
  const { redactSecrets } = require('./official-cli-account-status.cjs')
  return redactSecrets(value).slice(-12_000).trim()
}

function requireString(value, message) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(message)
  }
  return value.trim()
}

function requireOpaqueId(value, message) {
  const normalized = requireString(value, message)
  if (normalized.length > 256 || /[\u0000-\u001f\u007f]/.test(normalized)) {
    throw new Error(message)
  }
  return normalized
}

function nowIso(now) {
  const value = typeof now === 'function' ? now() : now
  const timestamp = normalizeTimestamp(value)
  if (timestamp) {
    return timestamp
  }
  return new Date().toISOString()
}

module.exports = {
  REFRESH_DEADLINE_MS,
  REFRESH_MAX_CONCURRENCY,
  COMMAND_TIMEOUT_MS,
  LOGIN_TIMEOUT_MS,
  STALE_AFTER_MS,
  createAgentUsageService,
  checkAccountAuth,
  collectProviderSnapshot,
  orderByOldestQuery,
}
