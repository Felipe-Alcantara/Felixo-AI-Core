const path = require('node:path')
const {
  normalizeEdge,
  normalizeNode,
} = require('./storage/canvas-repository.cjs')
const {
  EXPORT_MAX_BYTES_PER_TERMINAL,
  EXPORT_MAX_TOTAL_BYTES,
} = require('./pty-output-archive.cjs')
const { redactUrlSecrets } = require('./url-secret-redaction.cjs')

const CANVAS_TRANSFER_FORMAT = 'felixo-canvas'
const CANVAS_TRANSFER_VERSION = 1
const MAX_NODES = 5_000
const MAX_EDGES = 10_000
const MAX_FILES = 5_000
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_TOTAL_FILE_BYTES = 50 * 1024 * 1024
const PORTABLE_AGENT_COMMANDS = new Set(['claude', 'codex', 'gemini'])
// Mesmo teto do cartão "Agente na nuvem" (cloud-session-state.ts e cloud-session-input.cjs).
const CLOUD_TASK_MAX = 4000

function createCanvasBundle({ nodes, edges, files, terminalOutputs }) {
  return normalizeCanvasBundle({
    format: CANVAS_TRANSFER_FORMAT,
    version: CANVAS_TRANSFER_VERSION,
    exportedAt: new Date().toISOString(),
    nodes,
    edges,
    files,
    ...(terminalOutputs ? { terminalOutputs } : {}),
  })
}

function parseCanvasBundle(value) {
  let parsed = value
  if (typeof value === 'string') {
    try {
      parsed = JSON.parse(value)
    } catch {
      throw new Error('Arquivo .fxcanvas invalido: JSON malformado.')
    }
  }

  return normalizeCanvasBundle(parsed)
}

function normalizeCanvasBundle(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Arquivo .fxcanvas invalido.')
  }
  if (value.format !== CANVAS_TRANSFER_FORMAT) {
    throw new Error('Formato de canvas nao reconhecido.')
  }
  if (value.version !== CANVAS_TRANSFER_VERSION) {
    throw new Error(`Versao de canvas nao suportada: ${String(value.version)}.`)
  }

  requireArrayWithinLimit(value.nodes, MAX_NODES, 'nos')
  requireArrayWithinLimit(value.edges, MAX_EDGES, 'conexoes')
  requireArrayWithinLimit(value.files, MAX_FILES, 'arquivos')

  const nodeIds = new Set()
  const nodes = value.nodes.map((rawNode) => {
    const node = normalizeNode(rawNode)
    if (nodeIds.has(node.id)) {
      throw new Error(`ID de no duplicado: ${node.id}.`)
    }
    nodeIds.add(node.id)

    if (node.type === 'terminal') {
      // Paths and CLI arguments are machine-specific and could execute imported
      // instructions. Keep only known agent binaries, launched with safe defaults.
      // A terminal mounts a fresh PTY and automatically submits `initialText`.
      // Keeping it in an imported package would turn a crafted .fxcanvas into
      // arbitrary command/prompt execution as soon as the node is mounted.
      // Machine-specific args/cwd are also intentionally not portable.
      // A retomada também não viaja: a conversa atual, a anterior e a falha
      // registrada carregam ID de conversa, pasta e conta desta máquina.
      const {
        cwd: _cwd,
        args: _args,
        initialText: _initialText,
        agentSession: _agentSession,
        previousAgentSession: _previousAgentSession,
        resumeFailure: _resumeFailure,
        // O ponto de salvamento do workflow também é desta máquina e desta execução.
        workMark: _workMark,
        command,
        ...portableData
      } = node.data
      return {
        ...node,
        data: {
          ...portableData,
          ...(PORTABLE_AGENT_COMMANDS.has(command) ? { command } : {}),
        },
      }
    }
    if (node.type === 'cloud-session') {
      // O cartão da nuvem viaja só como rascunho: a sessão, o ID, a pasta, a
      // conta e os follow-ups são desta pessoa e desta máquina, e um cartão
      // importado como "criada" ou "disparando" mostraria uma sessão que não
      // existe. Importar nunca dispara nada (I8 do spec). Lista fechada de
      // campos: o que não está aqui não atravessa.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      const { label, orderIndex, frameColor, cloudTask } = data
      return {
        ...node,
        data: {
          ...(typeof label === 'string' ? { label } : {}),
          ...(Number.isInteger(orderIndex) ? { orderIndex } : {}),
          ...(typeof frameColor === 'string' ? { frameColor } : {}),
          cloudTask: typeof cloudTask === 'string' ? cloudTask.slice(0, CLOUD_TASK_MAX) : '',
          cloudStatus: 'draft',
          cloudFollowUps: [],
        },
      }
    }
    if (node.type === 'claude-api') {
      // O bloco de conversa viaja vazio: a conta, a pasta, o contexto e a
      // conversa são desta pessoa e desta máquina. Ficam só o nome e as
      // escolhas de modelo; quem importa escolhe a conta de novo.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      const { label, orderIndex, frameColor, apiModel, apiEffort, apiYolo } = data
      return {
        ...node,
        data: {
          ...(typeof label === 'string' ? { label } : {}),
          ...(Number.isInteger(orderIndex) ? { orderIndex } : {}),
          ...(typeof frameColor === 'string' ? { frameColor } : {}),
          ...(typeof apiModel === 'string' ? { apiModel } : {}),
          ...(typeof apiEffort === 'string' ? { apiEffort } : {}),
          ...(apiYolo === true ? { apiYolo } : {}),
        },
      }
    }
    if (node.type === 'group' && Array.isArray(node.data?.orchestration?.tasks)) {
      // A task vinda do bloco Tarefas Notion guarda o corpo da página, a conexão e a
      // pasta enquanto espera a vez: tudo é desta pessoa e desta máquina.
      const tasks = node.data.orchestration.tasks.map((task) => {
        if (!task?.notionConnectionId) return task
        const { notionConnectionId: _connection, contexto: _contexto, pasta: _pasta, ...portableTask } = task
        return portableTask
      })
      return { ...node, data: { ...node.data, orchestration: { ...node.data.orchestration, tasks } } }
    }
    if (node.type === 'phone-session') {
      const { phoneSessionId: _session, ...portable } = node.data ?? {}
      return { ...node, data: portable }
    }
    if (node.type === 'n8nExecutions') {
      // O filtro aponta para um workflow da instância desta pessoa; a marca de falhas é daqui.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      const { workflowId: _workflowId, falhasVistasAte: _falhasVistasAte, ...portableData } = data
      return { ...node, data: portableData }
    }
    if (node.type === 'diagram') {
      // O texto viaja (é a fonte do desenho); o arquivo a que ele estava ligado é desta máquina.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      const { filePath: _filePath, fileName: _fileName, fileLabel: _fileLabel, ...portableData } = data
      return { ...node, data: portableData }
    }
    if (node.type === 'webpage') {
      // O banco local guarda a URL completa; o arquivo que sai do computador
      // leva a URL sem tokens (code, access_token, X-Amz-*...). Decisão de 16/11/2026.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      if (typeof data.url === 'string') return { ...node, data: { ...data, url: redactUrlSecrets(data.url) } }
    }
    if (node.type === 'file') {
      // External paths are machine-specific and may point at private files.
      // Keep the image/text label and safe metadata, but force repair after an
      // import instead of exporting an absolute path or granting a new read.
      const data = node.data && typeof node.data === 'object' ? node.data : {}
      if (node.data.fileKind === 'image' || typeof data.filePath === 'string') {
        const { filePath: _filePath, temporary: _temporary, ...portableData } = data
        return { ...node, data: portableData }
      }
    }
    return node
  })

  const nodesById = new Map(nodes.map((node) => [node.id, node]))
  const referencedFileNames = new Map()
  for (const node of nodes) {
    if (!node.parentId) {
      continue
    }
    const parent = nodesById.get(node.parentId)
    if (!parent || parent.type !== 'group') {
      throw new Error(`No ${node.id} aponta para um grupo inexistente.`)
    }
  }
  for (const node of nodes) {
    if (node.type !== 'file') {
      continue
    }
    // Imagem e bloco que aponta para um arquivo de fora (só rótulo; o caminho não viaja) não têm .md.
    if (node.data?.fileKind === 'image' || (node.data?.fileName === undefined && node.data?.fileLabel)) {
      continue
    }
    const name = typeof node.data.fileName === 'string' ? node.data.fileName.trim() : ''
    if (!name || name !== path.basename(name) || !/\.md$/i.test(name)) {
      throw new Error(`No ${node.id} possui um nome de arquivo Markdown invalido.`)
    }
    referencedFileNames.set(name.toLowerCase(), name)
  }

  const edgeIds = new Set()
  const edges = value.edges.map((rawEdge) => {
    const edge = normalizeEdge(rawEdge)
    if (edgeIds.has(edge.id)) {
      throw new Error(`ID de conexao duplicado: ${edge.id}.`)
    }
    if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target)) {
      throw new Error(`Conexao ${edge.id} aponta para um no inexistente.`)
    }
    edgeIds.add(edge.id)
    return edge
  })

  let totalFileBytes = 0
  const fileNames = new Set()
  const providedFiles = value.files.map((rawFile) => {
    if (!rawFile || typeof rawFile !== 'object' || Array.isArray(rawFile)) {
      throw new Error('Arquivo Markdown invalido no pacote.')
    }
    const name = typeof rawFile.name === 'string' ? rawFile.name.trim() : ''
    if (!name || name !== path.basename(name) || !/\.md$/i.test(name)) {
      throw new Error('Nome de arquivo Markdown invalido no pacote.')
    }
    const normalizedName = name.toLowerCase()
    if (fileNames.has(normalizedName)) {
      throw new Error(`Arquivo Markdown duplicado: ${name}.`)
    }
    if (typeof rawFile.content !== 'string') {
      throw new Error(`Conteudo invalido para ${name}.`)
    }

    const size = Buffer.byteLength(rawFile.content, 'utf8')
    if (size > MAX_FILE_BYTES) {
      throw new Error(`Arquivo Markdown muito grande: ${name}.`)
    }
    totalFileBytes += size
    if (totalFileBytes > MAX_TOTAL_FILE_BYTES) {
      throw new Error('O pacote excede o limite total de 50 MB em arquivos Markdown.')
    }

    fileNames.add(normalizedName)
    return { name, content: rawFile.content }
  })
  const providedFilesByName = new Map(
    providedFiles.map((file) => [file.name.toLowerCase(), file]),
  )
  const files = Array.from(referencedFileNames.entries())
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([normalizedName, name]) => ({
      name,
      content: providedFilesByName.get(normalizedName)?.content ?? '',
    }))
  const terminalOutputs = normalizeTerminalOutputs(value.terminalOutputs, nodeIds)

  return {
    format: CANVAS_TRANSFER_FORMAT,
    version: CANVAS_TRANSFER_VERSION,
    exportedAt:
      typeof value.exportedAt === 'string' && !Number.isNaN(Date.parse(value.exportedAt))
        ? value.exportedAt
        : new Date().toISOString(),
    nodes,
    edges,
    files,
    // Pacote sem a saída (o padrão, e todo pacote antigo) fica igual ao de antes.
    ...(terminalOutputs.length > 0 ? { terminalOutputs } : {}),
  }
}

/**
 * Saída arquivada dos terminais, só quando a pessoa pediu "Exportar com a
 * saída dos terminais". Vai crua (decisão de 11/11/2026): o texto só volta
 * para o arquivo em disco do bloco, nunca é enviado ao terminal.
 *
 * @param {unknown} value
 * @param {Set<string>} nodeIds
 * @returns {Array<{ nodeId: string, text: string, truncated: boolean }>}
 */
function normalizeTerminalOutputs(value, nodeIds) {
  if (value === undefined) {
    return []
  }
  requireArrayWithinLimit(value, MAX_NODES, 'saidas de terminal')

  let totalBytes = 0
  const seen = new Set()
  return value.map((raw) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('Saida de terminal invalida no pacote.')
    }
    const nodeId = typeof raw.nodeId === 'string' ? raw.nodeId : ''
    if (!nodeIds.has(nodeId) || seen.has(nodeId)) {
      throw new Error('Saida de terminal sem bloco correspondente no pacote.')
    }
    if (typeof raw.text !== 'string') {
      throw new Error('Texto invalido na saida de terminal do pacote.')
    }
    const size = Buffer.byteLength(raw.text, 'utf8')
    if (size > EXPORT_MAX_BYTES_PER_TERMINAL) {
      throw new Error('Saida de terminal muito grande no pacote.')
    }
    totalBytes += size
    if (totalBytes > EXPORT_MAX_TOTAL_BYTES) {
      throw new Error('O pacote excede o limite total de saida de terminal.')
    }
    seen.add(nodeId)
    return { nodeId, text: raw.text, truncated: raw.truncated === true }
  })
}

function requireArrayWithinLimit(value, limit, label) {
  if (!Array.isArray(value)) {
    throw new Error(`Lista de ${label} invalida no pacote.`)
  }
  if (value.length > limit) {
    throw new Error(`O pacote excede o limite de ${limit} ${label}.`)
  }
}

module.exports = {
  CANVAS_TRANSFER_FORMAT,
  CANVAS_TRANSFER_VERSION,
  createCanvasBundle,
  parseCanvasBundle,
}
