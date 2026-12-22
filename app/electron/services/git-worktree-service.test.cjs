require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { removeTreeSync } = require('../../scripts/build-output.cjs')
const { assertAllowedGitArgs } = require('./git-service.cjs')
const {
  apelidoDe,
  avisoDeCaminho,
  createWorktree,
  getWorktreeDiff,
  getWorktreeStatus,
  inspectWorktree,
  mergeWorktree,
  removeWorktree,
} = require('./git-worktree-service.cjs')

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const escrever = (pasta, nome, texto) => {
  fs.mkdirSync(path.dirname(path.join(pasta, nome)), { recursive: true })
  fs.writeFileSync(path.join(pasta, nome), texto)
}
const ler = (pasta, nome) => fs.readFileSync(path.join(pasta, nome), 'utf8').replace(/\r\n/g, '\n')
const commitar = (pasta, mensagem) => {
  git(pasta, 'add', '--all')
  git(pasta, 'commit', '-m', mensagem)
}

/** Repositório de verdade, com um commit em `main`; a pasta irmã `.wt` nasce ao lado. */
function repositorio(t) {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-')))
  t.after(() => removeTreeSync(base))
  // Acento e espaço no caminho, como o de quem usa o app em português.
  const repo = path.join(base, 'projeto ação')
  fs.mkdirSync(repo)
  git(repo, 'init', '--initial-branch=main')
  git(repo, 'config', 'user.name', 'Teste')
  git(repo, 'config', 'user.email', 'teste@example.invalid')
  git(repo, 'config', 'core.autocrlf', 'false')
  escrever(repo, 'a.txt', 'original\n')
  commitar(repo, 'inicial')
  return repo
}

const abrir = (repo, name, base = 'head') => createWorktree({ projectPath: repo, name, base })

test('a lista de comandos aceita só as formas de worktree que o app usa', () => {
  const pasta = path.join(os.tmpdir(), 'projeto.wt', 'x')
  const aceitas = [
    ['rev-parse', '--git-common-dir'],
    ['worktree', 'list', '--porcelain'],
    ['worktree', 'add', '-b', 'felixo/x', pasta, 'main'],
    ['worktree', 'remove', pasta],
    ['worktree', 'remove', '--force', pasta],
    ['branch', '-D', 'felixo/x'],
    ['merge', '--ff-only', 'felixo/x'],
    ['rev-list', '--count', 'main..felixo/x'],
    ['rev-list', '--count', 'felixo/x', '--not', 'main', '--remotes'],
    ['diff', '--merge-base', '--unified=3', 'main'],
  ]
  for (const args of aceitas) assert.doesNotThrow(() => assertAllowedGitArgs(args), args.join(' '))

  const recusadas = [
    ['rev-parse', '--show-toplevel'],
    ['worktree', 'prune'],
    ['worktree', 'add', pasta],
    ['worktree', 'add', '-b', 'outra', pasta, 'main'],
    ['worktree', 'add', '-b', 'felixo/x', 'relativa', 'main'],
    ['worktree', 'add', '-b', 'felixo/x', path.join(os.tmpdir(), 'projeto'), 'main'],
    ['worktree', 'add', '-b', 'felixo/x', pasta, '--force'],
    ['worktree', 'add', '-b', 'felixo/x', path.join(pasta, '..', '..', 'projeto'), 'main'],
    ['worktree', 'remove', path.join(os.tmpdir(), 'projeto')],
    ['worktree', 'remove', '--force', '.'],
    ['branch', '-D', 'main'],
    ['merge', '--ff-only', 'main'],
    ['merge', 'felixo/x'],
    ['rev-list', '--count', 'main..outra'],
    ['rev-list', '--count', '--all'],
    ['diff', '--merge-base', '--unified=3', '--output=x'],
  ]
  for (const args of recusadas) assert.throws(() => assertAllowedGitArgs(args), args.join(' '))
})

test('o apelido vira nome curto de pasta e de branch', () => {
  assert.equal(apelidoDe('Claude · Correção do login!'), 'claude-correcao-do-login')
  assert.equal(apelidoDe('---'), 'agente')
  assert.equal(apelidoDe('x'.repeat(40)).length, 24)
})

test('duas criações ao mesmo tempo não disputam o apelido', async (t) => {
  const repo = repositorio(t)
  const [um, dois] = await Promise.all([abrir(repo, 'x'), abrir(repo, 'x')])
  assert.deepEqual([um.branch, dois.branch], ['felixo/x', 'felixo/x-2'])
})

test('dois agentes isolados editam o mesmo arquivo sem se ver, e o checkout principal espera o Juntar', async (t) => {
  const repo = repositorio(t)
  const um = await abrir(repo, 'claude')
  const dois = await abrir(repo, 'claude')

  assert.equal(um.branch, 'felixo/claude')
  assert.equal(dois.branch, 'felixo/claude-2')
  assert.equal(um.path, path.join(`${repo}.wt`, 'claude'))
  assert.equal(um.repoRoot, repo)
  assert.equal(um.baseBranch, 'main')

  escrever(um.path, 'a.txt', 'do primeiro\n')
  escrever(dois.path, 'a.txt', 'do segundo\n')
  escrever(um.path, 'novo.txt', 'novo\n')
  assert.equal(ler(um.path, 'a.txt'), 'do primeiro\n')
  assert.equal(ler(dois.path, 'a.txt'), 'do segundo\n')
  assert.equal(ler(repo, 'a.txt'), 'original\n')
  assert.equal(git(repo, 'status', '--porcelain'), '', 'a pasta .wt fica fora do repositório')

  assert.deepEqual(await getWorktreeStatus(um), { exists: true, changes: 2, ahead: 0 })
  const antes = await getWorktreeDiff(um)
  assert.match(antes.diff, /\+do primeiro/)
  assert.deepEqual(antes.untracked, ['novo.txt'])

  await assert.rejects(mergeWorktree(um), /Nada para juntar/)
  commitar(um.path, 'primeiro')
  commitar(dois.path, 'segundo')
  assert.deepEqual(await getWorktreeStatus(um), { exists: true, changes: 0, ahead: 1 })

  assert.deepEqual(await mergeWorktree(um), { commits: 1 })
  assert.equal(ler(repo, 'a.txt'), 'do primeiro\n')
  // A origem andou: a segunda pede merge, que é trabalho para o terminal.
  await assert.rejects(mergeWorktree(dois), /git merge felixo\/claude-2/)
  assert.equal(ler(repo, 'a.txt'), 'do primeiro\n')

  git(repo, 'switch', '-c', 'outra')
  await assert.rejects(mergeWorktree(um), /está na branch "main"/)
})

test('a partir da branch padrão, mesmo com o checkout em outra', async (t) => {
  const repo = repositorio(t)
  git(repo, 'switch', '-c', 'tarefa')
  escrever(repo, 'so-na-tarefa.txt', 'x')
  commitar(repo, 'tarefa')

  const info = await inspectWorktree({ projectPath: repo, name: 'Ajuste' })
  assert.equal(info.currentBranch, 'tarefa')
  assert.equal(info.defaultBranch, 'main')
  const worktree = await abrir(repo, 'Ajuste', 'default')
  assert.equal(worktree.baseBranch, 'main')
  assert.equal(fs.existsSync(path.join(worktree.path, 'so-na-tarefa.txt')), false)
  // Worktree escolhida como projeto continua contando no repositório principal.
  assert.equal((await inspectWorktree({ projectPath: worktree.path, name: 'b' })).repoRoot, repo)
})

test('copia só o que o .worktreeinclude lista e o git ignora', async (t) => {
  const repo = repositorio(t)
  escrever(repo, '.gitignore', '.env\nsegredos/\nnode_modules/\noutro.log\n')
  escrever(repo, '.worktreeinclude', '.env\nsegredos/\nrascunho.txt\n')
  commitar(repo, 'ignorados')
  escrever(repo, '.env', 'CHAVE=de-mentira\n')
  escrever(repo, 'segredos/a.json', '{}')
  escrever(repo, 'outro.log', 'não listado')
  escrever(repo, 'rascunho.txt', 'listado, mas não ignorado')
  escrever(repo, 'node_modules/pacote/.env', 'x')

  const worktree = await abrir(repo, 'com-env')

  assert.deepEqual([...worktree.copied].sort(), ['.env', 'segredos/a.json'])
  assert.equal(ler(worktree.path, '.env'), 'CHAVE=de-mentira\n')
  assert.equal(fs.existsSync(path.join(worktree.path, 'outro.log')), false)
  assert.equal(fs.existsSync(path.join(worktree.path, 'rascunho.txt')), false)
  assert.equal((await getWorktreeStatus(worktree)).changes, 0, 'cópia ignorada não suja a worktree')
})

test('descartar recusa trabalho não salvo e terminal aberto; limpa, apaga pasta e branch', async (t) => {
  const repo = repositorio(t)
  const worktree = await abrir(repo, 'x')

  escrever(worktree.path, 'a.txt', 'pela metade\n')
  const suja = await removeWorktree(worktree)
  assert.equal(suja.reason, 'dirty')
  assert.match(suja.message, /1 alteração\(ões\) por commitar/)

  commitar(worktree.path, 'so aqui')
  const soAqui = await removeWorktree(worktree)
  assert.match(soAqui.message, /1 commit\(s\) que só existem nela/)

  const aberta = await removeWorktree(worktree, { force: true, liveCwds: [path.join(worktree.path, 'sub')] })
  assert.equal(aberta.reason, 'live')
  assert.equal(fs.existsSync(worktree.path), true)

  await mergeWorktree(worktree)
  assert.deepEqual(await removeWorktree(worktree, { liveCwds: [repo] }), { removed: true })
  assert.equal(fs.existsSync(worktree.path), false)
  assert.equal(fs.existsSync(`${repo}.wt`), false)
  assert.equal(git(repo, 'branch', '--list', 'felixo/*'), '')
  assert.deepEqual(await getWorktreeStatus(worktree), { exists: false })
})

test('com confirmação descarta a suja; pasta apagada por fora também se limpa', async (t) => {
  const repo = repositorio(t)
  const suja = await abrir(repo, 'suja')
  escrever(suja.path, 'novo.txt', 'x')
  assert.deepEqual(await removeWorktree(suja, { force: true }), { removed: true })

  const sumida = await abrir(repo, 'sumida')
  removeTreeSync(sumida.path)
  assert.deepEqual(await getWorktreeStatus(sumida), { exists: false })
  assert.deepEqual(await removeWorktree(sumida), { removed: true })
  assert.equal(git(repo, 'worktree', 'list').trim().split('\n').length, 1)
})

test('o que vem da interface fora do padrão não apaga nada', async (t) => {
  const repo = repositorio(t)
  const worktree = await abrir(repo, 'x')
  for (const troca of [{ path: repo }, { branch: 'main' }, { path: path.join(os.tmpdir(), 'alheio.wt', 'x') }]) {
    await assert.rejects(removeWorktree({ ...worktree, ...troca }, { force: true }), /Worktree inválida/)
  }
  // Pasta no lugar certo que o git não conhece.
  const intrusa = path.join(`${repo}.wt`, 'intrusa')
  escrever(intrusa, 'meu.txt', 'x')
  await assert.rejects(removeWorktree({ ...worktree, path: intrusa }, { force: true }), /nada foi apagado/)
  assert.equal(fs.existsSync(path.join(intrusa, 'meu.txt')), true)
})

test('no Windows o caminho longo avisa acima de 200, antes de o node-pty falhar', async (t) => {
  assert.equal(avisoDeCaminho('x'.repeat(200), 'win32'), '')
  assert.match(avisoDeCaminho('x'.repeat(201), 'win32'), /perto do limite do Windows/)
  assert.match(avisoDeCaminho('x'.repeat(260), 'win32'), /não abre terminal/)

  const repo = repositorio(t)
  const longo = path.join(path.dirname(repo), 'p'.repeat(Math.max(1, 185 - path.dirname(repo).length)))
  fs.renameSync(repo, longo)

  const info = await inspectWorktree({ projectPath: longo, name: 'agente-com-nome-comprido' }, { platform: 'win32' })
  assert.ok(info.path.length > 200, String(info.path.length))
  assert.match(info.warning, /Windows/)
  assert.equal((await inspectWorktree({ projectPath: longo, name: 'x' }, { platform: 'linux' })).warning, '')
})
