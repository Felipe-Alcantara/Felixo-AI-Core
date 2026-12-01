'use strict'

const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { execFile } = require('node:child_process')
const { promisify } = require('node:util')
const {
  createRedactedGitError,
  sanitizeGitRemoteUrl,
} = require('./git-secret-redaction.cjs')
const {
  GIT_FAILURE,
  classifyGitFailure,
  gitEnvironment,
  gitTimeoutMs,
} = require('../core/git-failure.cjs')

const execFileAsync = promisify(execFile)

// O default vive só em `core/system-design-source.cjs`; reexportado abaixo
// para quem já importava daqui.
const {
  DEFAULT_BRANCH,
  DEFAULT_REPO_URL,
  sourcesEqual,
} = require('../core/system-design-source.cjs')

const MAX_BUFFER = 32 * 1024 * 1024

// Indexa apenas arquivos .md/.MD do repo, ignorando arquivos enormes ou não-texto.
const FETCH_FAILURES_THAT_KEEP_CACHE = new Set([
  GIT_FAILURE.LOGIN,
  GIT_FAILURE.NOT_FOUND,
  GIT_FAILURE.NETWORK,
  GIT_FAILURE.TIMEOUT,
])

const INCLUDE_PATTERN = /\.md$/i
const MAX_DOCUMENT_BYTES = 256 * 1024

async function syncSystemDesignRepository({
  repoUrl = DEFAULT_REPO_URL,
  branch = DEFAULT_BRANCH,
  cacheDir,
  repository,
  logger,
  executeGit = execFileAsync,
  // Só um clique da pessoa deixa o Git pedir login (ver core/git-failure.cjs).
  interactive = false,
  // Ambiente com a conta global do GitHub (repositório privado de guia).
  baseEnv,
}) {
  if (!cacheDir || typeof cacheDir !== 'string') {
    throw new Error('cacheDir e obrigatorio para sync do System Design.')
  }
  if (!repository || typeof repository.save !== 'function') {
    throw new Error('Repository de system-design invalido.')
  }

  // Credenciais nunca devem entrar nos argumentos do processo Git. Repositórios
  // privados usam o credential helper/keychain do sistema, não userinfo na URL.
  repoUrl = sanitizeGitRemoteUrl(repoUrl)
  const run = (cwd, args, context) =>
    runGit(cwd, args, context, executeGit, { interactive, baseEnv })

  await fsp.mkdir(cacheDir, { recursive: true })
  const repoPath = path.join(cacheDir, 'repo')
  let isFreshClone = !(await pathExists(path.join(repoPath, '.git')))

  // Um clone que já existe só serve se o `origin` dele for a fonte PEDIDA.
  // Sem isto, trocar a URL configurada nunca trocava de repositório: o
  // `fetch`/`reset` abaixo rodava no `origin` antigo e o conteúdo da fonte
  // anterior era gravado como se fosse da nova (medido no app real em
  // 21/09/2026). Origin que não dá para ler conta como fonte desconhecida.
  if (!isFreshClone && !(await cloneMatchesSource(run, repoPath, repoUrl))) {
    logger?.warn?.('o clone em cache é de outra fonte; descartando e clonando a fonte configurada.')
    await fsp.rm(repoPath, { recursive: true, force: true })
    isFreshClone = true
  }

  if (isFreshClone) {
    await run(
      cacheDir,
      createCloneArgs({ repoUrl, branch }),
      { stage: 'clone', repoUrl, branch },
    )
  } else {
    try {
      await run(
        repoPath,
        ['fetch', '--depth', '1', 'origin', branch],
        { stage: 'fetch', repoUrl, branch },
      )
      await run(
        repoPath,
        ['reset', '--hard', `origin/${branch}`],
        { stage: 'reset', repoUrl, branch },
      )
    } catch (error) {
      // Login, repositório sumido, rede ou prazo: o re-clone falharia igual e só apagaria o cache
      // que ainda serve. A falha sobe e o conteúdo anterior fica.
      if (FETCH_FAILURES_THAT_KEEP_CACHE.has(error?.reason)) throw error
      logger?.warn?.(
        `fetch falhou, tentando re-clone: ${describeError(error, {
          stage: 'fetch',
          repoUrl,
          branch,
        })}`,
      )
      await fsp.rm(repoPath, { recursive: true, force: true })
      await run(
        cacheDir,
        createCloneArgs({ repoUrl, branch }),
        { stage: 're-clone', repoUrl, branch },
      )
    }
  }

  const headSha = (
    await run(
      repoPath,
      ['rev-parse', 'HEAD'],
      { stage: 'ler o HEAD', repoUrl, branch },
    )
  ).trim()
  const documents = await collectDocuments(repoPath, headSha)

  for (const doc of documents) {
    repository.save(doc)
  }
  const removedCount = repository.deleteMissing(documents.map((d) => d.path))

  return {
    headSha,
    indexedCount: documents.length,
    removedCount,
    repoPath,
  }
}

/**
 * O `origin` do clone em cache é o mesmo repositório que `repoUrl`?
 *
 * Compara sem credencial, sem `.git` final, sem barra final e sem diferença de
 * caixa no host — variações que não mudam o repositório. Só o endereço importa
 * aqui: a branch é tratada pelo `fetch`/re-clone logo abaixo.
 */
async function cloneMatchesSource(run, repoPath, repoUrl) {
  try {
    const origin = (
      await run(repoPath, ['remote', 'get-url', 'origin'], {
        stage: 'ler o origin',
        repoUrl,
      })
    ).trim()
    if (!origin) return false

    return sourcesEqual(
      { repoUrl: sanitizeGitRemoteUrl(origin), branch: '-' },
      { repoUrl: sanitizeGitRemoteUrl(repoUrl), branch: '-' },
    )
  } catch {
    return false
  }
}

async function collectDocuments(repoPath, headSha) {
  const collected = []

  async function walk(currentPath) {
    const entries = await fsp.readdir(currentPath, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.name.startsWith('.')) {
        continue
      }
      const absolutePath = path.join(currentPath, entry.name)
      if (entry.isDirectory()) {
        await walk(absolutePath)
        continue
      }
      if (!INCLUDE_PATTERN.test(entry.name)) {
        continue
      }
      const stat = await fsp.stat(absolutePath)
      if (stat.size > MAX_DOCUMENT_BYTES) {
        continue
      }
      const content = await fsp.readFile(absolutePath, 'utf8')
      const relativePath = path.relative(repoPath, absolutePath).split(path.sep).join('/')
      const { title, summary } = parseMarkdownTitleAndSummary(content, relativePath)
      collected.push({
        path: relativePath,
        title,
        summary,
        content,
        byteSize: stat.size,
        sourceSha: headSha,
      })
    }
  }

  await walk(repoPath)
  collected.sort((a, b) => a.path.localeCompare(b.path))
  return collected
}

function parseMarkdownTitleAndSummary(content, fallbackPath) {
  const lines = content.split(/\r?\n/)
  let title = ''
  let summary = ''

  for (const line of lines) {
    const trimmed = line.trim()
    if (!title) {
      const match = /^#\s+(.+)$/.exec(trimmed)
      if (match) {
        title = match[1].trim()
        continue
      }
    } else {
      if (!trimmed) {
        continue
      }
      if (trimmed.startsWith('#')) {
        break
      }
      summary = trimmed.length > 240 ? `${trimmed.slice(0, 240)}…` : trimmed
      break
    }
  }

  if (!title) {
    title = fallbackPath
  }
  return { title, summary }
}

/**
 * Monta os argumentos do `git clone`.
 *
 * O `--` antes da URL não é decorativo: `repoUrl` é configurável pelo renderer
 * (canal `system-design:save-config`), e sem o separador um valor começando com
 * "-" seria interpretado pelo git como opção em vez de endereço — a classe de
 * problema que flags como `--upload-pack` exploram.
 */
function createCloneArgs({ repoUrl, branch }) {
  return ['clone', '--depth', '1', '--branch', branch, '--', repoUrl, 'repo']
}

async function runGit(cwd, args, context = {}, executeGit = execFileAsync, { interactive = false, baseEnv } = {}) {
  try {
    const { stdout } = await executeGit('git', args, {
      cwd,
      timeout: gitTimeoutMs(interactive),
      maxBuffer: MAX_BUFFER,
      env: gitEnvironment({ interactive, ...(baseEnv ? { baseEnv } : {}) }),
    })
    return stdout
  } catch (error) {
    // O motivo é lido do erro cru, antes da redação apagar o texto do Git; só
    // o nome do motivo (sem nada do stderr) vai junto do erro redigido.
    const redacted = createRedactedGitError(error, context)
    redacted.reason = classifyGitFailure(error)
    throw redacted
  }
}

async function pathExists(targetPath) {
  try {
    await fsp.access(targetPath, fs.constants.F_OK)
    return true
  } catch {
    return false
  }
}

function describeError(error, context = {}) {
  if (error?.isRedactedGitError && typeof error.message === 'string') {
    return error.message
  }

  return createRedactedGitError(error, context).message
}

module.exports = {
  DEFAULT_REPO_URL,
  createCloneArgs,
  DEFAULT_BRANCH,
  parseMarkdownTitleAndSummary,
  syncSystemDesignRepository,
}
