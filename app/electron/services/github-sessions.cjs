'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { getProfileDir } = require('./cli-account-profiles.cjs')
const { applyGithubSessionEnv, buildGithubSessionEnv } = require('./github-session-env.cjs')

const GITHUB_PROVIDER_ID = 'github'
const GLOBAL_SESSION_SETTING_KEY = 'github.globalSessionId'
const GH_AUSENTE =
  'GitHub CLI (gh) não está instalado. Instale em Configurações > GitHub ou use o Login do sistema.'

/**
 * Sessões do GitHub: contas `github` do registro de contas + qual delas é a
 * global. Resolve a ESCOLHA de um terminal (`'default'`, `'system'` ou um id)
 * no ambiente que ele vai receber. Nunca cai em outra conta em silêncio:
 * sessão removida ou deslogada vira recusa com motivo.
 *
 * @param {{
 *   cliAccounts: { list: (providerId?: string) => object[] },
 *   settings: { get: (key: string) => unknown, set: (key: string, value: unknown) => unknown, delete?: (key: string) => void },
 *   resolveGhPath: () => string | null,
 *   userData: string,
 *   fileSystem?: { existsSync: (file: string) => boolean },
 * }} dependencies
 */
function createGithubSessions({ cliAccounts, settings, resolveGhPath, userData, fileSystem = fs }) {
  function profileDirOf(id) {
    return getProfileDir(userData, GITHUB_PROVIDER_ID, id)
  }

  function getGlobalSessionId() {
    const id = settings.get(GLOBAL_SESSION_SETTING_KEY)
    return typeof id === 'string' && id.trim() ? id : null
  }

  function toSession(account, globalId) {
    return {
      id: account.id,
      login: account.githubLogin ?? null,
      name: account.githubName ?? null,
      avatarUrl: account.avatarUrl ?? null,
      commitName: account.commitName ?? null,
      commitEmail: account.commitEmail ?? null,
      // shortcut: não abre o arquivo para não ler o token; logout externo pela CLI só é visto no próximo login/status
      loggedIn: Boolean(account.githubLogin) && fileSystem.existsSync(path.join(profileDirOf(account.id), 'hosts.yml')),
      isGlobal: account.id === globalId,
    }
  }

  function list() {
    const globalId = getGlobalSessionId()
    return cliAccounts
      .list(GITHUB_PROVIDER_ID)
      .filter((account) => account.providerId === GITHUB_PROVIDER_ID)
      .map((account) => toSession(account, globalId))
  }

  function setGlobalSessionId(id) {
    if (id === null || id === undefined) {
      if (settings.delete) settings.delete(GLOBAL_SESSION_SETTING_KEY)
      else settings.set(GLOBAL_SESSION_SETTING_KEY, null)
      return
    }

    if (!list().some((session) => session.id === id)) {
      throw new Error('A sessão do GitHub escolhida não existe.')
    }

    settings.set(GLOBAL_SESSION_SETTING_KEY, id)
  }

  /** Sessão pelo id, ou a recusa com o motivo; `rotulo` diz de onde veio o id. */
  function requireSession(id, rotulo) {
    const session = list().find((item) => item.id === id)

    if (!session) {
      return { ok: false, message: `${rotulo} do GitHub (${id}) não existe mais; escolha outra.` }
    }

    if (!session.loggedIn) {
      return {
        ok: false,
        message: `${rotulo} do GitHub (${session.login ?? id}) saiu; entre de novo ou escolha outra.`,
      }
    }

    return { ok: true, sessionId: session.id }
  }

  function resolveChoice(choice) {
    if (choice === 'system') return { ok: true, sessionId: null }

    if (typeof choice === 'string' && choice !== '' && choice !== 'default') {
      return requireSession(choice, 'A sessão escolhida')
    }

    const globalId = getGlobalSessionId()
    return globalId ? requireSession(globalId, 'A conta global') : { ok: true, sessionId: null }
  }

  function buildEnvForChoice(choice, inheritedEnv) {
    const resolved = resolveChoice(choice)
    if (!resolved.ok || resolved.sessionId === null) {
      return resolved.ok ? { ok: true, patch: null } : resolved
    }

    const ghPath = resolveGhPath()
    if (!ghPath) return { ok: false, message: GH_AUSENTE }

    const account = cliAccounts.list(GITHUB_PROVIDER_ID).find((item) => item.id === resolved.sessionId)
    return {
      ok: true,
      patch: buildGithubSessionEnv({
        profileDir: profileDirOf(resolved.sessionId),
        ghPath,
        commitName: account?.commitName,
        commitEmail: account?.commitEmail,
        inheritedEnv,
      }),
    }
  }

  /** Ambiente completo para git/gh do app (painel de Git, Fetch All): segue a global. */
  function buildGlobalGitEnv(baseEnv = process.env) {
    const built = buildEnvForChoice('default', baseEnv)
    if (!built.ok) return built
    return { ok: true, env: built.patch ? applyGithubSessionEnv(baseEnv, built.patch) : { ...baseEnv } }
  }

  return { list, getGlobalSessionId, setGlobalSessionId, resolveChoice, buildEnvForChoice, buildGlobalGitEnv }
}

module.exports = {
  GITHUB_PROVIDER_ID,
  GLOBAL_SESSION_SETTING_KEY,
  createGithubSessions,
}
