require('../../scripts/test-support/pasta-do-teste.cjs')
const test = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { removeTreeSync } = require('../../scripts/build-output.cjs')

/** Registra os handlers com um `ipcMain` de mentira e devolve o mapa canal -> função. */
function registrar(dependencias) {
  const handlers = new Map()
  const original = Module._load
  Module._load = function (request, ...rest) {
    if (request === 'electron') return { ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) } }
    return original.call(this, request, ...rest)
  }
  try {
    delete require.cache[require.resolve('./git-ipc-handlers.cjs')]
    require('./git-ipc-handlers.cjs').registerGitIpcHandlers(dependencias)
  } finally {
    Module._load = original
  }
  return handlers
}

test('worktree pelos canais: cria, e o descarte recusa a pasta com terminal vivo mesmo com force', async (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'wt-ipc-')))
  t.after(() => removeTreeSync(base))
  const repo = path.join(base, 'projeto')
  fs.mkdirSync(repo)
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'ignore' })
  git('init', '--initial-branch=main')
  git('-c', 'user.name=Teste', '-c', 'user.email=teste@example.invalid', 'commit', '--allow-empty', '-m', 'inicial')

  const vivas = []
  const handlers = registrar({ listLiveSessions: () => vivas })
  const chamar = (canal, params) => handlers.get(canal)({}, params)

  const criada = await chamar('git:worktree-create', { projectPath: repo, name: 'x', base: 'head' })
  assert.equal(criada.ok, true, criada.message)
  const worktree = { repoRoot: criada.repoRoot, path: criada.path, branch: criada.branch, baseBranch: criada.baseBranch }
  vivas.push({ cwd: criada.path })
  assert.equal((await chamar('git:worktree-remove', { worktree, force: true })).reason, 'live')
  vivas.length = 0
  assert.equal((await chamar('git:worktree-remove', { worktree })).removed, true)
  assert.deepEqual(await chamar('git:worktree-remove', { worktree: null }), { ok: false, message: 'Worktree inválida.' })
})

test('push, pull e fetch com a conta global deslogada falham com a mensagem, sem rodar git', async () => {
  const handlers = registrar({ getGitEnv: () => ({ ok: false, message: 'Entre na conta do GitHub.' }) })
  for (const canal of ['git:push', 'git:pull', 'git:fetch']) {
    const resposta = await handlers.get(canal)({}, { projectPath: 'Z:/nao-existe' })
    assert.deepEqual(resposta, { ok: false, message: 'Entre na conta do GitHub.' })
  }
})

test('erro e saida do git chegam a tela sem segredo', async (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-ipc-segredo-')))
  t.after(() => removeTreeSync(base))
  const local = path.join(base, 'local')
  fs.mkdirSync(local)
  const git = (...args) => execFileSync('git', args, { cwd: local, stdio: 'ignore' })
  execFileSync('git', ['init', '--bare', path.join(base, 'remoto.git')], { stdio: 'ignore' })
  git('init', '--initial-branch=main')
  git('config', 'user.name', 'Teste')
  git('config', 'user.email', 'teste@example.invalid')
  git('commit', '--allow-empty', '-m', 'inicial')
  git('remote', 'add', 'origin', path.join(base, 'remoto.git'))
  // O git ja tira a senha da URL que ele mesmo escreve; o que um hook (ou o servidor) devolve passa inteiro.
  const token = `ghp_${'a1B2'.repeat(9)}`
  const hook = path.join(local, '.git', 'hooks', 'pre-push')
  const escreverHook = (saida) => fs.writeFileSync(hook, `#!/bin/sh\necho "remote: https://x:${token}@host.invalid/r.git" >&2\nexit ${saida}\n`, { mode: 0o755 })
  const handlers = registrar()

  for (const [saida, ok, campo] of [[1, false, 'message'], [0, true, 'output']]) {
    escreverHook(saida)
    const resposta = await handlers.get('git:push')({}, { projectPath: local })
    assert.equal(resposta.ok, ok, resposta.message)
    assert.match(resposta[campo], /host\.invalid/)
    assert.equal(resposta[campo].includes(token), false, resposta[campo])
  }
})

test('git init so numa pasta autorizada', async (t) => {
  const base = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'git-ipc-init-')))
  t.after(() => removeTreeSync(base))

  const semAutorizacao = registrar()
  assert.equal((await semAutorizacao.get('git:init')({}, { projectPath: base })).ok, false)
  assert.equal(fs.existsSync(path.join(base, '.git')), false)

  const handlers = registrar({ authorizeDirectory: (pasta) => pasta })
  assert.deepEqual(await handlers.get('git:resolve-folder')({}, { folderPath: base }), { ok: true, root: null })
  const resposta = await handlers.get('git:init')({}, { projectPath: base })
  assert.equal(resposta.ok, true, resposta.message)
  assert.ok(fs.existsSync(path.join(base, '.git')))
})

test('pedido sem os campos obrigatorios e recusado sem tocar no git', async () => {
  const handlers = registrar()
  for (const [canal, params] of [['git:get-commit', { projectPath: 'x' }], ['git:create-branch', { projectPath: 'x', branch: 7 }], ['git:init', null]]) {
    assert.deepEqual(await handlers.get(canal)({}, params), { ok: false, message: 'Pedido do Git invalido.' })
  }
})
