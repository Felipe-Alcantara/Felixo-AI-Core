const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { readCodexThreadNames, readSessionTitle } = require('./agent-session-title.cjs')

// Mesma regra do renderer (`SESSION_ID_PATTERN` em agent-session.ts): um ID
// fora dela nunca vira referência, venha do histórico ou dos argumentos.
const SESSION_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{7,255}$/
const MAX_FILES = 3000
// Folga das datas de arquivo em volta do spawn (relógio de disco grosso).
const TIMESTAMP_TOLERANCE_MS = 2000
// Na busca ancorada na escrita, o arquivo da conversa nova nasce DEPOIS da
// escrita (a CLI só cria o histórico ao receber a mensagem). A folga para trás
// cobre só disco que trunca a data no segundo; maior que isso aceitaria a
// conversa de outro terminal que nasceu logo antes.
const CREATED_AFTER_TOLERANCE_MS = 1000
// Duas conversas mexidas a menos disto uma da outra não se separam por data.
const AMBIGUITY_WINDOW_MS = 250
// Lista de conversas para escolher: quantas por grupo e quantos arquivos se abrem.
const LIST_LIMIT = 30
const LIST_MAX_READS = 400
// Conversas vazias não gastam o teto acima, mas também têm um.
const LIST_MAX_EMPTY = 2000
// Arquivos consultados por vez na descoberta: milhares de `stat` pedidos juntos
// passariam na frente de todas as outras leituras de disco do app.
const SCAN_BATCH = 32

/**
 * Variáveis do ambiente do terminal que mudam onde cada CLI grava o
 * histórico. Um terminal com conta própria grava na pasta do perfil
 * (`CODEX_HOME`, `CLAUDE_CONFIG_DIR`, `HOME` do Gemini), então procurar na
 * pasta do login do sistema nunca achava a conversa, ou achava a de outra
 * conta aberta no mesmo diretório.
 */
const DISCOVERY_ENV_KEYS = Object.freeze(['CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GEMINI_HOME'])

/**
 * Só o que a descoberta lê do ambiente com que o terminal nasceu. O resto do
 * ambiente (chaves de API inclusive) não é guardado junto da sessão.
 *
 * @param {Record<string, string | undefined>} env - Ambiente do spawn.
 * @returns {{ env: Record<string, string>, homeDir: string | undefined }}
 *   `homeDir` só vem quando o perfil troca a HOME (Gemini); sem ele vale a
 *   home do sistema.
 */
function selectDiscoveryContext(env = {}) {
  const picked = {}
  for (const key of DISCOVERY_ENV_KEYS) {
    if (typeof env[key] === 'string' && env[key]) picked[key] = env[key]
  }
  const profileHome = typeof env.FELIXO_PROFILE_HOME === 'string' && env.FELIXO_PROFILE_HOME
    ? env.FELIXO_PROFILE_HOME
    : undefined
  return { env: picked, homeDir: profileHome }
}

/**
 * Finds only provider-owned session metadata created around this PTY spawn.
 * It never reads prompts, tool output, credentials or the conversation body.
 *
 * `createdAfter` (ms) troca a âncora da busca: em vez de "arquivo mexido perto
 * do spawn", só conta arquivo NASCIDO depois desse instante, e ganha o que
 * nasceu mais perto dele (a folga de 1 s para trás só entra quando nenhum
 * nasceu depois; ver `preferBornAfter`). É o que o gerenciador de PTY usa
 * quando a primeira mensagem chega depois da janela do spawn: minutos depois,
 * "mexido perto do spawn" pegaria a conversa de outro terminal ativo no mesmo
 * diretório.
 *
 * O Gemini é a exceção: cria o arquivo ao abrir, não na primeira mensagem. Com
 * `createdAfter`, vale o que nasceu desde o spawn (`startedAt`), e só se for um:
 * entre dois não há como saber qual é deste terminal.
 *
 * `excludeSessionIds` são conversas que já pertencem a outro terminal do app;
 * elas não concorrem (nem geram falso "ambíguo").
 *
 * `onlySessionId` é a conversa que o próprio terminal disse usar (status line
 * do Claude): só ela vale, seja qual for a data do arquivo.
 *
 * `platform` só muda a regra de caixa do `.project_root` do Gemini; existe
 * para o teste simular o Windows em qualquer sistema.
 *
 * `env` é o do spawn (`selectDiscoveryContext`); sem ele, nada vem do
 * processo: um `CODEX_HOME` ou `CLAUDE_CONFIG_DIR` herdado (a suíte rodando
 * num terminal de conta do Felixo) mudaria a pasta procurada sem ninguém pedir.
 *
 * Assíncrona porque roda no processo principal a cada 250 ms: com milhares de
 * arquivos no histórico, a versão síncrona congelava a janela.
 */
async function discoverAgentSession({
  command,
  cwd,
  startedAt,
  createdAfter,
  excludeSessionIds,
  onlySessionId,
  now = Date.now(),
  homeDir = os.homedir(),
  env = {},
  platform = process.platform,
}) {
  if (!command || !cwd || !Number.isFinite(startedAt)) return null

  const bornOnOpen = command === 'gemini' && Number.isFinite(createdAfter)
  const anchor = bornOnOpen ? startedAt : createdAfter
  const anchoredToCreation = Number.isFinite(anchor)
  const referenceAt = anchoredToCreation ? anchor : startedAt
  const bounds = {
    cwd,
    startedAt: onlySessionId ? 0 : referenceAt,
    now,
    createdAfter: anchoredToCreation ? anchor : null,
  }
  const request = { cwd, bounds, homeDir, env, platform, onlySessionId }

  const found = await (command === 'codex'
    ? discoverCodexSessions(request)
    : command === 'gemini'
      ? discoverGeminiSessions(request)
      : command === 'claude'
        ? discoverClaudeSessions(request)
      : [])

  const excluded = new Set(Array.isArray(excludeSessionIds) ? excludeSessionIds : [])
  const available = found.filter((candidate) =>
    !excluded.has(candidate.sessionId) && (!onlySessionId || candidate.sessionId === onlySessionId),
  )
  const candidates = dedupeBySessionId(
    anchoredToCreation ? preferBornAfter(available, anchor) : available,
    referenceAt,
  )

  if (candidates.length === 0 || (bornOnOpen && candidates.length > 1)) return null

  candidates.sort((left, right) =>
    Math.abs(left.anchorMs - referenceAt) - Math.abs(right.anchorMs - referenceAt),
  )

  // Two sessions started at the same time in the same workspace cannot be
  // associated safely by filesystem timestamps. Refuse instead of resuming
  // another conversation.
  if (candidates.length > 1) {
    const distance = Math.abs(candidates[0].anchorMs - candidates[1].anchorMs)
    if (distance < AMBIGUITY_WINDOW_MS) return null
  }

  const candidate = candidates[0]
  return {
    version: 1,
    provider: command,
    sessionId: candidate.sessionId,
    cwd,
    capturedAt: now,
    source: 'cli-history',
  }
}

/**
 * Conversas que a conta deste terminal tem no disco: ID, pasta, data de
 * modificação e um nome curto (`agent-session-title.cjs`), nada mais do corpo.
 * Conversa sem mensagem nem resposta fica de fora. Reaproveita os mesmos
 * leitores e as mesmas regras de pasta da descoberta, e devolve duas listas, da
 * mais recente para a mais antiga: `folder` (a pasta do bloco, as únicas que a
 * retomada exata aceita) e `account` (as outras pastas da mesma conta, que só
 * valem se o bloco passar para a pasta da conversa).
 *
 * Assíncrona pelo mesmo motivo da descoberta: roda no processo principal.
 *
 * @returns {Promise<Record<'folder' | 'account', Array<{ sessionId: string, cwd: string, modifiedAt: number, title?: string }>>>}
 */
async function listAgentSessions({
  command,
  cwd,
  homeDir = os.homedir(),
  env = {},
  platform = process.platform,
  limit = LIST_LIMIT,
}) {
  const empty = { folder: [], account: [] }
  if (!cwd || !['codex', 'gemini', 'claude'].includes(command)) return empty

  const request = { cwd, homeDir, env, platform }
  const list = { codex: listCodexEntries, gemini: listGeminiEntries, claude: listClaudeEntries }[command]
  const entries = await list(request)
  entries.sort((left, right) => right.modifiedAt - left.modifiedAt)

  const sameFolder = (other) => command === 'gemini'
    ? normalizeGeminiProjectRoot(other, platform) === normalizeGeminiProjectRoot(cwd, platform)
    : other === cwd
  const names = command === 'codex' ? await readCodexThreadNames(env.CODEX_HOME || path.join(homeDir, '.codex')) : null
  const result = { folder: [], account: [] }
  const seen = new Set()
  let reads = 0
  let emptyCount = 0
  for (const entry of entries) {
    if (result.folder.length >= limit && result.account.length >= limit) break
    if (reads >= LIST_MAX_READS || emptyCount >= LIST_MAX_EMPTY) break
    reads += 1
    const metadata = entry.parse(await readHead(entry.file))
    const sessionCwd = metadata?.cwd || entry.cwd
    if (!metadata || !sessionCwd || !isSafeSessionId(metadata.sessionId) || seen.has(metadata.sessionId)) continue
    const target = sameFolder(sessionCwd) ? result.folder : result.account
    if (target.length >= limit) continue
    const title = await readSessionTitle({ provider: command, file: entry.file, name: names?.get(metadata.sessionId) })
    if (title === null) {
      reads -= 1
      emptyCount += 1
      continue
    }
    seen.add(metadata.sessionId)
    target.push({ sessionId: metadata.sessionId, cwd: sessionCwd, modifiedAt: entry.modifiedAt, ...(title ? { title } : {}) })
  }
  return result
}

async function toListEntries(files, parse, cwd) {
  const entries = []
  for (let start = 0; start < files.length; start += SCAN_BATCH) {
    const batch = files.slice(start, start + SCAN_BATCH)
    entries.push(...(await Promise.all(batch.map(async (file) => {
      try {
        return [{ file, modifiedAt: (await fs.promises.stat(file)).mtimeMs, parse, cwd }]
      } catch {
        return []
      }
    }))).flat())
  }
  return entries
}

async function listCodexEntries({ homeDir, env }) {
  const root = env.CODEX_HOME || path.join(homeDir, '.codex')
  const files = await collectFilesAsync(path.join(root, 'sessions'), (name) => /^rollout-.*\.jsonl$/.test(name))
  return toListEntries(files, (head) => readCodexMetadata(firstLine(head)))
}

async function listGeminiEntries({ homeDir, env }) {
  const root = env.GEMINI_HOME || path.join(homeDir, '.gemini', 'tmp')
  const entries = []
  for (const directory of await collectDirectories(root)) {
    const owner = await readText(path.join(directory, '.project_root'))
    if (!owner) continue
    const files = await collectFilesAsync(path.join(directory, 'chats'), (name) => /^session-.*\.jsonl$/.test(name))
    entries.push(...(await toListEntries(files, (head) => readGeminiMetadata(firstLine(head)), owner)))
  }
  return entries
}

async function listClaudeEntries({ cwd, homeDir, env }) {
  const projects = path.join(env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude'), 'projects')
  const encoded = cwd.split(path.sep).join('-').replace(/[^A-Za-z0-9_-]/g, '-')
  // Fora da pasta do bloco o nome da pasta é uma codificação sem volta; a pasta
  // real vem do campo `cwd` das primeiras linhas.
  const entries = []
  for (const directory of await collectDirectories(projects)) {
    const own = path.basename(directory) === encoded
    const files = await collectFilesAsync(directory, (name) => name.endsWith('.jsonl'))
    entries.push(...(await toListEntries(files, own ? (head) => readClaudeMetadata(firstLine(head)) : readClaudeMetadataWithCwd, own ? cwd : undefined)))
  }
  return entries
}

function readClaudeMetadataWithCwd(head) {
  const lines = head.split(/\r?\n/)
  const metadata = readClaudeMetadata(lines[0])
  if (!metadata) return null
  for (const line of lines) {
    const found = parseJson(line)?.cwd
    if (typeof found === 'string' && found) return { ...metadata, cwd: found }
  }
  return null
}

async function discoverCodexSessions({ bounds, homeDir, env }) {
  const root = env.CODEX_HOME || path.join(homeDir, '.codex')
  const files = await collectFilesAsync(path.join(root, 'sessions'), (name) => /^rollout-.*\.jsonl$/.test(name))
  return readCandidates(files, bounds, readCodexMetadata)
}

async function discoverGeminiSessions({ cwd, bounds, homeDir, env, platform }) {
  const root = env.GEMINI_HOME || path.join(homeDir, '.gemini', 'tmp')
  // O Gemini grava o `.project_root` já normalizado e compara os dois lados
  // normalizados; comparar com `===` fazia a descoberta nunca casar no
  // Windows (lá ele grava tudo em minúsculas, até a letra do disco).
  const projectRoot = normalizeGeminiProjectRoot(cwd, platform)
  const found = []
  for (const directory of await collectDirectories(root)) {
    const owner = await readText(path.join(directory, '.project_root'))
    if (!owner || normalizeGeminiProjectRoot(owner, platform) !== projectRoot) continue
    const files = await collectFilesAsync(path.join(directory, 'chats'), (name) => /^session-.*\.jsonl$/.test(name))
    found.push(...(await readCandidates(files, bounds, (line) => ({ ...readGeminiMetadata(line), cwd }))))
  }
  return found
}

/**
 * Mesma normalização do Gemini (`ProjectRegistry.normalizePath`, conferida
 * no pacote 0.57.0): `path.resolve` e, só no win32, minúsculas. No macOS e no
 * Linux ele preserva a caixa, então aqui também: lá duas pastas que diferem
 * só na caixa podem ser projetos diferentes.
 */
function normalizeGeminiProjectRoot(value, platform) {
  if (platform === 'win32') return path.win32.resolve(value).toLowerCase()
  return path.posix.resolve(value)
}

async function discoverClaudeSessions({ cwd, bounds, homeDir, env, onlySessionId }) {
  const encodedProject = cwd
    .split(path.sep)
    .join('-')
    .replace(/[^A-Za-z0-9_-]/g, '-')
  // Mesma regra da CLI (conferida no pacote 2.1.283): `projects/` fica dentro
  // de CLAUDE_CONFIG_DIR quando ela existe, e só na falta dela em ~/.claude.
  const root = env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude')
  const files = await collectFilesAsync(
    path.join(root, 'projects', encodedProject),
    (name) => (onlySessionId ? name === `${onlySessionId}.jsonl` : name.endsWith('.jsonl')),
  )
  return readCandidates(files, bounds, (line) => {
    const metadata = readClaudeMetadata(line)
    return metadata ? { ...metadata, cwd } : null
  })
}

async function readCandidates(files, bounds, parseMetadata) {
  const found = []
  for (let start = 0; start < files.length; start += SCAN_BATCH) {
    const batch = files.slice(start, start + SCAN_BATCH)
    found.push(...(await Promise.all(batch.map((file) => readCandidate(file, bounds, parseMetadata)))).flat())
  }
  return found
}

async function readCandidate(file, bounds, parseMetadata) {
  let stat
  try {
    stat = await fs.promises.stat(file)
  } catch {
    return []
  }

  if (stat.mtimeMs < bounds.startedAt - TIMESTAMP_TOLERANCE_MS || stat.mtimeMs > bounds.now + TIMESTAMP_TOLERANCE_MS) {
    return []
  }

  // Busca ancorada na escrita: vale a data de criação. Conversa de outro
  // terminal que continua ativa tem mtime recente, mas nasceu antes da
  // escrita, e não pode passar pela conversa nova deste. Sistema de arquivos
  // sem data de criação devolve 0: aí resta o mtime.
  let anchorMs = stat.mtimeMs
  if (bounds.createdAfter !== null && bounds.createdAfter !== undefined) {
    anchorMs = stat.birthtimeMs > 0 ? stat.birthtimeMs : stat.mtimeMs
    if (anchorMs < bounds.createdAfter - CREATED_AFTER_TOLERANCE_MS) return []
  }

  const metadata = parseMetadata(firstLine(await readHead(file)))
  if (!metadata || metadata.cwd !== bounds.cwd || !isSafeSessionId(metadata.sessionId)) {
    return []
  }

  return [{ sessionId: metadata.sessionId, anchorMs }]
}

/**
 * Na busca ancorada na escrita, a folga para trás
 * ({@link CREATED_AFTER_TOLERANCE_MS}) só vale quando nenhum arquivo nasceu
 * em ou depois da escrita. Com a distância absoluta, a conversa de outro
 * terminal nascida 300 ms ANTES do Enter vencia a deste, nascida 600 ms
 * depois; a folga existe para o disco que trunca a data, não para competir
 * com quem nasceu do lado certo.
 */
function preferBornAfter(candidates, createdAfter) {
  const bornAfter = candidates.filter((candidate) => candidate.anchorMs >= createdAfter)
  return bornAfter.length > 0 ? bornAfter : candidates
}

/**
 * A mesma conversa em mais de um arquivo não é ambiguidade: fica o arquivo
 * mais perto da âncora. Sem isso, dois arquivos da MESMA sessão mexidos juntos
 * caíam na regra dos 250 ms e a descoberta devolvia "ambíguo" para uma
 * conversa só.
 */
function dedupeBySessionId(candidates, referenceAt) {
  const bySession = new Map()
  for (const candidate of candidates) {
    const current = bySession.get(candidate.sessionId)
    if (!current || Math.abs(candidate.anchorMs - referenceAt) < Math.abs(current.anchorMs - referenceAt)) {
      bySession.set(candidate.sessionId, candidate)
    }
  }
  return [...bySession.values()]
}

function readCodexMetadata(line) {
  const payload = parseJson(line)?.payload
  if (!payload || typeof payload !== 'object') return null
  return {
    sessionId: payload.session_id || payload.id,
    cwd: payload.cwd,
  }
}

function readGeminiMetadata(line) {
  const payload = parseJson(line)
  if (!payload || typeof payload !== 'object') return null
  return {
    sessionId: payload.sessionId,
    cwd: undefined,
  }
}

function readClaudeMetadata(line) {
  const payload = parseJson(line)
  if (!payload || typeof payload !== 'object') return null
  // Transcrição de subagente (`<sessionId>/subagents/agent-*.jsonl`, que a
  // varredura recursiva alcança) começa com `isSidechain: true` e carrega o
  // sessionId da conversa-mãe. Não é conversa que se retome; na busca
  // ancorada na escrita, o subagente de OUTRA conversa nascido depois da
  // escrita passaria pela conversa nova deste terminal.
  if (payload.isSidechain === true) return null
  return {
    sessionId: payload.sessionId,
    cwd: undefined,
  }
}

/**
 * @param {unknown} value
 * @returns {value is string}
 */
function isSafeSessionId(value) {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}

async function collectDirectories(root) {
  try {
    return (await fs.promises.readdir(root, { withFileTypes: true }))
      .filter((entry) => entry.isDirectory())
      .map((entry) => path.join(root, entry.name))
  } catch {
    return []
  }
}

async function collectFilesAsync(root, predicate) {
  const result = []
  const queue = [root]
  while (queue.length > 0 && result.length < MAX_FILES) {
    const directory = queue.shift()
    let entries
    try {
      entries = await fs.promises.readdir(directory, { withFileTypes: true })
    } catch {
      continue
    }
    takeEntries(directory, entries, predicate, queue, result)
  }
  return result
}

function takeEntries(directory, entries, predicate, queue, result) {
  // Nomes em ordem decrescente: as pastas AAAA/MM/DD e os rollouts mais
  // recentes entram antes do teto, que só corta os mais antigos.
  entries.sort((left, right) => (left.name < right.name ? 1 : left.name > right.name ? -1 : 0))
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name)
    // As conversas criadas no celular ficam em `<id>/remote-control/`: são do servidor do Remote Control.
    // Retomar uma delas num terminal copia o histórico e abre uma segunda sessão no celular.
    if (entry.isDirectory() && entry.name !== 'remote-control') queue.push(fullPath)
    else if (entry.isFile() && predicate(entry.name)) result.push(fullPath)
    if (result.length >= MAX_FILES) break
  }
}

async function readHead(file) {
  try {
    const handle = await fs.promises.open(file, 'r')
    try {
      const buffer = Buffer.alloc(64 * 1024)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
      return buffer.toString('utf8', 0, bytesRead)
    } finally {
      await handle.close()
    }
  } catch {
    return ''
  }
}

function firstLine(head) {
  return head.split(/\r?\n/, 1)[0]
}

async function readText(file) {
  try {
    return (await fs.promises.readFile(file, 'utf8')).trim()
  } catch {
    return ''
  }
}

function parseJson(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

module.exports = { DISCOVERY_ENV_KEYS, discoverAgentSession, isSafeSessionId, listAgentSessions, selectDiscoveryContext }
