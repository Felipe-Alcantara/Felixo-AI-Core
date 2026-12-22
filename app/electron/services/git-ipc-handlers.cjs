const { ipcMain } = require('electron')
const {
  commitStagedChanges,
  discardFileChanges,
  getCommitLog,
  getFileDiff,
  getGitProjectSummary,
  listBranches,
  listRepoFiles,
  pullCurrentBranch,
  pushCurrentBranch,
  readRepoFile,
  stageAllChanges,
  stageFile,
  switchBranch,
  unstageAllChanges,
  unstageFile,
} = require('./git-service.cjs')
const worktrees = require('./git-worktree-service.cjs')
const { appText } = require('../core/app-locale.cjs')

function registerGitIpcHandlers({
  getGitEnv = () => ({ ok: true, env: process.env }),
  listLiveSessions = () => [],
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

  ipcMain.handle('git:get-summary', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''

    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }

    try {
      return {
        ok: true,
        summary: await getGitProjectSummary(projectPath),
      }
    } catch (error) {
      return {
        ok: false,
        message:
          error instanceof Error
            ? error.message
            : appText('Falha ao consultar repositorio Git.', 'Failed to query the Git repository.'),
      }
    }
  })

  ipcMain.handle('git:list-files', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''

    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }

    try {
      return {
        ok: true,
        tree: await listRepoFiles(projectPath),
      }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao listar os arquivos do repositorio.', 'Failed to list the repository files.')),
      }
    }
  })

  ipcMain.handle('git:stage-all', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''

    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }

    try {
      return {
        ok: true,
        summary: await stageAllChanges(projectPath),
      }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao preparar alteracoes.', 'Failed to stage the changes.')),
      }
    }
  })

  ipcMain.handle('git:unstage-all', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''

    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }

    try {
      return {
        ok: true,
        summary: await unstageAllChanges(projectPath),
      }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao remover stage.', 'Failed to unstage.')),
      }
    }
  })

  ipcMain.handle('git:commit', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const message = typeof params?.message === 'string' ? params.message : ''

    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }

    try {
      // O autor do commit é o da conta global, o mesmo que fará o push.
      const result = await comContaGlobal((cwd, options) => commitStagedChanges(cwd, message, options))(projectPath)

      return {
        ok: true,
        output: result.output,
        summary: result.summary,
      }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao criar commit.', 'Failed to create the commit.')),
      }
    }
  })

  ipcMain.handle('git:get-file-diff', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const filePath = typeof params?.filePath === 'string' ? params.filePath : ''

    if (!projectPath || !filePath) {
      return { ok: false, message: appText('Arquivo Git invalido.', 'Invalid Git file.') }
    }

    try {
      return {
        ok: true,
        diff: await getFileDiff(projectPath, filePath, {
          staged: Boolean(params?.staged),
          untracked: Boolean(params?.untracked),
        }),
      }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao ler as diferencas do arquivo.', 'Failed to read the file differences.')),
      }
    }
  })

  ipcMain.handle('git:stage-file', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const filePath = typeof params?.filePath === 'string' ? params.filePath : ''

    if (!projectPath || !filePath) {
      return { ok: false, message: appText('Arquivo Git invalido.', 'Invalid Git file.') }
    }

    try {
      return { ok: true, summary: await stageFile(projectPath, filePath) }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao preparar o arquivo.', 'Failed to stage the file.')),
      }
    }
  })

  ipcMain.handle('git:unstage-file', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const filePath = typeof params?.filePath === 'string' ? params.filePath : ''

    if (!projectPath || !filePath) {
      return { ok: false, message: appText('Arquivo Git invalido.', 'Invalid Git file.') }
    }

    try {
      return { ok: true, summary: await unstageFile(projectPath, filePath) }
    } catch (error) {
      return {
        ok: false,
        message: getGitErrorMessage(error, appText('Falha ao remover o arquivo do stage.', 'Failed to unstage the file.')),
      }
    }
  })

  // As operacoes abaixo seguem o mesmo contrato: { ok, ...dados } ou
  // { ok: false, message }. O helper tira a repeticao do try/catch sem
  // esconder qual parametro cada uma exige.
  handleProject('git:list-branches', appText('Falha ao listar as branches.', 'Failed to list the branches.'), (projectPath) =>
    listBranches(projectPath),
  )
  handleProject('git:get-log', appText('Falha ao ler o historico.', 'Failed to read the history.'), (projectPath) =>
    getCommitLog(projectPath),
  )
  handleProject('git:push', appText('Falha ao enviar (push).', 'Failed to send (push).'), comContaGlobal(pushCurrentBranch),
  )
  handleProject('git:pull', appText('Falha ao atualizar (pull).', 'Failed to update (pull).'), comContaGlobal(pullCurrentBranch),
  )

  ipcMain.handle('git:switch-branch', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const branch = typeof params?.branch === 'string' ? params.branch : ''
    if (!projectPath || !branch) {
      return { ok: false, message: appText('Branch invalida.', 'Invalid branch.') }
    }
    try {
      return { ok: true, ...(await switchBranch(projectPath, branch)) }
    } catch (error) {
      return { ok: false, message: getGitErrorMessage(error, appText('Falha ao trocar de branch.', 'Failed to switch branches.')) }
    }
  })

  ipcMain.handle('git:discard-file', async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const filePath = typeof params?.filePath === 'string' ? params.filePath : ''
    if (!projectPath || !filePath) {
      return { ok: false, message: appText('Arquivo Git invalido.', 'Invalid Git file.') }
    }
    try {
      const summary = await discardFileChanges(projectPath, filePath, {
        untracked: Boolean(params?.untracked),
      })
      return { ok: true, summary }
    } catch (error) {
      return { ok: false, message: getGitErrorMessage(error, appText('Falha ao descartar as alteracoes.', 'Failed to discard the changes.')) }
    }
  })

  ipcMain.handle('git:read-file', (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    const filePath = typeof params?.filePath === 'string' ? params.filePath : ''
    if (!projectPath || !filePath) {
      return { ok: false, message: appText('Arquivo Git invalido.', 'Invalid Git file.') }
    }
    try {
      return { ok: true, file: readRepoFile(projectPath, filePath) }
    } catch (error) {
      return { ok: false, message: getGitErrorMessage(error, appText('Falha ao ler o arquivo.', 'Failed to read the file.')) }
    }
  })
}

function handleProject(channel, fallback, run) {
  ipcMain.handle(channel, async (_event, params) => {
    const projectPath =
      typeof params?.projectPath === 'string' ? params.projectPath : ''
    if (!projectPath) {
      return { ok: false, message: appText('Projeto Git invalido.', 'Invalid Git project.') }
    }
    try {
      return { ok: true, ...(await run(projectPath)) }
    } catch (error) {
      return { ok: false, message: getGitErrorMessage(error, fallback) }
    }
  })
}

function getGitErrorMessage(error, fallback) {
  return error instanceof Error ? error.message : fallback
}

module.exports = {
  registerGitIpcHandlers,
}
