const { ipcMain, dialog } = require('electron')
const fs = require('fs')
const path = require('path')
const { promisify } = require('util')
const { toErrorResult } = require('./ipc-result.cjs')
const {
  createProjectsRepository,
} = require('./storage/projects-repository.cjs')
const {
  createSettingsRepository,
} = require('./storage/settings-repository.cjs')
const {
  createProjectPathAccess,
  isPathInside,
} = require('./projects-path-security.cjs')

const ACTIVE_PROJECT_IDS_KEY = 'projects.activeIds'

/** Além do ponto inicial: o que o navegador só mostra com "ocultos" ligado. */
const HIDDEN_NAMES = new Set(['node_modules', 'thumbs.db', 'desktop.ini'])
/** Quantos itens são consultados no disco por vez: uma pasta grande não ocupa o processo principal de uma vez. */
const STAT_BATCH = 64

const IMAGE_MIME_BY_EXTENSION = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
}
/** Sem miniatura do sistema (Linux), a imagem vai inteira; acima disto fica o ícone. */
const MAX_INLINE_IMAGE_BYTES = 1024 * 1024
const THUMBNAIL_SIZE = { width: 128, height: 128 }

// A versão com callback é a mesma implementação do `realpathSync` usado nas raízes; `fs.promises.realpath` é a nativa,
// que no Windows pode trocar a letra de um disco `subst`/mapeado e reprovar um link que está dentro.
const realpathAsync = promisify(fs.realpath)

function registerProjectsIpcHandlers(getMainWindow, options = {}) {
  const projectsRepository = options.projectsRepository ?? (options.database
    ? createProjectsRepository(options.database)
    : null)
  const settingsRepository = options.settingsRepository ?? (options.database
    ? createSettingsRepository(options.database)
    : null)
  const projectIpcMain = options.ipcMain ?? ipcMain
  const projectDialog = options.dialog ?? dialog
  const openPath = options.openPath ?? ((target) => require('electron').shell.openPath(target))
  const getFocusedWindow =
    options.getFocusedWindow ??
    (() => require('electron').BrowserWindow.getFocusedWindow())
  const projectPathAccess = createProjectPathAccess({
    listProjectRoots: () =>
      (projectsRepository?.list() ?? []).map((project) => project.path),
  })
  const createThumbnail =
    options.createThumbnail ??
    ((filePath, size) => require('electron').nativeImage.createThumbnailFromPath(filePath, size))

  projectIpcMain.handle('projects:pick-folder', async (_event) => {
    const win =
      getFocusedWindow() ??
      (typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow)
    try {
      const result = await projectDialog.showOpenDialog(win, {
        properties: ['openDirectory'],
      })
      if (result.canceled || result.filePaths.length === 0) return null
      return projectPathAccess.grantDirectory(result.filePaths[0])
    } catch {
      // Este canal devolve somente o caminho ou cancelamento; uma selecao
      // invalida nao deve virar uma permissao silenciosa.
      return null
    }
  })

  // Abrir uma pasta só para navegar, sem cadastrar como projeto. A escolha é sempre no seletor nativo.
  projectIpcMain.handle('projects:pick-browse-folder', async () => {
    const win =
      getFocusedWindow() ??
      (typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow)
    try {
      const result = await projectDialog.showOpenDialog(win, {
        properties: ['openDirectory'],
      })
      if (result.canceled || result.filePaths.length === 0) return { ok: true, path: null }
      return { ok: true, path: projectPathAccess.grantBrowseDirectory(result.filePaths[0]) }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel abrir a pasta.')
    }
  })

  projectIpcMain.handle('projects:detect-repos', (_event, folderPath) => {
    if (!folderPath || typeof folderPath !== 'string') return []
    try {
      const selectedRoot = projectPathAccess.authorizeGrantedDirectory(folderPath)

      // If the selected folder is itself a repo, it IS the project — don't
      // descend into it (avoids picking up repos nested inside another repo,
      // e.g. a vendored standards repo).
      if (hasGit(selectedRoot)) {
        return [{ name: path.basename(selectedRoot), path: selectedRoot }]
      }

      // Otherwise it's a parent folder: register each direct child that is a
      // repo, one project per repo. Only the first level is scanned, so a repo
      // nested inside one of those children is never split out.
      const entries = fs.readdirSync(selectedRoot, { withFileTypes: true })
      return entries
        .filter((e) => e.isDirectory())
        .map((e) => {
          try {
            const repoPath = projectPathAccess.authorizeGrantedDirectory(
              path.join(selectedRoot, e.name),
            )
            return hasGit(repoPath) ? { name: e.name, path: repoPath } : null
          } catch {
            return null
          }
        })
        .filter(Boolean)
    } catch {
      return []
    }
  })

  projectIpcMain.handle('projects:list', () => {
    try {
      return {
        ok: true,
        projects: listAuthorizedProjects(),
        openedFolders: projectPathAccess.listBrowsedDirectories(),
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel carregar os projetos.')
    }
  })

  projectIpcMain.handle('projects:save', (_event, project) => {
    try {
      if (!projectsRepository) {
        throw new Error('Repositorio de projetos indisponivel.')
      }

      const authorizedPath = projectPathAccess.authorizeProjectDirectory(
        project?.path,
      )

      return {
        ok: true,
        project: projectsRepository.save({ ...project, path: authorizedPath }),
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel salvar o projeto.')
    }
  })

  projectIpcMain.handle('projects:delete', (_event, projectId) => {
    try {
      if (!projectsRepository) {
        throw new Error('Repositorio de projetos indisponivel.')
      }

      return {
        ok: true,
        deleted: projectsRepository.delete(projectId),
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel remover o projeto.')
    }
  })

  projectIpcMain.handle('projects:load-active-ids', () => {
    try {
      const activeIds = settingsRepository?.get(ACTIVE_PROJECT_IDS_KEY)

      return {
        ok: true,
        projectIds: normalizeActiveProjectIdsValue(activeIds),
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel carregar projetos ativos.')
    }
  })

  projectIpcMain.handle('projects:save-active-ids', (_event, projectIds) => {
    try {
      if (!settingsRepository) {
        throw new Error('Repositorio de configuracoes indisponivel.')
      }

      const normalizedIds = Array.isArray(projectIds)
        ? [...new Set(projectIds.filter((item) => typeof item === 'string'))]
        : []

      settingsRepository.set(ACTIVE_PROJECT_IDS_KEY, normalizedIds)

      return {
        ok: true,
        projectIds: normalizedIds,
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel salvar projetos ativos.')
    }
  })

  // Lists a registered or opened folder (or a subfolder inside it, via
  // `subPath`) for the file browser. Resolves `subPath` relative to `rootPath`
  // and rejects anything that escapes it (defence against a stray `..` reaching
  // outside the folder the user actually picked).
  projectIpcMain.handle('projects:list-directory', async (_event, params) => {
    try {
      if (!params || typeof params.rootPath !== 'string') {
        return { ok: false, message: 'Caminho do projeto invalido.' }
      }

      const authorizedRoot = projectPathAccess.authorizeBrowsableRoot(
        params.rootPath,
      )
      const { rootPath, targetPath } = resolvePathInside(
        authorizedRoot,
        typeof params.subPath === 'string' ? params.subPath : '',
      )

      return {
        ok: true,
        path: targetPath,
        relativePath: path.relative(rootPath, targetPath),
        entries: await readEntries(rootPath, targetPath),
      }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel listar o diretorio.')
    }
  })

  // Miniatura de imagem para a grade, com a mesma régua da listagem: só dentro da raiz, pelo caminho real.
  projectIpcMain.handle('projects:thumbnail', async (_event, params) => {
    try {
      const authorizedRoot = projectPathAccess.authorizeBrowsableRoot(params?.rootPath)
      const filePath = fs.realpathSync(path.resolve(authorizedRoot, String(params?.path ?? '')))
      if (!isPathInside(authorizedRoot, filePath)) {
        return { ok: false, message: 'Arquivo fora do projeto.' }
      }
      const mimeType = IMAGE_MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()]
      const stats = fs.statSync(filePath)
      if (!mimeType || !stats.isFile()) {
        return { ok: false, message: 'O arquivo nao e uma imagem.' }
      }

      try {
        const image = await createThumbnail(filePath, THUMBNAIL_SIZE)
        if (!image.isEmpty()) return { ok: true, dataUrl: image.toDataURL() }
      } catch {
        // Linux não tem miniatura do sistema, e o Windows não a tem para todo formato.
      }

      if (stats.size > MAX_INLINE_IMAGE_BYTES) {
        return { ok: false, message: 'Imagem grande demais para miniatura.' }
      }
      const content = await fs.promises.readFile(filePath)
      return { ok: true, dataUrl: `data:${mimeType};base64,${content.toString('base64')}` }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel gerar a miniatura.')
    }
  })

  // Só a raiz exata de um projeto, e pasta: `shell.openPath` num arquivo o executaria.
  projectIpcMain.handle('projects:open-folder', async (_event, folderPath) => {
    try {
      const failure = await openPath(projectPathAccess.authorizeRegisteredRoot(folderPath))
      return failure ? { ok: false, message: failure } : { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Nao foi possivel abrir a pasta.')
    }
  })

  projectIpcMain.handle('projects:build-docs-index', (_event, params) => {
    try {
      if (!params || typeof params.projectPath !== 'string' || typeof params.docsDirectory !== 'string') {
        return { ok: false, message: 'Parametros invalidos para indexar docs.' }
      }

      const projectPath = projectPathAccess.authorizeRegisteredRoot(
        params.projectPath,
      )
      const { targetPath: docsPath, candidatePath: docsCandidate } =
        resolvePathInsideOrMissing(projectPath, params.docsDirectory)

      if (!docsPath) {
        return { ok: true, entries: [], docsPath: docsCandidate }
      }

      const MAX_FILES = 50
      const files = fs
        .readdirSync(docsPath)
        .filter((f) => /\.(md|txt|markdown)$/i.test(f))
        .filter((filename) => {
          try {
            const filePath = fs.realpathSync(path.join(docsPath, filename))
            return isPathInside(docsPath, filePath) && fs.statSync(filePath).isFile()
          } catch {
            return false
          }
        })
        .sort()
        .slice(0, MAX_FILES)

      const entries = files.map((filename) => {
        const filePath = path.join(docsPath, filename)
        const summary = readFirstMeaningfulLine(filePath)
        return { filename, summary }
      })

      return { ok: true, entries, docsPath }
    } catch (error) {
      return toErrorResult(error, 'Erro ao indexar diretorio de docs.')
    }
  })

  function listAuthorizedProjects() {
    const projects = projectsRepository?.list() ?? []
    if (!Array.isArray(projects)) {
      return []
    }

    return projects.flatMap((project) => {
      try {
        return [
          {
            ...project,
            path: projectPathAccess.authorizeRegisteredRoot(project.path),
          },
        ]
      } catch {
        // Nao expoe ao renderer uma raiz legada que sumiu ou nunca foi valida.
        return []
      }
    })
  }

  return {
    /**
     * Raizes dos projetos registrados, para outro modulo decidir se um caminho
     * esta dentro de um projeto. Expoe so os caminhos, e nao o repositorio, para
     * que ninguem passe a gravar projetos por fora daqui.
     */
    listProjectRoots: () => projectPathAccess.listProjectRoots(),
    /**
     * Raízes cujos arquivos o app pode abrir: os projetos e as pastas que a
     * pessoa abriu no seletor para navegar (até fechar o app ou limpar o canvas).
     */
    listFileRoots: () => [
      ...projectPathAccess.listProjectRoots(),
      ...projectPathAccess.listBrowsedDirectories(),
    ],
    revokeBrowsedFolders: () => projectPathAccess.revokeBrowsedDirectories(),
    /**
     * Confere (sem conceder nada) se um caminho está numa pasta escolhida no
     * seletor ou num projeto registrado; devolve o caminho resolvido ou lança.
     * A camada de projeto do System Design lê arquivos do repositório com esta
     * mesma régua.
     */
    authorizeProjectDirectory: (directoryPath) =>
      projectPathAccess.authorizeProjectDirectory(directoryPath),
  }
}

/** Itens de uma pasta já autorizada, com tamanho e data; link que sai da raiz fica de fora. */
async function readEntries(rootPath, targetPath) {
  const dirents = await fs.promises.readdir(targetPath, { withFileTypes: true })

  async function describe(dirent) {
    const entryPath = path.join(targetPath, dirent.name)
    try {
      // Só link (e junção, no Windows) pode sair de uma pasta já resolvida.
      const realEntryPath = dirent.isSymbolicLink() ? await realpathAsync(entryPath) : entryPath
      if (!isPathInside(rootPath, realEntryPath)) return null
      const stats = await fs.promises.stat(realEntryPath)
      const isDirectory = stats.isDirectory()
      return {
        name: dirent.name,
        path: realEntryPath,
        isDirectory,
        size: isDirectory ? null : stats.size,
        modifiedAt: stats.mtimeMs,
        hidden: dirent.name.startsWith('.') || HIDDEN_NAMES.has(dirent.name.toLowerCase()),
      }
    } catch {
      return null
    }
  }

  const entries = []
  for (let start = 0; start < dirents.length; start += STAT_BATCH) {
    const batch = await Promise.all(dirents.slice(start, start + STAT_BATCH).map(describe))
    entries.push(...batch.filter(Boolean))
  }
  return entries
}

/** Resolves an existing path and rejects lexical or symlink escapes. */
function resolvePathInside(rootPath, childPath = '') {
  const resolvedRoot = fs.realpathSync(path.resolve(rootPath))
  const resolvedTarget = fs.realpathSync(path.resolve(resolvedRoot, childPath))

  if (!isPathInside(resolvedRoot, resolvedTarget)) {
    throw new Error('Diretorio fora do projeto.')
  }

  return { rootPath: resolvedRoot, targetPath: resolvedTarget }
}

/** Resolve um filho existente; se faltar, valida a ultima pasta existente. */
function resolvePathInsideOrMissing(rootPath, childPath = '') {
  const resolvedRoot = fs.realpathSync(path.resolve(rootPath))
  const candidatePath = path.resolve(resolvedRoot, childPath)

  if (!isPathInside(resolvedRoot, candidatePath)) {
    throw new Error('Diretorio fora do projeto.')
  }

  if (fs.existsSync(candidatePath)) {
    const targetPath = fs.realpathSync(candidatePath)
    if (!isPathInside(resolvedRoot, targetPath)) {
      throw new Error('Diretorio fora do projeto.')
    }
    return { targetPath, candidatePath }
  }

  let existingAncestor = candidatePath
  while (!fs.existsSync(existingAncestor)) {
    const parent = path.dirname(existingAncestor)
    if (parent === existingAncestor) break
    existingAncestor = parent
  }

  const resolvedAncestor = fs.realpathSync(existingAncestor)
  if (!isPathInside(resolvedRoot, resolvedAncestor)) {
    throw new Error('Diretorio fora do projeto.')
  }

  return { targetPath: null, candidatePath }
}

function readFirstMeaningfulLine(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf-8')
    const lines = content.split('\n')

    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed) continue

      const cleaned = trimmed.replace(/^#+\s*/, '')
      if (cleaned) return cleaned.slice(0, 120)
    }

    return path.basename(filePath)
  } catch {
    return path.basename(filePath)
  }
}

function normalizeActiveProjectIdsValue(activeIds) {
  if (activeIds == null) {
    return null
  }

  return Array.isArray(activeIds)
    ? activeIds.filter((item) => typeof item === 'string')
    : []
}

function hasGit(dirPath) {
  try {
    return fs.existsSync(path.join(dirPath, '.git'))
  } catch {
    return false
  }
}

module.exports = {
  ACTIVE_PROJECT_IDS_KEY,
  isPathInside,
  registerProjectsIpcHandlers,
  resolvePathInside,
}
