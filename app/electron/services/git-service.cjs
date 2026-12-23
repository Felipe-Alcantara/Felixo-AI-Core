const fs = require('fs')
const path = require('path')
const { execFile } = require('child_process')
const { promisify } = require('util')
const { appText } = require('../core/app-locale.cjs')

const execFileAsync = promisify(execFile)
const GIT_COMMAND_TIMEOUT_MS = 10000
const GIT_COMMAND_MAX_BUFFER = 1024 * 1024
// A arvore do repositorio sai numa tacada so e passa facil do buffer padrao:
// 20 mil caminhos de 40 bytes ja encostam em 800 KB.
const GIT_TREE_MAX_BUFFER = 8 * 1024 * 1024
const REPO_FILE_LIMIT = 20000

async function getGitProjectSummary(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const [statusOutput, diffStatOutput, commitsOutput, branchOutput] =
    await Promise.all([
      // `--untracked-files=all` porque o padrao colapsa uma pasta nova numa
      // linha unica ("sub/"), e assim nao da pra abrir nem adicionar um
      // arquivo de dentro dela pela interface.
      runGit(cwd, ['status', '--short', '--branch', '--untracked-files=all']),
      runGit(cwd, ['diff', '--stat']),
      runGit(cwd, ['log', '-5', '--oneline', '--decorate=short']),
      runGit(cwd, ['branch', '--show-current']),
    ])
  const statusLines = parseGitStatusLines(statusOutput)
  const branch = parseGitBranch(statusLines, branchOutput)
  const tracking = parseBranchTracking(statusLines)
  const recentCommits = commitsOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)

  return {
    projectPath: cwd,
    branch,
    ...tracking,
    statusLines: statusLines.filter((line) => !line.startsWith('## ')),
    diffStat: diffStatOutput.trim(),
    recentCommits,
    isClean: statusLines.filter((line) => !line.startsWith('## ')).length === 0,
  }
}

/**
 * Upstream e distancia ate ele, lidos do cabecalho do porcelain:
 * "## main...origin/main [ahead 1, behind 2]". Sem upstream nao ha o "...",
 * e ahead/behind ficam em zero — e o que deixa Push/Pull saberem se tem o que
 * fazer sem uma ida a mais ao git.
 */
function parseBranchTracking(statusLines) {
  const branchLine = statusLines.find((line) => line.startsWith('## ')) ?? ''
  const upstream = branchLine.match(/\.\.\.(\S+)/)?.[1] ?? null
  const ahead = Number(branchLine.match(/ahead (\d+)/)?.[1] ?? 0)
  const behind = Number(branchLine.match(/behind (\d+)/)?.[1] ?? 0)
  return { upstream, ahead, behind }
}

async function stageAllChanges(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  await runGit(cwd, ['add', '--all'])
  return getGitProjectSummary(cwd)
}

async function unstageAllChanges(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  await runGit(cwd, ['restore', '--staged', '--', '.'])
  return getGitProjectSummary(cwd)
}

async function commitStagedChanges(projectPath, message, options = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const commitMessage = normalizeCommitMessage(message)
  const output = await runGit(cwd, ['commit', '-m', commitMessage], { env: options.env })
  const summary = await getGitProjectSummary(cwd)

  return {
    output: output.trim(),
    summary,
  }
}

async function runGit(cwd, args, options = {}) {
  assertAllowedGitArgs(args)

  try {
    const { stdout } = await execFileAsync('git', args, {
      cwd,
      timeout: options.timeout ?? GIT_COMMAND_TIMEOUT_MS,
      maxBuffer: options.maxBuffer ?? GIT_COMMAND_MAX_BUFFER,
      // Nunca deixar o git parar num prompt de senha: sem terminal, ele
      // ficaria pendurado ate o timeout e a interface veria so "demorou".
      // `GIT_LITERAL_PATHSPECS`: um arquivo "[id].tsx" nao pode virar padrao e pegar "i.tsx" junto no descarte.
      env: { ...(options.env ?? process.env), GIT_TERMINAL_PROMPT: '0', GIT_LITERAL_PATHSPECS: '1' }, // env completo: a sessão já tirou GH_TOKEN, não reponha
    })

    return stdout
  } catch (error) {
    // `git diff --no-index` sai com codigo 1 quando ENCONTRA diferenca, que
    // e justamente o caso de sucesso ao pedir o diff de um arquivo novo.
    // Só esse codigo, e só quando quem chamou pediu, vira sucesso; qualquer
    // outra falha continua subindo.
    if (
      options.tolerarDiferenca &&
      error &&
      error.code === 1 &&
      typeof error.stdout === 'string'
    ) {
      return error.stdout
    }

    throw error
  }
}

function normalizeGitProjectPath(projectPath) {
  if (!projectPath || typeof projectPath !== 'string') {
    throw new Error(appText('Caminho do projeto Git invalido.', 'Invalid Git project path.'))
  }

  const resolvedPath = path.resolve(projectPath)
  const stat = fs.statSync(resolvedPath)

  if (!stat.isDirectory()) {
    throw new Error(appText('O caminho selecionado nao e uma pasta.', 'The selected path isn\'t a folder.'))
  }

  const gitPath = path.join(resolvedPath, '.git')

  if (!fs.existsSync(gitPath)) {
    throw new Error(appText('A pasta selecionada nao contem um repositorio Git.', 'The selected folder doesn\'t contain a Git repository.'))
  }

  return resolvedPath
}

function assertAllowedGitArgs(args) {
  if (!Array.isArray(args)) {
    throw new Error(appText('Comando Git nao permitido.', 'Git command not allowed.'))
  }

  const key = args.join('\0')
  const allowed = new Set([
    ['status', '--short', '--branch'].join('\0'),
    ['status', '--short', '--branch', '--untracked-files=all'].join('\0'),
    ['diff', '--stat'].join('\0'),
    ['log', '-5', '--oneline', '--decorate=short'].join('\0'),
    ['branch', '--show-current'].join('\0'),
    ['add', '--all'].join('\0'),
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'].join('\0'),
    ['restore', '--staged', '--', '.'].join('\0'),
    ['branch', '--list', '--format=%(refname:short)'].join('\0'),
    LOG_ARGS.join('\0'),
    // Rede: so as formas que nao reescrevem historico. `--ff-only` recusa o
    // pull que precisaria de merge — isso e trabalho para o terminal, com a
    // pessoa olhando, nao para um botao.
    ['push'].join('\0'),
    ['pull', '--ff-only'].join('\0'),
  ])

  if (allowed.has(key)) {
    return
  }

  if (isAllowedCommitArgs(args)) {
    return
  }

  if (isAllowedPathArgs(args)) {
    return
  }

  if (isAllowedBranchArgs(args)) {
    return
  }

  if (isAllowedWorktreeArgs(args)) {
    return
  }

  throw new Error(appText('Comando Git nao permitido.', 'Git command not allowed.'))
}

/**
 * Formas do agente isolado numa worktree. So mexem em branch `felixo/<apelido>` e em pasta irma
 * `<repositorio>.wt/<apelido>`: criar, listar, comparar, juntar por avanco rapido e descartar.
 */
function isAllowedWorktreeArgs(args) {
  const chave = args.join('\0')
  const fixas = [
    ['rev-parse', '--git-common-dir'],
    ['worktree', 'list', '--porcelain'],
    ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'],
    ['ls-files', '--others', '--ignored', '--exclude-from=.worktreeinclude', '-z'],
    ['ls-files', '--others', '--exclude-standard', '-z'],
  ]
  if (fixas.some((forma) => forma.join('\0') === chave)) return true

  const [comando, opcao] = args

  if (comando === 'worktree' && opcao === 'add' && args.length === 6 && args[2] === '-b') {
    assertFelixoBranch(args[3])
    assertWorktreePath(args[4])
    assertSafeBranchName(args[5])
    return true
  }
  if (comando === 'worktree' && opcao === 'remove') {
    if (args.length === 3) return Boolean(assertWorktreePath(args[2]))
    if (args.length === 4 && args[2] === '--force') return Boolean(assertWorktreePath(args[3]))
  }
  if (args.length === 3 && ((comando === 'branch' && opcao === '-D') || (comando === 'merge' && opcao === '--ff-only'))) {
    return Boolean(assertFelixoBranch(args[2]))
  }
  if (comando === 'diff' && opcao === '--merge-base' && args[2] === '--unified=3' && args.length === 4) {
    return Boolean(assertSafeBranchName(args[3]))
  }
  if (comando === 'rev-list' && opcao === '--count') {
    // Commits de um lado que o outro nao tem; um dos lados e sempre a branch do agente.
    if (args.length === 3) {
      const lados = String(args[2]).split('..')
      if (lados.length !== 2 || !lados.some((lado) => lado.startsWith('felixo/'))) return false
      lados.forEach(assertSafeBranchName)
      return true
    }
    // Commits que so existem na branch do agente (nem na de origem, nem num remoto).
    if (args.length === 6 && args[3] === '--not' && args[5] === '--remotes') {
      assertFelixoBranch(args[2])
      assertSafeBranchName(args[4])
      return true
    }
  }

  return false
}

function assertFelixoBranch(valor) {
  assertSafeBranchName(valor)
  if (!valor.startsWith('felixo/')) {
    throw new Error(appText('Nome de branch invalido.', 'Invalid branch name.'))
  }
  return valor
}

/** Caminho absoluto de uma worktree do app: sempre dentro de uma pasta `<repositorio>.wt`. */
function assertWorktreePath(valor) {
  if (
    typeof valor !== 'string' ||
    valor.includes('\0') ||
    !path.isAbsolute(valor) ||
    path.resolve(valor) !== path.normalize(valor) ||
    !path.dirname(path.resolve(valor)).endsWith('.wt')
  ) {
    throw new Error(appText('Caminho de worktree invalido.', 'Invalid worktree path.'))
  }
  return valor
}

/** Historico em registros separados por 0x1e, campos por 0x1f — nenhum dos dois aparece em mensagem de commit. */
const LOG_ARGS = [
  'log',
  '--max-count=60',
  '--date=iso-strict',
  '--pretty=format:%H%x1f%h%x1f%an%x1f%ad%x1f%s%x1e',
]

/**
 * Formas cujo argumento variavel e um nome de branch. O nome passa por
 * `assertSafeBranchName`: nada que comece com "-" (viraria opcao), nem os
 * caracteres que o proprio git recusa em ref.
 */
function isAllowedBranchArgs(args) {
  if (args.length === 2 && args[0] === 'switch') {
    assertSafeBranchName(args[1])
    return true
  }
  if (
    args.length === 4 &&
    args[0] === 'push' &&
    args[1] === '--set-upstream' &&
    args[2] === 'origin'
  ) {
    assertSafeBranchName(args[3])
    return true
  }
  return false
}

function assertSafeBranchName(valor) {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new Error(appText('Nome de branch invalido.', 'Invalid branch name.'))
  }
  if (
    valor.startsWith('-') ||
    valor.endsWith('/') ||
    valor.endsWith('.') ||
    valor.endsWith('.lock') ||
    valor.includes('..') ||
    valor.includes('@{') ||
    /[\s~^:?*[\\\0]/.test(valor)
  ) {
    throw new Error(appText('Nome de branch invalido.', 'Invalid branch name.'))
  }
  return valor
}

/**
 * Formas cujo ultimo argumento e um caminho, e portanto variavel.
 *
 * A allowlist literal continua valendo para todo o resto: aqui so entra o
 * prefixo fixo do comando. O caminho e conferido por
 * `assertSafeRepoRelativePath`, que lanca se ele tentar virar opcao, sair da
 * raiz ou carregar byte nulo — entao um valor ruim derruba a chamada em vez
 * de escapar para o git. O `--` antes dele e a segunda barreira: com ele o
 * git nao interpreta o que vem depois como opcao, mesmo que a validacao
 * mude um dia.
 */
function isAllowedPathArgs(args) {
  const prefixos = [
    ['add', '--'],
    ['restore', '--staged', '--'],
    ['diff', '--unified=3', '--'],
    ['diff', '--staged', '--unified=3', '--'],
    // Descartar: volta o arquivo ao HEAD nos dois lados, ou apaga o que ainda
    // nao e rastreado. As duas sao destrutivas de proposito e a interface
    // confirma antes; aqui so se garante que agem num caminho, nunca em ".".
    ['restore', '--staged', '--worktree', '--'],
    ['clean', '-f', '--'],
  ]

  for (const prefixo of prefixos) {
    if (args.length !== prefixo.length + 1) continue
    if (prefixo.every((valor, indice) => args[indice] === valor)) {
      assertSafeRepoRelativePath(args[args.length - 1])
      return true
    }
  }

  // Arquivo novo nao tem lado anterior: o git compara com o lado vazio,
  // escrito como /dev/null tambem no Windows (ver getFileDiff).
  if (
    args.length === 6 &&
    args[0] === 'diff' &&
    args[1] === '--no-index' &&
    args[2] === '--unified=3' &&
    args[3] === '--' &&
    args[4] === '/dev/null'
  ) {
    assertSafeRepoRelativePath(args[5])
    return true
  }

  return false
}

function isAllowedCommitArgs(args) {
  return (
    args.length === 3 &&
    args[0] === 'commit' &&
    args[1] === '-m' &&
    typeof args[2] === 'string' &&
    normalizeCommitMessage(args[2]) === args[2]
  )
}

function normalizeCommitMessage(message) {
  if (typeof message !== 'string') {
    throw new Error(appText('Mensagem de commit invalida.', 'Invalid commit message.'))
  }

  const normalizedMessage = message.replace(/\s+/g, ' ').trim()

  if (!normalizedMessage) {
    throw new Error(appText('Informe uma mensagem de commit.', 'Enter a commit message.'))
  }

  if (normalizedMessage.length > 200) {
    throw new Error(appText('Mensagem de commit deve ter ate 200 caracteres.', 'The commit message must be at most 200 characters.'))
  }

  if (/[\r\n]/.test(message)) {
    throw new Error(appText('Mensagem de commit deve ter apenas uma linha.', 'The commit message must be a single line.'))
  }

  return normalizedMessage
}

function parseGitStatusLines(output) {
  return String(output ?? '')
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter(Boolean)
}

function parseGitBranch(statusLines, fallbackOutput = '') {
  const branchLine = statusLines.find((line) => line.startsWith('## '))
  const fallback = String(fallbackOutput ?? '').trim()

  if (!branchLine) {
    return fallback || null
  }

  const normalizedLine = branchLine.replace(/^##\s+/, '')
  const branch = normalizedLine.split('...')[0]?.trim()

  return branch || fallback || null
}

/**
 * Entradas de status estruturadas, uma por arquivo.
 *
 * O painel antes mostrava as linhas cruas do `git status --short` como texto
 * monoespaçado. Isso serve para ler, não para operar: não dá pra saber, sem
 * decorar o formato porcelain, se um arquivo está no stage, fora dele, ou nos
 * dois ao mesmo tempo — que é o caso comum de quem editou depois de adicionar.
 *
 * Formato porcelain: dois caracteres de estado (X = índice, Y = árvore de
 * trabalho) e o caminho. Renomeação vem como "R  antigo -> novo".
 */
function parseGitStatusEntries(statusLines) {
  const entradas = []

  for (const linha of statusLines) {
    if (typeof linha !== 'string' || linha.startsWith('## ') || linha.length < 4) {
      continue
    }

    const indice = linha[0]
    const arvore = linha[1]
    const resto = linha.slice(3)
    if (!resto) continue

    const seta = resto.indexOf(' -> ')
    const caminho = seta === -1 ? resto : resto.slice(seta + 4)
    const origem = seta === -1 ? null : resto.slice(0, seta)

    entradas.push({
      path: descitarCaminho(caminho),
      originalPath: origem === null ? null : descitarCaminho(origem),
      index: indice,
      worktree: arvore,
      // Untracked ocupa as duas colunas com "?" e não pode ser tratado como
      // modificação: ele não tem versão anterior com que comparar.
      untracked: indice === '?' && arvore === '?',
      staged: indice !== ' ' && indice !== '?',
      unstaged: arvore !== ' ' && arvore !== '?',
    })
  }

  return entradas
}

/**
 * O git envolve em aspas o caminho que tem caractere fora do ASCII imprimível
 * (acento, espaço em alguns casos, etc.) quando `core.quotePath` está ligado,
 * que é o padrão. Sem desfazer isso, um arquivo com acento — comum aqui —
 * chegaria na interface como "src/configura\303\247\303\243o.ts".
 */
function descitarCaminho(valor) {
  const texto = String(valor ?? '').trim()
  if (!texto.startsWith('"') || !texto.endsWith('"') || texto.length < 2) {
    return texto
  }

  const corpo = texto.slice(1, -1)
  const bytes = []
  for (let i = 0; i < corpo.length; i += 1) {
    if (corpo[i] === String.fromCharCode(92) && i + 3 < corpo.length) {
      const octal = corpo.slice(i + 1, i + 4)
      if (/^[0-7]{3}$/.test(octal)) {
        bytes.push(Number.parseInt(octal, 8))
        i += 3
        continue
      }
    }
    bytes.push(corpo.charCodeAt(i))
  }

  try {
    return Buffer.from(bytes).toString('utf8')
  } catch {
    return corpo
  }
}

/**
 * Aceita apenas caminho relativo ao repositório, como o próprio git devolve no
 * status. É o que permite abrir a allowlist para um argumento variável sem
 * abrir mão dela: o valor não pode virar opção, sair da raiz, nem carregar
 * byte nulo. O `--` na linha de comando já separa opções de caminhos; isto
 * aqui é a segunda barreira, para o caso de o `--` ser removido um dia.
 */
function assertSafeRepoRelativePath(valor) {
  if (typeof valor !== 'string' || !valor.trim()) {
    throw new Error(appText('Caminho de arquivo invalido.', 'Invalid file path.'))
  }
  if (valor.includes('\0')) {
    throw new Error(appText('Caminho de arquivo invalido.', 'Invalid file path.'))
  }
  if (valor.startsWith('-')) {
    throw new Error(appText('Caminho de arquivo invalido.', 'Invalid file path.'))
  }
  if (path.isAbsolute(valor) || /^[A-Za-z]:/.test(valor)) {
    throw new Error(appText('Caminho precisa ser relativo ao repositorio.', 'The path must be relative to the repository.'))
  }

  const normalizado = path.normalize(valor).split(path.sep).join('/')
  if (normalizado === '..' || normalizado.startsWith('../')) {
    throw new Error(appText('Caminho fora do repositorio.', 'Path outside the repository.'))
  }
  // "." e a raiz inteira: com `clean -f` apagaria tudo que nao e rastreado.
  // As formas que agem na arvore toda sao literais na allowlist, nunca aqui.
  if (normalizado === '.' || normalizado === '') {
    throw new Error(appText('Caminho de arquivo invalido.', 'Invalid file path.'))
  }

  return normalizado
}

/**
 * Diff de um arquivo so. Untracked nao tem lado anterior no indice, entao o
 * git compara com o lado vazio, escrito como /dev/null nos TRES sistemas.
 * Parece errado no Windows, mas e o que funciona: o git entende esse caminho
 * como "nada". Medido aqui, os.devNull vira \.
ul e o git responde
 * "Could not access" — trocar por ele quebra a feature.
 */
async function getFileDiff(projectPath, filePath, options = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const relativo = assertSafeRepoRelativePath(filePath)
  const staged = Boolean(options.staged)
  const untracked = Boolean(options.untracked)

  if (untracked) {
    const saida = await runGit(
      cwd,
      ['diff', '--no-index', '--unified=3', '--', '/dev/null', relativo],
      { tolerarDiferenca: true },
    )
    return { path: relativo, staged: false, untracked: true, diff: saida }
  }

  const args = staged
    ? ['diff', '--staged', '--unified=3', '--', relativo]
    : ['diff', '--unified=3', '--', relativo]

  return { path: relativo, staged, untracked: false, diff: await runGit(cwd, args) }
}

/** Coloca um arquivo no stage, sem arrastar o resto da árvore junto. */
async function stageFile(projectPath, filePath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const relativo = assertSafeRepoRelativePath(filePath)
  await runGit(cwd, ['add', '--', relativo])
  return getGitProjectSummary(cwd)
}

/** Tira um arquivo do stage preservando a edição na árvore de trabalho. */
async function unstageFile(projectPath, filePath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const relativo = assertSafeRepoRelativePath(filePath)
  await runGit(cwd, ['restore', '--staged', '--', relativo])
  return getGitProjectSummary(cwd)
}

/**
 * A arvore do repositorio como o proprio git a enxerga.
 *
 * `--cached --others --exclude-standard` junta o que esta no indice com o que
 * ainda e novo, ja descontando o que o .gitignore manda ignorar: o explorador
 * nasce sem `node_modules` e sem pasta de build, que e justamente o que torna
 * a arvore legivel. Listar o disco cru daria a arvore errada — a do sistema de
 * arquivos, nao a do repositorio.
 *
 * `-z` desliga o escape octal de caminho: os nomes vem crus, separados por
 * byte nulo, e nao precisam passar por `descitarCaminho`.
 */
async function listRepoFiles(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const output = await runGit(
    cwd,
    ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
    { maxBuffer: GIT_TREE_MAX_BUFFER },
  )

  // Durante um conflito o mesmo caminho sai uma vez por estagio do indice;
  // a arvore quer o arquivo, nao os estagios.
  const todos = [...new Set(output.split('\0').filter((item) => item.length > 0))]
  // Repositorio gigante nao cabe numa arvore sem virar outra ferramenta: a
  // lista e cortada e a interface avisa, em vez de travar a renderizacao.
  const files = todos.slice(0, REPO_FILE_LIMIT)

  return {
    projectPath: cwd,
    files,
    total: todos.length,
    truncated: todos.length > files.length,
  }
}

const NETWORK_TIMEOUT_MS = 60000
const REPO_FILE_MAX_BYTES = 1024 * 1024

async function listBranches(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const [listOutput, currentOutput] = await Promise.all([
    runGit(cwd, ['branch', '--list', '--format=%(refname:short)']),
    runGit(cwd, ['branch', '--show-current']),
  ])
  const branches = listOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  return { projectPath: cwd, branches, current: currentOutput.trim() || null }
}

/**
 * Troca de branch com `switch`, que — ao contrario de `checkout` — nao
 * aceita caminho e nao cria branch: ou a branch existe e a arvore esta limpa
 * o bastante para trocar, ou o git recusa e a mensagem sobe para a tela.
 */
async function switchBranch(projectPath, branchName) {
  const cwd = normalizeGitProjectPath(projectPath)
  const nome = assertSafeBranchName(branchName)
  const output = await runGit(cwd, ['switch', nome])
  return { output: output.trim(), summary: await getGitProjectSummary(cwd) }
}

/**
 * Push da branch atual. Sem upstream, o primeiro push ja o define em
 * `origin` — e o que a pessoa faria a mao, e evita a mensagem criptica do
 * git sobre "no upstream branch".
 */
async function pushCurrentBranch(projectPath, options = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const summary = await getGitProjectSummary(cwd)
  const args = summary.upstream
    ? ['push']
    : ['push', '--set-upstream', 'origin', assertSafeBranchName(summary.branch ?? '')]
  const output = await runGitWithStderr(cwd, args, { timeout: NETWORK_TIMEOUT_MS, env: options.env })
  return { output, summary: await getGitProjectSummary(cwd) }
}

async function pullCurrentBranch(projectPath, options = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const output = await runGitWithStderr(cwd, ['pull', '--ff-only'], {
    timeout: NETWORK_TIMEOUT_MS,
    env: options.env,
  })
  return { output, summary: await getGitProjectSummary(cwd) }
}

/**
 * Push e pull falam pelo stderr mesmo quando dao certo ("Everything
 * up-to-date", contagem de objetos). A tela quer esse texto como resultado,
 * nao como erro.
 */
async function runGitWithStderr(cwd, args, options = {}) {
  assertAllowedGitArgs(args)
  try {
    const { stdout, stderr } = await execFileAsync('git', args, {
      cwd,
      timeout: options.timeout ?? GIT_COMMAND_TIMEOUT_MS,
      maxBuffer: GIT_COMMAND_MAX_BUFFER,
      env: { ...(options.env ?? process.env), GIT_TERMINAL_PROMPT: '0' }, // env completo: a sessão já tirou GH_TOKEN, não reponha
    })
    return `${stdout}${stderr}`.trim()
  } catch (error) {
    const detalhe = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
    throw new Error(detalhe || (error instanceof Error ? error.message : appText('Falha no git.', 'Git failed.')))
  }
}

/**
 * Descarta a alteracao de um arquivo. Tracked volta ao HEAD nos dois lados
 * (stage e arvore); untracked e apagado. Arquivo novo ja no stage nao existe
 * no HEAD, entao o `restore` falha — ai ele sai do stage e e apagado como
 * untracked, que e o que "descartar" significa para ele.
 */
async function discardFileChanges(projectPath, filePath, options = {}) {
  const cwd = normalizeGitProjectPath(projectPath)
  const relativo = assertSafeRepoRelativePath(filePath)

  if (options.untracked) {
    await runGit(cwd, ['clean', '-f', '--', relativo])
    return getGitProjectSummary(cwd)
  }

  try {
    await runGit(cwd, ['restore', '--staged', '--worktree', '--', relativo])
  } catch (error) {
    const detalhe = typeof error?.stderr === 'string' ? error.stderr : ''
    if (!/did not match any file|pathspec/.test(detalhe)) throw error
    await runGit(cwd, ['restore', '--staged', '--', relativo])
    await runGit(cwd, ['clean', '-f', '--', relativo])
  }
  return getGitProjectSummary(cwd)
}

async function getCommitLog(projectPath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const output = await runGit(cwd, LOG_ARGS)
  const commits = output
    .split('\x1e')
    .map((registro) => registro.replace(/^\r?\n/, ''))
    .filter((registro) => registro.trim())
    .map((registro) => {
      const [hash, shortHash, author, date, subject] = registro.split('\x1f')
      return { hash, shortHash, author, date, subject: (subject ?? '').trim() }
    })
  return { projectPath: cwd, commits }
}

/**
 * Le um arquivo da arvore de trabalho para o explorador mostrar.
 *
 * O caminho passa pela mesma barreira dos comandos git e, alem dela, pelo
 * realpath: um symlink dentro do repositorio apontando para fora nao pode
 * virar leitura de arquivo arbitrario. Binario e arquivo grande nao viram
 * texto na tela — a resposta diz o que sao e a interface explica.
 */
function readRepoFile(projectPath, filePath) {
  const cwd = normalizeGitProjectPath(projectPath)
  const relativo = assertSafeRepoRelativePath(filePath)
  const raizReal = fs.realpathSync(cwd)
  const absoluto = path.resolve(raizReal, relativo)
  const alvoReal = fs.realpathSync(absoluto)

  if (alvoReal !== raizReal && !alvoReal.startsWith(raizReal + path.sep)) {
    throw new Error(appText('Caminho fora do repositorio.', 'Path outside the repository.'))
  }

  const stat = fs.statSync(alvoReal)
  if (!stat.isFile()) {
    throw new Error(appText('O caminho nao e um arquivo.', 'The path isn\'t a file.'))
  }

  const base = { path: relativo, size: stat.size, binary: false, truncated: false, content: '' }
  if (stat.size > REPO_FILE_MAX_BYTES) {
    return { ...base, truncated: true }
  }

  const bytes = fs.readFileSync(alvoReal)
  if (bytes.subarray(0, 8000).includes(0)) {
    return { ...base, binary: true }
  }

  return { ...base, content: bytes.toString('utf8') }
}

module.exports = {
  assertAllowedGitArgs,
  assertSafeBranchName,
  assertSafeRepoRelativePath,
  commitStagedChanges,
  discardFileChanges,
  getCommitLog,
  getFileDiff,
  getGitProjectSummary,
  listBranches,
  listRepoFiles,
  parseBranchTracking,
  pullCurrentBranch,
  pushCurrentBranch,
  runGit,
  readRepoFile,
  switchBranch,
  normalizeGitProjectPath,
  normalizeCommitMessage,
  parseGitBranch,
  parseGitStatusEntries,
  parseGitStatusLines,
  stageAllChanges,
  stageFile,
  unstageAllChanges,
  unstageFile,
}
