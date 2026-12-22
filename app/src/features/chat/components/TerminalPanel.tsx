import { getLocale, translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ChevronRight, Terminal, Trash2 } from 'lucide-react'
import type {
  TerminalOutputChunk,
  TerminalOutputSession,
  TerminalSessionStatus,
} from '../hooks/useTerminalOutput'
import { TERMINAL_OUTPUT_VISUAL_POLICY } from '../hooks/terminal-output-store'
import {
  createVisibleSessions,
  isOrchestratorTurnSession,
  selectOrchestratorEntries,
} from './terminal-panel-sessions'
import {
  getPromptInsertionSourceLabel,
  parsePromptInsertionMetadata,
  resolvePromptDisplayLabel,
} from '../../shared/types/prompt-insertion'

type TerminalPanelProps = {
  sessions: TerminalOutputSession[]
  isOpen: boolean
  onToggleOpen: () => void
  onClear: () => void
  initialViewMode?: 'orchestrator' | 'threads'
  orchestratorWindowSize?: number
}

const MIN_WIDTH = 280
const MAX_WIDTH = 640
const DEFAULT_WIDTH = 360
const NO_SESSIONS: TerminalOutputSession[] = []

export function TerminalPanel({
  sessions,
  isOpen,
  onToggleOpen,
  onClear,
  initialViewMode = 'threads',
  orchestratorWindowSize = TERMINAL_OUTPUT_VISUAL_POLICY.maxOrchestratorChunks,
}: TerminalPanelProps) {
  useI18n() // redesenha ao trocar o idioma
  const [width, setWidth] = useState(DEFAULT_WIDTH)
  const [dragging, setDragging] = useState(false)
  const [viewMode, setViewMode] = useState<'orchestrator' | 'threads'>(initialViewMode)
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null)
  const [isPinnedToBottom, setIsPinnedToBottom] = useState(true)
  const outputRef = useRef<HTMLDivElement>(null)
  const outputEndRef = useRef<HTMLDivElement>(null)
  const isDragging = useRef(false)
  const startX = useRef(0)
  const startWidth = useRef(0)
  // Fechado, o painel só mostra o ícone: nada de mesclar e ordenar todas as sessões a cada flush.
  const panelSessions = isOpen ? sessions : NO_SESSIONS
  const visibleSessions = useMemo(() => createVisibleSessions(panelSessions), [panelSessions])
  const hiddenSessionParentId = useMemo(() => {
    const hiddenParents = new Map<string, string>()

    for (const session of panelSessions) {
      if (
        isOrchestratorTurnSession(session) &&
        session.parentThreadId &&
        panelSessions.some((item) => item.sessionId === session.parentThreadId)
      ) {
        hiddenParents.set(session.sessionId, session.parentThreadId)
      }
    }

    return hiddenParents
  }, [panelSessions])

  const effectiveSelectedSessionId =
    visibleSessions.some((session) => session.sessionId === selectedSessionId)
      ? selectedSessionId
      : selectedSessionId && hiddenSessionParentId.has(selectedSessionId)
        ? hiddenSessionParentId.get(selectedSessionId) ?? null
        : visibleSessions[0]?.sessionId ?? null

  const selectedSession = useMemo(
    () =>
      visibleSessions.find(
        (session) => session.sessionId === effectiveSelectedSessionId,
      ) ??
      null,
    [effectiveSelectedSessionId, visibleSessions],
  )
  const groupedSessionRows = useMemo(
    () => createGroupedSessionRows(visibleSessions),
    [visibleSessions],
  )
  const selectedPromptHistory = selectedSession
    ? resolveSessionPromptHistory(selectedSession)
    : []
  const {
    entries: orchestratorEntries,
    dropped: orchestratorEntriesDropped,
  } = useMemo(
    () => selectOrchestratorEntries(visibleSessions, orchestratorWindowSize),
    [visibleSessions, orchestratorWindowSize],
  )

  const selectedThreadEntries = useMemo(
    () => selectedSession?.chunks ?? [],
    [selectedSession],
  )

  const onMouseMove = useCallback((event: MouseEvent) => {
    if (!isDragging.current) {
      return
    }

    const delta = startX.current - event.clientX
    const nextWidth = Math.min(
      MAX_WIDTH,
      Math.max(MIN_WIDTH, startWidth.current + delta),
    )
    setWidth(nextWidth)
  }, [])

  const onMouseUp = useCallback(() => {
    isDragging.current = false
    setDragging(false)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }, [])

  useEffect(() => {
    document.addEventListener('mousemove', onMouseMove)
    document.addEventListener('mouseup', onMouseUp)
    return () => {
      document.removeEventListener('mousemove', onMouseMove)
      document.removeEventListener('mouseup', onMouseUp)
    }
  }, [onMouseMove, onMouseUp])

  useEffect(() => {
    if (!isOpen || !isPinnedToBottom) {
      return
    }

    outputEndRef.current?.scrollIntoView({ block: 'end' })
  }, [
    effectiveSelectedSessionId,
    isOpen,
    isPinnedToBottom,
    orchestratorEntries.length,
    selectedSession?.chunks.length,
    viewMode,
  ])

  function handleOutputScroll() {
    const output = outputRef.current

    if (!output) {
      return
    }

    const distanceFromBottom =
      output.scrollHeight - output.scrollTop - output.clientHeight
    setIsPinnedToBottom(distanceFromBottom < 32)
  }

  function jumpToBottom() {
    setIsPinnedToBottom(true)
    outputEndRef.current?.scrollIntoView({ block: 'end' })
  }

  function selectSession(sessionId: string) {
    setSelectedSessionId(sessionId)
    setViewMode('threads')
    setIsPinnedToBottom(true)
  }

  function handleDragStart(event: React.MouseEvent) {
    isDragging.current = true
    setDragging(true)
    startX.current = event.clientX
    startWidth.current = width
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }

  if (!isOpen) {
    return (
      <aside className="felixo-paleta-escura flex w-11 shrink-0 flex-col items-center border-l border-white/8 bg-[#111110] pt-3 text-zinc-500 max-[1020px]:hidden">
        <button
          type="button"
          title={translate('term.abrirLogs')}
          onClick={onToggleOpen}
          className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/6 hover:text-zinc-200"
        >
          <Terminal size={15} aria-hidden="true" />
          <span className="sr-only">{translate('term.abrirLogs')}</span>
        </button>
        {sessions.some((session) => session.status === 'running') && (
          <span className="mt-2 h-1.5 w-1.5 animate-pulse rounded-full bg-(--color-warning)" />
        )}
      </aside>
    )
  }

  return (
    <aside
      style={{ width }}
      className={[
        'felixo-terminal-panel felixo-paleta-escura relative flex shrink-0 flex-col border-l border-white/8 bg-[#111110] text-zinc-300 max-[1020px]:hidden',
        dragging ? '' : 'transition-[width] duration-300 ease-in-out',
      ].join(' ')}
    >
      <header className="flex h-12 items-center justify-between border-b border-white/[0.07] px-3">
        <div className="flex min-w-0 items-center gap-2 text-[12px] font-medium text-zinc-300">
          <Terminal size={15} aria-hidden="true" />
          <span>{translate('term.atividade')}</span>
          <span className="rounded-full border border-white/8 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
            {visibleSessions.length}
          </span>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            title={translate('term.limparAtividade')}
            onClick={onClear}
            disabled={visibleSessions.length === 0}
            className="felixo-btn-icon flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/6 hover:text-zinc-200 disabled:cursor-not-allowed disabled:text-zinc-700 disabled:hover:bg-transparent"
          >
            <Trash2 size={13} aria-hidden="true" />
            <span className="sr-only">{translate('term.limparLogs')}</span>
          </button>
          <button
            type="button"
            title={translate('term.recolherAtividade')}
            onClick={onToggleOpen}
            className="felixo-btn-icon flex h-7 w-7 items-center justify-center rounded-lg text-zinc-500 hover:bg-white/6 hover:text-zinc-200"
          >
            <ChevronRight size={15} aria-hidden="true" />
            <span className="sr-only">{translate('term.recolherLogs')}</span>
          </button>
        </div>
      </header>

      <div className="flex shrink-0 gap-1 border-b border-white/[0.07] px-3 py-2">
        <button
          type="button"
          onClick={() => setViewMode('threads')}
          className={[
            'felixo-btn h-7 flex-1 rounded-lg text-[11px]',
            viewMode === 'threads'
              ? 'bg-white/8 text-zinc-100'
              : 'text-zinc-500 hover:bg-white/4 hover:text-zinc-300',
          ].join(' ')}
        >
          {translate('term.execucoes')}
        </button>
        <button
          type="button"
          onClick={() => setViewMode('orchestrator')}
          className={[
            'felixo-btn h-7 flex-1 rounded-lg text-[11px]',
            viewMode === 'orchestrator'
              ? 'bg-white/8 text-zinc-100'
              : 'text-zinc-500 hover:bg-white/4 hover:text-zinc-300',
          ].join(' ')}
        >
          {translate('chat.orq.titulo')}
        </button>
      </div>

      {viewMode === 'threads' && visibleSessions.length > 0 && (
        <div className="max-h-40 shrink-0 overflow-y-auto border-b border-white/[0.07] p-2">
          {visibleSessions.length === 0 ? (
            <p className="px-2 py-3 text-[12px] text-zinc-600">
              {translate('term.aguardandoExecucao')}
            </p>
          ) : (
            <div className="space-y-1">
              {groupedSessionRows.map(({ session, isChild }) => {
                const prompt = resolveSessionPrompt(session)

                return (
                <button
                  key={session.sessionId}
                  type="button"
                  onClick={() => selectSession(session.sessionId)}
                  className={[
                    'felixo-btn flex min-h-14 w-full items-start gap-2 rounded-lg py-1.5 pr-2 text-left',
                    isChild ? 'pl-5' : 'pl-2',
                    effectiveSelectedSessionId === session.sessionId
                      ? 'bg-white/[0.07] text-zinc-100'
                      : 'text-zinc-500 hover:bg-white/4 hover:text-zinc-300',
                  ].join(' ')}
                >
                  <span
                    className={[
                      'h-2 w-2 shrink-0 rounded-full',
                      getStatusDotClassName(session.status),
                    ].join(' ')}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span className={getSessionRoleClassName(session)}>
                        {formatSessionRole(session)}
                      </span>
                      <span
                        className="shrink-0 rounded-sm border border-white/8 px-1.5 py-px font-mono text-[9px] uppercase leading-none text-zinc-500"
                        title={session.sessionId}
                      >
                        ID {formatExecutionId(session)}
                      </span>
                      <span className="truncate text-[11px] text-zinc-400">
                        {extractSessionModelName(session)}
                      </span>
                    </span>
                    <span
                      className="mt-0.5 block truncate text-[10px] text-zinc-500"
                      title={prompt?.display.label ?? undefined}
                    >
                      {prompt?.display
                        ? `Prompt: ${prompt.display.label}`
                        : translate('term.promptNaoRegistrado')}
                    </span>
                    {prompt?.insertion && (
                      <span className="block truncate text-[9px] text-zinc-500">
                        {getPromptInsertionSourceLabel(
                          prompt.insertion.source,
                        )}{' '}
                        ·{' '}
                        {prompt.insertion.autoSubmit
                          ? translate('term.envioAutomatico')
                          : translate('term.acaoManual')}
                      </span>
                    )}
                    <span className="block truncate text-[10px] text-zinc-600">
                      {formatStatus(session.status)} · {formatSessionEventCount(session)} ·{' '}
                      {formatBytes(session.outputSize)}
                    </span>
                  </span>
                </button>
                )
              })}
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        {viewMode === 'threads' && selectedSession && (
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/6 px-3">
            <span className="font-mono text-[10px] text-zinc-500">
              {selectedSession
                ? translate('term.execucaoId', { id: formatExecutionId(selectedSession), hora: formatTime(selectedSession.updatedAt) })
                : translate('term.semExecucao')}
            </span>
            {selectedSession && (
              <span
                className={[
                  'rounded-full border px-2 py-0.5 text-[10px]',
                  getStatusBadgeClassName(selectedSession.status),
                ].join(' ')}
              >
                {formatStatus(selectedSession.status)}
              </span>
            )}
          </div>
        )}

        {viewMode === 'threads' && selectedSession && selectedPromptHistory.length > 0 && (
          <details className="shrink-0 border-b border-white/6 px-3 py-2 text-[10px] text-zinc-400">
            <summary className="felixo-btn block max-h-10 cursor-pointer select-none overflow-hidden break-words rounded-sm text-zinc-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white/60">
              {translate('term.detalhesPrompts')} ({selectedPromptHistory.length})
            </summary>
            <ol className="mt-2 max-h-52 space-y-2 overflow-y-auto">
              {selectedPromptHistory.map((prompt, index) => (
                <li
                  key={`${prompt.insertion?.id ?? 'legacy'}-${prompt.insertion?.timestamp ?? index}-${index}`}
                  className="border-t border-white/6 pt-2 first:border-0 first:pt-0"
                >
                  <p className="mb-1 break-words text-zinc-200">
                    {prompt.display.label}
                  </p>
                  <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 leading-relaxed">
                    <dt className="text-zinc-600">{translate('term.origem')}</dt>
                    <dd className="min-w-0 break-words">
                      {prompt.insertion
                        ? getPromptInsertionSourceLabel(prompt.insertion.source)
                        : translate('term.naoRegistrada')}
                    </dd>
                    <dt className="text-zinc-600">{translate('term.envio')}</dt>
                    <dd>
                      {prompt.insertion
                        ? prompt.insertion.autoSubmit
                          ? translate('term.automatico')
                          : translate('term.aposManual')
                        : translate('term.naoRegistrado')}
                    </dd>
                    <dt className="text-zinc-600">{translate('term.registrado')}</dt>
                    <dd>
                      {prompt.insertion
                        ? formatPromptInsertionTime(prompt.insertion.timestamp)
                        : translate('term.horarioIndisponivel')}
                    </dd>
                    <dt className="text-zinc-600">{translate('term.previa')}</dt>
                    <dd className="min-w-0 break-words whitespace-pre-wrap">
                      {prompt.display.detail}
                    </dd>
                  </dl>
                </li>
              ))}
            </ol>
          </details>
        )}

        <div className="relative min-h-0 flex-1">
          <div
            ref={outputRef}
            onScroll={handleOutputScroll}
            className="h-full overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed"
          >
            {viewMode === 'threads' && selectedSession && selectedSession.droppedChunkCount > 0 ? (
              <HistoryWindowNotice session={selectedSession} />
            ) : null}
            {viewMode === 'orchestrator' &&
              (orchestratorEntriesDropped > 0 ||
                visibleSessions.some((session) => session.droppedChunkCount > 0)) && (
                <div
                  role="status"
                  className="mb-2 rounded-lg border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_6%,transparent)] px-2 py-1.5 text-[10px] leading-relaxed text-(--color-warning)"
                >
                  {translate('term.janela.antes')} {TERMINAL_OUTPUT_VISUAL_POLICY.maxOrchestratorChunks}{' '}
                  {translate('term.janela.depois')}
                </div>
              )}
            {viewMode === 'orchestrator' ? (
              orchestratorEntries.length === 0 ? (
                <p className="text-zinc-600">{translate('term.aguardandoEventos')}</p>
              ) : (
                <div className="space-y-2">
                  {orchestratorEntries.map((entry) => (
                    <div
                      key={`${entry.sessionId}-${entry.chunk.id}`}
                      className="rounded-lg border border-white/4 bg-black/10 p-2"
                    >
                      <div className="mb-1 font-mono text-[10px] text-zinc-600">
                        {translate('term.execucao')} {entry.sessionId.slice(0, 8)}
                      </div>
                      <TerminalChunk chunk={entry.chunk} />
                    </div>
                  ))}
                </div>
              )
            ) : selectedThreadEntries.length === 0 ? (
              <p className="text-zinc-600">
                {selectedSession ? translate('term.nenhumEvento') : translate('term.aguardandoExecucao')}
              </p>
            ) : (
              <div className="space-y-2">
                {selectedThreadEntries.map((chunk) => (
                  <TerminalChunk key={chunk.id} chunk={chunk} />
                ))}
              </div>
            )}
            <div ref={outputEndRef} />
          </div>

          {!isPinnedToBottom && (
            <button
              type="button"
              title={translate('term.irParaFim')}
              onClick={jumpToBottom}
              className="felixo-btn-icon absolute bottom-3 right-3 flex h-8 w-8 items-center justify-center rounded-full border border-white/8 bg-[#242423] text-zinc-300 shadow-soft hover:bg-[#30302f] hover:text-white"
            >
              <ArrowDown size={14} aria-hidden="true" />
              <span className="sr-only">{translate('term.irParaFim')}</span>
            </button>
          )}
        </div>
      </div>

      <div
        onMouseDown={handleDragStart}
        className="absolute left-0 top-0 h-full w-1 cursor-col-resize hover:bg-white/10 active:bg-white/20"
      />
    </aside>
  )
}

const TerminalChunk = memo(function TerminalChunk({
  chunk,
}: {
  chunk: TerminalOutputChunk
}) {
  useI18n() // redesenha ao trocar o idioma
  const metadata = formatMetadata(chunk)

  return (
    <div
      data-terminal-output-chunk="true"
      title={chunk.source}
      className={getChunkClassName(chunk)}
    >
      <div className="mb-1 flex min-w-0 items-center gap-2 text-[10px]">
        <span className="shrink-0 text-zinc-600">{formatTime(chunk.createdAt)}</span>
        <span className={getTitleClassName(chunk)}>
          {chunk.title ?? formatSource(chunk.source)}
        </span>
      </div>
      <div className="whitespace-pre-wrap wrap-break-word text-[11px] normal-case tracking-normal">
        {chunk.chunk}
      </div>
      {chunk.isTextTruncated && (
        <div className="mt-1 text-[10px] text-(--color-warning)">
          {translate('term.parteAnterior')}
        </div>
      )}
      {metadata.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1">
          {metadata.map((item) => (
            <span
              key={item.label}
              className="max-w-full truncate rounded-sm border border-white/6 px-1.5 py-0.5 text-[10px] text-zinc-500"
            >
              {item.label}: {item.value}
            </span>
          ))}
        </div>
      )}
    </div>
  )
})

function HistoryWindowNotice({ session }: { session: TerminalOutputSession }) {
  useI18n() // redesenha ao trocar o idioma
  const retained = session.chunks.length
  const total = Math.max(session.totalChunkCount, retained)
  const exportMessage = session.historyAvailable
    ? translate('term.exportacaoLimite')
    : translate('term.historicoIndisponivel')

  return (
    <div
      role="status"
      className="mb-2 rounded-lg border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_6%,transparent)] px-2 py-1.5 text-[10px] leading-relaxed text-(--color-warning)"
    >
      {translate('term.exibindo', { mostrados: retained, total })}{' '}
      {exportMessage}
    </div>
  )
}

function createGroupedSessionRows(sessions: TerminalOutputSession[]) {
  const sessionsById = new Map(
    sessions.map((session) => [session.sessionId, session]),
  )
  const childrenByParent = new Map<string, TerminalOutputSession[]>()
  const roots: TerminalOutputSession[] = []

  for (const session of sessions) {
    if (
      session.parentThreadId &&
      session.parentThreadId !== session.sessionId &&
      sessionsById.has(session.parentThreadId)
    ) {
      const children = childrenByParent.get(session.parentThreadId) ?? []
      children.push(session)
      childrenByParent.set(session.parentThreadId, children)
      continue
    }

    roots.push(session)
  }

  return roots.flatMap((session) => [
    { session, isChild: false },
    ...(childrenByParent.get(session.sessionId) ?? []).map((child) => ({
      session: child,
      isChild: true,
    })),
  ])
}

function formatSessionRole(session: TerminalOutputSession) {
  if (!session.parentThreadId || session.parentThreadId === session.sessionId) {
    return translate('term.papel.chat')
  }

  if (session.sessionId.includes('orchestrator-turn')) {
    return translate('term.papel.sistema')
  }

  return translate('term.papel.agente')
}

function formatExecutionId(session: TerminalOutputSession) {
  return session.sessionId.slice(0, 8)
}

function extractSessionModelName(session: TerminalOutputSession) {
  const metadata = getSessionStartMetadata(session)

  return metadata?.modelName
    ? String(metadata.modelName)
    : metadata?.cliType
      ? String(metadata.cliType)
      : 'CLI'
}

function resolveSessionPrompt(session: TerminalOutputSession) {
  return resolveSessionPromptHistory(session).at(-1) ?? null
}

function resolveSessionPromptHistory(session: TerminalOutputSession) {
  const promptEvents = session.chunks.filter(
    (chunk) =>
      chunk.kind === 'lifecycle' &&
      chunk.metadata &&
      (typeof chunk.metadata.promptHint === 'string' ||
        typeof chunk.metadata.promptInsertion === 'string'),
  )
  const metadataEntries =
    promptEvents.length > 0
      ? promptEvents.map((chunk) => chunk.metadata)
      : session.startMetadata
        ? [session.startMetadata]
        : []

  return metadataEntries.flatMap((metadata) => {
    const insertion = parsePromptInsertionMetadata(metadata?.promptInsertion)
    const display = resolvePromptDisplayLabel(
      typeof metadata?.promptHint === 'string'
        ? metadata.promptHint
        : insertion?.name ?? insertion?.combinedNames.join(', ') ?? null,
      insertion,
    )

    return display ? [{ display, insertion }] : []
  })
}

function getSessionStartMetadata(session: TerminalOutputSession) {
  const latestPromptChunk = [...session.chunks].reverse().find(
    (chunk) =>
      chunk.kind === 'lifecycle' &&
      chunk.metadata &&
      (typeof chunk.metadata.promptHint === 'string' ||
        typeof chunk.metadata.promptInsertion === 'string'),
  )

  return latestPromptChunk?.metadata ?? session.startMetadata ?? null
}

function formatPromptInsertionTime(timestamp: string) {
  const date = new Date(timestamp)
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(getLocale(), {
        dateStyle: 'short',
        timeStyle: 'short',
      }).format(date)
    : translate('term.horarioIndisponivel')
}

function formatSessionEventCount(session: TerminalOutputSession) {
  const retained = session.chunks.length
  const total = Math.max(session.totalChunkCount, retained)

  return session.droppedChunkCount > 0
    ? translate('term.eventosVisiveis', { mostrados: retained, total })
    : translate('term.eventos', { mostrados: retained })
}

function getSessionRoleClassName(session: TerminalOutputSession) {
  const base =
    'shrink-0 rounded-sm border px-1 py-px text-[9px] uppercase leading-none'

  if (!session.parentThreadId || session.parentThreadId === session.sessionId) {
    return `${base} border-white/10 text-(--f-core-white)`
  }

  if (session.sessionId.includes('orchestrator-turn')) {
    return `${base} border-white/10 text-(--f-core-white)`
  }

  return `${base} border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-(--color-warning)`
}

function getChunkClassName(chunk: TerminalOutputChunk) {
  const base = 'border-l-2 py-1 pl-2 pr-1'

  if (chunk.kind === 'assistant') {
    return `${base} border-white/10 text-zinc-200`
  }

  if (chunk.kind === 'metrics') {
    return `${base} border-theme-success/50 text-theme-success`
  }

  if (chunk.kind === 'tool') {
    return `${base} border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-zinc-200`
  }

  if (chunk.kind === 'error') {
    return `${base} border-theme-error/60 text-theme-error`
  }

  if (chunk.kind === 'stderr') {
    return `${base} border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-(--color-warning)`
  }

  if (chunk.source === 'stdout') {
    return `${base} border-zinc-500/50 text-zinc-300`
  }

  if (chunk.severity === 'debug' || chunk.severity === 'info') {
    return `${base} border-zinc-600/50 text-zinc-500`
  }

  if (chunk.severity === 'warn') {
    return `${base} border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] text-(--color-warning)`
  }

  return `${base} border-theme-error/60 text-theme-error`
}

function getTitleClassName(chunk: TerminalOutputChunk) {
  if (chunk.kind === 'assistant') {
    return 'min-w-0 truncate text-(--f-core-white)'
  }

  if (chunk.kind === 'metrics') {
    return 'min-w-0 truncate text-theme-success'
  }

  if (chunk.kind === 'tool') {
    return 'min-w-0 truncate text-(--color-warning)'
  }

  if (chunk.kind === 'error') {
    return 'min-w-0 truncate text-theme-error'
  }

  return 'min-w-0 truncate text-zinc-500'
}

function formatSource(source: TerminalOutputChunk['source']) {
  if (source === 'stdout') {
    return 'Output'
  }

  if (source === 'stderr') {
    return 'Stderr'
  }

  return translate('term.papel.sistema')
}

function getStatusDotClassName(status: TerminalSessionStatus) {
  if (status === 'running') {
    return 'animate-pulse bg-(--color-warning)'
  }

  if (status === 'error') {
    return 'bg-theme-error'
  }

  if (status === 'stopped') {
    return 'bg-zinc-500'
  }

  return 'bg-theme-success'
}

function getStatusBadgeClassName(status: TerminalSessionStatus) {
  if (status === 'running') {
    return 'border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] text-(--color-warning)'
  }

  if (status === 'error') {
    return 'border-theme-error/20 bg-theme-error/10 text-theme-error'
  }

  if (status === 'stopped') {
    return 'border-zinc-200/10 bg-zinc-200/5 text-zinc-400'
  }

  return 'border-theme-success/20 bg-theme-success/10 text-theme-success'
}

function formatStatus(status: TerminalSessionStatus) {
  if (status === 'running') {
    return translate('term.rodando')
  }

  if (status === 'error') {
    return translate('term.erro')
  }

  if (status === 'stopped') {
    return translate('term.interrompido')
  }

  return translate('term.concluido')
}

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`
  }

  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`
  }

  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value))
}

function formatMetadata(chunk: TerminalOutputChunk) {
  if (
    !chunk.metadata ||
    chunk.kind === 'lifecycle' ||
    chunk.kind === 'metrics'
  ) {
    return []
  }

  const labels: Record<string, string> = {
    cachedInputTokens: translate('term.meta.cache'),
    cliType: 'CLI',
    command: translate('term.meta.comando'),
    costUsd: translate('term.meta.custo'),
    durationMs: translate('term.meta.tempo'),
    inputTokens: translate('term.meta.entrada'),
    itemType: translate('term.meta.tipo'),
    mode: translate('term.meta.modo'),
    modelName: translate('term.meta.modelo'),
    outputTokens: translate('term.meta.saida'),
    providerSessionId: translate('term.meta.sessao'),
    reasoningOutputTokens: translate('term.meta.raciocinio'),
    tool: translate('term.meta.ferramenta'),
    totalTokens: 'Total',
  }

  return Object.entries(chunk.metadata)
    .filter(([, value]) => value !== undefined && value !== null && value !== '')
    .map(([key, value]) => ({
      label: labels[key] ?? key,
      value: formatMetadataValue(key, value),
    }))
}

function formatMetadataValue(
  key: string,
  value: string | number | boolean | null | undefined,
) {
  if (value === null || value === undefined) {
    return ''
  }

  if (key.endsWith('Tokens') && typeof value === 'number') {
    return `${new Intl.NumberFormat(getLocale()).format(value)} tokens`
  }

  if (key === 'durationMs' && typeof value === 'number') {
    return value < 1000 ? `${Math.round(value)} ms` : `${(value / 1000).toFixed(1)} s`
  }

  if (key === 'costUsd' && typeof value === 'number') {
    return `US$ ${value.toFixed(4).replace(/0+$/, '').replace(/\.$/, '')}`
  }

  return String(value)
}
