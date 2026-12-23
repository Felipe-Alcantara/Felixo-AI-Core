require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const fsp = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const {
  assertAllowedGitArgs,
  assertSafeBranchName,
  commitSelectedFiles,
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
  listRepoFiles,
  normalizeCommitMessage,
  parseBranchTracking,
  assertSafeRepoRelativePath,
  parseGitStatusEntries,
  parseGitStatusLines,
  pullCurrentBranch,
  pushCurrentBranch,
  readRepoFile,
} = require('./git-service.cjs')

// Lixeira de mentira: guarda o que recebeu (o app usa `shell.trashItem`).
const lixeira = []
async function jogarFora(alvo) {
  lixeira.push(alvo)
  fsp.unlinkSync(alvo)
}

test('parseBranchTracking le upstream e distancia do cabecalho do porcelain', () => {
  assert.deepEqual(parseBranchTracking(['## main...origin/main [ahead 2, behind 1]']), {
    upstream: 'origin/main',
    ahead: 2,
    behind: 1,
  })
  assert.deepEqual(parseBranchTracking(['## feature']), { upstream: null, ahead: 0, behind: 0 })
})

test('assertSafeBranchName recusa o que viraria opcao ou ref invalida', () => {
  assert.equal(assertSafeBranchName('feature/login-2'), 'feature/login-2')
  for (const ruim of ['-x', '--force', 'a..b', 'a b', 'x/', 'x.lock', 'feat@{1}', 'a~1', 'a^', 'a:b']) {
    assert.throws(() => assertSafeBranchName(ruim), /invalido/, ruim)
  }
})

test('a allowlist de rede e branch aceita so as formas fixas', () => {
  assert.doesNotThrow(() => assertAllowedGitArgs(['push']))
  assert.doesNotThrow(() => assertAllowedGitArgs(['pull', '--ff-only']))
  assert.doesNotThrow(() => assertAllowedGitArgs(['switch', 'main']))
  assert.doesNotThrow(() => assertAllowedGitArgs(['push', '--set-upstream', 'origin', 'main']))
  assert.throws(() => assertAllowedGitArgs(['push', '--force']), /nao permitido/)
  assert.throws(() => assertAllowedGitArgs(['pull']), /nao permitido/)
  assert.doesNotThrow(() => assertAllowedGitArgs(['switch', '-c', 'nova']))
  assert.throws(() => assertAllowedGitArgs(['switch', '-C', 'main']), /nao permitido/)
  assert.throws(() => assertAllowedGitArgs(['switch', '-c', '--force']), /invalido/)
  assert.throws(() => assertAllowedGitArgs(['switch', '--detach']), /invalido/)
})

test('descartar nunca aceita a raiz inteira como caminho', () => {
  assert.doesNotThrow(() => assertAllowedGitArgs(['ls-files', '--others', '--exclude-standard', '--', 'novo.txt']))
  assert.doesNotThrow(() => assertAllowedGitArgs(['restore', '--staged', '--worktree', '--', 'a.ts']))
  assert.throws(() => assertAllowedGitArgs(['ls-files', '--others', '--exclude-standard', '--', '.']), /invalido/)
  // Apagar pelo git não é mais permitido: arquivo novo vai para a lixeira.
  assert.throws(() => assertAllowedGitArgs(['clean', '-f', '--', 'x']), /nao permitido/)
  assert.throws(() => assertSafeRepoRelativePath('.'), /invalido/)
})

test('parses git status lines without empty output', () => {
  assert.deepEqual(
    parseGitStatusLines('## main...origin/main\n M app/src/App.tsx\n\n?? docs/x.md\n'),
    ['## main...origin/main', ' M app/src/App.tsx', '?? docs/x.md'],
  )
})

test('upstream apagado no remoto volta a ser branch por publicar', () => {
  assert.equal(parseBranchTracking(['## feature...origin/feature [gone]']).upstream, null)
})

test('allows only safe git command shapes used by Code panel', () => {
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['status', '--short', '--branch']),
  )
  assert.doesNotThrow(() => assertAllowedGitArgs(['diff', '--stat']))
  assert.doesNotThrow(() => assertAllowedGitArgs(['add', '--all']))
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['ls-files', '--cached', '--others', '--exclude-standard', '-z']),
  )
  // Sem --exclude-standard a mesma listagem despejaria node_modules inteiro:
  // a forma aceita e uma so, nao o comando com qualquer combinacao de flags.
  assert.throws(
    () => assertAllowedGitArgs(['ls-files', '--cached', '--others', '-z']),
    /nao permitido/,
  )
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['restore', '--staged', '--', '.']),
  )
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['commit', '-m', 'feat: update docs']),
  )
  assert.throws(
    () => assertAllowedGitArgs(['reset', '--hard']),
    /nao permitido/,
  )
})

test('normalizes commit messages to a single safe line', () => {
  assert.equal(normalizeCommitMessage('  feat:   update docs  '), 'feat: update docs')
  assert.throws(() => normalizeCommitMessage(''), /Informe uma mensagem/)
  assert.throws(() => normalizeCommitMessage('feat: one\nbody'), /apenas uma linha/)
  assert.throws(() => normalizeCommitMessage('x'.repeat(201)), /ate 200/)
})

test('parseGitStatusEntries separa indice de arvore de trabalho', () => {
  const entradas = parseGitStatusEntries([
    '## main...origin/main',
    ' M src/editado.ts',
    'M  src/no-stage.ts',
    'MM src/nos-dois.ts',
    '?? src/novo.ts',
    'R  src/velho.ts -> src/novo-nome.ts',
    'D  src/removido.ts',
  ])

  const porCaminho = new Map(entradas.map((item) => [item.path, item]))

  // O cabecalho de branch nao e um arquivo.
  assert.equal(entradas.length, 6)

  assert.deepEqual(
    { staged: porCaminho.get('src/editado.ts').staged, unstaged: porCaminho.get('src/editado.ts').unstaged },
    { staged: false, unstaged: true },
  )
  assert.deepEqual(
    { staged: porCaminho.get('src/no-stage.ts').staged, unstaged: porCaminho.get('src/no-stage.ts').unstaged },
    { staged: true, unstaged: false },
  )
  // O caso que a lista antiga escondia: editado depois de adicionado, entao
  // aparece nos dois lados e precisa de duas linhas na interface.
  assert.deepEqual(
    { staged: porCaminho.get('src/nos-dois.ts').staged, unstaged: porCaminho.get('src/nos-dois.ts').unstaged },
    { staged: true, unstaged: true },
  )

  const novo = porCaminho.get('src/novo.ts')
  assert.equal(novo.untracked, true)
  // Untracked nao e "staged" nem "unstaged": nao ha versao anterior com que
  // comparar, e tratar como modificacao pediria um diff que nao existe.
  assert.equal(novo.staged, false)
  assert.equal(novo.unstaged, false)

  const renomeado = porCaminho.get('src/novo-nome.ts')
  assert.equal(renomeado.originalPath, 'src/velho.ts')
  assert.equal(renomeado.staged, true)

  assert.equal(porCaminho.get('src/removido.ts').index, 'D')
})

test('parseGitStatusEntries desfaz o escape de caminho com acento', () => {
  // Com core.quotePath ligado (o padrao) o git entrega o caminho escapado em
  // octal. Sem desfazer, a interface mostraria "configura\303\247\303\243o.ts".
  const [entrada] = parseGitStatusEntries([
    ' M "src/configura\303\247\303\243o.ts"',
  ])

  assert.equal(entrada.path, 'src/configuração.ts')
})

test('assertSafeRepoRelativePath recusa tudo que sai do repositorio ou vira opcao', () => {
  assert.equal(assertSafeRepoRelativePath('src/app.ts'), 'src/app.ts')
  assert.equal(assertSafeRepoRelativePath('src/../src/app.ts'), 'src/app.ts')

  for (const invalido of ['', '   ', '../fora.txt', '/etc/passwd', 'C:/Windows/x']) {
    assert.throws(() => assertSafeRepoRelativePath(invalido), /invalido|relativo|fora do reposit/)
  }

  // Um caminho que comeca com hifen viraria opcao do git se o `--` sumisse.
  assert.throws(() => assertSafeRepoRelativePath('--upload-pack=rm -rf /'), /invalido/)
  assert.throws(() => assertSafeRepoRelativePath(`a${String.fromCharCode(0)}b`), /invalido/)
  assert.throws(() => assertSafeRepoRelativePath(null), /invalido/)
})

test('a allowlist aceita as formas por arquivo e continua recusando o resto', () => {
  const diff = ['diff', '--no-color', '--no-ext-diff', '--unified=3']
  assert.doesNotThrow(() => assertAllowedGitArgs(['restore', '--staged', '--', 'src/app.ts']))
  assert.doesNotThrow(() => assertAllowedGitArgs([...diff, 'HEAD', '--', 'src/app.ts']))
  assert.doesNotThrow(() => assertAllowedGitArgs([...diff, 'HEAD', '--', 'src/velho.ts', 'src/app.ts']))
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['diff', '--no-index', '--no-color', '--no-ext-diff', '--unified=3', '--', '/dev/null', 'src/novo.ts']),
  )
  assert.doesNotThrow(() =>
    assertAllowedGitArgs(['status', '--short', '--branch', '--untracked-files=all']),
  )

  // O caminho variavel nao pode ser porta de entrada para outro comando nem
  // para um arquivo fora do repositorio.
  assert.throws(() => assertAllowedGitArgs(['ls-files', '--others', '--exclude-standard', '--', '../../fora.txt']), /fora do reposit/)
  assert.throws(() => assertAllowedGitArgs(['ls-files', '--others', '--exclude-standard', '--', '--force']), /invalido/)
  assert.throws(() => assertAllowedGitArgs([...diff, 'HEAD', '--', 'a', '../b']), /fora do reposit/)
  assert.throws(() => assertAllowedGitArgs(['push', '--force']), /nao permitido/)
  assert.throws(() => assertAllowedGitArgs(['checkout', '--', 'src/app.ts']), /nao permitido/)
  assert.throws(() => assertAllowedGitArgs(['clean', '-fd']), /nao permitido/)
  // Commit nao leva flag nenhuma alem da mensagem e dos caminhos pelo stdin.
  assert.throws(() => assertAllowedGitArgs(['commit', '-m', 'x', '--amend']), /nao permitido/)
  assert.throws(() => assertAllowedGitArgs(['commit', '-m', 'x', '--no-verify']), /nao permitido/)
  // No `show` so o hash e os caminhos variam.
  const show = ['show', '--diff-merges=first-parent', '--format=', '--name-status', '-z', '-M']
  assert.doesNotThrow(() => assertAllowedGitArgs([...show, 'abc1234', '--']))
  assert.throws(() => assertAllowedGitArgs([...show, '--output=x', '--']), /invalido/i)
  assert.throws(() => assertAllowedGitArgs(['show', 'HEAD:.env']), /nao permitido/)
})

/** Repositorio de teste com identidade propria e um commit inicial (a nao ser que peçam sem). */
function repositorio({ commit = true } = {}) {
  const repo = fsp.realpathSync.native(fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-git-sc-')))
  const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  const escrever = (nome, texto) => {
    fsp.mkdirSync(path.dirname(path.join(repo, nome)), { recursive: true })
    fsp.writeFileSync(path.join(repo, nome), texto)
  }
  git('init', '-q', '-b', 'main')
  git('config', 'user.email', 't@t.dev')
  git('config', 'user.name', 'Teste')
  git('config', 'core.autocrlf', 'false')
  if (commit) {
    for (const [nome, texto] of [['a.txt', 'um\n'], ['b.txt', 'dois\n'], ['velho.txt', 'igual\nigual\nigual\n']]) escrever(nome, texto)
    git('add', '.')
    git('commit', '-qm', 'inicial')
  }
  return { repo, git, escrever, status: () => git('status', '--short', '--untracked-files=all').split('\n').filter(Boolean).sort() }
}

test('commit so dos marcados: o resto continua como estava, inclusive o que ja estava no stage', async () => {
  const { repo, git, escrever, status } = repositorio()
  escrever('a.txt', 'um\nmudou\n')
  escrever('b.txt', 'dois\nfora do commit\n')
  git('add', 'b.txt')
  git('mv', 'velho.txt', 'renomeado.txt')
  escrever('pasta/novo com espaço.txt', 'novo\n')

  const { summary } = await commitSelectedFiles(repo, {
    title: 'feat: marcados',
    description: 'linha um\r\nlinha dois',
    files: ['a.txt', 'renomeado.txt', 'pasta/novo com espaço.txt'],
  })

  assert.equal(git('log', '-1', '--format=%s|%b').trim(), 'feat: marcados|linha um\nlinha dois')
  assert.deepEqual(git('-c', 'core.quotePath=false', 'show', '--name-status', '--format=', '-M', 'HEAD').split('\n').filter(Boolean).sort(), [
    'A\tpasta/novo com espaço.txt',
    'M\ta.txt',
    'R100\tvelho.txt\trenomeado.txt',
  ])
  assert.deepEqual(status(), ['M  b.txt'])
  assert.equal(summary.statusLines.length, 1)
})

test('commit seletivo: nome com colchete nao arrasta outro arquivo', async () => {
  const { repo, escrever, status } = repositorio()
  escrever('[id].txt', 'rota\n')
  escrever('i.txt', 'outro\n')

  await commitSelectedFiles(repo, { title: 'so a rota', files: ['[id].txt'] })

  assert.deepEqual(status(), ['?? i.txt'])
})

test('o modo literal dos caminhos nao vaza para os hooks da pessoa', async () => {
  const { repo, escrever } = repositorio()
  const marca = path.join(repo, '.git', 'vistos.txt')
  // O que um lint-staged faz: filtra por padrao. Em modo literal "*.txt" nao casa com nada e o hook passa sem conferir.
  fsp.writeFileSync(path.join(repo, '.git', 'hooks', 'pre-commit'), "#!/bin/sh\ngit ls-files -- '*.txt' > .git/vistos.txt\n", { mode: 0o755 })
  escrever('a.txt', 'um\nmudou\n')

  await commitSelectedFiles(repo, { title: 'com hook', files: ['a.txt'] })

  assert.match(fsp.readFileSync(marca, 'utf8'), /a\.txt/)
})

test('commit seletivo recusa lista que mudou, lista vazia e arquivo em conflito', async () => {
  const { repo, git, escrever, status } = repositorio()
  escrever('a.txt', 'um\nmeu\n')
  git('add', 'a.txt')
  await assert.rejects(() => commitSelectedFiles(repo, { title: 't', files: [] }), /mudou/)
  // Um dos marcados ja nao tem alteracao: nada de commit pela metade sem aviso.
  await assert.rejects(() => commitSelectedFiles(repo, { title: 't', files: ['a.txt', 'b.txt'] }), /mudou/)
  assert.deepEqual(status(), ['M  a.txt'])

  git('commit', '-qm', 'meu')
  git('switch', '-q', '-c', 'outra', 'HEAD~1')
  escrever('a.txt', 'um\ndeles\n')
  git('commit', '-qam', 'deles')
  assert.throws(() => git('merge', '-q', 'main'))
  await assert.rejects(() => commitSelectedFiles(repo, { title: 't', files: ['a.txt'] }), /conflito/)
  assert.deepEqual(status(), ['UU a.txt'])
})

test('commit seletivo: adicionado e apagado nao vira commit do stage inteiro', async () => {
  const { repo, git, escrever, status } = repositorio()
  escrever('b.txt', 'preparado, mas desmarcado\n')
  git('add', 'b.txt')
  escrever('some.txt', 'x\n')
  git('add', 'some.txt')
  fsp.unlinkSync(path.join(repo, 'some.txt'))

  await assert.rejects(() => commitSelectedFiles(repo, { title: 't', files: ['some.txt'] }), /nao tem o que commitar/)

  assert.equal(git('log', '--format=%s').trim(), 'inicial')
  assert.ok(status().includes('M  b.txt'))
})

test('merge em andamento e resolvido: o commit fecha o merge', async () => {
  const { repo, git, escrever } = repositorio()
  git('switch', '-q', '-c', 'outra')
  escrever('b.txt', 'da outra\n')
  git('commit', '-qam', 'outra')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-commit', '--no-ff', 'outra')
  assert.equal((await getGitProjectSummary(repo)).merging, true)

  await commitSelectedFiles(repo, { title: 'junta a outra', files: ['b.txt'] })

  assert.equal(git('log', '-1', '--format=%P').trim().split(' ').length, 2)
})

test('pasta sem git: acha a raiz de cima, e o init so roda fora de repositorio', async () => {
  const solta = fsp.realpathSync.native(fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-git-solta-')))
  assert.equal(findRepositoryRoot(solta), null)
  fsp.writeFileSync(path.join(solta, 'leia.txt'), 'oi\n')

  const summary = await initRepository(solta)

  assert.equal(findRepositoryRoot(solta), solta)
  // Sem commit nenhum o painel tem de abrir: branch com nome, historico vazio e diff do arquivo novo.
  assert.ok(summary.branch && !summary.branch.includes(' '), summary.branch)
  assert.deepEqual(summary.statusLines, ['?? leia.txt'])
  assert.deepEqual((await getCommitLog(solta)).commits, [])
  assert.match((await getFileDiff(solta, 'leia.txt', { untracked: true })).diff, /\+oi/)

  const dentro = path.join(solta, 'sub')
  fsp.mkdirSync(dentro)
  assert.equal(findRepositoryRoot(dentro), solta)
  await assert.rejects(() => initRepository(dentro), /ja esta num repositorio/)
  assert.equal(fsp.existsSync(path.join(dentro, '.git')), false)
})

test('primeiro commit e descarte em repositorio sem commit', async () => {
  const { repo, git, escrever } = repositorio({ commit: false })
  escrever('fica.txt', 'fica\n')
  escrever('sai.txt', 'sai\n')
  git('add', '.')

  await discardFileChanges(repo, 'sai.txt', { trash: jogarFora })
  assert.equal(fsp.existsSync(path.join(repo, 'sai.txt')), false)

  await commitSelectedFiles(repo, { title: 'primeiro', files: ['fica.txt'] })
  assert.equal(git('log', '--format=%s').trim(), 'primeiro')
})

test('cria a branch a partir da atual, levando o que nao foi commitado', async () => {
  const { repo, escrever, status } = repositorio()
  escrever('a.txt', 'um\nvai junto\n')

  const { summary } = await createBranch(repo, 'feat/nova')

  assert.equal(summary.branch, 'feat/nova')
  assert.deepEqual(status(), [' M a.txt'])
  await assert.rejects(() => createBranch(repo, 'main'), /already exists/)
})

test('historico: corpo do commit, arquivos dele e o diff de um arquivo, tambem no commit de merge', async () => {
  const { repo, git, escrever } = repositorio()
  escrever('a.txt', 'um\nsegunda linha\n')
  git('mv', 'velho.txt', 'renomeado.txt')
  git('add', 'a.txt')
  git('commit', '-qm', 'feat: muda', '-m', 'porque sim')

  const [commit] = (await getCommitLog(repo)).commits
  assert.equal(commit.body, 'porque sim')
  assert.deepEqual((await getCommitFiles(repo, commit.hash)).files, [
    { status: 'M', originalPath: null, path: 'a.txt' },
    { status: 'R', originalPath: 'velho.txt', path: 'renomeado.txt' },
  ])
  assert.match((await getCommitFileDiff(repo, commit.hash, 'a.txt')).diff.diff, /\+segunda linha/)
  assert.match((await getCommitFileDiff(repo, commit.hash, 'renomeado.txt', 'velho.txt')).diff.diff, /rename from velho\.txt/)

  git('switch', '-q', '-c', 'lado', 'HEAD~1')
  escrever('c.txt', 'do lado\n')
  git('add', '.')
  git('commit', '-qm', 'lado')
  git('switch', '-q', 'main')
  git('merge', '-q', '--no-ff', '-m', 'junta', 'lado')
  const merge = git('rev-parse', 'HEAD').trim()

  assert.deepEqual((await getCommitFiles(repo, merge)).files, [{ status: 'A', originalPath: null, path: 'c.txt' }])
  await assert.rejects(() => getCommitFiles(repo, '--output=x'), /invalido/)
})

test('diff das alteracoes junta stage e arvore; acima do limite avisa em vez de falhar', async () => {
  const { repo, git, escrever } = repositorio()
  escrever('a.txt', 'um\nno stage\n')
  git('add', 'a.txt')
  escrever('a.txt', 'um\nno stage\nsolta\n')
  const { diff } = await getFileDiff(repo, 'a.txt')
  assert.match(diff, /\+no stage\n\+solta/)

  escrever('b.txt', 'linha grande demais\n'.repeat(80_000))
  assert.deepEqual(await getFileDiff(repo, 'b.txt'), { path: 'b.txt', untracked: false, diff: '', tooLarge: true })
})

test('descartar renomeacao devolve o nome antigo e tira o novo', async () => {
  const { repo, git, status } = repositorio()
  git('mv', 'velho.txt', 'renomeado.txt')

  await discardFileChanges(repo, 'renomeado.txt', { originalPath: 'velho.txt', trash: jogarFora })

  assert.deepEqual(status(), [])
  assert.ok(fsp.existsSync(path.join(repo, 'velho.txt')))
  assert.equal(fsp.existsSync(path.join(repo, 'renomeado.txt')), false)
})

test('descartar um arquivo com colchete no nome nao apaga o vizinho', async () => {
  const { repo, escrever } = repositorio()
  escrever('[id].txt', 'rota\n')
  escrever('i.txt', 'outro\n')

  await discardFileChanges(repo, '[id].txt', { untracked: true, trash: jogarFora })

  assert.equal(fsp.existsSync(path.join(repo, '[id].txt')), false)
  assert.ok(fsp.existsSync(path.join(repo, 'i.txt')))
})

test('arquivo novo descartado vai para a lixeira, e nada é apagado sem ela', async () => {
  const { repo, escrever } = repositorio()
  escrever('novo.txt', 'trabalho\n')
  escrever('leia.txt', 'versionado\n')
  execFileSync('git', ['add', 'leia.txt'], { cwd: repo })
  execFileSync('git', ['commit', '-qm', 'base'], { cwd: repo })

  await assert.rejects(discardFileChanges(repo, 'novo.txt', { untracked: true }), /lixeira|recycle bin/i)
  assert.ok(fsp.existsSync(path.join(repo, 'novo.txt')))

  lixeira.length = 0
  await discardFileChanges(repo, 'novo.txt', { untracked: true, trash: jogarFora })
  assert.deepEqual(lixeira, [path.join(repo, 'novo.txt')])

  // Arquivo versionado marcado por engano como novo não vai para a lixeira.
  await discardFileChanges(repo, 'leia.txt', { untracked: true, trash: jogarFora })
  assert.deepEqual(lixeira, [path.join(repo, 'novo.txt')])
  assert.ok(fsp.existsSync(path.join(repo, 'leia.txt')))
})

test('fetch atualiza o que ha para puxar, sem mexer nos arquivos', async () => {
  const origem = repositorio()
  const copia = fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-git-copia-'))
  execFileSync('git', ['clone', '-q', origem.repo, copia])
  origem.escrever('a.txt', 'um\nna origem\n')
  origem.git('commit', '-qam', 'na origem')
  assert.equal((await getGitProjectSummary(copia)).behind, 0)

  const { summary } = await fetchRemote(copia)

  assert.equal(summary.behind, 1)
  assert.equal(summary.hasOrigin, true)
  assert.equal(fsp.readFileSync(path.join(copia, 'a.txt'), 'utf8').replace(/\r/g, ''), 'um\n')

  // Com commit novo dos dois lados o `--ff-only` recusa: o app diz o que fazer, em vez do texto do git.
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.dev', 'commit', '-q', '--allow-empty', '-m', 'so na copia'], { cwd: copia })
  await assert.rejects(() => pullCurrentBranch(copia), /merge ou o rebase no terminal/)
})

test('pasta que sumiu diz isso, sem o erro cru do sistema', () => {
  assert.throws(() => findRepositoryRoot(path.join(os.tmpdir(), 'felixo-nao-existe-mais')), /nao existe mais/)
})

test('listRepoFiles lista o repositorio sem o que o .gitignore exclui', async () => {
  const repo = fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-git-'))
  execFileSync('git', ['init', '--quiet'], { cwd: repo })
  fsp.writeFileSync(path.join(repo, '.gitignore'), 'ignorado/')
  fsp.mkdirSync(path.join(repo, 'src'))
  fsp.mkdirSync(path.join(repo, 'ignorado'))
  fsp.writeFileSync(path.join(repo, 'src', 'app.ts'), 'export const x = 1')
  fsp.writeFileSync(path.join(repo, 'ignorado', 'lixo.txt'), 'nao deve aparecer')

  try {
    const tree = await listRepoFiles(repo)
    assert.ok(tree.files.includes('src/app.ts'))
    assert.ok(tree.files.includes('.gitignore'))
    assert.equal(
      tree.files.some((file) => file.startsWith('ignorado/')),
      false,
    )
    // Sem duplicata: o mesmo caminho sai uma vez por estagio durante conflito.
    assert.equal(new Set(tree.files).size, tree.files.length)
    assert.equal(tree.truncated, false)
    assert.equal(tree.total, tree.files.length)
  } finally {
    fsp.rmSync(repo, { recursive: true, force: true })
  }
})

test('getCommitLog e readRepoFile trabalham sobre um repositorio real', async () => {
  const repo = fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-git-log-'))
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      env: {
        ...process.env,
        GIT_AUTHOR_NAME: 'Teste',
        GIT_AUTHOR_EMAIL: 't@t.dev',
        GIT_COMMITTER_NAME: 'Teste',
        GIT_COMMITTER_EMAIL: 't@t.dev',
      },
    })
  git('init', '--quiet')
  fsp.writeFileSync(path.join(repo, 'a.txt'), 'linha 1')
  fsp.writeFileSync(path.join(repo, 'bin.dat'), Buffer.from([0, 1, 2, 3]))
  git('add', '--all')
  git('commit', '--quiet', '-m', 'feat: primeiro')

  try {
    const { commits } = await getCommitLog(repo)
    assert.equal(commits.length, 1)
    assert.equal(commits[0].subject, 'feat: primeiro')
    assert.equal(commits[0].author, 'Teste')
    assert.match(commits[0].shortHash, /^[0-9a-f]{7,}$/)

    const texto = readRepoFile(repo, 'a.txt')
    assert.equal(texto.content, 'linha 1')
    assert.equal(texto.binary, false)

    assert.equal(readRepoFile(repo, 'bin.dat').binary, true)
    assert.throws(() => readRepoFile(repo, '../fora.txt'), /fora do repositorio/)
    assert.throws(() => readRepoFile(repo, 'nao-existe.txt'), /ENOENT/)
  } finally {
    fsp.rmSync(repo, { recursive: true, force: true })
  }
})

test('listRepoFiles recusa pasta que nao e repositorio', async () => {
  const vazio = fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-sem-git-'))
  try {
    await assert.rejects(() => listRepoFiles(vazio), /repositorio Git/)
  } finally {
    fsp.rmSync(vazio, { recursive: true, force: true })
  }
})

test('push repassa o env recebido ao git (conta global do GitHub)', async () => {
  const raiz = fsp.mkdtempSync(path.join(os.tmpdir(), 'felixo-push-env-'))
  const remoto = path.join(raiz, 'remoto.git')
  const local = path.join(raiz, 'local')
  const marca = path.join(raiz, 'marca.txt')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, stdio: 'pipe' })
  fsp.mkdirSync(local)
  git(raiz, 'init', '--bare', remoto)
  git(local, 'init', '-b', 'main')
  git(local, 'config', 'user.email', 't@t.t')
  git(local, 'config', 'user.name', 't')
  git(local, 'remote', 'add', 'origin', remoto)
  fsp.writeFileSync(path.join(local, 'a.txt'), 'a')
  git(local, 'add', '.')
  git(local, 'commit', '-m', 'a')
  const hook = path.join(local, '.git', 'hooks', 'pre-push')
  fsp.writeFileSync(hook, '#!/bin/sh\nprintf "%s" "$FELIXO_TESTE_ENV" > "$MARCA_TESTE"\n', { mode: 0o755 })

  await pushCurrentBranch(local, { env: { FELIXO_TESTE_ENV: 'conta-global', MARCA_TESTE: marca.split(path.sep).join('/') } })

  assert.equal(fsp.readFileSync(marca, 'utf8'), 'conta-global')
})
