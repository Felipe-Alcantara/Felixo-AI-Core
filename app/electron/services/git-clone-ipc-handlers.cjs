'use strict'

const path = require('node:path')
const clone = require('./git-clone-service.cjs')
const { applyGithubSessionEnv } = require('./github-session-env.cjs')
const { toErrorResult } = require('./ipc-result.cjs')
const { appText } = require('../core/app-locale.cjs')

const MAX_PATH = 4096

/** Superfície IPC do "Clonar repositório". Tudo que vem da interface é conferido aqui. */
function registerGitCloneIpcHandlers({
  ipcMain = require('electron').ipcMain,
  githubSessions,
  resolveGhPath,
  getEnv,
  authorizeDirectory,
  listProjectRoots,
  exec,
}) {
  const emAndamento = new Set()

  /** Ambiente na conta pedida: id de sessão, `system` ou `default` (a global). */
  function envFor(accountId) {
    const base = getEnv()
    const built = githubSessions.buildEnvForChoice(typeof accountId === 'string' ? accountId : 'default', base)
    if (!built.ok) throw new Error(built.message)
    return built.patch ? applyGithubSessionEnv(base, built.patch) : base
  }

  /** A pasta-mãe precisa ter saído do seletor (ou estar num projeto registrado). */
  function resolveTarget(parentDir, name) {
    if (typeof parentDir !== 'string' || !path.isAbsolute(parentDir) || parentDir.length > MAX_PATH) {
      throw new Error(appText('Escolha a pasta de destino.', 'Choose the destination folder.'))
    }
    return clone.assertFreeTarget(path.join(authorizeDirectory(parentDir), name))
  }

  const handle = (channel, fallback, action) =>
    ipcMain.handle(channel, async (_event, params) => {
      try {
        return { ok: true, ...(await action(params ?? {})) }
      } catch (error) {
        return toErrorResult(error, fallback)
      }
    })

  handle('git:clone-list-github', appText('Falha ao listar os repositórios.', 'Failed to list the repositories.'), async ({ accountId }) => {
    const ghPath = await resolveGhPath()
    if (!ghPath) {
      throw new Error(
        appText(
          'GitHub CLI (gh) não encontrado. Você ainda pode colar o endereço do repositório.',
          'GitHub CLI (gh) not found. You can still paste the repository address.',
        ),
      )
    }
    return { repositories: await clone.listGithubRepositories({ ghPath, env: envFor(accountId), exec }) }
  })

  handle('git:clone-known', appText('Falha ao ler os projetos.', 'Failed to read the projects.'), async () => ({
    repositories: await clone.listKnownRepositories({ roots: listProjectRoots(), env: getEnv(), exec }),
  }))

  // O caminho final (e a recusa) antes do clique, pela mesma regra do clone.
  handle('git:clone-preview', appText('Endereço ou pasta inválidos.', 'Invalid address or folder.'), ({ url, parentDir }) => {
    const { name } = clone.parseCloneUrl(url)
    return { name, target: parentDir ? resolveTarget(parentDir, name) : null }
  })

  handle('git:clone', appText('Falha ao clonar.', 'Failed to clone.'), async ({ url, parentDir, accountId }) => {
    const parsed = clone.parseCloneUrl(url)
    const target = resolveTarget(parentDir, parsed.name)
    if (emAndamento.has(target)) {
      throw new Error(appText('Esse clone já está em andamento.', 'This clone is already running.'))
    }
    emAndamento.add(target)
    try {
      await clone.cloneRepository({ url: parsed.url, target, env: envFor(accountId), exec })
    } finally {
      emAndamento.delete(target)
    }
    return { path: target, name: parsed.name }
  })
}

module.exports = { registerGitCloneIpcHandlers }
