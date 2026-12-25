'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomically } = require('../core/atomic-write.cjs')
const { readClaudeActivity } = require('./claude-usage-history.cjs')
const { readCodexActivity } = require('./codex-usage-history.cjs')

/**
 * Estatísticas de uso por sessão, dia e modelo, com registro próprio em disco: a CLI apaga conversa
 * antiga, o app não. Só entram números, nomes de modelo, datas, o nome da pasta do projeto e hashes.
 *
 * Registro: `{ version, sessions: { '<origem>:<id>': { origin, project, start, end, days, ids } } }`,
 * em que `days['AAAA-MM-DD']` é `{ ms, models: { <modelo>: [entrada, saída, cache lido, cache gravado, ms] } }`
 * e `ids` são as respostas e os intervalos que pertencem à sessão, para uma cópia não contar de novo.
 *
 * shortcut: um arquivo JSON inteiro, relido e regravado a cada coleta; dividir por mês se passar de poucos MB.
 */

const VERSION = 1

const hash = (value) => crypto.createHash('sha1').update(String(value)).digest('base64url').slice(0, 12)

const pad = (value) => String(value).padStart(2, '0')

/** Dia no fuso da máquina. */
function localDay(time) {
  const date = new Date(time)
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** Junta os arquivos de cada sessão (a principal e as dos subagentes). */
function groupSessions(origin, files) {
  const sessions = new Map()
  for (const { file, records } of files) {
    const key = `${origin}:${records.session}`
    const session = sessions.get(key) ?? { key, origin, project: null, last: 0, files: [] }
    if (records.project && (!session.project || path.basename(file, '.jsonl') === records.session)) session.project = records.project
    session.last = Math.max(session.last, records.at(-1)?.time || 0, records.work.at(-1)?.end || 0)
    session.files.push(records)
    sessions.set(key, session)
  }
  return [...sessions.values()]
}

/** Parte do intervalo que ainda não foi contada nesta chave (subagentes em paralelo se sobrepõem). */
function uncovered(covered, key, { start, end }) {
  const until = covered.get(key) ?? 0
  covered.set(key, Math.max(until, end))
  return Math.max(0, end - Math.max(start, until))
}

/** Tokens e tempo da sessão por dia e modelo; o que já é de outra sessão fica de fora. */
function readSession(session, owner) {
  const usage = new Map()
  const work = new Map()
  const ids = new Set()
  const take = (id, shared) => {
    const mark = hash(id)
    if (shared && owner.has(mark) && owner.get(mark) !== session.key) return false
    owner.set(mark, session.key)
    ids.add(mark)
    return true
  }
  for (const records of session.files) {
    for (const record of records) {
      if (!Number.isFinite(record.time)) continue
      // Mesma regra do custo: só o que pode ser cópia é tratado como repetido.
      const shared = record.canBeCopy ?? Boolean(record.key)
      if (record.key && !take(`u ${record.key}`, shared)) continue
      const id = shared && record.key ? record.key : usage.size
      const same = usage.get(id)
      if (!same) usage.set(id, record)
      else usage.set(id, { ...same, tokens: Object.fromEntries(Object.entries(same.tokens).map(([field, value]) => [field, Math.max(value, record.tokens[field])])) })
    }
    for (const interval of records.work) if (take(`w ${interval.id}`, true)) work.set(interval.id, interval)
  }

  const days = {}
  let start = Infinity
  let end = 0
  const cell = (from, to, model) => {
    start = Math.min(start, from)
    end = Math.max(end, to)
    const day = (days[localDay(to)] ??= { ms: 0, models: {} })
    return [day, (day.models[model] ??= [0, 0, 0, 0, 0])]
  }
  for (const { time, model, tokens } of usage.values()) {
    const [, values] = cell(time, time, model)
    values[0] += tokens.input
    values[1] += tokens.output
    values[2] += tokens.cacheRead
    values[3] += tokens.cacheWrite5m + tokens.cacheWrite1h
  }
  const covered = new Map()
  for (const interval of [...work.values()].sort((a, b) => a.start - b.start)) {
    const [day, values] = cell(interval.start, interval.end, interval.model)
    day.ms += uncovered(covered, '', interval)
    values[4] += uncovered(covered, ` ${interval.model}`, interval)
  }
  if (end === 0) return null
  return { origin: session.origin, project: session.project, start, end, days, ids: [...ids] }
}

/**
 * O que já estava guardado nunca diminui: a conversa pode ter sido apagada, inteira ou em parte.
 * shortcut: vale o maior de cada dia e modelo; se parte de uma sessão sumir e ela ainda crescer no
 * mesmo dia, o novo só aparece quando passar do guardado.
 */
function mergeSession(saved, read) {
  if (!saved) return { ...read, project: read.project ?? 'sem projeto' }
  const days = structuredClone(saved.days)
  for (const [date, day] of Object.entries(read.days)) {
    const into = (days[date] ??= { ms: 0, models: {} })
    into.ms = Math.max(into.ms, day.ms)
    for (const [model, values] of Object.entries(day.models)) {
      into.models[model] = values.map((value, index) => Math.max(value, into.models[model]?.[index] ?? 0))
    }
  }
  return {
    ...saved,
    project: read.project ?? saved.project,
    start: Math.min(saved.start, read.start),
    end: Math.max(saved.end, read.end),
    days,
    ids: [...new Set([...saved.ids, ...read.ids])],
  }
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)

const isSessions = (sessions) =>
  isObject(sessions) &&
  Object.values(sessions).every(
    (session) => isObject(session) && Array.isArray(session.ids) && isObject(session.days) && Object.values(session.days).every((day) => isObject(day?.models)),
  )

/**
 * `blocked`: há um registro que não dá para ler (ou é de um app mais novo), então nada é gravado.
 * `recovered`: estava corrompido e foi copiado ao lado antes de recomeçar.
 */
function loadStore(storeFile) {
  let text
  try {
    text = fs.readFileSync(storeFile, 'utf8')
  } catch (error) {
    return { sessions: {}, blocked: error.code !== 'ENOENT' }
  }
  let data
  try {
    data = JSON.parse(text)
  } catch {
    // tratado como corrompido abaixo
  }
  if (data?.version > VERSION) return { sessions: {}, blocked: true }
  if (data?.version === VERSION && isSessions(data.sessions)) return { sessions: data.sessions, text }
  try {
    fs.copyFileSync(storeFile, `${storeFile}.corrompido-${Date.now()}`)
    return { sessions: {}, recovered: true }
  } catch {
    return { sessions: {}, blocked: true }
  }
}

/**
 * Lê as conversas, junta ao registro e grava o que mudou.
 *
 * @param {{ claudeRoots: string[], codexRoots: string[], storeFile: string }} params
 * @returns {Promise<{ sessions: object[], truncated: boolean, warning: 'recovered' | 'notSaved' | null }>}
 */
async function collectUsageStats({ claudeRoots, codexRoots, storeFile }) {
  const [claude, codex] = await Promise.all([readClaudeActivity(claudeRoots), readCodexActivity(codexRoots)])
  // Daqui até gravar é tudo síncrono: duas coletas ao mesmo tempo não se atropelam.
  const store = loadStore(storeFile)
  const owner = new Map(Object.entries(store.sessions).flatMap(([key, session]) => session.ids.map((id) => [id, key])))
  const sessions = { ...store.sessions }
  // O original antes da cópia: a retomada do Claude termina depois; o fork do Codex tem nome mais novo.
  const read = [...groupSessions('claude', claude.files).sort((a, b) => a.last - b.last), ...groupSessions('codex', codex.files)]
  for (const session of read) {
    const found = readSession(session, owner)
    if (found) sessions[session.key] = mergeSession(sessions[session.key], found)
  }

  let warning = store.recovered ? 'recovered' : null
  const text = JSON.stringify({ version: VERSION, sessions })
  if (store.blocked) warning = 'notSaved'
  else if (text !== store.text && (store.recovered || Object.keys(sessions).length > 0)) {
    try {
      writeFileAtomically(fs, storeFile, text, 'utf8')
    } catch {
      warning = 'notSaved'
    }
  }
  return {
    sessions: Object.entries(sessions).map(([key, { ids: _ids, ...session }]) => ({ id: hash(key), ...session })),
    truncated: claude.truncated || codex.truncated,
    warning,
  }
}

module.exports = { collectUsageStats }
