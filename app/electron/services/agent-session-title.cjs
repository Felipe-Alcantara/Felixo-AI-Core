/**
 * Nome curto de cada linha de "Escolher outra conversa…": o título que a CLI
 * deu à conversa ou, sem ele, o começo da primeira mensagem da pessoa. É o
 * único trecho da lista que lê o corpo do histórico: só o nome sai daqui (até
 * 60 letras) e nada é registrado.
 */

const fs = require('node:fs')
const path = require('node:path')

const TITLE_MAX = 60
const CHUNK_BYTES = 64 * 1024
// Teto da procura pela primeira mensagem: anexos grandes vêm antes dela.
const SCAN_MAX_BYTES = 4 * 1024 * 1024
const RESPONSE = Object.freeze({})

/**
 * Por provedor: `{ text }` para mensagem da pessoa, `RESPONSE` para resposta do
 * agente e `null` para o resto.
 */
const READ_ACTIVITY = {
  claude(record) {
    if (!record || record.isSidechain || record.isMeta || record.isCompactSummary) return null
    if (record.type === 'assistant') return record.message?.model === '<synthetic>' ? null : RESPONSE
    return record.type === 'user' ? userMessage(record.message?.content) : null
  },
  codex(record) {
    const payload = record?.payload
    if (record?.type === 'event_msg' && payload?.type === 'user_message') return userMessage(payload.message)
    if (record?.type !== 'response_item' || payload?.type !== 'message') return null
    if (payload.role === 'assistant') return RESPONSE
    return payload.role === 'user' ? userMessage(payload.content) : null
  },
  gemini(record) {
    // A CLI regrava o histórico em `$set.messages`.
    const messages = Array.isArray(record?.$set?.messages) ? record.$set.messages : [record]
    for (const message of messages) {
      if (message?.type === 'gemini') return RESPONSE
      const found = message?.type === 'user' ? userMessage(message.content) : null
      if (found) return found
    }
    return null
  },
}

/**
 * @param {{ provider: 'claude' | 'codex' | 'gemini', file: string, name?: string }} input
 *   `name`: título que a CLI guarda fora do arquivo (`thread_name` do Codex).
 * @returns {Promise<string | null>} `''` quando não há nome a mostrar; `null` para a
 *   conversa sem mensagem nem resposta (a que um `claude -p /model` deixa).
 */
async function readSessionTitle({ provider, file, name }) {
  try {
    const handle = await fs.promises.open(file, 'r')
    try {
      return clip(name || (await readCliTitle(provider, handle))) || (await readFirstMessage(provider, handle))
    } finally {
      await handle.close()
    }
  } catch {
    return ''
  }
}

/** Nomes que o Codex dá às conversas; a última linha de cada ID vale. */
async function readCodexThreadNames(root) {
  const names = new Map()
  try {
    for (const line of (await fs.promises.readFile(path.join(root, 'session_index.jsonl'), 'utf8')).split('\n')) {
      const entry = parseJson(line)
      if (entry?.id && typeof entry.thread_name === 'string') names.set(entry.id, entry.thread_name)
    }
  } catch {
    // Sem o índice, vale a primeira mensagem.
  }
  return names
}

// Último título gravado no fim do arquivo. O que a pessoa deu vale mais que o automático.
async function readCliTitle(provider, handle) {
  if (provider === 'codex') return ''
  const { size } = await handle.stat()
  const buffer = Buffer.alloc(Math.min(size, CHUNK_BYTES))
  await handle.read(buffer, 0, buffer.length, size - buffer.length)
  let custom
  let automatic
  for (const line of buffer.toString('utf8').split('\n')) {
    const record = parseJson(line)
    if (provider === 'gemini') automatic = record?.$set?.summary ?? record?.summary ?? automatic
    else if (record?.type === 'custom-title') custom = record.customTitle
    else if (record?.type === 'ai-title') automatic = record.aiTitle
  }
  return custom || automatic
}

// Se o teto cortar a procura, a conversa fica na lista, sem nome.
async function readFirstMessage(provider, handle) {
  let active = false
  for await (const record of readRecords(handle)) {
    const found = READ_ACTIVITY[provider](record)
    if (found?.text) return clip(found.text)
    if (found) active = true
  }
  return active || (await handle.stat()).size > SCAN_MAX_BYTES ? '' : null
}

async function* readRecords(handle) {
  const chunk = Buffer.alloc(CHUNK_BYTES)
  let pending = []
  for (let position = 0; position < SCAN_MAX_BYTES; ) {
    const { bytesRead: read } = await handle.read(chunk, 0, chunk.length, position)
    if (read === 0) break
    position += read
    let start = 0
    for (let end = chunk.indexOf(10); end !== -1 && end < read; end = chunk.indexOf(10, start)) {
      yield parseJson(Buffer.concat([...pending, chunk.subarray(start, end)]).toString('utf8'))
      pending = []
      start = end + 1
    }
    if (start < read) pending.push(Buffer.from(chunk.subarray(start, read)))
  }
  if (pending.length > 0) yield parseJson(Buffer.concat(pending).toString('utf8'))
}

// `null` para resultado de ferramenta e para o que a própria CLI injetou.
function userMessage(content) {
  const parts = Array.isArray(content) ? content : [{ text: content }]
  if (parts.some((part) => part?.type === 'tool_result')) return null
  const text = parts
    .map((part) => (typeof part?.text === 'string' ? part.text.trim() : ''))
    .find((value) => value && !value.startsWith('<') && !value.startsWith('# AGENTS.md instructions'))
  if (text) return { text }
  return parts.some((part) => part?.type === 'image' || part?.type === 'input_image') ? { text: '' } : null
}

function clip(value) {
  if (typeof value !== 'string') return ''
  const chars = Array.from(value.slice(0, 1000).replace(/\s+/g, ' ').trim())
  return chars.length > TITLE_MAX ? `${chars.slice(0, TITLE_MAX - 1).join('').trimEnd()}…` : chars.join('')
}

function parseJson(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

module.exports = { readCodexThreadNames, readSessionTitle }
