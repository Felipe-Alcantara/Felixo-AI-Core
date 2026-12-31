/**
 * @module claude-conversation-transcript
 * A conversa de um terminal Claude, lida do arquivo que a própria CLI grava
 * (`projects/<pasta>/<sessionId>.jsonl`), para a passagem e a troca de conta.
 * Em tela cheia o xterm só tem a tela de agora. Somente leitura.
 *
 * O formato é interno do Claude Code e muda entre versões: campo desconhecido
 * ou de outro tipo conta como ausente, e sem texto aproveitável o resultado é
 * `null` (quem chama cai na tela).
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const readline = require('node:readline')
const { statuslineFileId } = require('./agent-usage-session-capture.cjs')
const { isSafeSessionId } = require('./agent-session-discovery.cjs')

// Cabe no teto da redação e do arquivo de contexto (32 MiB em UTF-8).
const MAX_CONVERSATION_CHARS = 8_000_000
const HEAD_FRACTION = 0.3
const MAX_TOOL_SUMMARY_CHARS = 200
const CUT_MARK =
  '\n\n[... trecho do meio do histórico omitido por tamanho; o começo e a parte recente estão na íntegra ...]\n\n'
const TOOL_DETAIL_KEYS = ['file_path', 'command', 'pattern', 'url', 'query', 'description', 'prompt', 'skill']

/**
 * A conversa atual do terminal. A status line vale mais que a referência do
 * spawn: acompanha o `/clear` e o `/resume` feitos dentro da CLI.
 */
function currentSessionId({ ptySessionId, agentSessionId, statuslineSessionsDir, spawnedAt }) {
  if (statuslineSessionsDir && ptySessionId) {
    try {
      const file = path.join(statuslineSessionsDir, `${statuslineFileId(ptySessionId)}.json`)
      const capture = JSON.parse(fs.readFileSync(file, 'utf8'))
      // Captura mais velha que o processo é do terminal de antes do Reiniciar.
      if (Date.parse(capture.measuredAt) >= spawnedAt && isSafeSessionId(capture.agentSessionId)) {
        return capture.agentSessionId
      }
    } catch {
      // Sem status line: vale a referência do app.
    }
  }
  return isSafeSessionId(agentSessionId) ? agentSessionId : null
}

/** O ID é único entre as pastas: procurar nele dispensa refazer a codificação do diretório. */
function findSessionFile(projectsDir, sessionId) {
  let entries
  try {
    entries = fs.readdirSync(projectsDir, { withFileTypes: true })
  } catch {
    return null
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = path.join(projectsDir, entry.name, `${sessionId}.jsonl`)
    if (fs.statSync(file, { throwIfNoEntry: false })?.isFile()) return file
  }
  return null
}

function textOf(content) {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map((block) => (block?.type === 'text' && typeof block.text === 'string' ? block.text : block?.type === 'image' ? '[imagem]' : ''))
    .filter(Boolean)
    .join('\n')
}

/** O que a pessoa escreveu, sem o que a CLI injeta; comando de barra vira `/nome argumentos`. */
function cleanUserText(value) {
  const text = value.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '').trim()
  if (text.startsWith('<local-command-') || text.startsWith('<task-notification')) return ''
  const command = /<command-name>([^<]*)<\/command-name>/.exec(text)
  if (!command) return text
  const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(text)?.[1].trim()
  return args ? `${command[1]} ${args}` : command[1]
}

function toolDetail(block) {
  const input = block.input && typeof block.input === 'object' ? block.input : {}
  const detail = TOOL_DETAIL_KEYS.map((key) => input[key]).find((value) => typeof value === 'string' && value.trim())
  return detail ? detail.replace(/\s+/g, ' ').trim().slice(0, MAX_TOOL_SUMMARY_CHARS) : ''
}

/**
 * Os trechos `[quem, texto, ferramenta?]` de uma linha do arquivo; na ferramenta
 * (o nome dela vem no terceiro), o texto é o resumo do pedido. `questions` guarda
 * os IDs das perguntas ao usuário: a resposta vem como resultado de ferramenta.
 */
function readEntry(entry, questions, hasEarlierText) {
  if (!entry || typeof entry !== 'object' || entry.isSidechain || entry.isMeta) return []

  // Mensagem digitada enquanto o Claude trabalhava.
  const queued = entry.type === 'attachment' ? entry.attachment : null
  if (queued) {
    if (queued.type !== 'queued_command' || queued.commandMode !== 'prompt' || queued.isMeta) return []
    if (queued.origin?.kind && queued.origin.kind !== 'human') return []
    const text = cleanUserText(textOf(queued.prompt))
    return text ? [['Usuário', text]] : []
  }

  const content = entry.message?.content

  if (entry.type === 'assistant') {
    if (!Array.isArray(content)) return []
    return content.flatMap((block) => {
      if (block?.type === 'text' && typeof block.text === 'string' && block.text.trim()) {
        return [['Claude', block.text.trim()]]
      }
      if (block?.type !== 'tool_use' || typeof block.name !== 'string') return []
      if (block.name === 'AskUserQuestion') questions.add(block.id)
      return [['Claude', toolDetail(block), block.name]]
    })
  }

  if (entry.type !== 'user') return []
  // O resumo da compactação só entra quando o arquivo não traz o que veio antes.
  if (entry.isCompactSummary && hasEarlierText) return []
  if (entry.origin?.kind && entry.origin.kind !== 'human') return []

  const parts = Array.isArray(content)
    ? content
        .filter((block) => block?.type === 'tool_result' && questions.has(block.tool_use_id))
        .map((block) => ['Usuário', textOf(block.content).trim()])
        .filter(([, text]) => text)
    : []
  const text = cleanUserText(textOf(content))
  if (text) parts.push(['Usuário', text])
  return parts
}

function cutMiddle(value, maxChars) {
  if (value.length <= maxChars) return { text: value, truncated: false }
  const budget = Math.max(0, maxChars - CUT_MARK.length)
  const head = Math.floor(budget * HEAD_FRACTION)
  return { text: value.slice(0, head) + CUT_MARK + value.slice(value.length - (budget - head)), truncated: true }
}

/** Linha a linha, sem carregar o arquivo (que passa de centenas de MB). */
async function readConversationFile(file, { maxChars = MAX_CONVERSATION_CHARS } = {}) {
  const handle = await fs.promises.open(file, 'r')
  const questions = new Set()
  const output = []
  let speaker = null
  try {
    const lines = readline.createInterface({
      input: handle.createReadStream({ encoding: 'utf8', autoClose: false }),
      crlfDelay: Infinity,
    })
    for await (const line of lines) {
      let entry
      try {
        entry = JSON.parse(line)
      } catch {
        continue // linha em branco ou a última ainda sendo escrita
      }
      for (const [who, said, tool] of readEntry(entry, questions, output.length > 0)) {
        const text = tool ? `[ferramenta ${tool}${said ? `: ${said}` : ''}]` : said
        output.push(who === speaker ? text : `${output.length ? '\n' : ''}${who}:\n${text}`)
        speaker = who
      }
    }
  } finally {
    await handle.close()
  }
  return output.length ? cutMiddle(output.join('\n'), maxChars) : null
}

const LIVE_LIMIT = 500
const LIVE_CHUNK_BYTES = 1024 * 1024

/**
 * A conversa como lista de mensagens, para acompanhar ao vivo: cada leitura
 * continua de onde a anterior parou. O arquivo só cresce; se encolher, recomeça.
 *
 * @param {string} file
 * @param {{ limit?: number }} [options] - Quantas mensagens guardar (as últimas).
 * @returns {{ read: () => Promise<{ items: Array<{ id: number, role: 'user' | 'assistant' | 'tool', text: string, name?: string }>,
 *   omitted: number, asking: boolean, results: number }> }}
 *   `asking`: o Claude fez uma pergunta que ainda não teve resposta. `results`: quantas linhas da pessoa
 *   ou de resultado de ferramenta já passaram; subir quer dizer que uma espera acabou. Rejeita sem o arquivo.
 */
function createConversationReader(file, { limit = LIVE_LIMIT } = {}) {
  let state
  let queue = Promise.resolve()
  const reset = () => {
    state = { offset: 0, rest: Buffer.alloc(0), items: [], count: 0, questions: new Set(), open: new Set(), results: 0 }
  }
  reset()

  function take(line) {
    let entry
    try {
      entry = JSON.parse(line)
    } catch {
      return
    }
    for (const [who, text, tool] of readEntry(entry, state.questions, state.count > 0)) {
      state.count += 1
      state.items.push(
        tool ? { id: state.count, role: 'tool', name: tool, text } : { id: state.count, role: who === 'Claude' ? 'assistant' : 'user', text },
      )
    }
    if (state.items.length > limit) state.items.splice(0, state.items.length - limit)
    const content = Array.isArray(entry?.message?.content) ? entry.message.content : []
    for (const block of content) {
      if (block?.type === 'tool_use' && state.questions.has(block.id)) state.open.add(block.id)
      if (block?.type === 'tool_result') state.open.delete(block.tool_use_id)
    }
    if (entry?.type === 'user' && !entry.isSidechain) state.results += 1
  }

  async function readNew() {
    const handle = await fs.promises.open(file, 'r')
    try {
      const { size } = await handle.stat()
      if (size < state.offset) reset()
      while (state.offset < size) {
        const chunk = Buffer.alloc(Math.min(LIVE_CHUNK_BYTES, size - state.offset))
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, state.offset)
        if (bytesRead === 0) break
        state.offset += bytesRead
        // Em bytes: o fim lido pode cortar uma linha, ou um caractere, ao meio.
        const data = Buffer.concat([state.rest, chunk.subarray(0, bytesRead)])
        const end = data.lastIndexOf(10) + 1
        state.rest = data.subarray(end)
        for (const line of data.toString('utf8', 0, end).split('\n')) if (line.trim()) take(line)
      }
    } finally {
      await handle.close()
    }
    return { items: [...state.items], omitted: state.count - state.items.length, asking: state.open.size > 0, results: state.results }
  }

  return {
    read() {
      const reading = queue.then(readNew)
      queue = reading.catch(() => {})
      return reading
    },
  }
}

/**
 * @param {{ ptySessionId: string, agentSessionId?: string | null, configDir?: string,
 *   homeDir?: string, spawnedAt: number, statuslineSessionsDir?: string }} target
 * @returns {Promise<{ text: string, truncated: boolean } | null>} `null` sem arquivo legível.
 */
async function readClaudeConversation(target) {
  const sessionId = currentSessionId(target)
  if (!sessionId) return null
  const root = target.configDir || path.join(target.homeDir || os.homedir(), '.claude')
  const file = findSessionFile(path.join(root, 'projects'), sessionId)
  if (!file) return null
  try {
    return await readConversationFile(file)
  } catch {
    return null
  }
}

module.exports = { MAX_CONVERSATION_CHARS, createConversationReader, currentSessionId, findSessionFile, readClaudeConversation, readConversationFile }
