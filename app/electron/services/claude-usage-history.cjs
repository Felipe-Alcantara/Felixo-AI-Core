'use strict'

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')

/**
 * Custo equivalente do Claude por dia, projeto e modelo, lido das conversas locais
 * (`<CLAUDE_CONFIG_DIR>/projects/**\/*.jsonl`). Só números saem: nunca texto, título nem
 * caminho completo (o projeto é o nome da pasta).
 *
 * Preço não mora no código: vem de um arquivo do usuário com fonte e data (`loadPricing`).
 * Sem preço para o modelo, o custo é `null` e os tokens continuam somados.
 */

const MAX_FILES = 5000
const MILLION = 1e6
const TOKEN_FIELDS = ['input', 'output', 'cacheRead', 'cacheWrite5m', 'cacheWrite1h']
/** Intervalo sem registro conta no máximo isto: acima é computador dormindo ou pedido de permissão parado. */
const MAX_GAP_MS = 10 * 60 * 1000
/** Ferramentas que só esperam a pessoa responder. */
const ASKS_PERSON = new Set(['AskUserQuestion', 'ExitPlanMode'])
const ENDS_TURN = new Set(['end_turn', 'stop_sequence'])

function toCount(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0
}

function cleanRates(rates) {
  if (!rates || typeof rates !== 'object') return null
  const clean = {}
  for (const key of TOKEN_FIELDS) {
    if (typeof rates[key] === 'number' && rates[key] >= 0 && Number.isFinite(rates[key])) clean[key] = rates[key]
  }
  // Sem entrada e saída o custo seria subestimado em silêncio.
  return clean.input !== undefined && clean.output !== undefined ? clean : null
}

/**
 * Valida o arquivo de preços. Formato:
 * `{ source, asOf, currency: 'USD', models: { '<prefixo do modelo>': { input, output, cacheRead, cacheWrite5m, cacheWrite1h } } }`
 * com valores em dólar por milhão de tokens. Um modelo pode ter `longPrompt`, com `overTokens` e as mesmas
 * tarifas, para o pedido cujo prompt (com o cache) passa desse tamanho. Sem `source` e `asOf` o arquivo é recusado: preço sem
 * origem e data é o que esta task proíbe.
 *
 * @returns {{ source: string, asOf: string, currency: 'USD', models: Record<string, Record<string, number>> } | null}
 */
function parsePricing(raw) {
  if (!raw || typeof raw !== 'object') return null
  if (typeof raw.source !== 'string' || !raw.source.trim()) return null
  if (typeof raw.asOf !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw.asOf)) return null
  if (raw.currency !== 'USD' || !raw.models || typeof raw.models !== 'object') return null
  const models = {}
  for (const [prefix, rates] of Object.entries(raw.models)) {
    const clean = prefix ? cleanRates(rates) : null
    if (!clean) continue
    const overTokens = rates.longPrompt?.overTokens
    const longPrompt = cleanRates(rates.longPrompt)
    if (Number.isInteger(overTokens) && overTokens > 0 && longPrompt) clean.longPrompt = { overTokens, ...longPrompt }
    models[prefix] = clean
  }
  return { source: raw.source.trim(), asOf: raw.asOf, currency: 'USD', models }
}

function loadPricing(file) {
  try {
    return parsePricing(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    return null
  }
}

function ratesFor(pricing, model) {
  if (!pricing) return null
  let best = null
  for (const prefix of Object.keys(pricing.models)) {
    // `claude-opus-5` não é o preço do `claude-opus-5-6`: número curto depois do prefixo é outra versão, data não.
    if (/\d$/.test(prefix) && /^[-.]\d{1,2}(?!\d)/.test(model.slice(prefix.length))) continue
    // `-mini`, `-nano` e `-pro` são outro modelo: o gpt-5.1-codex-mini não custa o do gpt-5.1.
    if (/-(mini|nano|pro|spark)(?![a-z])/.test(model.slice(prefix.length))) continue
    if (model.startsWith(prefix) && (best === null || prefix.length > best.length)) best = prefix
  }
  return best === null ? null : pricing.models[best]
}

function costOf(rates, tokens) {
  const input = rates.input
  // Sem tarifa de cache própria, o cache cai na de entrada (mais caro que o real, nunca zero).
  const write5m = rates.cacheWrite5m ?? input
  const write1h = rates.cacheWrite1h ?? write5m
  return (
    (tokens.input * input +
      tokens.output * rates.output +
      tokens.cacheRead * (rates.cacheRead ?? input) +
      tokens.cacheWrite5m * write5m +
      tokens.cacheWrite1h * write1h) /
    MILLION
  )
}

/** Arquivos aceitos por `accept` dentro de `dir` e das subpastas, até o teto. */
function listFiles(dir, out, accept) {
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (out.length >= MAX_FILES) return
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) listFiles(full, out, accept)
    else if (entry.isFile() && accept(entry.name)) out.push(full)
  }
}

/** Soma os pedidos por dia, projeto e modelo e calcula o custo no fim; igual para Claude e Codex. */
function createUsageRows(pricing, origin) {
  const rows = new Map()
  const ratesByModel = new Map()
  return {
    add({ time, project, model, tokens }) {
      // shortcut: dia em UTC (como o carimbo da conversa), trocar por fuso local se o Felipe pedir.
      const day = new Date(time).toISOString().slice(0, 10)
      if (!ratesByModel.has(model)) ratesByModel.set(model, ratesFor(pricing, model))
      const base = ratesByModel.get(model)
      // A faixa é do pedido, não da soma do dia: por isso o pedido longo ganha linha própria.
      const long = base?.longPrompt !== undefined && tokens.input + tokens.cacheRead + tokens.cacheWrite5m + tokens.cacheWrite1h > base.longPrompt.overTokens
      const id = JSON.stringify([day, project, model, long])
      const row = rows.get(id) ?? { rates: long ? base.longPrompt : base, origin, day, project, model, messages: 0, input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 }
      row.messages += 1
      for (const field of TOKEN_FIELDS) row[field] += tokens[field]
      rows.set(id, row)
      return row
    },
    result({ filesRead, truncated }) {
      const unpricedModels = new Set()
      const result = [...rows.values()]
        .sort((a, b) => a.day.localeCompare(b.day) || a.project.localeCompare(b.project) || a.model.localeCompare(b.model))
        .map(({ rates, ...row }) => {
          if (!rates) unpricedModels.add(row.model)
          return { ...row, costUsd: rates ? costOf(rates, row) : null }
        })
      return {
        rows: result,
        unpricedModels: [...unpricedModels].sort(),
        pricing: pricing ? { source: pricing.source, asOf: pricing.asOf, currency: pricing.currency } : null,
        filesRead,
        truncated,
      }
    },
  }
}

function usageTokens(usage) {
  const created = usage.cache_creation && typeof usage.cache_creation === 'object' ? usage.cache_creation : null
  const write1h = toCount(created?.ephemeral_1h_input_tokens)
  const writeTotal = toCount(usage.cache_creation_input_tokens)
  return {
    input: toCount(usage.input_tokens),
    output: toCount(usage.output_tokens),
    cacheRead: toCount(usage.cache_read_input_tokens),
    cacheWrite1h: write1h,
    cacheWrite5m: created ? toCount(created.ephemeral_5m_input_tokens) : writeTotal,
  }
}

/**
 * Guarda os pedidos já lidos de cada conversa. Valem enquanto a data de modificação e o tamanho do
 * arquivo não mudam; período, preço e repetição entre arquivos se resolvem na soma, sem reler o disco.
 *
 * shortcut: só em memória, então a primeira abertura depois de abrir o app lê tudo de novo; gravar em
 * disco se essa espera incomodar.
 *
 * @param {(file: string, records: object[]) => Promise<void>} read
 */
function createReadCache(read) {
  const cache = new Map()
  return {
    /** Esquece as conversas que saíram do disco. */
    keepOnly(files) {
      const present = new Set(files)
      for (const file of cache.keys()) if (!present.has(file)) cache.delete(file)
    },
    async records(file, { mtimeMs, size }) {
      const hit = cache.get(file)
      if (hit?.mtimeMs === mtimeMs && hit.size === size) return hit.records
      const records = []
      try {
        await read(file, records)
        cache.set(file, { mtimeMs, size, records })
      } catch {
        // arquivo sumiu, ilegível ou comprimido pela metade: conta o que deu para ler e relê na próxima
      }
      return records
    },
  }
}

/**
 * Tempo trabalhando: cada intervalo que termina numa resposta do modelo ou no resultado de uma
 * ferramenta. O que termina num pedido é espera pela pessoa. Uma sequência por agente.
 */
function trackClaudeWork(work) {
  const chains = new Map()
  const waiting = new Set()
  return (entry) => {
    const reply = entry.type === 'assistant'
    if (!reply && entry.type !== 'user') return
    const time = Date.parse(entry.timestamp)
    const message = entry.message
    if (!Number.isFinite(time) || (reply && (typeof message?.model !== 'string' || message.model.startsWith('<')))) return
    const agent = entry.agentId ?? Boolean(entry.isSidechain)
    const chain = chains.get(agent) ?? {}
    chains.set(agent, chain)
    const blocks = Array.isArray(message?.content) ? message.content : []
    let works
    if (reply) {
      for (const block of blocks) if (block?.type === 'tool_use' && ASKS_PERSON.has(block.name)) waiting.add(block.id)
      // Resposta nova depois de uma encerrada, sem pedido registrado no meio: estava parado.
      works = !chain.ended || chain.messageId === message.id
    } else {
      const results = blocks.filter((block) => block?.type === 'tool_result')
      works = entry.isCompactSummary === true || (results.length > 0 && !results.some((block) => waiting.has(block.tool_use_id)))
    }
    const model = reply ? message.model : chain.model
    if (works && model && time > chain.time) {
      work.push({ id: entry.uuid ?? `${agent} ${time}`, model, start: Math.max(chain.time, time - MAX_GAP_MS), end: time })
    }
    chain.time = time
    chain.ended = reply && ENDS_TURN.has(message.stop_reason)
    if (reply) Object.assign(chain, { model, messageId: message.id })
  }
}

/** Um registro por resposta da conversa; a sessão, o projeto e os intervalos de trabalho vão junto. */
async function readClaudeFile(file, records) {
  const byKey = new Map()
  let project = null
  records.session = path.basename(file, '.jsonl')
  records.project = null
  records.work = []
  const trackWork = trackClaudeWork(records.work)
  const lines = readline.createInterface({ input: fs.createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity })
  try {
    for await (const line of lines) {
      if (!line.includes('"usage"') && !line.includes('"cwd"')) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      if (project === null && typeof entry.cwd === 'string' && entry.cwd) records.project = project = path.basename(entry.cwd.replace(/[\/]+$/, ''))
      if (typeof entry.sessionId === 'string' && entry.sessionId) records.session = entry.sessionId
      trackWork(entry)
      const message = entry.message
      if (entry.type !== 'assistant' || !message?.usage || typeof message.model !== 'string') continue
      const tokens = usageTokens(message.usage)
      const key = message.id || entry.requestId ? `${message.id ?? ''}:${entry.requestId ?? ''}` : null
      const same = byKey.get(key)
      if (same) {
        // A CLI grava uma linha por bloco da resposta, e a primeira pode trazer a contagem parcial.
        for (const field of TOKEN_FIELDS) same.tokens[field] = Math.max(same.tokens[field], tokens[field])
        continue
      }
      const time = Date.parse(entry.timestamp)
      if (!Number.isFinite(time) || message.model.startsWith('<')) continue
      const record = { key, time, project: project ?? path.basename(path.dirname(file)), model: message.model, tokens }
      records.push(record)
      if (key !== null) byKey.set(key, record)
    }
  } finally {
    lines.close()
  }
}

const claudeCache = createReadCache(readClaudeFile)

function listClaudeFiles(roots) {
  const files = []
  for (const root of roots) listFiles(path.join(root, 'projects'), files, (name) => name.endsWith('.jsonl'))
  claudeCache.keepOnly(files)
  return files
}

/** O que cada arquivo registra, para as estatísticas de uso (mesma leitura e mesmo cache do custo). */
async function readActivity(files, cache) {
  const out = []
  for (const file of files) {
    try {
      out.push({ file, records: await cache.records(file, fs.statSync(file)) })
    } catch {
      // sumiu entre a listagem e a leitura
    }
  }
  return { files: out, truncated: files.length >= MAX_FILES }
}

const readClaudeActivity = (roots) => readActivity(listClaudeFiles(roots), claudeCache)

/**
 * @param {{ roots: string[], pricing?: ReturnType<typeof parsePricing>, sinceMs?: number }} params
 *   `roots`: pastas de configuração do Claude (`~/.claude` e a de cada perfil de conta).
 */
async function scanClaudeUsage({ roots, pricing = null, sinceMs = 0 }) {
  const files = listClaudeFiles(roots)
  const seen = new Map()
  const rows = createUsageRows(pricing, 'claude')
  let filesRead = 0
  for (const file of files) {
    let stat
    try {
      stat = fs.statSync(file)
    } catch {
      continue
    }
    if (sinceMs && stat.mtimeMs < sinceMs) continue
    filesRead += 1
    for (const record of await claudeCache.records(file, stat)) {
      const { key, time, tokens } = record
      // Conversa retomada copia mensagens antigas para outro arquivo: conta cada resposta uma vez.
      const anterior = key === null ? undefined : seen.get(key)
      if (anterior) {
        for (const field of TOKEN_FIELDS) {
          const extra = tokens[field] - anterior.tokens[field]
          if (extra <= 0) continue
          anterior.row[field] += extra
          // Cópia: `anterior.tokens` é o objeto guardado no cache, que a próxima soma relê.
          anterior.tokens = { ...anterior.tokens, [field]: tokens[field] }
        }
        continue
      }
      if (time < sinceMs) continue
      const row = rows.add(record)
      if (key !== null) seen.set(key, { row, tokens })
    }
  }
  return rows.result({ filesRead, truncated: files.length >= MAX_FILES })
}

module.exports = { scanClaudeUsage, readClaudeActivity, readActivity, MAX_GAP_MS, loadPricing, parsePricing, createUsageRows, createReadCache, listFiles, toCount, MAX_FILES }
