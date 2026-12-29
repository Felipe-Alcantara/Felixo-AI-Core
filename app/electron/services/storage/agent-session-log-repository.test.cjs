'use strict'
require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { createStorageDatabase } = require('./sqlite-database.cjs')
const { createAgentSessionLogRepository, parseLaunchArgs } = require('./agent-session-log-repository.cjs')
const { removeTreeSync } = require('../../../scripts/build-output.cjs')

function hasNodeSqlite() {
  try {
    require('node:sqlite')
    return true
  } catch {
    return false
  }
}

test('parseLaunchArgs le modelo, esforco e fast dos argumentos de launch', () => {
  assert.deepEqual(parseLaunchArgs(['--model', 'opus', '--effort', 'high']), { model: 'opus', effort: 'high', fast: false })
  assert.deepEqual(
    parseLaunchArgs(['--model', 'gpt-5', '-c', 'model_reasoning_effort=xhigh', '-c', 'service_tier=priority']),
    { model: 'gpt-5', effort: 'xhigh', fast: true },
  )
  assert.deepEqual(parseLaunchArgs(undefined), { model: null, effort: null, fast: false })
})

test(
  'registro de sessoes: uma linha por sessao, totais por periodo, fim com o app e nenhum texto',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    let clock = Date.parse('2026-11-17T10:00:00.000Z')
    const repo = createAgentSessionLogRepository(database, { now: () => new Date(clock) })
    const tick = (ms) => { clock += ms }

    try {
      repo.start({ sessionId: 'pty-1', command: 'claude', args: ['--model', 'opus', '--effort', 'high'], cwd: path.join(os.tmpdir(), 'segredo', 'meu-projeto'), accountId: 'acc-1', providerId: 'claude' })
      tick(60_000)
      repo.interaction('pty-1', 40)
      tick(120_000)
      repo.interaction('pty-1', 12)
      tick(3_600_000) // pausa longa: não conta como tempo ativo
      repo.interaction('pty-1', 5)
      repo.setCliSession('pty-1', 'cli-abc')
      tick(1_000)
      repo.end('pty-1', 'killed')

      repo.start({ sessionId: 'pty-2', command: 'codex', args: ['--model', 'gpt-5'], providerId: 'codex' })
      repo.interaction('pty-2', 3)
      tick(30_000)

      const [first, second] = repo.listSessions({ from: '2026-11-17', to: '2026-11-18' })
      assert.equal(first.agent, 'claude')
      assert.equal(first.model, 'opus')
      assert.equal(first.effort, 'high')
      assert.equal(first.project, 'meu-projeto')
      assert.equal(first.interactions, 3)
      assert.equal(first.active_ms, 120_000)
      assert.equal(first.wall_ms, 3_781_000)
      assert.equal(first.ended_reason, 'killed')
      assert.equal(second.ended_at, null)

      // Fechar o app com a sessão aberta não perde o registro.
      assert.equal(repo.closeOpen('app_closed'), 1)
      assert.equal(repo.listSessions()[1].ended_reason, 'app_closed')

      const days = repo.aggregate({ bucket: 'day' })
      assert.deepEqual(days.map((r) => [r.period, r.agent, r.sessions, r.interactions]), [
        ['2026-11-17', 'claude', 1, 3],
        ['2026-11-17', 'codex', 1, 1],
      ])
      assert.throws(() => repo.aggregate({ bucket: "day'; DROP" }), /Periodo invalido/)

      const csv = repo.exportPeriod({ format: 'csv' })
      assert.equal(csv.split('\r\n').length, 3)
      const json = JSON.parse(repo.exportPeriod({ format: 'json' }))
      assert.equal(json.sessions.length, 2)
      assert.equal(Object.keys(json.totals).join(), 'day,week,month,year')
      assert.doesNotMatch(csv + JSON.stringify(json), /segredo/)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'registro de sessoes: o terminal que continuou vivo no serviço volta a ser o registro aberto',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    const before = createAgentSessionLogRepository(database)

    try {
      before.start({ sessionId: 'canvas:a', command: 'claude' })
      before.closeOpen('app_closed')
      // O app seguinte: fecha o que sobrou e reabre só o que o serviço manteve.
      const repo = createAgentSessionLogRepository(database)
      repo.closeOpen('app_closed')
      assert.equal(repo.reopen('canvas:a'), true)
      assert.equal(repo.reopen('canvas:sem-registro'), false)
      repo.interaction('canvas:a', 3)

      const [row, ...others] = repo.listSessions()
      assert.deepEqual([others.length, row.ended_at, row.interactions], [0, null, 1])
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'registro de sessoes: exportacao separa digitado, catalogo e contexto, sem o texto de nenhum',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    const repo = createAgentSessionLogRepository(database, { now: () => new Date('2026-11-17T10:00:00.000Z') })
    const insertion = (source, extra = {}) => ({
      id: `${source}-1`, source, combinedNames: [], autoSubmit: false,
      timestamp: '2026-11-17T09:00:00.000Z', content: 'texto-do-prompt', ...extra,
    })
    try {
      repo.start({ sessionId: 'pty-1', command: 'claude' })
      repo.interaction('pty-1', 30)
      repo.interaction('pty-1', 30, insertion('manual', { id: 'manual-x' }))
      const catalogo = insertion('catalog', { id: 'p1', name: 'Revisão de PR', combinedNames: ['Revisão de PR'] })
      repo.interaction('pty-1', 1, catalogo)
      repo.interaction('pty-1', 1, catalogo) // o app repetiu o Enter: conta uma vez
      repo.interaction('pty-1', 1, { ...catalogo, timestamp: '2026-11-17T09:30:00.000Z' }) // inserido de novo
      repo.interaction('pty-1', 1, insertion('skill', { id: 's1', name: 'Revisor' }))
      repo.interaction('pty-1', 1, insertion('handoff', { autoSubmit: true }))
      repo.interaction('pty-1', 1, insertion('inventada', { name: 'x' })) // origem desconhecida do app: digitado

      const [session] = repo.listSessions()
      assert.deepEqual(
        [session.interactions, session.interactions_manual, session.interactions_catalog, session.interactions_context],
        [7, 3, 3, 1],
      )
      assert.deepEqual(session.prompts, [
        { kind: 'catalog', source: 'catalog', id: 'p1', name: 'Revisão de PR', names: ['Revisão de PR'], auto_submit: false, count: 2 },
        { kind: 'catalog', source: 'skill', id: 's1', name: 'Revisor', names: [], auto_submit: false, count: 1 },
        { kind: 'context', source: 'handoff', id: 'handoff-1', name: null, names: [], auto_submit: true, count: 1 },
      ])
      const [day] = repo.aggregate({ bucket: 'day' })
      assert.deepEqual([day.interactions, day.interactions_manual, day.interactions_catalog, day.interactions_context], [7, 3, 3, 1])

      const [header, row] = repo.exportPeriod({ format: 'csv' }).split('\r\n')
      assert.ok(header.endsWith('interactions,interactions_manual,interactions_catalog,interactions_context'))
      assert.ok(row.endsWith(',7,3,3,1'))
      const stored = database.connection.prepare('SELECT * FROM agent_interactions').all()
      assert.doesNotMatch(JSON.stringify(stored) + repo.exportPeriod(), /texto-do-prompt|manual-x/)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'user_id: codigo anonimo da instalacao, igual entre aberturas, e as linhas antigas passam a usa-lo',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const now = () => new Date('2026-12-22T10:00:00.000Z')
    let database = createStorageDatabase({ databaseDir })
    try {
      // Linha gravada por uma versão anterior do app, com o padrão 'local' da coluna.
      database.connection
        .prepare("INSERT INTO agent_sessions (id, pty_session_id, started_at) VALUES ('antiga', 'p', ?)")
        .run('2026-12-01T10:00:00.000Z')
      const before = createAgentSessionLogRepository(database, { now })
      before.closeOpen('app_closed')
      before.start({ sessionId: 'a', command: 'claude' })
      database.close?.()

      database = createStorageDatabase({ databaseDir })
      const repo = createAgentSessionLogRepository(database, { now })
      repo.start({ sessionId: 'b', command: 'codex' })

      const ids = repo.listSessions().map((session) => session.user_id)
      assert.match(ids[0], /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      assert.deepEqual(ids, [ids[0], ids[0], ids[0]])
      assert.ok(repo.exportPeriod({ format: 'csv' }).includes(`,${ids[0]},`))
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'resultado da sessao: ultimo commit feito na pasta enquanto ela durou, nunca o texto do prompt',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  async () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-repo-'))
    const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-plain-'))
    const git = (args, env) => execFileSync(
      'git',
      ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args],
      { cwd: folder, stdio: 'ignore', env: { ...process.env, ...env } },
    )
    const commit = (subject, env) => git(['commit', '--allow-empty', '-m', subject], env)
    const database = createStorageDatabase({ databaseDir })
    // Numa máquina carregada o git passa dos 2 s do app, e o resultado sai vazio.
    const repo = createAgentSessionLogRepository(database, { gitTimeoutMs: 60_000 })
    const start = (sessionId, cwd) => repo.start({ sessionId, command: 'claude', args: ['texto-do-prompt'], cwd })

    try {
      git(['init'])
      commit('feat: entrega antiga', { GIT_COMMITTER_DATE: '2020-01-01T00:00:00Z' })

      start('sem-commit', folder)
      repo.interaction('sem-commit', 40, { source: 'catalog', id: 'p1', name: 'Revisão', text: 'texto-do-prompt', timestamp: 1 })
      await repo.end('sem-commit')

      fs.mkdirSync(path.join(folder, 'sub'))
      start('com-commit', path.join(folder, 'sub'))
      commit('feat: primeira entrega')
      commit('feat: segunda entrega')
      await repo.end('com-commit')

      start('sem-git', plain)
      await repo.end('sem-git')
      start('sem-pasta', undefined)
      await repo.end('sem-pasta')

      // App fechado com a sessão aberta: o resultado também é gravado.
      start('aberta', folder)
      commit('fix: entrega antes de fechar o app')
      assert.equal(repo.closeOpen('app_closed'), 1)

      assert.deepEqual(repo.listSessions().map((s) => s.result), [
        null, 'feat: segunda entrega', null, null, 'fix: entrega antes de fechar o app',
      ])
      const [agent] = repo.dailySummary().people[0].agents
      assert.deepEqual(agent.results, ['feat: segunda entrega', 'fix: entrega antes de fechar o app'])
      assert.equal(agent.no_result, 3)
      assert.match(repo.exportPeriod({ format: 'csv' }), /,feat: segunda entrega,/)

      const stored = ['agent_sessions', 'agent_interactions'].map((t) => database.connection.prepare(`SELECT * FROM ${t}`).all())
      assert.doesNotMatch(JSON.stringify(stored) + repo.exportPeriod(), /texto-do-prompt/)
    } finally {
      database.close?.()
      for (const dir of [databaseDir, folder, plain]) removeTreeSync(dir)
    }
  },
)

test(
  'retencao poda sessoes com mais de dois anos',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    let clock = Date.parse('2024-01-01T00:00:00.000Z')
    const repo = createAgentSessionLogRepository(database, { now: () => new Date(clock) })
    try {
      repo.start({ sessionId: 'velha', command: 'claude' })
      repo.end('velha')
      clock = Date.parse('2026-11-17T00:00:00.000Z')
      repo.closeOpen()
      assert.equal(repo.listSessions().length, 0)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'relatorio da sessao: junta agentes, desconta pausas e divide por projeto',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    let clock = Date.parse('2026-11-17T10:00:00.000Z')
    const repo = createAgentSessionLogRepository(database, { now: () => new Date(clock) })
    const tick = (min) => { clock += min * 60_000 }
    try {
      repo.start({ sessionId: 'a', command: 'claude', cwd: path.join(os.tmpdir(), 'onboarding'), providerId: 'claude' })
      tick(10)
      repo.interaction('a', 5)
      repo.start({ sessionId: 'b', command: 'codex', cwd: path.join(os.tmpdir(), 'site'), providerId: 'codex' })
      tick(10)
      repo.interaction('b', 5)
      tick(90) // pausa
      repo.interaction('a', 5)
      repo.end('a')
      const { report, markdown } = repo.sessionReport({ from: '2026-11-17', to: '2026-11-18', timeZone: 'UTC' })
      assert.equal(report.wallMs, 110 * 60_000)
      assert.equal(report.pauses.length, 1)
      assert.equal(report.activeMs, 20 * 60_000)
      assert.deepEqual(report.fronts.map((f) => [f.project, f.ms / 60_000]), [['onboarding', 10], ['site', 10]])
      assert.match(markdown, /Horas ativas: 0h20/)
      assert.equal(repo.sessionReport({ from: '2030-01-01', to: '2030-01-02' }).report, null)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'resumo do dia: agrupa por responsavel, deixa quem nao tem para o fim e sinaliza o que pede atencao',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    let clock = Date.parse('2026-11-17T10:00:00.000Z')
    const repo = createAgentSessionLogRepository(database, { now: () => new Date(clock) })
    const tick = (ms) => { clock += ms }
    try {
      repo.start({ sessionId: 'a', command: 'claude', args: ['--model', 'opus'], responsible: '  Pessoa \n Exemplo ' })
      repo.interaction('a', 5)
      tick(60_000)
      repo.interaction('a', 5)
      repo.end('a')
      repo.start({ sessionId: 'b', command: 'codex', responsible: 'Ana' })
      repo.end('b')
      repo.start({ sessionId: 'c', command: 'claude', responsible: 'x'.repeat(200) })
      repo.start({ sessionId: 'd', command: 'claude' })
      repo.interaction('d', 1)
      repo.closeOpen('app_closed')

      const summary = repo.dailySummary({ from: '2026-11-17', to: '2026-11-18' })
      assert.equal(summary.sessions, 4)
      assert.deepEqual(summary.people.map((p) => p.responsible), ['Ana', 'Pessoa Exemplo', 'x'.repeat(60), 'Sem responsável'])
      const pessoa = summary.people[1]
      assert.equal(pessoa.interactions, 2)
      assert.equal(pessoa.active_ms, 60_000)
      assert.equal(pessoa.agents[0].model, 'opus')
      assert.equal(summary.people[0].idle, 1)
      assert.equal(summary.people[2].interrupted, 1)
      assert.equal(summary.people[3].interrupted, 1)
      assert.equal(repo.listSessions()[0].responsible, 'Pessoa Exemplo')
      assert.equal(repo.dailySummary({ from: '2026-11-18', to: '2026-11-19' }).people.length, 0)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'modelo e esforco passam a ser os que a CLI usou, e a troca marca a sessao como alterada',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    let clock = Date.parse('2026-11-17T10:00:00.000Z')
    const repo = createAgentSessionLogRepository(database, { now: () => new Date(clock) })
    const read = (ptySessionId, model, effort = null, at = clock) =>
      repo.observeReading({ ptySessionId, measuredAt: new Date(at).toISOString(), session: { model, effort } })
    const settings = (index) => {
      const s = repo.listSessions()[index]
      return [s.model, s.effort, s.settings_from_launch]
    }
    const open = (sessionId, args = []) => {
      clock += 1_000
      repo.start({ sessionId, command: 'claude', args, providerId: 'claude' })
      return repo.listSessions().length - 1
    }

    try {
      // Apelido do launch vira o id real sem contar como troca; o `/model` conta, e não volta atrás.
      const a = open('a', ['--model', 'opus', '--effort', 'high'])
      read('a', 'claude-opus-5-5[1m]', 'high')
      assert.deepEqual(settings(a), ['claude-opus-5-5[1m]', 'high', 1])
      read('a', 'claude-sonnet-5', 'high')
      assert.deepEqual(settings(a), ['claude-sonnet-5', 'high', 0])
      read('a', 'claude-opus-5-5', 'high')
      assert.deepEqual(settings(a), ['claude-opus-5-5', 'high', 0])

      // Sem escolha no launch, a primeira leitura só completa; a mudança de esforço marca.
      const b = open('b')
      read('b', 'claude-haiku-4-5-20251001')
      read('b', 'claude-haiku-4-5')
      assert.deepEqual(settings(b), ['claude-haiku-4-5', null, 1])
      read('b', 'claude-opus-5-5', 'high')
      assert.deepEqual(settings(b), ['claude-opus-5-5', 'high', 0])
      const c = open('c', ['--model', 'gpt-5.6-sol', '-c', 'model_reasoning_effort=high'])
      read('c', 'gpt-5.6-sol', 'xhigh')
      assert.deepEqual(settings(c), ['gpt-5.6-sol', 'xhigh', 0])

      // Modelo trocado por um que não informa esforço: o do anterior não fica.
      const d = open('d', ['--model', 'opus', '--effort', 'high'])
      read('d', 'claude-haiku-4-5')
      assert.deepEqual(settings(d), ['claude-haiku-4-5', null, 0])

      // Conversa retomada: a resposta de antes deste terminal não vale.
      const e = open('e', ['--model', 'sonnet'])
      read('e', 'claude-opus-5-5', 'high', clock - 60_000)
      assert.deepEqual(settings(e), ['sonnet', null, 1])

      // `default` não pede modelo; `opusplan` alterna Opus e Sonnet sozinho.
      const f = open('f', ['--model', 'default'])
      read('f', 'claude-opus-5-5')
      assert.deepEqual(settings(f), ['claude-opus-5-5', null, 1])
      const g = open('g', ['--model', 'opusplan'])
      read('g', 'claude-opus-5-5')
      read('g', 'claude-sonnet-5')
      assert.deepEqual(settings(g), ['opusplan', null, 1])
      read('g', 'claude-haiku-4-5')
      assert.deepEqual(settings(g), ['claude-haiku-4-5', null, 0])

      // Sessão encerrada não muda mais.
      repo.end('a')
      read('a', 'claude-haiku-4-5')
      assert.equal(settings(a)[0], 'claude-opus-5-5')

      const [header, first] = repo.exportPeriod({ format: 'csv' }).split('\r\n')
      const column = header.split(',').indexOf('settings_from_launch')
      assert.equal(first.split(',')[column], '0')
      const [person] = repo.dailySummary().people
      assert.equal(person.agents.reduce((sum, agent) => sum + agent.changed, 0), 5)
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)

test(
  'fim de sessao com git lento nao espera; fechar o app no meio nao perde o registro nem o resultado',
  { skip: !hasNodeSqlite() },
  async (t) => {
    const childProcess = require('node:child_process')
    const respostas = []
    t.mock.method(childProcess, 'execFile', (_file, _args, _options, callback) => respostas.push(callback))
    t.mock.method(childProcess, 'execFileSync', () => 'feat: lido no fechamento')
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-log-db-'))
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-log-repo-'))
    fs.mkdirSync(path.join(folder, '.git'))
    const database = createStorageDatabase({ databaseDir })
    const ended = []
    const repo = createAgentSessionLogRepository(database, { onEnd: (session) => ended.push(session.result) })
    const start = (sessionId) => repo.start({ sessionId, command: 'claude', args: [], cwd: folder })

    try {
      start('com-erro')
      const comErro = repo.end('com-erro')
      respostas.shift()(Object.assign(new Error('EACCES'), { code: 'EACCES' }), '')
      await comErro

      start('lenta')
      const lenta = repo.end('lenta')
      const [antes] = repo.listSessions().slice(-1)
      assert.ok(antes.ended_at, 'o fim é gravado sem esperar o git')
      assert.equal(antes.result, null)

      repo.closeOpen('app_closed')
      assert.deepEqual(repo.listSessions().map((s) => s.result), [null, 'feat: lido no fechamento'])

      database.close?.()
      respostas.shift()(null, 'resposta atrasada')
      await lenta
      // Um aviso por sessão, já com o resultado lido; a resposta atrasada não repete.
      assert.deepEqual(ended, [null, 'feat: lido no fechamento'])
    } finally {
      try {
        database.close?.()
      } catch {
        // já fechado acima
      }
      for (const dir of [databaseDir, folder]) removeTreeSync(dir)
    }
  },
)

test(
  'onEnd recebe cada sessao que termina, com os prompts, o resultado e o ultimo custo medido',
  { skip: hasNodeSqlite() ? false : 'node:sqlite indisponível neste runtime' },
  () => {
    const databaseDir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-session-log-'))
    const database = createStorageDatabase({ databaseDir })
    try {
      const ended = []
      const repo = createAgentSessionLogRepository(database, { onEnd: (session) => ended.push(session) })
      const measuredAt = () => new Date(Date.now() + 1000).toISOString()

      const a = repo.start({ sessionId: 'canvas:a', command: 'claude', cwd: path.join(databaseDir, 'meu-projeto') })
      repo.interaction('canvas:a', 10, { source: 'catalog', id: 'p1', name: 'Revisar PR', timestamp: 1 })
      repo.interaction('canvas:a', 5)
      repo.observeReading({ ptySessionId: 'canvas:a', measuredAt: measuredAt(), session: { costUsdEquivalent: 0.1 } })
      repo.observeReading({ ptySessionId: 'canvas:a', measuredAt: measuredAt(), session: { costUsdEquivalent: 0.42 } })
      repo.end('canvas:a')
      repo.end('canvas:a')

      // App fechado com a sessão aberta também é fim; sem medição, o custo fica nulo.
      const b = repo.start({ sessionId: 'canvas:b', command: 'codex' })
      repo.closeOpen('app_closed')

      assert.deepEqual(ended, [
        { id: a, terminal: 'canvas:a', agent: 'claude', project: 'meu-projeto', prompts: ['Revisar PR'], result: null, costUsd: 0.42 },
        { id: b, terminal: 'canvas:b', agent: 'codex', project: null, prompts: [], result: null, costUsd: null },
      ])
    } finally {
      database.close?.()
      fs.rmSync(databaseDir, { recursive: true, force: true })
    }
  },
)
