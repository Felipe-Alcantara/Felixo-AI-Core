'use strict'

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { pipeline } = require('node:stream')
const zlib = require('node:zlib')
const { createUsageRows, createReadCache, listFiles, toCount, MAX_FILES } = require('./claude-usage-history.cjs')

/**
 * Custo equivalente do Codex, lido dos rollouts locais (`sessions` e `archived_sessions` de cada
 * `CODEX_HOME`). Mesma saída do leitor do Claude: só números e o nome da pasta do projeto.
 *
 * Cada pedido à API vale uma vez:
 * - `token_usage_record` (CLI nova): um por resposta, com `response_id`;
 * - nos pedidos anteriores a ele, o `last_token_usage` do `token_count`, só quando o total muda,
 *   porque a CLI repete o evento. O total acumulado não serve de soma: ele volta atrás em sessão
 *   retomada.
 * A CLI comprime o rollout antigo em `.jsonl.zst`.
 */

const ROLLOUT = /^rollout-.*\.jsonl(\.zst)?$/
const LINE_TYPES = ['"token_count"', '"token_usage_record"', '"turn_context"', '"session_meta"']

function codexTokens(usage) {
  const cacheRead = toCount(usage?.cached_input_tokens)
  const cacheWrite5m = toCount(usage?.cache_write_input_tokens)
  // Na OpenAI a entrada já inclui o cache, e a saída já inclui o raciocínio.
  const input = Math.max(0, toCount(usage?.input_tokens) - cacheRead - cacheWrite5m)
  return { input, output: toCount(usage?.output_tokens), cacheRead, cacheWrite5m, cacheWrite1h: 0 }
}

function openLines(file) {
  const source = fs.createReadStream(file)
  // `pipeline` leva o erro de leitura ou de arquivo comprimido corrompido até quem percorre as linhas.
  const input = file.endsWith('.zst') ? pipeline(source, zlib.createZstdDecompress(), () => {}) : source
  return readline.createInterface({ input, crlfDelay: Infinity })
}

/** Um registro por pedido do rollout; `canBeCopy` diz se ele pode repetir o de outro arquivo. */
async function readCodexFile(file, records) {
  let project = null
  let forked = false
  let model = null
  let lastTotal = null
  let hasRecords = false
  const lines = openLines(file)
  try {
    for await (const line of lines) {
      if (!LINE_TYPES.some((type) => line.includes(type))) continue
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue
      }
      const payload = entry.payload
      if (entry.type === 'session_meta') {
        // O fork traz também o `session_meta` da conversa de origem, na linha seguinte: vale o primeiro.
        if (project === null) {
          project = typeof payload?.cwd === 'string' && payload.cwd ? path.basename(payload.cwd) : 'sem projeto'
          forked = Boolean(payload?.forked_from_id)
        }
        continue
      }
      if (entry.type === 'turn_context') {
        if (typeof payload?.model === 'string') model = payload.model
        continue
      }
      let usage
      let key
      let canBeCopy
      if (entry.type === 'token_usage_record') {
        hasRecords = true
        usage = payload?.usage
        if (typeof payload?.model === 'string') model = payload.model
        key = payload?.response_id
        canBeCopy = true
      } else if (!hasRecords && payload?.type === 'token_count' && payload.info) {
        const total = payload.info.total_token_usage
        const totalKey = `${total?.input_tokens} ${total?.cached_input_tokens} ${total?.output_tokens}`
        if (totalKey === lastTotal) continue
        lastTotal = totalKey
        usage = payload.info.last_token_usage
        key = `${totalKey} ${usage?.input_tokens} ${usage?.cached_input_tokens} ${usage?.output_tokens}`
        // Sem id de resposta, só o fork pode repetir o pedido de outro arquivo.
        canBeCopy = forked
      } else continue
      const tokens = codexTokens(usage)
      if (!(tokens.input || tokens.output || tokens.cacheRead || tokens.cacheWrite5m)) continue
      records.push({ key, canBeCopy, time: Date.parse(entry.timestamp), project: project ?? 'sem projeto', model: model ?? 'modelo desconhecido', tokens })
    }
  } finally {
    lines.close()
  }
}

const codexCache = createReadCache(readCodexFile)

/**
 * @param {{ roots: string[], pricing?: object | null, sinceMs?: number }} params
 *   `roots`: cada `CODEX_HOME` (`~/.codex` e o de cada perfil de conta).
 */
async function scanCodexUsage({ roots, pricing = null, sinceMs = 0 }) {
  const files = []
  for (const root of roots) {
    for (const dir of ['sessions', 'archived_sessions']) listFiles(path.join(root, dir), files, (name) => ROLLOUT.test(name))
  }
  // Do mais antigo para o mais novo (o nome começa pela data): o fork é lido depois da conversa que copia.
  files.sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
  const present = new Set(files)
  codexCache.keepOnly(files)
  const rows = createUsageRows(pricing, 'codex')
  const seen = new Set()
  let filesRead = 0
  for (const file of files) {
    // Enquanto a CLI comprime ou reabre a conversa, os dois podem existir: vale o `.jsonl`.
    if (file.endsWith('.zst') && present.has(file.slice(0, -'.zst'.length))) continue
    let stat
    try {
      stat = fs.statSync(file)
    } catch {
      continue
    }
    // shortcut: fork de conversa parada há mais que o período conta a cópia de novo; ler o original se aparecer.
    if (sinceMs && stat.mtimeMs < sinceMs) continue
    filesRead += 1
    for (const record of await codexCache.records(file, stat)) {
      const { key, canBeCopy, time } = record
      if (canBeCopy && seen.has(key)) continue
      if (key) seen.add(key)
      if (!Number.isFinite(time) || time < sinceMs) continue
      rows.add(record)
    }
  }
  return rows.result({ filesRead, truncated: files.length >= MAX_FILES })
}

module.exports = { scanCodexUsage }
