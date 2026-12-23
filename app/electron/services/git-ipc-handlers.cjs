const { ipcMain, shell } = require('electron')
const {
  commitSelectedFiles,
  commitStagedChanges,
  createBranch,
  discardFileChanges,
  fetchRemote,
  findRepositoryRoot,
  getCommitFileDiff,
  getCommitFiles,
  getCommitLog,
  getFileDiff,
  getGitProjectSummary,
  initRepository,
  listBranches,
  listRepoFiles,
  pullCurrentBranch,
  pushCurrentBranch,
  readRepoFile,
  stageAllChanges,
  switchBranch,
  unstageAllChanges,
} = require('./git-service.cjs')
const worktrees = require('./git-worktree-service.cjs')
const { redactSensitiveText, sanitizeGitErrorText, stripGitCommandLines } = require('./git-secret-redaction.cjs')
const { appText } = require('../core/app-locale.cjs')

function registerGitIpcHandlers({
  getGitEnv = () => ({ ok: true, env: process.env }),
  listLiveSessions = () => [],
  // `git init` escreve numa pasta: so numa que a pessoa escolheu no seletor ou cadastrou como projeto.
  authorizeDirectory = () => {
    throw new Error(appText('Pasta nao autorizada.', 'Folder not authorized.'))
  },
  trash = (target) => shell.trashItem(target),
} = {}) {
  // Agente isolado numa worktree. O descarte confere aqui, no processo principal, os terminais abertos.
  const handleWorktree = (channel, fallback, run) =>
    ipcMain.handle(channel, async (_event, params) => {
      try {
        return { ok: true, ...(await run(params ?? {})) }
      } catch (error) {
        return { ok: false, message: getGitErrorMessage(error, fallback) }
      }
    })
  handleWorktree('git:worktree-inspect', appText('Falha ao ler o repositorio.', 'Failed to read the repository.'), (params) => worktrees.inspectWorktree(params))
  handleWorktree('git:worktree-create', appText('Falha ao criar a worktree.', 'Failed to create the worktree.'), (params) => worktrees.createWorktree(params))
  handleWorktree('git:worktree-status', appText('Falha ao ler a worktree.', 'Failed to read the worktree.'), (params) => worktrees.getWorktreeStatus(params.worktree))
  handleWorktree('git:worktree-diff', appText('Falha ao ler as diferencas.', 'Failed to read the differences.'), (params) => worktrees.getWorktreeDiff(params.worktree))
  handleWorktree('git:worktree-merge', appText('Falha ao juntar a worktree.', 'Failed to merge the worktree.'), (params) => worktrees.mergeWorktree(params.worktree))
  handleWorktree('git:worktree-remove', appText('Falha ao descartar a worktree.', 'Failed to discard the worktree.'), (params) =>
    worktrees.removeWorktree(params.worktree, {
      force: params.force === true,
      liveCwds: listLiveSessions().map((session) => session.cwd),
    }),
  )

  // Push e pull falam com o GitHub: usam a conta global; deslogada, nem roda o git.
  const comContaGlobal = (run) => (projectPath) => {
    const resultado = getGitEnv()
    if (!resultado?.ok) throw new Error(resultado?.message || appText('Conta do GitHub indisponivel.', 'GitHub account unavailable.'))
    return run(projectPath, { env: resultado.env })
  }

  // Contrato de todos os canais: { ok, ...dados } ou { ok: false, message }. A saida e a mensagem do git passam
  // pela redacao antes de ir para a tela: push e pull repetem a URL do remoto, que pode ter token.
  const handle = (channel, fallback, required, run) =>
    ipcMain.handle(channel, async (_event, params) => {
      if (required.some((name) => typeof params?.[name] !== 'string' || !params[name])) {
        return { ok: false, message: appText('Pedido do Git invalido.', 'Invalid Git request.') }
      }
      try {
        const result = await run(params)
        return result.output === undefined
          ? { ok: true, ...result }
          : { ok: true, ...result, output: stripGitCommandLines(redactSensitiveText(result.output)).trim() }
      } catch (error) {
        return { ok: false, message: getGitErrorMessage(error, fallback) }
      }
    })
  const PROJECT = ['projectPath']
  const FILE = ['projectPath', 'filePath']
  const summaryOf = async (promise) => ({ summary: await promise })

  handle('git:get-summary', appText('Falha ao consultar repositorio Git.', 'Failed to query the Git repository.'), PROJECT, ({ projectPath }) =>
    summaryOf(getGitProjectSummary(projectPath)),
  )
  handle('git:list-files', appText('Falha ao listar os arquivos do repositorio.', 'Failed to list the repository files.'), PROJECT, async ({ projectPath }) => ({
    tree: await listRepoFiles(projectPath),
  }))
  handle('git:resolve-folder', appText('Falha ao abrir a pasta.', 'Failed to open the folder.'), ['folderPath'], ({ folderPath }) => ({
    root: findRepositoryRoot(folderPath),
  }))
  handle('git:init', appText('Falha ao criar o repositorio.', 'Failed to create the repository.'), PROJECT, ({ projectPath }) =>
    summaryOf(initRepository(authorizeDirectory(projectPath))),
  )
  handle('git:stage-all', appText('Falha ao preparar alteracoes.', 'Failed to stage the changes.'), PROJECT, ({ projectPath }) =>
    summaryOf(stageAllChanges(projectPath)),
  )
  handle('git:unstage-all', appText('Falha ao remover stage.', 'Failed to unstage.'), PROJECT, ({ projectPath }) =>
    summaryOf(unstageAllChanges(projectPath)),
  )
  // O autor do commit e o da conta global, o mesmo que fara o push. Sem `files`, vai o stage (painel Code do chat).
  handle('git:commit', appText('Falha ao criar commit.', 'Failed to create the commit.'), PROJECT, ({ projectPath, message, description, files }) =>
    comContaGlobal((cwd, options) =>
      Array.isArray(files)
        ? commitSelectedFiles(cwd, { title: message, description, files }, options)
        : commitStagedChanges(cwd, message, options),
    )(projectPath),
  )
  handle('git:get-file-diff', appText('Falha ao ler as diferencas do arquivo.', 'Failed to read the file differences.'), FILE, async ({ projectPath, filePath, originalPath, untracked }) => ({
    diff: await getFileDiff(projectPath, filePath, { originalPath, untracked: Boolean(untracked) }),
  }))
  handle('git:get-commit', appText('Falha ao ler o commit.', 'Failed to read the commit.'), ['projectPath', 'hash'], ({ projectPath, hash }) =>
    getCommitFiles(projectPath, hash),
  )
  handle('git:get-commit-diff', appText('Falha ao ler as diferencas do arquivo.', 'Failed to read the file differences.'), ['projectPath', 'hash', 'filePath'], ({ projectPath, hash, filePath, originalPath }) =>
    getCommitFileDiff(projectPath, hash, filePath, originalPath),
  )
  handle('git:list-branches', appText('Falha ao listar as branches.', 'Failed to list the branches.'), PROJECT, ({ projectPath }) =>
    listBranches(projectPath),
  )
  handle('git:get-log', appText('Falha ao ler o historico.', 'Failed to read the history.'), PROJECT, ({ projectPath }) =>
    getCommitLog(projectPath),
  )
  handle('git:fetch', appText('Falha ao buscar (fetch).', 'Failed to fetch.'), PROJECT, ({ projectPath }) =>
    comContaGlobal(fetchRemote)(projectPath),
  )
  handle('git:push', appText('Falha ao enviar (push).', 'Failed to send (push).'), PROJECT, ({ projectPath }) =>
    comContaGlobal(pushCurrentBranch)(projectPath),
  )
  handle('git:pull', appText('Falha ao atualizar (pull).', 'Failed to update (pull).'), PROJECT, ({ projectPath }) =>
    comContaGlobal(pullCurrentBranch)(projectPath),
  )
  handle('git:switch-branch', appText('Falha ao trocar de branch.', 'Failed to switch branches.'), ['projectPath', 'branch'], ({ projectPath, branch }) =>
    switchBranch(projectPath, branch),
  )
  handle('git:create-branch', appText('Falha ao criar a branch.', 'Failed to create the branch.'), ['projectPath', 'branch'], ({ projectPath, branch }) =>
    createBranch(projectPath, branch),
  )
  handle('git:discard-file', appText('Falha ao descartar as alteracoes.', 'Failed to discard the changes.'), FILE, ({ projectPath, filePath, originalPath, untracked }) =>
    summaryOf(discardFileChanges(projectPath, filePath, { originalPath, untracked: Boolean(untracked), trash })),
  )
  handle('git:read-file', appText('Falha ao ler o arquivo.', 'Failed to read the file.'), FILE, ({ projectPath, filePath }) => ({
    file: readRepoFile(projectPath, filePath),
  }))
}

function getGitErrorMessage(error, fallback) {
  return (error instanceof Error && sanitizeGitErrorText(error.message)) || fallback
}

module.exports = {
  registerGitIpcHandlers,
}
