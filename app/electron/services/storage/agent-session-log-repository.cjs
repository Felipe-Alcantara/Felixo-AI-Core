'use strict'

const fs = require('node:fs')
const path = require('node:path')
const childProcess = require('node:child_process')
const { randomUUID } = require('node:crypto')
const { buildSessionReport, formatSessionReportMarkdown } = require('./agent-session-report.cjs')
const { createSettingsRepository } = require('./settings-repository.cjs')

// `user_id` é um código sorteado uma vez por instalação: separa computadores sem identificar a pessoa.
const USER_ID_KEY = 'agent-session-log.user-id'

// Retenção: o registro serve a análise de uso, não a memória eterna; 2 anos cobrem o "por ano".
const RETENTION_DAYS = 730
// Intervalo entre duas interações que ainda conta como tempo ativo (depois disso, a pessoa saiu).
const ACTIVE_GAP_MS = 5 * 60 * 1000
const BUCKETS = {
  hour: '%Y-%m-%d %H:00',
  day: '%Y-%m-%d',
  week: '%Y-W%W',
  month: '%Y-%m',
  year: '%Y',
}
const CSV_COLUMNS = [
  'id', 'agent', 'model', 'effort', 'fast', 'settings_from_launch', 'account_id', 'project', 'user_id', 'responsible',
  'started_at', 'ended_at', 'ended_reason', 'result', 'wall_ms', 'active_ms', 'interactions',
  'interactions_manual', 'interactions_catalog', 'interactions_context',
]
// Origem da inserção (prompt-insertion.ts) -> tipo. Catálogo é o que a pessoa escolheu pronto no app.
const CATALOG_SOURCES = new Set(['catalog', 'skill', 'preset', 'generator'])
const CONTEXT_SOURCES = new Set(['file', 'system', 'handoff', 'collaboration', 'rename', 'unknown'])

/** Lê modelo, esforço e fast dos argumentos de launch (`agent-launch-options.ts`). */
function parseLaunchArgs(args) {
  const list = Array.isArray(args) ? args.map(String) : []
  const after = (flag) => {
    const index = list.indexOf(flag)
    return index >= 0 && index + 1 < list.length ? list[index + 1] : null
  }
  const codexEffort = list.find((a) => a.startsWith('model_reasoning_effort='))
  return {
    model: after('--model') ?? after('-m'),
    effort: after('--effort') ?? (codexEffort ? codexEffort.split('=')[1].replace(/["']/g, '') : null),
    fast: list.includes('service_tier=priority'),
  }
}

// Apelidos que não pedem um modelo específico: o que a CLI abrir não é troca.
const OPEN_ALIASES = new Set(['default', 'best'])

/**
 * O modelo que a CLI informou é o mesmo do registro? O launch pode ter um apelido (`opus`) e a CLI
 * responde com o id (`claude-opus-5-5`). O sufixo de janela (`[1m]`) e a data no fim não são outro
 * modelo.
 */
function isSameModel(recorded, used) {
  const base = (id) => id.toLowerCase().replace(/\[[^\]]*\]$/, '').replace(/-\d{8}$/, '')
  const want = base(recorded)
  if (want === base(used) || OPEN_ALIASES.has(want)) return true
  return /^[a-z]+$/.test(want) && base(used).split(/[^a-z0-9]+/).includes(want)
}

/** Rótulo vindo de fora: texto curto sem quebra de linha; vazio vira nulo. */
function cleanLabel(value, max) {
  const text = typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : ''
  return text || null
}

/**
 * Tipo e identidade a gravar para a inserção que o renderer mandou. Copia só os campos de
 * identidade, um a um: o texto nunca entra, mesmo que venha junto. Digitado não tem identidade.
 */
function interactionIdentity(insertion) {
  const source = insertion?.source
  const kind = CATALOG_SOURCES.has(source) ? 'catalog' : CONTEXT_SOURCES.has(source) ? 'context' : 'manual'
  if (kind === 'manual') return { kind, source: null, id: null, name: null, names: null, autoSubmit: null }
  const names = (Array.isArray(insertion.combinedNames) ? insertion.combinedNames : [])
    .slice(0, 50)
    .map((name) => cleanLabel(name, 120))
    .filter(Boolean)
  return {
    kind,
    source,
    id: cleanLabel(insertion.id, 500),
    name: cleanLabel(insertion.name, 120),
    names: names.length ? JSON.stringify(names) : null,
    autoSubmit: insertion.autoSubmit === true ? 1 : 0,
  }
}

const NO_RESPONSIBLE = 'Sem responsável'

/**
 * Resumo do período por pessoa, só com o que o registro guarda: sessões, interações, tempo ativo,
 * como cada sessão terminou e o assunto do último commit. Aprovação pendente não é registrada.
 */
function summarizeSessions(sessions) {
  const people = new Map()
  for (const s of sessions) {
    const name = s.responsible ?? NO_RESPONSIBLE
    let person = people.get(name)
    if (!person) {
      person = { responsible: name, sessions: 0, interactions: 0, active_ms: 0, wall_ms: 0, open: 0, interrupted: 0, idle: 0, agents: new Map() }
      people.set(name, person)
    }
    person.sessions += 1
    person.interactions += s.interactions
    person.active_ms += s.active_ms
    person.wall_ms += s.wall_ms
    if (!s.ended_at) person.open += 1
    // app_closed: o app fechou ou caiu com a sessão aberta, ou seja, ela não terminou por conta própria.
    if (s.ended_reason === 'app_closed') person.interrupted += 1
    if (s.interactions === 0) person.idle += 1
    const key = `${s.agent ?? '?'}|${s.model ?? ''}`
    const agent = person.agents.get(key) ?? { agent: s.agent, model: s.model, sessions: 0, changed: 0, interactions: 0, active_ms: 0, results: [], no_result: 0 }
    agent.sessions += 1
    if (!s.result) agent.no_result += 1
    // Sessões na mesma pasta podem cair no mesmo commit: a frase aparece uma vez.
    else if (!agent.results.includes(s.result)) agent.results.push(s.result)
    if (s.settings_from_launch === 0) agent.changed += 1
    agent.interactions += s.interactions
    agent.active_ms += s.active_ms
    person.agents.set(key, agent)
  }
  return [...people.values()]
    .map((p) => ({ ...p, agents: [...p.agents.values()].sort((a, b) => b.sessions - a.sessions) }))
    .sort((a, b) => (a.responsible === NO_RESPONSIBLE) - (b.responsible === NO_RESPONSIBLE) || a.responsible.localeCompare(b.responsible, 'pt-BR'))
}

function agentFromCommand(command, providerId) {
  if (providerId) return providerId
  const name = path.basename(String(command ?? '')).replace(/\.(exe|cmd|ps1)$/i, '')
  return name || null
}

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value)
  // O apóstrofo impede que a planilha execute célula iniciada por = + - @ (injeção de fórmula).
  const safe = /^[=+\-@]/.test(text) && Number.isNaN(Number(text)) ? "'" + text : text
  return /[",\r\n]/.test(safe) ? '"' + safe.replace(/"/g, '""') + '"' : safe
}

// Sem `.git` acima não há o que ler, e o `git` nem é chamado (no Mac sem ele, chamar abre um instalador).
function insideRepository(dir) {
  return fs.existsSync(path.join(dir, '.git')) || (path.dirname(dir) !== dir && insideRepository(path.dirname(dir)))
}

/**
 * Assunto do último commit feito nesta pasta desde `since`. Sai do reflog, então o que chegou por
 * pull ou clone não conta. Vazio quando não há commit, repositório ou git.
 */
function lastCommitArgs(since, timeout, cwd) {
  return [
    'git',
    ['log', '--walk-reflogs', '--grep-reflog=^commit', '-1', '--no-show-signature', `--since=${since}`, '--format=%s'],
    { cwd, encoding: 'utf8', timeout, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
  ]
}

/** Fim de sessão com o app de pé: o `git` não segura o processo principal. Nunca rejeita. */
function lastCommitSubject(cwd, since, timeout) {
  return new Promise((resolve) => {
    if (!cwd || !insideRepository(cwd)) return resolve('')
    try {
      childProcess.execFile(...lastCommitArgs(since, timeout, cwd), (error, stdout) => resolve(error ? '' : String(stdout)))
    } catch {
      resolve('')
    }
  })
}

/** Só no fechamento do app, que não espera resposta assíncrona. */
function lastCommitSubjectSync(cwd, since, timeout) {
  if (!cwd || !insideRepository(cwd)) return ''
  try {
    return childProcess.execFileSync(...lastCommitArgs(since, timeout, cwd))
  } catch {
    return ''
  }
}

/** `onEnd` recebe o resumo de cada sessão que termina; quem o usa hoje é o registro de ações (agent-action-log.cjs). */
function createAgentSessionLogRepository(database, { now = () => new Date(), gitTimeoutMs = 2000, onEnd = () => {} } = {}) {
  const connection = database?.connection ?? database
  if (!connection || typeof connection.prepare !== 'function') {
    throw new Error('Conexao SQLite invalida para agent session log repository.')
  }
  const settings = createSettingsRepository(connection)
  const userId = settings.get(USER_ID_KEY) ?? settings.set(USER_ID_KEY, randomUUID())
  // id do PTY -> id da linha aberta (o id do PTY se reaproveita a cada reabertura do bloco).
  const open = new Map()
  // Linha aberta -> última inserção contada: o app repete o Enter quando ele se perde.
  const lastInsertion = new Map()
  const iso = () => now().toISOString()
  // Id da sessão aberta -> pasta e início. Só em memória: o banco guarda apenas o nome da pasta.
  const folders = new Map()
  // Linha aberta -> último custo que a captura de consumo mediu (dólar equivalente da API, acumulado).
  const costs = new Map()

  // Sessões já encerradas cujo `git` ainda não respondeu: o fechamento do app as resolve.
  const pending = new Map()

  function writeResult(id, subject) {
    connection.prepare('UPDATE agent_sessions SET result = ? WHERE id = ?').run(cleanLabel(subject, 200), id)
  }

  /** Grava o que a sessão entregou; chamado uma vez, quando ela termina. */
  function saveResult(id) {
    const folder = folders.get(id)
    folders.delete(id)
    // Sem repositório (ou sessão reaberta) não há git a esperar: o fim é avisado na hora.
    if (!folder?.cwd || !insideRepository(folder.cwd)) {
      notifyEnd(id)
      return Promise.resolve()
    }
    pending.set(id, folder)
    return lastCommitSubject(folder.cwd, folder.since, gitTimeoutMs).then((subject) => {
      if (!pending.delete(id)) return
      try {
        writeResult(id, subject)
        notifyEnd(id)
      } catch {
        // Banco já fechado: o registro fica sem o resultado.
      }
    })
  }

  function notifyEnd(id) {
    const row = connection.prepare('SELECT pty_session_id, agent, project, result FROM agent_sessions WHERE id = ?').get(id)
    const prompts = connection
      .prepare('SELECT DISTINCT prompt_name FROM agent_interactions WHERE session_id = ? AND prompt_name IS NOT NULL')
      .all(id)
      .map((prompt) => prompt.prompt_name)
    onEnd({
      id, terminal: row.pty_session_id, agent: row.agent, project: row.project, prompts,
      result: row.result ?? null, costUsd: costs.get(id) ?? null,
    })
    costs.delete(id)
  }

  /** O fim da sessão é gravado na hora; o resultado chega depois, na promessa devolvida. */
  function endRow(id, reason) {
    lastInsertion.delete(id)
    connection
      .prepare('UPDATE agent_sessions SET ended_at = ?, ended_reason = ? WHERE id = ? AND ended_at IS NULL')
      .run(iso(), reason, id)
    return saveResult(id)
  }

  return {
    /** Abre o registro; reabrir o mesmo PTY fecha o anterior (kill + re-spawn). */
    start({ sessionId, command, args, cwd, accountId, providerId, responsible }) {
      if (open.has(sessionId)) endRow(open.get(sessionId), 'exit')
      const id = randomUUID()
      const launch = parseLaunchArgs(args)
      const startedAt = iso()
      connection
        .prepare(
          `INSERT INTO agent_sessions
             (id, pty_session_id, agent, provider_id, model, effort, fast, account_id, project, user_id, started_at, responsible)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id, sessionId, agentFromCommand(command, providerId), providerId ?? null, launch.model, launch.effort,
          launch.fast ? 1 : 0, accountId ?? null, cwd ? path.basename(String(cwd)) : null, userId, startedAt,
          cleanLabel(responsible, 60),
        )
      open.set(sessionId, id)
      folders.set(id, { cwd: cwd ? String(cwd) : null, since: startedAt })
      return id
    },
    interaction(sessionId, chars, insertion) {
      const id = open.get(sessionId)
      if (!id) return
      const prompt = interactionIdentity(insertion)
      if (prompt.kind !== 'manual') {
        const key = `${prompt.id}|${insertion.timestamp}`
        if (lastInsertion.get(id) === key) return
        lastInsertion.set(id, key)
      }
      connection
        .prepare(
          `INSERT INTO agent_interactions
             (session_id, at, kind, chars, source, prompt_id, prompt_name, prompt_names, auto_submit)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          id, iso(), prompt.kind, Math.max(0, Math.trunc(Number(chars) || 0)),
          prompt.source, prompt.id, prompt.name, prompt.names, prompt.autoSubmit,
        )
    },
    setCliSession(sessionId, ref) {
      const id = open.get(sessionId)
      if (!id || typeof ref !== 'string' || !ref) return
      connection.prepare('UPDATE agent_sessions SET cli_session_ref = ? WHERE id = ?').run(ref, id)
    },
    /**
     * Troca o pedido no launch pelo que a CLI informa ter usado (`SessionReading` da captura de
     * consumo). O primeiro valor informado só completa o registro; se for outro (o `/model` no meio
     * da conversa), a sessão fica marcada como alterada, mesmo que depois volte ao do launch.
     */
    observeReading({ ptySessionId, measuredAt, session } = {}) {
      const id = open.get(ptySessionId)
      if (!id) return
      const row = connection.prepare('SELECT model, effort, started_at FROM agent_sessions WHERE id = ?').get(id)
      // Conversa retomada: o arquivo ainda traz a última resposta de antes deste terminal.
      if (!row || !(Date.parse(measuredAt) >= Date.parse(row.started_at))) return
      if (typeof session?.costUsdEquivalent === 'number') costs.set(id, session.costUsdEquivalent)
      let model = session?.model || row.model
      // `opusplan` alterna Opus e Sonnet sozinho: essa alternância não é troca.
      if (row.model === 'opusplan' && /opus|sonnet/.test(model)) model = row.model
      const newModel = row.model !== null && !isSameModel(row.model, model)
      // Modelo novo que não informa esforço: o do anterior não vale mais.
      const effort = session?.effort || (newModel ? null : row.effort)
      const newEffort = Boolean(session?.effort) && row.effort !== null && session.effort !== row.effort
      if (model === row.model && effort === row.effort) return
      connection
        .prepare(
          `UPDATE agent_sessions SET model = ?, effort = ?, settings_from_launch = MIN(settings_from_launch, ?)
           WHERE id = ?`,
        )
        .run(model, effort, newModel || newEffort ? 0 : 1, id)
    },
    /** O processo continuou vivo no serviço de terminais: o registro dele volta a ser o aberto. */
    reopen(sessionId) {
      const row = connection
        .prepare(
          `SELECT id FROM agent_sessions WHERE pty_session_id = ? AND (ended_at IS NULL OR ended_reason = 'app_closed')
           ORDER BY started_at DESC LIMIT 1`,
        )
        .get(sessionId)
      if (!row) return false
      connection.prepare('UPDATE agent_sessions SET ended_at = NULL, ended_reason = NULL WHERE id = ?').run(row.id)
      open.set(sessionId, row.id)
      return true
    },
    end(sessionId, reason = 'exit') {
      const id = open.get(sessionId)
      if (!id) return
      open.delete(sessionId)
      return endRow(id, reason)
    },
    /** Fecha o que ficou aberto (app fechado ou caído) e poda o que passou da retenção. */
    closeOpen(reason = 'app_closed') {
      // Já encerradas, ainda sem resposta do git: o aviso de fim delas sai daqui.
      const waiting = [...pending.keys()]
      for (const id of open.values()) {
        const folder = folders.get(id)
        if (folder) pending.set(id, folder)
        folders.delete(id)
      }
      for (const [id, folder] of pending) writeResult(id, lastCommitSubjectSync(folder.cwd, folder.since, gitTimeoutMs))
      pending.clear()
      open.clear()
      lastInsertion.clear()
      const unfinished = connection.prepare('SELECT id FROM agent_sessions WHERE ended_at IS NULL').all()
      const info = connection
        .prepare('UPDATE agent_sessions SET ended_at = ?, ended_reason = ? WHERE ended_at IS NULL')
        .run(iso(), reason)
      for (const id of [...waiting, ...unfinished.map((row) => row.id)]) notifyEnd(id)
      const cutoff = new Date(now().getTime() - RETENTION_DAYS * 86_400_000).toISOString()
      connection.prepare('DELETE FROM agent_sessions WHERE started_at < ?').run(cutoff)
      // Linhas de versões anteriores, que gravavam 'local' em toda instalação.
      connection.prepare("UPDATE agent_sessions SET user_id = ? WHERE user_id = 'local'").run(userId)
      return Number(info.changes ?? 0)
    },
    /** Uma linha por sessão, com duração de relógio, tempo ativo e interações por tipo. */
    listSessions({ from, to } = {}) {
      const sessions = connection
        .prepare('SELECT * FROM agent_sessions WHERE started_at >= ? AND started_at < ? ORDER BY started_at')
        .all(from ?? '0000', to ?? '9999')
      const interactions = connection.prepare('SELECT * FROM agent_interactions WHERE session_id = ? ORDER BY at')
      return sessions.map((row) => {
        const records = interactions.all(row.id)
        const times = records.map((r) => Date.parse(r.at))
        const kinds = { manual: 0, catalog: 0, context: 0 }
        const prompts = new Map()
        for (const r of records) {
          kinds[r.kind] += 1
          if (r.kind === 'manual') continue
          const key = JSON.stringify([r.source, r.prompt_id, r.prompt_name, r.prompt_names, r.auto_submit])
          const prompt = prompts.get(key) ?? {
            kind: r.kind, source: r.source, id: r.prompt_id, name: r.prompt_name,
            names: r.prompt_names ? JSON.parse(r.prompt_names) : [], auto_submit: r.auto_submit === 1, count: 0,
          }
          prompt.count += 1
          prompts.set(key, prompt)
        }
        let active = 0
        for (let i = 1; i < times.length; i += 1) {
          const gap = times[i] - times[i - 1]
          if (gap <= ACTIVE_GAP_MS) active += gap
        }
        const end = row.ended_at ? Date.parse(row.ended_at) : now().getTime()
        return {
          id: row.id, agent: row.agent, model: row.model, effort: row.effort, fast: row.fast,
          settings_from_launch: row.settings_from_launch,
          account_id: row.account_id, project: row.project, user_id: row.user_id, responsible: row.responsible ?? null,
          started_at: row.started_at, ended_at: row.ended_at, ended_reason: row.ended_reason, result: row.result ?? null,
          wall_ms: Math.max(0, end - Date.parse(row.started_at)), active_ms: active, interactions: times.length,
          interactions_manual: kinds.manual, interactions_catalog: kinds.catalog, interactions_context: kinds.context,
          prompts: [...prompts.values()],
        }
      })
    },
    /** Totais por hora/dia/semana/mês/ano, agrupados por agente e modelo. */
    aggregate({ from, to, bucket = 'day' } = {}) {
      const format = BUCKETS[bucket]
      if (!format) throw new Error(`Periodo invalido: ${bucket}`)
      const countBy = (where) => `SUM((SELECT COUNT(*) FROM agent_interactions i WHERE i.session_id = s.id AND ${where}))`
      return connection
        .prepare(
          `SELECT strftime('${format}', s.started_at) AS period, s.agent AS agent, s.model AS model,
                  COUNT(*) AS sessions,
                  ${countBy('1')} AS interactions,
                  ${countBy("i.kind = 'manual'")} AS interactions_manual,
                  ${countBy("i.kind = 'catalog'")} AS interactions_catalog,
                  ${countBy("i.kind = 'context'")} AS interactions_context
           FROM agent_sessions s
           WHERE s.started_at >= ? AND s.started_at < ?
           GROUP BY period, agent, model ORDER BY period, agent, model`,
        )
        .all(from ?? '0000', to ?? '9999')
        .map((row) => ({ ...row }))
    },
    /** Relatório da sessão do período: horas ativas, pausas e tempo por frente (projeto), de todos os agentes. */
    sessionReport({ from, to, pauseMs, timeZone } = {}) {
      const range = [from ?? '0000', to ?? '9999']
      // Início de sessão e texto enviado são atividade; o fim da sessão não é.
      const rows = connection
        .prepare(
          `SELECT i.at AS at, s.project AS project FROM agent_interactions i JOIN agent_sessions s ON s.id = i.session_id
           WHERE i.at >= ? AND i.at < ?
           UNION ALL SELECT started_at, project FROM agent_sessions WHERE started_at >= ? AND started_at < ?`,
        )
        .all(...range, ...range)
      const report = buildSessionReport(rows.map((row) => ({ at: Date.parse(row.at), project: row.project })), { pauseMs })
      return { report, markdown: formatSessionReportMarkdown(report, { timeZone }) }
    },
    /** Resumo do período (o dia, no painel) por pessoa responsável; lê só o registro, nada sai do app. */
    dailySummary({ from, to } = {}) {
      const sessions = this.listSessions({ from, to })
      return { generatedAt: iso(), from: from ?? null, to: to ?? null, sessions: sessions.length, people: summarizeSessions(sessions) }
    },
    /** Conteúdo exportável; nunca inclui texto de prompt (a tabela nem o guarda). A identidade vai só no JSON. */
    exportPeriod({ from, to, format = 'json' } = {}) {
      const sessions = this.listSessions({ from, to })
      if (format === 'csv') {
        return [CSV_COLUMNS.join(','), ...sessions.map((s) => CSV_COLUMNS.map((c) => csvCell(s[c])).join(','))].join('\r\n')
      }
      if (format !== 'json') throw new Error(`Formato invalido: ${format}`)
      const totals = Object.fromEntries(
        Object.keys(BUCKETS).filter((b) => b !== 'hour').map((b) => [b, this.aggregate({ from, to, bucket: b })]),
      )
      return JSON.stringify({ exportedAt: iso(), from: from ?? null, to: to ?? null, sessions, totals }, null, 2)
    },
  }
}

module.exports = { createAgentSessionLogRepository, parseLaunchArgs, summarizeSessions, ACTIVE_GAP_MS }
