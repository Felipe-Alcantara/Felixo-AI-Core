/**
 * Agente isolado numa worktree: o app cria a pasta (`<repo>.wt/<apelido>`, branch
 * `felixo/<apelido>`), abre a CLI dentro dela e depois mostra, junta ou descarta.
 * O `--worktree` das CLIs não é usado: cada uma guarda num lugar, e a retomada
 * do app procura a conversa pela pasta do bloco.
 */
const fs = require('node:fs')
const path = require('node:path')
const { runGit, normalizeGitProjectPath, assertSafeBranchName } = require('./git-service.cjs')
const { appText } = require('../core/app-locale.cjs')

const CAMINHO_DE_AVISO = 200
/** MAX_PATH clássico: o node-pty não abre terminal numa pasta a partir daí. */
const WIN32_MAX_PATH = 260
/** Criar, juntar e copiar mexem em arquivo: num repositório grande passam dos 10 s padrão. */
const TEMPO_LONGO_MS = 120_000
const SAIDA_MAXIMA = 8 * 1024 * 1024
const DIFF_MAXIMO = 300_000
/** O estado é relido com o agente trabalhando: sem isto o `status` disputaria o `index.lock` com o commit dele. */
const semTravar = () => ({ env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } })

async function git(cwd, args, options) {
  try {
    return await runGit(cwd, args, options)
  } catch (error) {
    throw new Error(String(error?.stderr ?? '').trim() || error?.message || appText('Falha no git.', 'Git failed.'))
  }
}

const linhas = (saida) => saida.split(/\r?\n/).filter(Boolean)
const nomes = (saida) => saida.split('\0').filter(Boolean)

/** Mesma pasta no disco, apesar de barra, caixa (Windows) ou atalho no caminho. */
function mesmaPasta(a, b) {
  const real = (pasta) => {
    try {
      return fs.realpathSync.native(pasta)
    } catch {
      return path.resolve(pasta)
    }
  }
  return path.relative(real(a), real(b)) === ''
}

function dentroDe(candidato, pasta) {
  const relativo = path.relative(pasta, candidato)
  return relativo === '' || (relativo.split(path.sep)[0] !== '..' && !path.isAbsolute(relativo))
}

const pastaDasWorktrees = (repoRoot) => path.join(path.dirname(repoRoot), `${path.basename(repoRoot)}.wt`)

/** Nome curto de pasta e de branch: sem acento, espaço nem símbolo. */
function apelidoDe(texto) {
  const limpo = String(texto ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 24)
    .replace(/-+$/, '')
  return limpo || 'agente'
}

/** Primeiro apelido sem branch nem pasta: dois agentes com o mesmo nome não se atropelam. */
function destinoLivre(repoRoot, nome, branches) {
  const base = apelidoDe(nome)
  for (let n = 1; n < 100; n += 1) {
    const apelido = n === 1 ? base : `${base}-${n}`
    const caminho = path.join(pastaDasWorktrees(repoRoot), apelido)
    const branch = `felixo/${apelido}`
    if (!branches.includes(branch) && !fs.existsSync(caminho)) return { caminho, branch }
  }
  throw new Error(appText(`Já existem worktrees demais chamadas "${base}". Escolha outro nome.`, `There are already too many worktrees named "${base}". Choose another name.`))
}

function avisoDeCaminho(caminho, plataforma) {
  if (plataforma !== 'win32' || caminho.length <= CAMINHO_DE_AVISO) return ''
  return caminho.length >= WIN32_MAX_PATH
    ? appText(`A worktree ficaria com ${caminho.length} caracteres de caminho, e o Windows não abre terminal a partir de ${WIN32_MAX_PATH}. Mova o repositório para uma pasta mais curta.`, `The worktree would have a path of ${caminho.length} characters, and Windows can't open a terminal from ${WIN32_MAX_PATH}. Move the repository to a shorter folder.`)
    : appText(`A worktree fica com ${caminho.length} caracteres de caminho, perto do limite do Windows (${WIN32_MAX_PATH}). Arquivos fundos podem falhar.`, `The worktree path has ${caminho.length} characters, close to the Windows limit (${WIN32_MAX_PATH}). Deep files may fail.`)
}

async function inspectWorktree({ projectPath, name } = {}, { platform = process.platform } = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const comum = path.resolve(cwd, (await git(cwd, ['rev-parse', '--git-common-dir'])).trim())
  // Projeto que já é uma worktree: a pasta irmã nasce ao lado do repositório principal.
  const principal = path.basename(comum) === '.git' ? path.dirname(comum) : cwd
  // O mesmo texto do projeto quando é a mesma pasta: o canvas agrupa comparando o caminho.
  const repoRoot = mesmaPasta(principal, cwd) ? projectPath : principal

  const currentBranch = (await git(cwd, ['branch', '--show-current'])).trim()
  const locais = linhas(await git(cwd, ['branch', '--list', '--format=%(refname:short)']))
  let remota = ''
  try {
    remota = (await git(cwd, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'])).trim().replace(/^origin\//, '')
  } catch {
    // Sem remoto (ou sem HEAD remoto): valem os nomes usuais.
  }
  const defaultBranch = [remota, 'main', 'master'].find((nome) => locais.includes(nome)) ?? ''
  const { caminho, branch } = destinoLivre(path.resolve(repoRoot), name, locais)

  return { repoRoot, currentBranch, defaultBranch, branch, path: caminho, warning: avisoDeCaminho(caminho, platform) }
}

/**
 * Copia os arquivos ignorados pelo git que o `.worktreeinclude` lista (mesmo
 * formato do Claude e do Codex: padrões de .gitignore). Só o que está listado:
 * cada cópia de um `.env` é mais um lugar onde o segredo mora.
 */
async function copiarIncluidos(origem, destino) {
  if (!fs.existsSync(path.join(origem, '.worktreeinclude'))) return { copiados: [], falhas: [] }
  const opcoes = { timeout: TEMPO_LONGO_MS, maxBuffer: SAIDA_MAXIMA }
  const casam = nomes(await git(origem, ['ls-files', '--others', '--ignored', '--exclude-from=.worktreeinclude', '-z'], opcoes))
  const naoIgnorados = new Set(nomes(await git(origem, ['ls-files', '--others', '--exclude-standard', '-z'], opcoes)))
  const copiados = []
  const falhas = []

  for (const relativo of casam) {
    if (naoIgnorados.has(relativo) || /(^|\/)node_modules\//.test(relativo)) continue
    try {
      const de = path.join(origem, relativo)
      // Atalho (symlink) fica de fora: ele pode apontar para fora do repositório.
      if (!fs.lstatSync(de).isFile()) continue
      const para = path.join(destino, relativo)
      fs.mkdirSync(path.dirname(para), { recursive: true })
      fs.copyFileSync(de, para, fs.constants.COPYFILE_EXCL)
      copiados.push(relativo)
    } catch {
      falhas.push(relativo)
    }
  }

  return { copiados, falhas }
}

/** Uma criação por vez: duas juntas escolheriam o mesmo apelido e uma falharia. */
let fila = Promise.resolve()
function createWorktree(pedido, opcoes) {
  const criacao = fila.then(() => criar(pedido, opcoes))
  fila = criacao.catch(() => {})
  return criacao
}

async function criar({ projectPath, name, base } = {}, { platform = process.platform } = {}) {
  const info = await inspectWorktree({ projectPath, name }, { platform })
  const baseBranch = base === 'default' ? info.defaultBranch : info.currentBranch
  if (!baseBranch) {
    throw new Error(
      base === 'default'
        ? appText('Não achei a branch padrão (main ou master) neste repositório.', 'I couldn\'t find the default branch (main or master) in this repository.')
        : appText('O repositório está sem branch (HEAD destacado). Escolha a branch padrão como base.', 'The repository has no branch (detached HEAD). Choose the default branch as the base.'),
    )
  }
  if (platform === 'win32' && info.path.length >= WIN32_MAX_PATH) throw new Error(info.warning)

  const cwd = normalizeGitProjectPath(projectPath)
  await git(cwd, ['worktree', 'add', '-b', info.branch, info.path, baseBranch], { timeout: TEMPO_LONGO_MS })

  const warnings = info.warning ? [info.warning] : []
  let copied = []
  try {
    const resultado = await copiarIncluidos(cwd, info.path)
    copied = resultado.copiados
    if (resultado.falhas.length) warnings.push(appText(`Não copiei: ${resultado.falhas.join(', ')}.`, `Not copied: ${resultado.falhas.join(', ')}.`))
  } catch (error) {
    // A worktree já existe: falha na cópia é aviso, não motivo para deixar uma pasta órfã.
    warnings.push(appText(`Não consegui copiar os arquivos do .worktreeinclude: ${error.message}`, `Couldn't copy the .worktreeinclude files: ${error.message}`))
  }
  if (fs.existsSync(path.join(info.path, '.gitmodules'))) {
    warnings.push(appText('Há submódulos: rode "git submodule update --init" na worktree.', 'There are submodules: run "git submodule update --init" in the worktree.'))
  }

  return { repoRoot: info.repoRoot, path: info.path, branch: info.branch, baseBranch, copied, warnings }
}

/** O que vem da interface é conferido antes de qualquer git ou apagamento. */
function conferir(worktree) {
  const { repoRoot, path: pasta, branch, baseBranch } = worktree ?? {}
  if (
    typeof repoRoot !== 'string' ||
    typeof pasta !== 'string' ||
    !path.isAbsolute(pasta) ||
    typeof branch !== 'string' ||
    !branch.startsWith('felixo/') ||
    !mesmaPasta(path.dirname(pasta), pastaDasWorktrees(path.resolve(repoRoot)))
  ) {
    throw new Error(appText('Worktree inválida.', 'Invalid worktree.'))
  }
  assertSafeBranchName(branch)
  assertSafeBranchName(baseBranch)
  return { repoRoot: normalizeGitProjectPath(repoRoot), pasta: path.resolve(pasta), branch, baseBranch }
}

const existeWorktree = (pasta) => fs.existsSync(path.join(pasta, '.git'))

async function alteracoes(pasta) {
  const status = linhas(await git(pasta, ['status', '--short', '--branch', '--untracked-files=all'], semTravar()))
  return status.filter((linha) => !linha.startsWith('## ')).length
}

const contar = async (cwd, args) => Number((await git(cwd, ['rev-list', '--count', ...args])).trim())

async function getWorktreeStatus(worktree) {
  const { repoRoot, pasta, branch, baseBranch } = conferir(worktree)
  if (!existeWorktree(pasta)) return { exists: false }
  // `null`: a branch de origem sumiu, e não há com o que comparar.
  const ahead = await contar(repoRoot, [`${baseBranch}..${branch}`]).catch(() => null)
  return { exists: true, changes: await alteracoes(pasta), ahead }
}

async function getWorktreeDiff(worktree) {
  const { pasta, baseBranch } = conferir(worktree)
  const diff = await git(pasta, ['diff', '--merge-base', '--unified=3', baseBranch], {
    ...semTravar(),
    maxBuffer: SAIDA_MAXIMA,
  })
  const untracked = nomes(await git(pasta, ['ls-files', '--others', '--exclude-standard', '-z'], { maxBuffer: SAIDA_MAXIMA }))
  return { diff: diff.slice(0, DIFF_MAXIMO), truncated: diff.length > DIFF_MAXIMO, untracked }
}

/** Entradas de `git worktree list --porcelain`: pasta e branch de cada uma. */
async function listarWorktrees(repoRoot) {
  const saida = await git(repoRoot, ['worktree', 'list', '--porcelain'])
  return saida
    .split(/\r?\n\r?\n/)
    .map((bloco) => ({
      path: bloco.match(/^worktree (.+)$/m)?.[1] ?? '',
      branch: bloco.match(/^branch refs\/heads\/(.+)$/m)?.[1] ?? '',
    }))
    .filter((entrada) => entrada.path)
}

/** Só avanço rápido, como o pull do app: o que pede merge vai para o terminal, com a pessoa olhando. */
async function mergeWorktree(worktree) {
  const { repoRoot, branch, baseBranch } = conferir(worktree)
  const destino = (await listarWorktrees(repoRoot)).find((entrada) => entrada.branch === baseBranch)
  if (!destino) {
    throw new Error(appText(`Nenhuma pasta do repositório está na branch "${baseBranch}". Troque para ela e junte de novo.`, `No folder of the repository is on branch "${baseBranch}". Switch to it and merge again.`))
  }
  const commits = await contar(repoRoot, [`${baseBranch}..${branch}`])
  if (commits === 0) throw new Error(appText('Nada para juntar: a branch não tem commit novo.', 'Nothing to merge: the branch has no new commit.'))
  if ((await contar(repoRoot, [`${branch}..${baseBranch}`])) > 0) {
    throw new Error(
      appText(`"${baseBranch}" andou e não dá para só avançar. Junte no terminal, olhando o conflito: git merge ${branch}`, `"${baseBranch}" moved and can't just fast-forward. Merge in the terminal, looking at the conflict: git merge ${branch}`),
    )
  }
  await git(normalizeGitProjectPath(destino.path), ['merge', '--ff-only', branch], { timeout: TEMPO_LONGO_MS })
  return { commits }
}

/**
 * Apaga a pasta e a branch. Recusa (com `reason`) alteração por commitar ou
 * commit que só existe ali, salvo `force`; e nunca mexe em pasta com terminal
 * aberto, nem com `force`.
 */
async function removeWorktree(worktree, { force = false, liveCwds = [] } = {}) {
  const { repoRoot, pasta, branch, baseBranch } = conferir(worktree)
  const registrada = (await listarWorktrees(repoRoot)).some((entrada) => mesmaPasta(entrada.path, pasta))
  const existe = fs.existsSync(pasta)
  if (existe && !registrada) throw new Error(appText('Essa pasta não é uma worktree deste repositório; nada foi apagado.', 'This folder isn\'t a worktree of this repository; nothing was deleted.'))
  const temBranch = linhas(await git(repoRoot, ['branch', '--list', '--format=%(refname:short)'])).includes(branch)

  if (!force) {
    const changes = existeWorktree(pasta) ? await alteracoes(pasta) : 0
    const unsent = temBranch
      ? await contar(repoRoot, [branch, '--not', baseBranch, '--remotes']).catch(() => null)
      : 0
    if (changes || unsent !== 0) {
      const perde = [
        changes && appText(`${changes} alteração(ões) por commitar`, `${changes} uncommitted change(s)`),
        unsent === null ? appText('commits que não consegui conferir', 'commits I couldn\'t check') : unsent && appText(`${unsent} commit(s) que só existem nela`, `${unsent} commit(s) that exist only in it`),
      ].filter(Boolean)
      return { removed: false, reason: 'dirty', message: appText(`A worktree tem ${perde.join(appText(' e ', ' and '))}.`, `The worktree has ${perde.join(appText(' e ', ' and '))}.`) }
    }
  }

  if (liveCwds.some((cwd) => cwd && dentroDe(path.resolve(cwd), pasta))) {
    return { removed: false, reason: 'live', message: appText('Há um terminal aberto nesta worktree. Encerre-o antes de descartar.', 'There\'s a terminal open in this worktree. Close it before discarding.') }
  }

  if (registrada) {
    await git(repoRoot, ['worktree', 'remove', ...(force ? ['--force'] : []), pasta], { timeout: TEMPO_LONGO_MS })
  }
  if (temBranch) await git(repoRoot, ['branch', '-D', branch])
  try {
    fs.rmdirSync(path.dirname(pasta)) // só sai se ficou vazia
  } catch {
    // Há outras worktrees ali.
  }
  return { removed: true }
}

module.exports = {
  apelidoDe,
  avisoDeCaminho,
  createWorktree,
  getWorktreeDiff,
  getWorktreeStatus,
  inspectWorktree,
  mergeWorktree,
  removeWorktree,
}
