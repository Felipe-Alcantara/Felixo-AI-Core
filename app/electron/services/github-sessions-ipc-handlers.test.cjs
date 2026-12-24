'use strict'

const assert = require('node:assert/strict')
const test = require('node:test')
const { registerGithubSessionsIpcHandlers } = require('./github-sessions-ipc-handlers.cjs')

function montar(extra = {}) {
  const canais = new Map()
  const ipcMain = { handle: (canal, fn) => canais.set(canal, fn) }
  const atualizacoes = []
  const sessoes = [{ id: 'a', login: 'ana' }]
  registerGithubSessionsIpcHandlers({
    ipcMain,
    cliAccounts: { update: (id, patch) => atualizacoes.push([id, patch]) },
    githubSessions: {
      list: () => sessoes,
      getGlobalSessionId: () => 'a',
      setGlobalSessionId: (id) => {
        if (id === 'nada') throw new Error('Sessão inexistente.')
      },
    },
    login: {
      entrar: async ({ onCode }) => (onCode({ code: 'ABCD-1234', url: 'u' }), { ok: true, session: sessoes[0] }),
      cancelar: () => ({ ok: true }),
      sair: async (id, opcoes) => ({ ok: true, id, opcoes }),
      instalarGh: async () => ({ ok: true, message: 'ok' }),
    },
    resolveGhPath: async () => null,
    ...extra,
  })
  return { canais, atualizacoes }
}

test('list devolve sessões, global e se o gh está instalado', async () => {
  const { canais } = montar()
  assert.deepEqual(await canais.get('github-sessions:list')({}), {
    ok: true,
    sessions: [{ id: 'a', login: 'ana' }],
    globalSessionId: 'a',
    gh: { installed: false },
  })
})

// O renderer instalado só aceita imagem 'self', data: e blob: (renderer-csp.cjs):
// URL https aqui vira foto quebrada.
function comAvatares(urls, fetchImpl) {
  return montar({
    githubSessions: {
      list: () => urls.map((avatarUrl) => ({ avatarUrl })),
      getGlobalSessionId: () => null,
    },
    fetchImpl,
  }).canais.get('github-sessions:list')
}

const png = () => new Response(Buffer.from('foto'), { headers: { 'content-type': 'image/png' } })

test('list entrega o avatar como data:, baixado uma vez só', async () => {
  const pedidos = []
  const list = comAvatares(['https://avatars.githubusercontent.com/u/42?v=4'], async (url, opcoes) => {
    pedidos.push([String(url), opcoes.redirect, opcoes.credentials])
    return png()
  })
  const esperado = [{ avatarUrl: `data:image/png;base64,${Buffer.from('foto').toString('base64')}` }]

  assert.deepEqual((await list({})).sessions, esperado)
  assert.deepEqual((await list({})).sessions, esperado)
  assert.deepEqual(pedidos, [['https://avatars.githubusercontent.com/u/42?v=4&s=80', 'error', 'omit']])
})

test('list só busca avatar no host do GitHub, por https', async () => {
  const pedidos = []
  const list = comAvatares(
    ['http://avatars.githubusercontent.com/u/1', 'https://exemplo.test/a.png', 'file:///etc/passwd', 'torta', null],
    async (url) => (pedidos.push(url), png()),
  )

  assert.deepEqual((await list({})).sessions.map((s) => s.avatarUrl), [null, null, null, null, null])
  assert.deepEqual(pedidos, [])
})

test('avatar que falha, não é imagem raster ou é grande demais fica sem foto e é tentado de novo', async () => {
  const respostas = [
    () => Promise.reject(new Error('sem rede')),
    () => new Response('não achei', { status: 404, headers: { 'content-type': 'image/png' } }),
    () => new Response('<svg/>', { headers: { 'content-type': 'image/svg+xml' } }),
    () => new Response(Buffer.alloc(600_000), { headers: { 'content-type': 'image/png' } }),
    png,
  ]
  const list = comAvatares(['https://avatars.githubusercontent.com/u/42'], async () => respostas.shift()())

  for (let i = 0; i < 4; i += 1) assert.equal((await list({})).sessions[0].avatarUrl, null)
  assert.match((await list({})).sessions[0].avatarUrl, /^data:image\/png;base64,/)
})

test('login repassa o código ao renderer que pediu', async () => {
  const { canais } = montar()
  const enviados = []
  const event = { sender: { isDestroyed: () => false, send: (...args) => enviados.push(args) } }
  const resultado = await canais.get('github-sessions:login')(event)
  assert.equal(resultado.ok, true)
  assert.deepEqual(enviados, [['github-sessions:login-code', { code: 'ABCD-1234', url: 'u' }]])
})

test('set-global: erro vira mensagem', async () => {
  const { canais } = montar()
  assert.deepEqual(await canais.get('github-sessions:set-global')({}, 'nada'), { ok: false, message: 'Sessão inexistente.' })
})

test('update-commit-identity valida e grava só os dois campos', async () => {
  const { canais, atualizacoes } = montar()
  const canal = canais.get('github-sessions:update-commit-identity')
  assert.equal((await canal({}, 'a', { commitName: 'Ana\nRoot', commitEmail: 'a@b.c' })).ok, false)
  assert.equal((await canal({}, 'a', { commitName: 'Ana', commitEmail: 'sem-arroba' })).ok, false)
  assert.equal(atualizacoes.length, 0)
  const ok = await canal({}, 'a', { commitName: ' Ana ', commitEmail: 'a@b.c', extra: 'x' })
  assert.equal(ok.ok, true)
  assert.deepEqual(atualizacoes, [['a', { commitName: 'Ana', commitEmail: 'a@b.c' }]])
})

test('logout só aceita confirmação estrita e ids de terminal em texto', async () => {
  const { canais } = montar()
  const r = await canais.get('github-sessions:logout')({}, 'a', { confirmed: 'sim', acknowledgedSessionIds: ['s', 3, ''] })
  assert.deepEqual(r.opcoes, { confirmed: false, acknowledgedSessionIds: ['s'] })
})

test('só mudança que deu certo avisa que as contas mudaram', async () => {
  let avisos = 0
  const { canais } = montar({ onChanged: () => (avisos += 1) })
  const event = { sender: { isDestroyed: () => true } }

  await canais.get('github-sessions:list')(event)
  await canais.get('github-sessions:set-global')(event, 'nada')
  await canais.get('github-sessions:update-commit-identity')(event, 'a', { commitName: '', commitEmail: 'a@b.c' })
  assert.equal(avisos, 0)

  await canais.get('github-sessions:login')(event)
  await canais.get('github-sessions:set-global')(event, 'a')
  await canais.get('github-sessions:update-commit-identity')(event, 'a', { commitName: 'Ana', commitEmail: 'a@b.c' })
  await canais.get('github-sessions:logout')(event, 'a', { confirmed: true })
  assert.equal(avisos, 4)
})
