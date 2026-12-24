'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { registerGitCloneIpcHandlers } = require('./git-clone-ipc-handlers.cjs')
const { parseCloneUrl } = require('./git-clone-service.cjs')

test('aceita só https, ssh e git@host:caminho, e tira o nome da pasta', () => {
  for (const [url, name] of [
    ['https://github.com/acme/api.git', 'api'],
    ['https://github.com/acme/.github', '.github'],
    ['https://dev.azure.com/acme/p/_git/api/', 'api'],
    ['ssh://git@github.com/acme/api', 'api'],
    ['ssh://host.local:2222/srv/repos/api.git', 'api'],
    ['git@github.com:acme/api.git', 'api'],
    ['  git@gitlab.com:grupo/sub/api  ', 'api'],
  ]) {
    assert.equal(parseCloneUrl(url).name, name, url)
  }

  for (const url of [
    '',
    null,
    'http://github.com/acme/api',
    'file:///etc/passwd',
    'git://github.com/acme/api',
    'ext::sh -c id',
    'ext::sh',
    'https://github.com/ext::sh',
    '--upload-pack=id',
    '-oProxyCommand=id',
    'C:\\repos\\api',
    '../api',
    'ssh://-oProxyCommand=id/api',
    'ssh://-l@host/api',
    'git@-host:api',
    'git@host:-api',
    'git@host:/api',
    'root@host:api',
    'https://token@github.com/acme/api',
    'https://user:senha@github.com/acme/api',
    'ssh://git:senha@github.com/acme/api',
    'https://github.com/acme/api?token=abc',
    'https://github.com/acme/api with space',
    'https://github.com/acme/%2e%2e',
    'https://github.com/acme/..',
    'https://github.com/acme/a%2Fb',
    'https://github.com/',
  ]) {
    assert.throws(() => parseCloneUrl(url), Error, String(url))
  }
})

function setup({ exec, roots = [], ghPath = '/usr/bin/gh' } = {}) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-clone-'))
  const handlers = new Map()
  const calls = []
  registerGitCloneIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    githubSessions: {
      buildEnvForChoice: (choice) =>
        choice === 'sumida'
          ? { ok: false, message: 'Sessão deslogada.' }
          : { ok: true, patch: choice === 'conta-1' ? { GH_CONFIG_DIR: '/perfil/conta-1' } : null },
    },
    resolveGhPath: async () => ghPath,
    getEnv: () => ({ PATH: 'p', GH_TOKEN: 'segredo-do-ambiente' }),
    authorizeDirectory: (directory) => {
      if (directory !== parent) throw new Error('Diretorio nao autorizado.')
      return directory
    },
    listProjectRoots: () => roots,
    exec: (file, args, options, callback) => {
      calls.push({ file, args, options })
      const result = exec?.({ file, args }) ?? {}
      callback(result.error ?? null, result.stdout ?? '', result.stderr ?? '')
    },
  })
  return { parent, calls, invoke: (channel, params) => handlers.get(channel)({}, params) }
}

test('clona sem shell, com `--` antes da URL, na conta pedida e sem token herdado', async () => {
  const { parent, calls, invoke } = setup()

  const result = await invoke('git:clone', { url: 'https://github.com/acme/api.git', parentDir: parent, accountId: 'conta-1' })

  assert.deepEqual(result, { ok: true, path: path.join(parent, 'api'), name: 'api' })
  const [call] = calls
  assert.equal(call.file, 'git')
  assert.deepEqual(call.args, ['clone', '--', 'https://github.com/acme/api.git', path.join(parent, 'api')])
  assert.equal(call.options.shell, undefined)
  assert.equal(call.options.env.GH_CONFIG_DIR, '/perfil/conta-1')
  assert.equal(call.options.env.GH_TOKEN, undefined)
  assert.equal(call.options.env.GIT_TERMINAL_PROMPT, '0')
  assert.equal(call.options.env.GIT_ALLOW_PROTOCOL, 'https:ssh')
})

test('não roda o git com URL recusada, pasta não autorizada, destino ocupado ou conta indisponível', async () => {
  const { parent, calls, invoke } = setup()
  fs.mkdirSync(path.join(parent, 'ocupada'))
  fs.writeFileSync(path.join(parent, 'ocupada', 'x'), '1')
  fs.writeFileSync(path.join(parent, 'arquivo'), '1')
  fs.mkdirSync(path.join(parent, 'vazia'))
  const url = (name) => `https://github.com/acme/${name}.git`

  for (const params of [
    { url: 'file:///tmp/x', parentDir: parent },
    { url: url('api'), parentDir: os.homedir() },
    { url: url('api'), parentDir: 'relativa' },
    { url: url('api') },
    { url: url('ocupada'), parentDir: parent },
    { url: url('arquivo'), parentDir: parent },
    { url: url('api'), parentDir: parent, accountId: 'sumida' },
  ]) {
    const result = await invoke('git:clone', params)
    assert.equal(result.ok, false, JSON.stringify(params))
    assert.ok(result.message)
  }
  assert.equal(calls.length, 0)
  assert.equal((await invoke('git:clone', { url: url('vazia'), parentDir: parent })).ok, true)

  const preview = await invoke('git:clone-preview', { url: url('ocupada'), parentDir: parent })
  assert.equal(preview.ok, false)
  assert.deepEqual(await invoke('git:clone-preview', { url: url('api'), parentDir: '' }), {
    ok: true,
    name: 'api',
    target: null,
  })
})

test('por SSH o ssh não pergunta nada, a não ser que a pessoa tenha configurado o próprio comando', async () => {
  for (const [configurado, esperado] of [['', 'ssh -o BatchMode=yes'], ['ssh -i chave\n', undefined]]) {
    const { parent, calls, invoke } = setup({
      exec: ({ args }) => (args[0] === 'config' ? { stdout: configurado } : {}),
    })

    await invoke('git:clone', { url: 'git@github.com:acme/api.git', parentDir: parent })

    assert.equal(calls.at(-1).args[0], 'clone')
    assert.equal(calls.at(-1).options.env.GIT_SSH_COMMAND, esperado)
  }
})

test('a falha do git chega legível e sem segredo', async () => {
  const { parent, invoke } = setup({
    exec: () => ({
      error: Object.assign(new Error('Command failed: git clone'), { code: 128 }),
      stderr: "Cloning into 'api'...\nfatal: Authentication failed for 'https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/acme/api/'\n",
    }),
  })

  const result = await invoke('git:clone', { url: 'https://github.com/acme/api', parentDir: parent })

  assert.equal(result.ok, false)
  assert.match(result.message, /Sem acesso/)
  assert.match(result.message, /Authentication failed/)
  assert.doesNotMatch(result.message, /ghp_|Command failed|Cloning into/)
})

test('lista os repositórios da conta pelo gh e os remotos origin dos projetos, sem credencial', async () => {
  const remotes = {
    '/p/api': 'https://x-token:abc@github.com/acme/api.git\n',
    '/p/copia': 'https://github.com/acme/api.git\n',
    '/p/local': '/srv/repos/local\n',
  }
  const { calls, invoke } = setup({
    roots: ['/p/api', '/p/copia', '/p/local', '/p/sem-git'],
    exec: ({ file, args }) => {
      if (file === '/usr/bin/gh') {
        return { stdout: '{"full_name":"acme/api","clone_url":"https://github.com/acme/api.git","private":true}\n' }
      }
      const origin = remotes[args[1]]
      return origin ? { stdout: origin } : { error: new Error('sem origin') }
    },
  })

  assert.deepEqual(await invoke('git:clone-list-github', { accountId: 'conta-1' }), {
    ok: true,
    repositories: [{ name: 'acme/api', url: 'https://github.com/acme/api.git', private: true }],
  })
  assert.equal(calls[0].options.env.GH_CONFIG_DIR, '/perfil/conta-1')
  assert.deepEqual(await invoke('git:clone-known'), {
    ok: true,
    repositories: [{ name: 'api', url: 'https://github.com/acme/api.git' }],
  })
})

test('sem gh, a lista explica e colar o endereço continua valendo', async () => {
  const { parent, invoke } = setup({ ghPath: null })

  const list = await invoke('git:clone-list-github', { accountId: 'system' })
  assert.equal(list.ok, false)
  assert.match(list.message, /gh/)
  assert.equal((await invoke('git:clone', { url: 'https://github.com/acme/api', parentDir: parent })).ok, true)
})
