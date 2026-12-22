import { translate } from '../../i18n/i18n-store'
import type {
  ChatMessage,
  ContextAttachment,
  Model,
  Project,
  QaLogEntry,
} from '../types'
import type { TerminalOutputSession } from '../hooks/useTerminalOutput'

export type ExportFormat = 'json' | 'markdown' | 'text' | 'analysis'

type ExportChatParams = {
  format: ExportFormat
  fileName?: string
  messages: ChatMessage[]
  models: Model[]
  activeProjects: Project[]
  attachments: ContextAttachment[]
  terminalSessions: TerminalOutputSession[]
}

type ExportResult = {
  ok: boolean
  canceled?: boolean
  filePath?: string
  message?: string
}

type QaLogSnapshot = {
  entries: QaLogEntry[]
  error?: string
}

export async function exportChat(params: ExportChatParams): Promise<ExportResult> {
  const exportedAt = new Date().toISOString()
  const title = createExportTitle(params.messages)
  const qaLogSnapshot =
    params.format === 'analysis'
      ? await loadQaLogSnapshot()
      : { entries: [] }
  const content =
    params.format === 'json'
      ? createJsonExport(params, exportedAt, title)
      : params.format === 'text'
        ? createTextExport(params, exportedAt, title)
        : params.format === 'analysis'
          ? createAnalysisMarkdownExport(
              params,
              exportedAt,
              title,
              qaLogSnapshot,
            )
          : createMarkdownExport(params, exportedAt, title)
  const mimeType =
    params.format === 'json'
      ? 'application/json'
      : params.format === 'markdown' || params.format === 'analysis'
        ? 'text/markdown'
        : 'text/plain'
  const extension =
    params.format === 'json' ? 'json' : params.format === 'text' ? 'txt' : 'md'
  const fileName = createExportFileName({
    requestedFileName: params.fileName,
    title,
    exportedAt,
    extension,
  })

  if (window.felixo?.files?.saveTextFile) {
    return window.felixo.files.saveTextFile({
      defaultPath: fileName,
      inDownloads: true,
      content,
      filters: [createExportFileFilter(params.format)],
    })
  }

  downloadTextFile(fileName, content, mimeType)

  return { ok: true }
}

export function createSuggestedExportFileName(
  messages: ChatMessage[],
  format: ExportFormat,
) {
  const exportedAt = new Date().toISOString()
  const title = createExportTitle(messages)
  const extension = format === 'json' ? 'json' : format === 'text' ? 'txt' : 'md'

  return createExportFileName({ title, exportedAt, extension })
}

function createJsonExport(
  params: ExportChatParams,
  exportedAt: string,
  title: string,
) {
  return JSON.stringify(
    {
      version: 1,
      exportedAt,
      title,
      scope: 'main-chat',
      messages: params.messages
        .filter((message) => message.content.trim())
        .map((message) => ({
          role: message.role,
          content: message.content,
          createdAt: message.createdAt,
          model: resolveModelName(message.model, params.models),
          sessionId: message.sessionId,
        })),
      activeProjects: params.activeProjects.map((project) => ({
        name: project.name,
        path: project.path,
      })),
      attachments: params.attachments.map((attachment) => ({
        name: attachment.name,
        path: attachment.path,
        type: attachment.type,
        size: attachment.size,
        isDirectory: attachment.isDirectory,
      })),
      terminalSessions: params.terminalSessions.map((session) => ({
        sessionId: session.sessionId,
        parentThreadId: session.parentThreadId,
        status: session.status,
        startedAt: session.startedAt,
        updatedAt: session.updatedAt,
        outputSize: session.outputSize,
        historyTruncated: session.historyTruncated,
        events: session.chunks.length,
      })),
    },
    null,
    2,
  )
}

function createMarkdownExport(
  params: ExportChatParams,
  exportedAt: string,
  title: string,
) {
  const lines = [
    `# ${title || 'Felixo AI Core Chat'}`,
    '',
    translate('export.exportadoEm', { data: exportedAt }),
    '',
  ]

  if (params.activeProjects.length > 0) {
    lines.push(translate('export.projetos'), '')
    for (const project of params.activeProjects) {
      lines.push(`- ${project.name}: ${project.path}`)
    }
    lines.push('')
  }

  if (params.attachments.length > 0) {
    lines.push(translate('export.anexos'), '')
    for (const attachment of params.attachments) {
      lines.push(`- ${attachment.name} (${attachment.type}, ${attachment.size} B)`)
    }
    lines.push('')
  }

  lines.push(translate('export.conversa'), '')

  for (const message of params.messages.filter((item) => item.content.trim())) {
    const role = message.role === 'user' ? translate('export.usuario') : translate('export.assistente')
    const model = resolveModelName(message.model, params.models)
    const suffix = model ? ` — ${model}` : ''
    lines.push(`### ${role}${suffix}`, '', message.content.trim(), '')
  }

  return lines.join('\n')
}

function createTextExport(
  params: ExportChatParams,
  exportedAt: string,
  title: string,
) {
  const lines = [
    title || 'Felixo AI Core Chat',
    translate('export.exportadoEm', { data: exportedAt }),
    '',
  ]

  for (const message of params.messages.filter((item) => item.content.trim())) {
    const role = message.role === 'user' ? translate('export.usuario') : translate('export.assistente')
    const model = resolveModelName(message.model, params.models)
    const suffix = model ? ` (${model})` : ''
    lines.push(`[${role}${suffix}]`, message.content.trim(), '')
  }

  return lines.join('\n')
}

function createAnalysisMarkdownExport(
  params: ExportChatParams,
  exportedAt: string,
  title: string,
  qaLogSnapshot: QaLogSnapshot,
) {
  const messages = params.messages.filter((item) => item.content.trim())
  const terminalSessions = sortTerminalSessionsForExport(params.terminalSessions)
  const terminalEventsCount = terminalSessions.reduce(
    (count, session) => count + session.totalChunkCount,
    0,
  )
  const terminalVisibleEventsCount = terminalSessions.reduce(
    (count, session) => count + session.chunks.length,
    0,
  )
  const lines = [
    translate('export.tituloAnalise', { titulo: title || 'Felixo AI Core Chat' }),
    '',
    translate('export.exportadoEm', { data: exportedAt }),
    '',
    translate('export.resumo'),
    '',
    translate('export.mensagens', { total: messages.length }),
    translate('export.entradasQa', { total: qaLogSnapshot.entries.length }),
    translate('export.sessoesCli', { total: terminalSessions.length }),
    translate('export.eventosLogicosCli', { total: terminalEventsCount }),
    translate('export.eventosVisiveisCli', { total: terminalVisibleEventsCount }),
    translate('export.projetosAtivos', { total: params.activeProjects.length }),
    translate('export.anexosContexto', { total: params.attachments.length }),
    '',
  ]

  appendProjectsSection(lines, params.activeProjects)
  appendAttachmentsSection(lines, params.attachments)
  appendConversationSection(lines, messages, params.models)
  appendQaLoggerSection(lines, qaLogSnapshot)
  appendCliLogsSection(lines, terminalSessions)

  return lines.join('\n')
}

function appendProjectsSection(lines: string[], projects: Project[]) {
  lines.push(translate('export.projetos'), '')

  if (projects.length === 0) {
    lines.push(translate('export.semProjeto'), '')
    return
  }

  for (const project of projects) {
    lines.push(`- ${project.name}: ${project.path}`)
  }

  lines.push('')
}

function appendAttachmentsSection(
  lines: string[],
  attachments: ContextAttachment[],
) {
  lines.push(translate('export.anexos'), '')

  if (attachments.length === 0) {
    lines.push(translate('export.semAnexo'), '')
    return
  }

  for (const attachment of attachments) {
    lines.push(
      `- ${attachment.name} (${attachment.type}, ${attachment.size} B)${
        attachment.path ? ` - ${attachment.path}` : ''
      }`,
    )
  }

  lines.push('')
}

function appendConversationSection(
  lines: string[],
  messages: ChatMessage[],
  models: Model[],
) {
  lines.push(translate('export.conversa'), '')

  if (messages.length === 0) {
    lines.push(translate('export.semMensagem'), '')
    return
  }

  messages.forEach((message, index) => {
    const role = message.role === 'user' ? translate('export.usuario') : translate('export.assistente')
    const model = resolveModelName(message.model, models)
    const suffix = model ? ` - ${model}` : ''

    lines.push(translate('export.mensagem', { numero: index + 1, papel: `${role}${suffix}` }), '')
    lines.push(translate('export.criadaEm', { data: message.createdAt }))
    if (message.sessionId) {
      lines.push(`- Session ID: ${message.sessionId}`)
    }
    if (message.attachments?.length) {
      lines.push(translate('export.anexosMensagem', { total: message.attachments.length }))
    }
    lines.push('', message.content.trim(), '')
  })
}

function appendQaLoggerSection(
  lines: string[],
  qaLogSnapshot: QaLogSnapshot,
) {
  lines.push('## QA Logger', '')

  if (qaLogSnapshot.error) {
    lines.push(translate('export.falhaQa', { erro: qaLogSnapshot.error }), '')
  }

  if (qaLogSnapshot.entries.length === 0) {
    lines.push(translate('export.semQa'), '')
    return
  }

  qaLogSnapshot.entries.forEach((entry, index) => {
    lines.push(
      `### QA ${index + 1} - ${entry.level.toUpperCase()} - ${createSingleLine(entry.scope)}`,
      '',
      `- ID: ${entry.id}`,
      translate('export.criadoEm', { data: entry.createdAt }),
    )
    if (entry.sessionId) {
      lines.push(`- Session ID: ${entry.sessionId}`)
    }
    lines.push('', entry.message || translate('export.semMensagemQa'), '')

    if (entry.details !== null) {
      lines.push(translate('export.detalhes'), '', createCodeFence(formatUnknown(entry.details), 'json'), '')
    }
  })
}

function appendCliLogsSection(
  lines: string[],
  terminalSessions: TerminalOutputSession[],
) {
  lines.push(translate('export.logs'), '')

  if (terminalSessions.length === 0) {
    lines.push(translate('export.semSessao'), '')
    return
  }

  if (terminalSessions.some((session) => session.historyTruncated)) {
    lines.push(
      translate('export.cortado'),
      '',
    )
  }

  terminalSessions.forEach((session, sessionIndex) => {
    lines.push(
      `### CLI ${sessionIndex + 1} - ${session.sessionId}`,
      '',
      `- Status: ${session.status}`,
      translate('export.inicio', { data: session.startedAt }),
      translate('export.atualizadoEm', { data: session.updatedAt }),
      translate('export.eventosLogicos', { total: session.totalChunkCount }),
      translate('export.eventosVisiveis', { total: session.chunks.length }),
      translate('export.eventosFora', { total: session.droppedChunkCount }),
      translate('export.historico', { valor: session.historyTruncated ? translate('export.historicoCortado') : translate(session.historyAvailable ? 'export.sim' : 'export.nao') }),
      translate('export.tamanho', { total: session.outputSize }),
    )
    if (session.parentThreadId) {
      lines.push(`- Parent thread ID: ${session.parentThreadId}`)
    }
    lines.push('')

    if (session.chunks.length === 0) {
      lines.push(translate('export.semEvento'), '')
      return
    }

    session.chunks.forEach((chunk, chunkIndex) => {
      lines.push(
        translate('export.evento', { numero: chunkIndex + 1, titulo: createSingleLine(chunk.title ?? chunk.kind ?? chunk.source) }),
        '',
        translate('export.criadoEm', { data: chunk.createdAt }),
        `- Source: ${chunk.source}`,
      )
      if (chunk.kind) {
        lines.push(`- Kind: ${chunk.kind}`)
      }
      if (chunk.severity) {
        lines.push(`- Severity: ${chunk.severity}`)
      }
      if (chunk.metadata && Object.keys(chunk.metadata).length > 0) {
        lines.push('', 'Metadata:', '', createCodeFence(formatUnknown(chunk.metadata), 'json'))
      }
      lines.push('', 'Conteudo:', '', createCodeFence(chunk.chunk || '(vazio)', 'text'), '')
    })
  })
}

async function loadQaLogSnapshot(): Promise<QaLogSnapshot> {
  try {
    const entries = await window.felixo?.qaLogger?.getEntries?.()

    return { entries: entries ?? [] }
  } catch (error) {
    return {
      entries: [],
      error: error instanceof Error ? error.message : 'Falha desconhecida.',
    }
  }
}

function sortTerminalSessionsForExport(
  terminalSessions: TerminalOutputSession[],
) {
  return [...terminalSessions].sort(
    (left, right) =>
      new Date(left.startedAt).getTime() - new Date(right.startedAt).getTime(),
  )
}

function createSingleLine(value: string) {
  return value.replace(/\s+/g, ' ').trim().slice(0, 120) || 'sem titulo'
}

function formatUnknown(value: unknown) {
  if (typeof value === 'string') {
    return value
  }

  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

function createCodeFence(content: string, language: string) {
  const longestFenceLength = Math.max(
    3,
    ...Array.from(content.matchAll(/`+/g), (match) => match[0].length + 1),
  )
  const fence = '`'.repeat(longestFenceLength)

  return `${fence}${language}\n${content}\n${fence}`
}

function downloadTextFile(fileName: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: `${mimeType};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')

  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

function createExportTitle(messages: ChatMessage[]) {
  const firstUserMessage = messages.find(
    (message) => message.role === 'user' && message.content.trim(),
  )

  return firstUserMessage?.content.trim().slice(0, 80) || 'Felixo AI Core Chat'
}

function resolveModelName(modelId: string | undefined, models: Model[]) {
  if (!modelId) {
    return undefined
  }

  return models.find((model) => model.id === modelId)?.name ?? modelId
}

function createSafeFileName(value: string) {
  const fileName = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 72)

  return fileName || 'felixo-chat'
}

function formatDateForFile(value: string) {
  return value.replace(/[:.]/g, '-')
}

function createExportFileName({
  requestedFileName,
  title,
  exportedAt,
  extension,
}: {
  requestedFileName?: string
  title: string
  exportedAt: string
  extension: string
}) {
  const manualFileName = normalizeManualFileName(requestedFileName)

  if (manualFileName) {
    return ensureFileExtension(manualFileName, extension)
  }

  const fileBaseName = createSafeFileName(title || 'felixo-chat')

  return `${fileBaseName}-${formatDateForFile(exportedAt)}.${extension}`
}

function normalizeManualFileName(value: string | undefined) {
  if (!value?.trim()) {
    return ''
  }

  return value
    .trim()
    .replace(/[\\/:*?"<>|]/g, '-')
    .split('')
    .map((character) => (character.charCodeAt(0) < 32 ? '-' : character))
    .join('')
    .replace(/\s+/g, ' ')
    .slice(0, 120)
}

function ensureFileExtension(fileName: string, extension: string) {
  const normalizedExtension = extension.replace(/^\./, '')

  if (fileName.toLowerCase().endsWith(`.${normalizedExtension}`)) {
    return fileName
  }

  if (/\.(json|md|markdown)$/i.test(fileName)) {
    return fileName.replace(/\.(json|md|markdown)$/i, `.${normalizedExtension}`)
  }

  return `${fileName}.${normalizedExtension}`
}

function createExportFileFilter(format: ExportFormat) {
  if (format === 'json') {
    return { name: 'JSON', extensions: ['json'] }
  }

  if (format === 'text') {
    return { name: 'Texto', extensions: ['txt'] }
  }

  return { name: 'Markdown', extensions: ['md', 'markdown'] }
}
