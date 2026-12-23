import { useEffect, useRef, useState } from 'react'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { FileWarning, Terminal, Trash2 } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import type { QaLogEntry } from '../../../shared/types/qa-log'
import { getLocale } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

type QaLoggerPanelProps = {
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

/** Mesmo teto do dock antigo: o log é diagnóstico, não histórico. */
const MAX_ENTRIES = 400

/**
 * Eventos do processo principal, no canvas.
 *
 * Existia só como dock da tela de chat, então quem trabalha no canvas não via
 * nada do backend quando algo dava errado. Aqui vira painel de ferramenta,
 * como os outros, em vez de ocupar altura fixa da tela o tempo todo.
 */
export function QaLoggerPanel({ onClose, toolsMenuOpen }: QaLoggerPanelProps) {
  const { t } = useI18n()
  const [entries, setEntries] = useState<QaLogEntry[]>([])
  const [clearError, setClearError] = useState<string | null>(null)
  const [reportState, setReportState] = useState<
    { status: 'idle' } | { status: 'building' } | { status: 'done'; filePath: string } | { status: 'error'; message: string }
  >({ status: 'idle' })
  const endRef = useRef<HTMLDivElement>(null)

  const buildReport = async () => {
    setReportState({ status: 'building' })
    try {
      const result = await window.felixo?.qaLogger?.buildReport()
      if (result?.ok) {
        setReportState({ status: 'done', filePath: result.filePath })
      } else {
        setReportState({ status: 'error', message: translate('qa.falhaRelatorio') })
      }
    } catch (error) {
      setReportState({ status: 'error', message: error instanceof Error ? error.message : translate('qa.falhaDesconhecida') })
    }
  }

  useEffect(() => {
    let isMounted = true

    void window.felixo?.qaLogger?.getEntries().then((nextEntries) => {
      if (isMounted) {
        setEntries(nextEntries.slice(-MAX_ENTRIES))
      }
    })

    const removeEntryListener = window.felixo?.qaLogger?.onEntry((entry) => {
      setEntries((current) => [...current, entry].slice(-MAX_ENTRIES))
    })
    const removeClearListener = window.felixo?.qaLogger?.onCleared(() => {
      setEntries([])
    })

    return () => {
      isMounted = false
      removeEntryListener?.()
      removeClearListener?.()
    }
  }, [])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [entries])

  return (
    <CanvasPanel
      title="QA Logger"
      icon={<Terminal size={15} />}
      onClose={onClose}
      panelId="qa-logger"
      size="lg"
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="mb-2 flex items-center gap-2">
        <span className="rounded-full border border-white/8 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
          {entries.length}
        </span>
        <button
          type="button"
          onClick={() => void buildReport()}
          disabled={reportState.status === 'building'}
          title={t('qa.ajuda')}
          className="felixo-btn ml-auto flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-white/6 hover:text-zinc-200 disabled:opacity-50"
        >
          <FileWarning size={12} />
          {reportState.status === 'building' ? t('qa.gerando') : t('qa.reportar')}
        </button>
        <button
          type="button"
          onClick={() => {
            setClearError(null)
            void resultadoDeIpc(() => window.felixo?.qaLogger?.clear(), translate('qa.falhaLimpar')).then((outcome) => {
              if (!outcome.ok) setClearError(outcome.message)
            })
          }}
          className="felixo-btn flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] text-zinc-400 hover:bg-white/6 hover:text-zinc-200"
        >
          <Trash2 size={12} />
          {t('qa.limpar')}
        </button>
      </div>

      {reportState.status === 'done' && (
        <p className="mb-2 rounded-md border border-white/8 bg-white/3 px-2 py-1.5 text-[11px] text-zinc-400">
          {t('qa.salvoEm')}<span className="break-all text-zinc-300">{reportState.filePath}</span>{t('qa.anexe')}
        </p>
      )}
      {reportState.status === 'error' && (
        <p className="mb-2 rounded-md border border-(--color-warning)/30 bg-(--color-warning)/10 px-2 py-1.5 text-[11px] text-(--color-warning)">
          {t('qa.falhaGerar')}{reportState.message}
        </p>
      )}

      {clearError && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {clearError}
        </p>
      )}

      {entries.length === 0 ? (
        <p className="text-[11px] text-zinc-600">{t('qa.aguardando')}</p>
      ) : (
        <div className="font-mono text-[10px] leading-relaxed">
          {entries.map((entry) => (
            <div
              key={entry.id}
              className="border-b border-white/3 py-1 last:border-b-0"
            >
              <div className="flex items-baseline gap-2">
                <span className="shrink-0 text-zinc-600">
                  {formatTime(entry.createdAt)}
                </span>
                <span className={`shrink-0 ${getLevelClassName(entry.level)}`}>
                  {entry.level.toUpperCase()}
                </span>
                <span className="truncate text-zinc-500">{entry.scope}</span>
              </div>
              <p className="whitespace-pre-wrap wrap-break-word text-zinc-300">
                {entry.message}
                {entry.sessionId && (
                  <span className="text-zinc-600"> [{entry.sessionId.slice(0, 8)}]</span>
                )}
              </p>
              {entry.details !== null && (
                <p className="whitespace-pre-wrap wrap-break-word text-zinc-500">
                  {formatDetails(entry.details)}
                </p>
              )}
            </div>
          ))}
          <div ref={endRef} />
        </div>
      )}
    </CanvasPanel>
  )
}

function formatTime(value: string) {
  return new Intl.DateTimeFormat(getLocale(), {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(value))
}

function formatDetails(details: unknown) {
  return typeof details === 'string' ? details : JSON.stringify(details)
}

function getLevelClassName(level: QaLogEntry['level']) {
  if (level === 'error') {
    return 'text-theme-error'
  }

  if (level === 'warn') {
    return 'text-(--color-warning)'
  }

  if (level === 'debug') {
    return 'text-(--f-core-white-soft)'
  }

  return 'text-theme-success'
}
