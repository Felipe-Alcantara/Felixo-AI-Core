import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import { AlignLeft, Bug, Download, FileJson, FileText, X } from 'lucide-react'
import type { ExportFormat } from '../services/chat-export'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type ChatExportModalProps = {
  isOpen: boolean
  messagesCount: number
  suggestedFileName: string
  onClose: () => void
  onExport: (format: ExportFormat, fileName: string) => void
}

export function ChatExportModal({
  isOpen,
  messagesCount,
  suggestedFileName,
  onClose,
  onExport,
}: ChatExportModalProps) {
  const { t } = useI18n()
  const closing = useClosing()
  const dialog = useResizableDialog('chat-export')
  const [fileName, setFileName] = useState(suggestedFileName)

  useEffect(() => {
    if (!isOpen || closing) return
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [closing, isOpen, onClose])

  if (!isOpen) {
    return <ExitPresence>{null}</ExitPresence>
  }

  const chatExportDisabled = messagesCount === 0

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <section
          {...dialog.frameProps}
          className="felixo-anim-dialog-in relative flex max-h-[86vh] flex-col w-full max-w-[460px] rounded-3xl border border-white/10 bg-(--color-panel) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {t('chat.export.titulo')}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {messagesCount} {t('chat.export.mensagens')}
              </p>
              <p className="mt-1 max-w-[340px] text-xs text-zinc-600">
                {t('chat.export.ajuda')}
              </p>
            </div>

            <button
              type="button"
              title={t('comum.fechar')}
              onClick={onClose}
              className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-full text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">{t('comum.fechar')}</span>
            </button>
          </header>

          <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-5">
            <label className="block text-xs font-medium text-zinc-400">
              {t('chat.export.arquivo')}
              <input
                type="text"
                value={fileName}
                onChange={(event) => setFileName(event.target.value)}
                className="mt-2 w-full rounded-xl border border-white/8 bg-black/20 px-3 py-2 text-sm text-zinc-100 outline-hidden transition placeholder:text-zinc-600 focus:border-white/20 disabled:cursor-not-allowed disabled:text-zinc-600"
                placeholder={suggestedFileName}
              />
            </label>

            <button
              type="button"
              onClick={() => onExport('analysis', fileName)}
              className="felixo-btn flex w-full items-center gap-3 rounded-2xl border border-white/10 bg-(--f-core-active)/5 px-4 py-3 text-left text-sm text-(--f-core-white) hover:bg-(--f-core-active)/10"
            >
              <Bug size={18} aria-hidden="true" />
              {t('chat.export.analise')}
              <Download size={15} aria-hidden="true" className="ml-auto" />
            </button>

            <button
              type="button"
              disabled={chatExportDisabled}
              onClick={() => onExport('json', fileName)}
              className="felixo-btn flex w-full items-center gap-3 rounded-2xl border border-white/8 bg-black/10 px-4 py-3 text-left text-sm text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-black/10"
            >
              <FileJson size={18} aria-hidden="true" />
              {t('chat.export.json')}
              <Download size={15} aria-hidden="true" className="ml-auto" />
            </button>

            <button
              type="button"
              disabled={chatExportDisabled}
              onClick={() => onExport('markdown', fileName)}
              className="felixo-btn flex w-full items-center gap-3 rounded-2xl border border-white/8 bg-black/10 px-4 py-3 text-left text-sm text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-black/10"
            >
              <FileText size={18} aria-hidden="true" />
              Markdown
              <Download size={15} aria-hidden="true" className="ml-auto" />
            </button>

            <button
              type="button"
              disabled={chatExportDisabled}
              onClick={() => onExport('text', fileName)}
              className="felixo-btn flex w-full items-center gap-3 rounded-2xl border border-white/8 bg-black/10 px-4 py-3 text-left text-sm text-zinc-200 hover:bg-white/8 disabled:cursor-not-allowed disabled:text-zinc-600 disabled:hover:bg-black/10"
            >
              <AlignLeft size={18} aria-hidden="true" />
              {t('chat.export.texto')}
              <Download size={15} aria-hidden="true" className="ml-auto" />
            </button>
          </div>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}
