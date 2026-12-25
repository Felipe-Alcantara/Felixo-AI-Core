import { useEffect } from 'react'
import { Gauge, X } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { openSettings } from '../../settings/settings-events'
import type { AgentUsageLoginTerminal } from '../../shared/agent-usage/agent-usage'
import { UsageLimits } from '../../shared/agent-usage/UsageLimits'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type AgentUsageLimitsModalProps = {
  isOpen: boolean
  onClose: () => void
  /** O login acontece num terminal, e terminal só existe no canvas. */
  onOpenLogin: (terminal: AgentUsageLoginTerminal) => void
}

/** A moldura de Limites e uso no Chat; o conteúdo é o mesmo do painel do canvas. */
export function AgentUsageLimitsModal({ isOpen, onClose, onOpenLogin }: AgentUsageLimitsModalProps) {
  const { t } = useI18n()
  const dialog = useResizableDialog('agent-usage-limits')

  useEffect(() => {
    if (!isOpen) return
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [isOpen, onClose])

  if (!isOpen) {
    return <ExitPresence>{null}</ExitPresence>
  }

  const manageAccounts = () => {
    onClose()
    openSettings('contas-e-limites')
  }

  return (
    <ExitPresence>
      <div className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 py-5 backdrop-blur-xs" onClick={onClose}>
        <section
          {...dialog.frameProps}
          role="dialog"
          aria-modal="true"
          aria-label={t('limites.titulo')}
          className="felixo-anim-dialog-in relative flex max-h-[92vh] w-full max-w-[860px] flex-col rounded-2xl border border-white/10 bg-(--color-panel) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center gap-3 border-b border-white/8 px-5 py-3">
            <span className="felixo-settings-icon">
              <Gauge size={16} aria-hidden="true" />
            </span>
            <h2 className="flex-1 text-sm font-semibold text-zinc-100">{t('limites.titulo')}</h2>
            <button type="button" title={t('limites.gerenciarAjuda')} onClick={manageAccounts} className="felixo-btn felixo-settings-btn">
              {t('limites.gerenciar')}
            </button>
            <button
              type="button"
              title={t('comum.fechar')}
              onClick={onClose}
              className="felixo-btn-icon flex size-8 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/8 hover:text-zinc-100"
            >
              <X size={16} aria-hidden="true" />
              <span className="sr-only">{t('comum.fechar')}</span>
            </button>
          </header>

          <div className="min-h-0 overflow-y-auto p-5">
            <UsageLimits consumerId="chat-modal" onOpenLogin={onOpenLogin} onManageAccounts={manageAccounts} />
          </div>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}
