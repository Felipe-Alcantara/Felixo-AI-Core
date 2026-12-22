'use strict'

const { randomUUID } = require('node:crypto')
const { mergeAuthIdentity } = require('./agent-usage-report.cjs')
const { getAgentUsageSource, listAgentUsageSources } = require('./agent-usage-sources.cjs')

/**
 * Login e conta real, no painel de Limites.
 *
 * Cada linha de `agent_usage_accounts` é um LOGIN: a pasta de um perfil (o id é o do perfil) ou o login do
 * sistema de uma CLI, um por provider. A CONTA é quem está logada ali, e a CLI é quem diz. Duas coisas
 * normais saem daí, e as duas já apareceram como erro ou como conta repetida:
 * - dois logins da mesma conta (a pessoa entrou de novo em outra pasta): viram uma conta com dois logins;
 * - um login que troca de conta (`codex login`): a linha passa a apontar para a conta nova.
 */

const SYSTEM_LOGIN_LABEL = 'Conta desta máquina'

/**
 * Deixa as linhas iguais aos logins que existem: cria as que faltam, segue o nome do perfil, atualiza a
 * identidade pelo arquivo local da CLI (sem abrir processo) e recolhe as linhas que não têm login nenhum.
 * Pode rodar quantas vezes for: sem novidade, não grava nada.
 *
 * @returns {{ rows: object[], readings: Map<string, object>, systemLogins: Set<string> }} Linhas ativas, a
 *   leitura local de cada login e quais são o login do sistema.
 */
function syncUsageLogins({ catalog, repository, nowIso, profiles = [], readIdentity = () => null }) {
  const profileById = new Map(profiles.map((profile) => [profile.id, profile]))
  let rows = repository.listAccounts()
  const providersWithLogin = new Set(rows.map((row) => row.providerId))
  const reload = () => {
    rows = repository.listAccounts()
  }

  for (const profile of profiles) {
    const row = rows.find((item) => item.id === profile.id)
    if (row) {
      if (row.label !== profile.label) repository.updateLabel(row.id, profile.label)
      continue
    }
    // shortcut: id arquivado não é recriado (o INSERT estouraria a chave primária); se um dia o perfil precisar voltar, restaure a linha.
    if (repository.isAccountArchived(profile.id)) continue
    createLogin(repository, { id: profile.id, providerId: profile.providerId, label: profile.label, nowIso })
  }

  const detected = new Set((catalog ?? []).filter((item) => item.detected === true).map((item) => item.id))
  for (const source of listAgentUsageSources()) {
    if (providersWithLogin.has(source.id) || !detected.has(source.id)) continue
    createLogin(repository, { id: randomUUID(), providerId: source.id, label: SYSTEM_LOGIN_LABEL, nowIso })
  }
  reload()

  const readings = new Map()
  const isProfile = (id) => profileById.has(id)
  const systemLogins = findSystemLogins({ rows, isProfile, repository })
  for (const row of rows.filter((item) => isProfile(item.id) || systemLogins.has(item.id))) {
    const reading = readIdentity(row.providerId, profileById.get(row.id)?.probeOptions)
    if (!reading) continue
    const auth = mergeAuthIdentity(row.providerId, { authStatus: 'unknown' }, reading)
    const { accountId } = linkLogin({ row, auth, rows, isProfile, repository, nowIso })
    readings.set(accountId, reading)
    if (accountId !== row.id) {
      systemLogins.delete(row.id)
      systemLogins.add(accountId)
    }
  }
  reload()

  if (retireLoginlessRows({ rows, isProfile, systemLogins, readings, repository, nowIso })) reload()

  return { rows, readings, systemLogins }
}

function createLogin(repository, { id, providerId, label, nowIso }) {
  repository.createAccount({
    id,
    providerId,
    label,
    identityKey: null,
    identityDisplay: null,
    identitySource: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  })
}

/**
 * As linhas que são o login do sistema agora, uma por provider. Quase sempre é a única sem perfil; quem
 * cadastrou contas à mão numa versão antiga tem mais, e vale a última que o login do sistema mediu.
 *
 * @returns {Set<string>}
 */
function findSystemLogins({ rows, isProfile, repository }) {
  const byProvider = new Map()
  for (const row of rows) {
    if (!isProfile(row.id)) byProvider.set(row.providerId, [...(byProvider.get(row.providerId) ?? []), row])
  }
  const collectedAt = (row) => Date.parse(repository.getLatestSample(row.id)?.collectedAt ?? '') || 0
  return new Set(
    [...byProvider.values()].map((candidates) => {
      if (candidates.length === 1) return candidates[0].id
      const discovered = (row) => (row.label === SYSTEM_LOGIN_LABEL ? 0 : 1)
      return candidates.sort((a, b) => collectedAt(b) - collectedAt(a) || discovered(a) - discovered(b))[0].id
    }),
  )
}

/**
 * Grava quem está logado agora e diz em que linha isso ficou. O perfil é sempre a própria linha. O login do
 * sistema vai para a linha cadastrada daquela conta, se houver; a linha que a pessoa nomeou para outra conta
 * nunca muda de dono, então nesse caso o login do sistema ganha uma linha dele.
 *
 * @returns {{ accountId: string, relinked: boolean }}
 */
function linkLogin({ row, auth, rows, isProfile, repository, nowIso }) {
  if (!auth?.identityKey) return { accountId: row.id, relinked: false }

  if (auth.identityKey === row.identityKey) {
    // Conta antiga gravada com o e-mail abreviado: a conta é a mesma, só o texto muda.
    if (auth.identityDisplay && auth.identityDisplay !== row.identityDisplay) saveIdentity(repository, row.id, auth)
    return { accountId: row.id, relinked: false }
  }

  if (!isProfile(row.id)) {
    const registered = rows.find(
      (item) => item.providerId === row.providerId && !isProfile(item.id) && item.identityKey === auth.identityKey,
    )
    if (registered) return { accountId: registered.id, relinked: true }
    if (row.identityKey && row.label !== SYSTEM_LOGIN_LABEL) {
      const id = randomUUID()
      createLogin(repository, { id, providerId: row.providerId, label: SYSTEM_LOGIN_LABEL, nowIso })
      saveIdentity(repository, id, auth)
      return { accountId: id, relinked: true }
    }
  }

  saveIdentity(repository, row.id, auth)
  return { accountId: row.id, relinked: true }
}

function saveIdentity(repository, id, { identityKey, identityDisplay }) {
  repository.updateIdentity(id, { identityKey, identityDisplay, source: 'cli' })
}

/**
 * Linhas sem login nenhum: contas digitadas à mão numa versão antiga. A que é de uma conta que tem login
 * entrega as medições a ela; a que não guarda nem identidade nem número sai da lista. As outras ficam, sem
 * botão de atualizar, até a pessoa tirar: na dúvida, nada é juntado nem escondido.
 */
function retireLoginlessRows({ rows, isProfile, systemLogins, readings, repository, nowIso }) {
  const loginless = rows.filter((row) => !isProfile(row.id) && !systemLogins.has(row.id))
  if (loginless.length === 0) return false

  const accounts = groupUsageLogins({ rows, readings, repository, isProfile, systemLogins }).filter(
    (account) => account.logins.length > 0,
  )
  let changed = false
  for (const row of loginless) {
    const same = accounts.filter(
      (account) => row.identityKey && account.providerId === row.providerId && account.identityKey === row.identityKey,
    )
    if (same.length === 1) {
      repository.mergeAccountIds({ canonicalId: same[0].id, duplicateIds: [row.id], nowIso })
      changed = true
    } else if (!row.identityKey && !repository.getLastAvailableSample(row.id)) {
      repository.archiveAccount(row.id)
      changed = true
    }
  }
  return changed
}

/**
 * Uma entrada por conta real, com os logins dela dentro.
 *
 * Só junta com certeza: a mesma identidade no mesmo provider e o mesmo espaço de trabalho (o mesmo e-mail
 * pode ter a conta pessoal e a da empresa, com limites separados). Sem o espaço, valem plano e organização
 * iguais. Na dúvida ficam separados.
 */
function groupUsageLogins({
  rows,
  readings = new Map(),
  repository,
  isProfile,
  systemLogins = findSystemLogins({ rows, isProfile, repository }),
}) {
  const groups = new Map()

  for (const row of rows) {
    // A medição é da conta que estava no login naquela hora: a de antes de uma troca não vale para a atual.
    const latest = stillHolds(belongsTo(repository.getLatestSample(row.id), row), readings.get(row.id))
    const lastGood = repository.getLastAvailableSample(row.id, row.identityKey)
    const login = {
      row,
      latest,
      lastGood,
      ownLogin: isProfile(row.id),
      active: isProfile(row.id) || systemLogins.has(row.id),
    }
    // Linha sem login não entra em conta nenhuma: quem decide o destino dela é `retireLoginlessRows`.
    const key = login.active ? realAccountKey(row, readings.get(row.id), lastGood ?? latest) : row.id
    groups.set(key, [...(groups.get(key) ?? []), login])
  }

  return [...groups.values()].map((logins) => {
    const primary =
      logins.find((login) => login.ownLogin && !isLoggedOut(login)) ??
      logins.find((login) => !isLoggedOut(login)) ??
      logins[0]
    const shown = pickShownLogin(logins, primary)

    return {
      ...primary.row,
      // Conta com pasta de login própria (perfil); sem ela, vale o login do sistema.
      ownLogin: primary.ownLogin,
      // Vazio: a conta não está em login nenhum deste computador.
      logins: logins.filter((login) => login.active).map((login) => ({
        id: login.row.id,
        label: login.row.label,
        ownLogin: login.ownLogin,
        loggedOut: isLoggedOut(login),
      })),
      latestSample: shown.latest,
      lastKnownSample: newest(logins.map((login) => login.lastGood)),
    }
  })
}

function realAccountKey(row, reading, sample) {
  if (!row.identityKey || !getAgentUsageSource(row.providerId)?.accountIdentity) return row.id
  const workspace = reading?.workspace
    ? `espaço:${reading.workspace}`
    : `plano:${sample?.metadata?.organization ?? ''}|${reading?.plan ?? sample?.metadata?.plan ?? ''}`
  return `${row.providerId}|${row.identityKey}|${workspace}`
}

/** A falha de um login não esconde o número que outro login da mesma conta acabou de trazer. */
function pickShownLogin(logins, primary) {
  const measured = logins.filter((login) => login.latest?.metrics.length)
  if (measured.length > 0) {
    const sample = newest(measured.map((login) => login.latest))
    return measured.find((login) => login.latest === sample)
  }
  return primary
}

function belongsTo(sample, row) {
  const observed = sample?.observedIdentityKey
  return sample && observed && row.identityKey && observed !== row.identityKey ? null : sample
}

/** "Sem login" deixa de valer assim que o arquivo da CLI mostra alguém na pasta: a pessoa acabou de entrar. */
function stillHolds(sample, reading) {
  return sample?.metadata?.authStatus === 'logged_out' && reading?.identity ? null : sample
}

function isLoggedOut(login) {
  return login.latest?.metadata?.authStatus === 'logged_out'
}

function measuredAt(sample) {
  return Date.parse(sample?.metadata?.measuredAt ?? sample?.collectedAt ?? '') || 0
}

function newest(samples) {
  return samples.filter(Boolean).sort((a, b) => measuredAt(b) - measuredAt(a))[0] ?? null
}

module.exports = {
  SYSTEM_LOGIN_LABEL,
  belongsTo,
  findSystemLogins,
  groupUsageLogins,
  linkLogin,
  syncUsageLogins,
}
