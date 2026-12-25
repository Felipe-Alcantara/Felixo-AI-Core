'use strict'

const fs = require('node:fs')
const path = require('node:path')
const readline = require('node:readline')
const { pipeline } = require('node:stream')
const zlib = require('node:zlib')
const { createUsageRows, createReadCache, listFiles, readActivity, toCount, MAX_FILES, MAX_GAP_MS } = require('./claude-usage-history.cjs')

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
const LINE_TYPES = ['"token_count"', '"token_usage_record"', '"turn_context"', '"session_meta"', '"task_started"', '"task_complete"', '"turn_aborted"']
// Toda linha do rollout começa pelo carimbo: lê só ele, sem interpretar as linhas grandes.
const TIMESTAMP = /^\{"timestamp":"([^"]+)"/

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

/**
 * Um registro por pedido do rollout; `canBeCopy` diz se ele pode repetir o de outro arquivo. A sessão,
 * o projeto e os intervalos de trabalho (só dentro de um turno) vão junto.
 */
async function readCodexFile(file, records) {
  let project = null
  let forked = false
  let model = null
  let lastTotal = null
  let hasRecords = false
  let turn = null
  records.session = path.basename(file)
  records.project = null
  records.work = []
  const lines = openLines(file)
  try {
    for await (const line of lines) {
      // O `turn_context` não move o relógio: o intervalo seguinte já sai com o modelo dele.
      if (turn && !line.includes('"task_started"') && !line.includes('"turn_context"')) {
        const time = Date.parse(TIMESTAMP.exec(line)?.[1])
        // O que termina na resposta da pessoa a uma pergunta do agente é espera, não trabalho.
        const answer = turn.asked && line.includes(turn.asked) && line.includes('"function_call_output"')
        if (answer) turn.asked = null
        else if (model && time > turn.time) {
          records.work.push({ id: `${turn.id} ${time}`, model, start: Math.max(turn.time, time - MAX_GAP_MS), end: time })
        }
        // Sem modelo ainda, o relógio espera: o intervalo sai inteiro quando ele aparecer.
        if (model && Number.isFinite(time)) turn.time = time
        if (line.includes('"request_user_input"')) turn.asked = /"call_id":"([^"]+)"/.exec(line)?.[1] ?? turn.asked
      }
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
          records.session = payload?.session_id ?? payload?.id ?? records.session
          if (project !== 'sem projeto') records.project = project
        }
        continue
      }
      if (entry.type === 'turn_context') {
        if (typeof payload?.model === 'string') model = payload.model
        continue
      }
      if (payload?.type === 'task_started') {
        turn = { id: payload.turn_id, time: Date.parse(entry.timestamp) }
        continue
      }
      if (payload?.type === 'task_complete' || payload?.type === 'turn_aborted') {
        turn = null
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

/** Os rollouts de cada `CODEX_HOME`, do mais antigo para o mais novo. */
function listRollouts(roots) {
  const files = []
  for (const root of roots) {
    for (const dir of ['sessions', 'archived_sessions']) listFiles(path.join(root, dir), files, (name) => ROLLOUT.test(name))
  }
  // Do mais antigo para o mais novo (o nome começa pela data): o fork é lido depois da conversa que copia.
  files.sort((a, b) => path.basename(a).localeCompare(path.basename(b)))
  codexCache.keepOnly(files)
  const present = new Set(files)
  // Enquanto a CLI comprime ou reabre a conversa, os dois podem existir: vale o `.jsonl`.
  return { files: files.filter((file) => !file.endsWith('.zst') || !present.has(file.slice(0, -'.zst'.length))), truncated: files.length >= MAX_FILES }
}

async function readCodexActivity(roots) {
  const { files, truncated } = listRollouts(roots)
  return { ...(await readActivity(files, codexCache)), truncated }
}

/**
 * @param {{ roots: string[], pricing?: object | null, sinceMs?: number }} params
 *   `roots`: cada `CODEX_HOME` (`~/.codex` e o de cada perfil de conta).
 */
async function scanCodexUsage({ roots, pricing = null, sinceMs = 0 }) {
  const { files, truncated } = listRollouts(roots)
  const rows = createUsageRows(pricing, 'codex')
  const seen = new Set()
  let filesRead = 0
  for (const file of files) {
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
  return rows.result({ filesRead, truncated })
}

module.exports = { scanCodexUsage, readCodexActivity }
