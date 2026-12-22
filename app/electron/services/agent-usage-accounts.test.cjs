'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * Login e conta real no painel de Limites, pelo serviço de verdade com SQLite real e CLIs falsas. O cenário é
 * o de um banco que cresceu: a mesma conta em duas pastas, o login do sistema que trocou de dono e contas
 * digitadas à mão que ninguém consegue medir.
 */
const test = require('node:test')
const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const { createIdentityFingerprint } = require('./agent-usage-model.cjs')
const { COM_SQLITE, contaDoPainel, criarServico, pasta } = require('./agent-usage-test-fixtures.cjs')

const AGORA = Date.parse('2026-12-21T12:00:00.000Z')

/**
 * `logins[id]` diz quem está logado em cada pasta (`sistema` = login do sistema): e-mail, uso, plano e, se for
 * o caso, `falha` ou `trava`. Os perfis são os ids que não são `sistema`.
 */
function criarMundo({ logins, providerId = 'codex', catalogo, comArquivoLocal = true, ...opcoes }) {
  const perfis = Object.keys(logins)
    .filter((id) => id !== 'sistema')
    .map((id) => ({
      id,
      providerId,
      label: logins[id].nome ?? `Perfil ${id}`,
      probeOptions: { codexHome: `/perfis/${id}` },
      profileEnv: { CODEX_HOME: `/perfis/${id}`, CLAUDE_CONFIG_DIR: `/perfis/${id}`, OPENIA_HOME: `/perfis/${id}` },
    }))
  const quem = (caminho) => (caminho?.startsWith('/perfis/') ? caminho.slice('/perfis/'.length) : 'sistema')
  const agora = { valor: AGORA }
  const consultas = []
  const mundo = criarServico({
    agora,
    perfis,
    listCatalog: catalogo,
    runCommand: async ({ env }) => {
      const login = logins[quem(pasta(env))]
      return login?.email
        ? { ok: true, stdout: `Logged in using ChatGPT\nAccount: ${login.email}\nPlan: ${login.plano ?? 'plus'}`, stderr: '' }
        : { ok: false, stdout: 'Not logged in', stderr: '' }
    },
    readIdentity: comArquivoLocal
      ? (_provider, options) => {
          const login = logins[quem(options?.codexHome)]
          return login?.email ? { identity: login.email, plan: login.plano ?? 'plus', workspace: login.espaco ?? null } : null
        }
      : undefined,
    queryLiveUsage: {
      'codex-rate-limits': async ({ env }) => {
        const id = quem(pasta(env))
        consultas.push(id)
        const login = logins[id]
        await login.trava
        if (login.falha) return { ok: false, metrics: [], message: login.falha }
        const measuredAt = new Date(agora.valor).toISOString()
        return {
          ok: true,
          collectedAt: measuredAt,
          measuredAt,
          metrics: [{ key: 'rate_limits.primary', label: 'Janela de 5 horas', used: login.uso, limit: 100, remaining: 100 - login.uso, unit: '%', precision: 'reported' }],
          details: null,
          message: null,
        }
      },
    },
    ...opcoes,
  })
  return { ...mundo, agora, consultas, perfis }
}

const usoDe = (conta) => conta.latestSample?.metrics[0]?.used
const nomes = (painel) => painel.accounts.map((conta) => conta.label)

function gravarAmostra(repository, { accountId, email, uso, em = AGORA - 3_600_000 }) {
  const identidade = email ? createIdentityFingerprint('codex', email) : null
  repository.saveSample({
    id: randomUUID(),
    accountId,
    status: 'current',
    sourceKind: 'live-query',
    sourceLabel: 'teste',
    collectedAt: new Date(em).toISOString(),
    metrics: [{ key: 'rate_limits.primary', label: 'Janela de 5 horas', used: uso, limit: 100, remaining: 100 - uso, unit: '%', precision: 'reported' }],
    observedIdentityKey: identidade?.identityKey,
    observedIdentityDisplay: identidade?.identityDisplay,
    metadata: { plan: 'plus' },
  })
}

test('a mesma conta em duas pastas e no login do sistema aparece uma vez, com os três logins dentro', COM_SQLITE, async () => {
  const { service, repository, limpar } = criarMundo({
    logins: {
      sistema: { email: 'ana@exemplo.com', uso: 30 },
      a: { email: 'ana@exemplo.com', uso: 30, nome: 'Trabalho' },
      b: { email: 'ana@exemplo.com', uso: 30, nome: 'Trabalho 2' },
      c: { email: 'bia@exemplo.com', uso: 70, nome: 'Estúdio' },
    },
  })
  try {
    repository.createAccount({ id: 'sistema', providerId: 'codex', label: 'Conta desta máquina' })
    const painel = await service.refresh()

    assert.deepEqual(nomes(painel).sort(), ['Estúdio', 'Trabalho'])
    const trabalho = contaDoPainel(painel, 'a')
    assert.deepEqual(trabalho.logins.map((login) => login.id).sort(), ['a', 'b', 'sistema'])
    assert.equal(usoDe(trabalho), 30)
    assert.equal(painel.accounts.some((conta) => conta.latestSample.status === 'error'), false)
    // A cadeia usa o id do perfil: cada login continua sendo uma linha, com as próprias amostras.
    assert.equal(repository.listAccounts().length, 4)
    assert.ok(repository.getLatestSample('b').metrics.length)
  } finally {
    limpar()
  }
})

test('na dúvida não junta: mesmo e-mail com outro espaço de trabalho ou plano, e chave do Openia com o mesmo nome', COM_SQLITE, async () => {
  const espacos = criarMundo({
    logins: { a: { email: 'ana@exemplo.com', uso: 10, espaco: 'pessoal' }, b: { email: 'ana@exemplo.com', uso: 80, espaco: 'empresa' } },
  })
  const planos = criarMundo({
    comArquivoLocal: false,
    logins: { a: { email: 'ana@exemplo.com', uso: 10, plano: 'plus' }, b: { email: 'ana@exemplo.com', uso: 80, plano: 'pro' } },
  })
  const openia = criarMundo({
    providerId: 'openia',
    comArquivoLocal: false,
    logins: { a: {}, b: {} },
    runCommand: async ({ args }) => ({
      ok: true,
      stdout: args.includes('statusline')
        ? 'OpenRouter  usado $1.00  ·  resta $4.00  (de $5.00)'
        : JSON.stringify({ configured: true, active: 'padrao' }),
      stderr: '',
    }),
  })
  try {
    for (const mundo of [espacos, planos, openia]) assert.equal((await mundo.service.refresh()).accounts.length, 2)
  } finally {
    for (const mundo of [espacos, planos, openia]) mundo.limpar()
  }
})

test('o login que falha não esconde o número que outro login da mesma conta trouxe, e a cadeia recebe esse número', COM_SQLITE, async () => {
  const logins = { a: { email: 'ana@exemplo.com', uso: 20 }, b: { email: 'ana@exemplo.com', uso: 20 } }
  const { service, agora, limpar } = criarMundo({ logins })
  try {
    await service.refresh()
    agora.valor += 60_000
    logins.a.falha = 'sem rede'
    logins.b.uso = 25
    const conta = contaDoPainel(await service.refresh(), 'a')
    assert.equal(conta.latestSample.status, 'current')
    assert.equal(usoDe(conta), 25)
    assert.equal(service.getLatestMeasurement('a').metrics[0].used, 25)

    logins.b.falha = 'sem rede'
    agora.valor += 60_000
    const semRede = contaDoPainel(await service.refresh(), 'a')
    assert.equal(semRede.latestSample.status, 'error')
    assert.equal(semRede.lastKnownSample.metrics[0].used, 25, 'a falha não apaga o último número bom')
    assert.equal(service.getLatestMeasurement('b').metrics[0].used, 25)
  } finally {
    limpar()
  }
})

test('o login do sistema que troca de conta segue a conta nova: sem erro e sem o número da antiga', COM_SQLITE, async () => {
  const logins = { sistema: { email: 'ana@exemplo.com', uso: 90 }, b: { email: 'bia@exemplo.com', uso: 5, nome: 'Bia' } }
  const { service, repository, limpar } = criarMundo({ logins })
  try {
    repository.createAccount({ id: 'sistema', providerId: 'codex', label: 'Conta desta máquina' })
    assert.equal((await service.refresh()).accounts.length, 2)

    logins.sistema = { email: 'caio@exemplo.com', uso: 15 }
    const antesDeMedir = contaDoPainel(await service.list(), 'sistema')
    assert.equal(antesDeMedir.identityDisplay, 'caio@exemplo.com')
    assert.equal(antesDeMedir.latestSample, null)
    assert.equal(antesDeMedir.lastKnownSample, null, 'os 90% eram da Ana')

    logins.sistema = { email: 'bia@exemplo.com', uso: 5 }
    const painel = await service.refresh()
    assert.deepEqual(nomes(painel), ['Bia'])
    assert.deepEqual(painel.accounts[0].logins.map((login) => login.id).sort(), ['b', 'sistema'])
  } finally {
    limpar()
  }
})

test('o login do sistema junta com o perfil da mesma conta já ao abrir, antes de qualquer consulta', COM_SQLITE, async () => {
  const { service, repository, consultas, limpar } = criarMundo({
    logins: { sistema: { email: 'ana@exemplo.com', uso: 30 }, a: { email: 'ana@exemplo.com', uso: 30, nome: 'Trabalho' } },
  })
  try {
    repository.createAccount({ id: 'sistema', providerId: 'codex', label: 'Conta desta máquina' })
    repository.createAccount({ id: 'a', providerId: 'codex', label: 'Trabalho' })
    gravarAmostra(repository, { accountId: 'a', email: 'ana@exemplo.com', uso: 30 })
    const painel = await service.list()
    assert.deepEqual(nomes(painel), ['Trabalho'])
    assert.equal(painel.accounts[0].logins.length, 2)
    assert.deepEqual(consultas, [])
  } finally {
    limpar()
  }
})

test('contas digitadas à mão: a que tem login entrega as medições, a vazia sai e a de outra conta fica sem botão', COM_SQLITE, async () => {
  const { service, repository, limpar } = criarMundo({ logins: { a: { email: 'ana@exemplo.com', uso: 10 } } })
  const manual = (id, email) => {
    const identidade = email ? createIdentityFingerprint('codex', email) : null
    repository.createAccount({ id, providerId: 'codex', label: id, identityKey: identidade?.identityKey, identityDisplay: identidade?.identityDisplay, identitySource: identidade ? 'manual' : null })
  }
  try {
    repository.createAccount({ id: 'sistema', providerId: 'codex', label: 'Conta desta máquina' })
    gravarAmostra(repository, { accountId: 'sistema', uso: 1, em: AGORA - 60_000 })
    manual('ana-antiga', 'ana@exemplo.com')
    gravarAmostra(repository, { accountId: 'ana-antiga', email: 'ana@exemplo.com', uso: 44 })
    manual('vazia', null)
    manual('dora', 'dora@exemplo.com')
    gravarAmostra(repository, { accountId: 'dora', email: 'dora@exemplo.com', uso: 60 })

    const primeira = await service.list()
    const segunda = await service.list()
    for (const painel of [primeira, segunda]) {
      assert.deepEqual(painel.accounts.map((conta) => conta.id).sort(), ['a', 'dora', 'sistema'])
      assert.equal(contaDoPainel(painel, 'a').lastKnownSample.metrics[0].used, 44, 'a medição antiga foi para a conta com login')
      assert.deepEqual(contaDoPainel(painel, 'dora').logins, [])
      assert.equal(contaDoPainel(painel, 'dora').lastKnownSample.metrics[0].used, 60)
    }
    await service.removeAccount('dora')
    assert.equal(contaDoPainel(await service.list(), 'dora'), undefined)
  } finally {
    limpar()
  }
})

test('conta renomeada nas Configurações muda de nome no painel', COM_SQLITE, async () => {
  const { service, perfis, limpar } = criarMundo({ logins: { a: { email: 'ana@exemplo.com', uso: 10, nome: 'Antigo' } } })
  try {
    assert.deepEqual(nomes(await service.list()), ['Antigo'])
    perfis[0].label = 'Novo'
    assert.deepEqual(nomes(await service.list()), ['Novo'])
  } finally {
    limpar()
  }
})

test('com contas salvas, o painel abre sem esperar a detecção das CLIs, que avisa quando chega', COM_SQLITE, async () => {
  let responder
  const catalogo = () => new Promise((resolve) => { responder = resolve })
  const { service, repository, limpar } = criarMundo({ logins: { a: { email: 'ana@exemplo.com', uso: 10 } }, catalogo })
  try {
    repository.createAccount({ id: 'a', providerId: 'codex', label: 'Perfil a' })
    gravarAmostra(repository, { accountId: 'a', email: 'ana@exemplo.com', uso: 33 })
    const avisos = []
    service.subscribe((evento) => avisos.push(evento.type))

    const painel = await service.list()
    assert.equal(contaDoPainel(painel, 'a').lastKnownSample.metrics[0].used, 33)
    assert.equal(painel.providers.find((provider) => provider.id === 'codex').detected, null)
    assert.deepEqual(avisos, [])

    responder([{ id: 'codex', detected: true, version: '1' }])
    await new Promise((resolve) => setImmediate(resolve))
    assert.deepEqual(avisos, ['dashboard'])
    assert.equal((await service.list()).providers.find((provider) => provider.id === 'codex').detected, true)
  } finally {
    limpar()
  }
})

test('cada conta é gravada e avisada assim que responde: a que trava não segura as outras, e o andamento conta', COM_SQLITE, async () => {
  let destravar
  const trava = new Promise((resolve) => { destravar = resolve })
  const { service, repository, limpar } = criarMundo({
    logins: { a: { email: 'ana@exemplo.com', uso: 10 }, lenta: { email: 'bia@exemplo.com', uso: 20, trava } },
  })
  try {
    const andamento = []
    const prontas = []
    service.subscribe((evento) => {
      if (evento.type === 'progress') andamento.push(evento.progress)
      if (evento.type === 'login') prontas.push(evento.accountId)
    })
    const rodada = service.refresh()
    for (let i = 0; i < 400 && prontas.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 5))

    assert.deepEqual(prontas, ['a'])
    assert.equal(repository.getLatestSample('a').metrics[0].used, 10)
    assert.deepEqual(andamento.at(-1), { done: 1, total: 2, pending: ['lenta'] })
    assert.deepEqual((await service.list()).progress, { done: 1, total: 2, pending: ['lenta'] }, 'a tela que abre no meio vê o mesmo')

    destravar()
    await rodada
    assert.deepEqual(andamento.at(-1), { done: 2, total: 2, pending: [] })
  } finally {
    destravar()
    limpar()
  }
})

test('a amostra do painel leva à cadeia que a conta do Claude tem uma chave de API de onde cobrar', COM_SQLITE, async () => {
  const { service, repository, limpar } = criarMundo({
    providerId: 'claude',
    comArquivoLocal: false,
    logins: { a: {} },
    runCommand: async () => ({ ok: true, stdout: JSON.stringify({ loggedIn: true, email: 'ana@exemplo.com', apiKeySource: 'ANTHROPIC_API_KEY' }), stderr: '' }),
  })
  try {
    await service.refresh()
    assert.equal(repository.getLatestSample('a').metadata.apiKeySource, true)
  } finally {
    limpar()
  }
})

test('quem acabou de entrar não continua "sem login": o arquivo da CLI já mostra a conta', COM_SQLITE, async () => {
  const logins = { a: { nome: 'Nova' } }
  const { service, limpar } = criarMundo({ logins })
  try {
    const semLogin = contaDoPainel(await service.refresh(), 'a')
    assert.equal(semLogin.availability.state, 'auth-required')
    assert.equal(semLogin.logins[0].loggedOut, true)

    logins.a = { email: 'ana@exemplo.com', uso: 12 }
    const entrou = contaDoPainel(await service.list(), 'a')
    assert.equal(entrou.availability.state, 'available')
    assert.equal(entrou.logins[0].loggedOut, false)
    assert.equal(entrou.latestSample, null)
    assert.equal(usoDe(contaDoPainel(await service.refreshAccount('a', { scheduled: true }), 'a')), 12)
  } finally {
    limpar()
  }
})

test('o número que o terminal da conta grava desfaz o "sem login" e a falha da consulta anterior', COM_SQLITE, async () => {
  const { service, repository, limpar } = criarMundo({
    providerId: 'claude',
    comArquivoLocal: false,
    logins: { a: {} },
    runCommand: async () => ({ ok: false, stdout: JSON.stringify({ loggedIn: false }), stderr: '' }),
  })
  try {
    await service.refresh()
    assert.equal(repository.getLatestSample('a').metadata.failureReason, 'auth-required')
    const metrics = [{ key: 'five_hour', label: 'Janela de 5 horas', used: 8, limit: 100, remaining: 92, unit: '%' }]
    await service.refreshLocal('claude', { accountId: 'a', reading: { ok: true, collectedAt: new Date(AGORA).toISOString(), metrics, identity: null } })
    const conta = contaDoPainel(await service.list(), 'a')
    assert.equal(conta.logins[0].loggedOut, false)
    assert.equal(conta.latestSample.metadata.failureReason, undefined)
    assert.equal(usoDe(conta), 8)
  } finally {
    limpar()
  }
})
