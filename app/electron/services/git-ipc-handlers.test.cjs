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

test('push e pull com a conta global deslogada falham com a mensagem, sem rodar git', async () => {
  const handlers = registrar({ getGitEnv: () => ({ ok: false, message: 'Entre na conta do GitHub.' }) })
  for (const canal of ['git:push', 'git:pull']) {
    const resposta = await handlers.get(canal)({}, { projectPath: 'Z:/nao-existe' })
    assert.deepEqual(resposta, { ok: false, message: 'Entre na conta do GitHub.' })
  }
})
