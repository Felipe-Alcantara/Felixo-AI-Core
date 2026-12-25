import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Play, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { AUTOMATION_SCOPE_LABELS } from '../../shared/types/automations'
import { defaultAutomations } from '../../shared/data/automations'
import { buildPresetIds } from '../../canvas/services/prompt-overrides'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { AutomationDefinition, AutomationScope } from '../types'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type AutomationDraft = Pick<
  AutomationDefinition,
  'description' | 'name' | 'prompt' | 'scope'
>

type AutomationsModalProps = {
  isOpen: boolean
  automations: AutomationDefinition[]
  customAutomations: AutomationDefinition[]
  onClose: () => void
  onApplyAutomation: (automation: AutomationDefinition) => void
  onAddAutomation: (automation: AutomationDraft) => void
  onRemoveAutomation: (automationId: string) => void
}

const scopeValues: AutomationScope[] = ['planning', 'code', 'security', 'docs', 'git', 'chat']

// Apagar a edição de um prompt do catálogo devolve o original: o botão diz "Restaurar padrão".
const catalogIds = buildPresetIds(defaultAutomations)

export function AutomationsModal({
  isOpen,
  automations,
  customAutomations,
  onClose,
  onApplyAutomation,
  onAddAutomation,
  onRemoveAutomation,
}: AutomationsModalProps) {
  const { t } = useI18n()
  const dialog = useResizableDialog('automations')
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [prompt, setPrompt] = useState('')
  const [scope, setScope] = useState<AutomationScope>('planning')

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

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    const nextName = name.trim()
    const nextPrompt = prompt.trim()

    if (!nextName || !nextPrompt) {
      return
    }

    onAddAutomation({
      name: nextName,
      description: description.trim() || translate('chat.automacao.personalizada'),
      prompt: nextPrompt,
      scope,
    })
    setName('')
    setDescription('')
    setPrompt('')
    setScope('planning')
  }

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <section
          {...dialog.frameProps}
          className="felixo-anim-dialog-in @container relative flex max-h-[86vh] w-full max-w-[860px] flex-col rounded-3xl border border-white/10 bg-(--f-chat-dialog) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {t('chat.automacoes')}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {t('chat.automacao.ajuda')}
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

          <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_300px] gap-4 overflow-y-auto px-5 py-5 @max-3xl:grid-cols-1">
            <div className="space-y-3">
              {automations.map((automation) => (
                <article
                  key={automation.id}
                  className="rounded-2xl border border-white/8 bg-black/10 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Sparkles
                          size={14}
                          aria-hidden="true"
                          className="shrink-0 text-(--f-core-white-soft)"
                        />
                        <h3 className="truncate text-sm font-medium text-zinc-100">
                          {automation.name}
                        </h3>
                        <span className="rounded-full border border-white/8 px-2 py-0.5 text-[10px] text-zinc-500">
                          {formatScope(automation.scope)}
                        </span>
                        {automation.isDefault && (
                          <span className="rounded-full border border-theme-success/20 bg-theme-success/10 px-2 py-0.5 text-[10px] text-theme-success">
                            {t('config.padrao')}
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-zinc-500">
                        {automation.description}
                      </p>
                      <p className="mt-2 line-clamp-2 font-mono text-[11px] leading-relaxed text-zinc-400">
                        {automation.prompt}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {!automation.isDefault && (
                        <button
                          type="button"
                          title={catalogIds.has(automation.id) ? t('chat.automacao.restaurar') : t('chat.automacao.remover')}
                          onClick={() => onRemoveAutomation(automation.id)}
                          className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg text-zinc-500 hover:bg-theme-error/10 hover:text-theme-error"
                        >
                          {catalogIds.has(automation.id) ? (
                            <RotateCcw size={14} aria-hidden="true" />
                          ) : (
                            <Trash2 size={14} aria-hidden="true" />
                          )}
                          <span className="sr-only">
                            {catalogIds.has(automation.id) ? t('chat.automacao.restaurar') : t('chat.automacao.remover')}
                          </span>
                        </button>
                      )}
                      <button
                        type="button"
                        title={t('chat.automacao.usar')}
                        onClick={() => onApplyAutomation(automation)}
                        className="felixo-btn-icon flex h-8 w-8 items-center justify-center rounded-lg border border-white/8 text-zinc-200 hover:bg-white/8"
                      >
                        <Play size={14} aria-hidden="true" />
                        <span className="sr-only">{t('chat.automacao.usar')}</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>

            <form
              className="space-y-3 rounded-2xl border border-white/8 bg-black/10 p-3"
              onSubmit={handleSubmit}
            >
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <Plus size={14} aria-hidden="true" />
                {t('chat.automacao.nova')}
              </div>

              <label className="block text-xs text-zinc-400">
                {t('chat.nome')}
                <input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder={t('chat.automacao.nomeExemplo')}
                  className="mt-1 h-10 w-full rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <label className="block text-xs text-zinc-400">
                {t('chat.descricao')}
                <input
                  value={description}
                  onChange={(event) => setDescription(event.target.value)}
                  placeholder={t('chat.automacao.descricaoExemplo')}
                  className="mt-1 h-10 w-full rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <div className="block text-xs text-zinc-400">
                {t('chat.automacao.escopo')}
                <FelixoSelect
                  value={scope}
                  options={scopeValues.map((value) => ({ value, label: formatScope(value) }))}
                  onChange={(value) => setScope(value as AutomationScope)}
                  aria-label={t('chat.automacao.escopo')}
                  className="mt-1"
                />
              </div>

              <label className="block text-xs text-zinc-400">
                Prompt
                <textarea
                  value={prompt}
                  onChange={(event) => setPrompt(event.target.value)}
                  placeholder={t('chat.automacao.promptExemplo')}
                  rows={5}
                  className="mt-1 min-h-28 w-full resize-none rounded-2xl border border-white/8 bg-(--f-chat-field) px-3 py-2 text-sm text-zinc-100 outline-hidden placeholder:text-zinc-600 focus:ring-2 focus:ring-white/25"
                />
              </label>

              <button
                type="submit"
                disabled={!name.trim() || !prompt.trim()}
                className="felixo-btn flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-100 text-sm font-medium text-zinc-950 hover:bg-white disabled:cursor-not-allowed disabled:bg-zinc-700 disabled:text-zinc-500"
              >
                <Plus size={16} aria-hidden="true" />
                {t('chat.automacao.criar')}
              </button>

              <p className="text-[11px] leading-relaxed text-zinc-600">
                {t('chat.automacao.salvas')} {customAutomations.length}
              </p>
            </form>
          </div>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}

function formatScope(scope: AutomationScope) {
  return AUTOMATION_SCOPE_LABELS[scope]
}
