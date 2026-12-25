import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { useEffect, useState } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import type { FormEvent } from 'react'
import { BrainCircuit, Save, X } from 'lucide-react'
import type { Model, ReasoningEffort } from '../types'
import type { ChatAccount } from '../hooks/useChatAccount'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import {
  getEffortLevels,
  isEffortValidForModel,
  type AgentDefinition,
} from '../../canvas/services/agent-launch-options'
import { useAgentModelCatalog } from '../../canvas/hooks/useAgentModelCatalog'
import { CHAT_MODEL_AGENT, chatProviderModelOptions } from '../services/chat-provider-models'
import { modelSupportsFastMode, resolveFastMode } from '../services/model-fast-mode'
import { DialogResizeHandles } from '../../shared/dialog/DialogResizeHandles'
import { useResizableDialog } from '../../shared/dialog/useResizableDialog'
import { ExitPresence } from '../../shared/components/ExitPresence'

type ModelConfigModalProps = {
  isOpen: boolean
  model: Model
  onClose: () => void
  onUpdateModel: (model: Model) => void
  /** Conta do chat: a lista de modelos é a dela (vale quando é do mesmo provedor do modelo). */
  chatAccount?: ChatAccount
}

type SelectOption = { value: string; label: string }


const EFFORT_LABELS: Record<string, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'XHigh',
  max: 'Max',
  ultra: 'Ultra',
}


// The effort sets (Claude's list; Codex's per-model set, where Sol/Terra support
// "ultra" and Luna doesn't) live in agent-launch-options.ts, the single source of
// truth also used by the canvas terminal launcher — derive the dropdown options
// from it instead of duplicating the table. A copy here went stale: the Claude
// list lacked the "xhigh" that `claude --help` 2.1.285 offers.
function getReasoningEffortOptions(model: Model, providerModel: string, agents: AgentDefinition[]): SelectOption[] {
  const agentId = CHAT_MODEL_AGENT[model.cliType]
  const agent = agentId ? agents.find((item) => item.id === agentId) : undefined
  const levels = (agent && getEffortLevels(agent, providerModel)) ?? []
  if (levels.length === 0) return [{ value: '', label: translate('config.padrao') }]
  return [
    { value: '', label: translate('config.padrao') },
    ...levels.map((level) => ({ value: level, label: EFFORT_LABELS[level] ?? level })),
  ]
}

export function ModelConfigModal({
  isOpen,
  model,
  onClose,
  onUpdateModel,
  chatAccount,
}: ModelConfigModalProps) {
  const { t } = useI18n()
  const closing = useClosing()
  const dialog = useResizableDialog('model-config')
  const agentId = CHAT_MODEL_AGENT[model.cliType]
  const selection = chatAccount?.providerId === agentId ? chatAccount?.selection : undefined
  const { agents } = useAgentModelCatalog(
    agentId && selection?.mode !== 'chain'
      ? { providerId: agentId, accountId: selection?.mode === 'pinned' ? selection.accountId : '' }
      : null,
  )
  const codexAgent = agents.find((item) => item.id === 'codex')
  const [providerModel, setProviderModel] = useState(model.providerModel ?? '')
  const [reasoningEffort, setReasoningEffort] = useState<'' | ReasoningEffort>(
    model.reasoningEffort ?? '',
  )
  const [fastMode, setFastMode] = useState(model.fastMode === true)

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

  const capabilities = getModelCapabilities(model)
  const providerOptions = chatProviderModelOptions(model.cliType, agents, model.providerModel ?? '')
  const effortOptions = getReasoningEffortOptions(model, providerModel, agents)
  const fastSupported = modelSupportsFastMode({ cliType: model.cliType, providerModel }, codexAgent)

  function handleProviderModelChange(value: string) {
    setProviderModel(value)
    const isCodex = model.cliType === 'codex' || model.cliType === 'codex-app-server'
    if (isCodex && codexAgent && !isEffortValidForModel(codexAgent, value, reasoningEffort)) {
      setReasoningEffort('')
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    onUpdateModel({
      ...model,
      providerModel: providerModel || undefined,
      reasoningEffort: (reasoningEffort as ReasoningEffort) || undefined,
      fastMode: resolveFastMode({ cliType: model.cliType, providerModel }, fastMode, codexAgent),
    })
    onClose()
  }

  return (
    <ExitPresence>
      <div
        className="felixo-anim-backdrop-in fixed inset-0 z-50 flex items-center justify-center bg-black/55 px-4 backdrop-blur-xs"
        onClick={onClose}
      >
        <section
          {...dialog.frameProps}
          className="felixo-anim-dialog-in relative flex max-h-[80vh] w-full max-w-[400px] flex-col rounded-3xl border border-white/10 bg-(--color-panel) shadow-shell"
          onClick={(event) => event.stopPropagation()}
        >
          <header className="flex items-center justify-between border-b border-white/8 px-5 py-4">
            <div>
              <h2 className="text-sm font-semibold text-zinc-100">
                {model.name}
              </h2>
              <p className="mt-1 text-xs text-zinc-500">
                {t('chat.modelo.detalhes')}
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

          <form
            className="min-h-0 space-y-4 overflow-y-auto px-5 py-5"
            onSubmit={handleSubmit}
          >
            <div className="rounded-2xl border border-white/6 bg-black/15 p-3 text-xs text-zinc-400">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-zinc-200">{model.name}</span>
                <span className="rounded-full border border-white/8 px-2 py-0.5 font-mono text-[10px] text-zinc-500">
                  {model.cliType}
                </span>
              </div>
              <code className="mt-1 block truncate font-mono text-[11px] text-zinc-500">
                {model.command}
              </code>
              <ul className="mt-2 space-y-1 leading-relaxed">
                {capabilities.map((capability) => (
                  <li key={capability}>{capability}</li>
                ))}
              </ul>
            </div>

            <section className="space-y-3 rounded-2xl border border-white/8 bg-black/10 p-3">
              <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
                <BrainCircuit size={14} aria-hidden="true" />
                {t('chat.modelo.execucao')}
              </div>

              {providerOptions.length > 1 && (
                <div className="block text-xs text-zinc-400">
                  {t('chat.modeloProvedor')}
                  <FelixoSelect
                    value={providerModel}
                    options={providerOptions.map((option) => ({ value: option.value, label: option.label }))}
                    onChange={handleProviderModelChange}
                    aria-label={t('chat.modeloProvedor')}
                    className="mt-1"
                  />
                </div>
              )}


              {effortOptions.length > 1 && (
                <div className="block text-xs text-zinc-400">
                  Effort
                  <FelixoSelect
                    value={reasoningEffort}
                    options={effortOptions.map((option) => ({ value: option.value, label: option.label }))}
                    onChange={(value) => setReasoningEffort(value as '' | ReasoningEffort)}
                    aria-label="Effort"
                    className="mt-1"
                  />
                </div>
              )}

              {fastSupported && (
                <label className="felixo-checkbox-field">
                  <input
                    type="checkbox"
                    checked={fastMode}
                    onChange={(event) => setFastMode(event.target.checked)}
                    className="felixo-checkbox"
                  />
                  <span className="felixo-checkbox-copy">
                    <span className="felixo-checkbox-label">{t('chat.modelo.fast')}</span>
                    <span className="felixo-checkbox-meta">{t('chat.modelo.fastAjuda')}</span>
                  </span>
                </label>
              )}
            </section>

            <button
              type="submit"
              className="felixo-btn flex h-10 w-full items-center justify-center gap-2 rounded-2xl bg-zinc-100 text-sm font-medium text-zinc-950 hover:bg-white focus:outline-hidden! focus:ring-2 focus:ring-zinc-100 focus:ring-offset-2 focus:ring-offset-(--color-panel)"
            >
              <Save size={16} aria-hidden="true" />
              {t('config.salvar')}
            </button>
          </form>
          <DialogResizeHandles dialog={dialog} />
        </section>
      </div>
    </ExitPresence>
  )
}


function getModelCapabilities(model: Model) {
  if (model.cliType === 'claude') {
    return [
      translate('chat.cap.processo'),
      translate('chat.cap.effort'),
      translate('chat.cap.retomada'),
    ]
  }

  if (model.cliType === 'codex' || model.cliType === 'codex-app-server') {
    return [
      translate('chat.cap.json'),
      translate('chat.cap.openai'),
      translate('chat.cap.continuidade'),
    ]
  }

  if (model.cliType === 'gemini' || model.cliType === 'gemini-acp') {
    return [
      translate('chat.cap.gemini'),
      translate('chat.cap.override'),
      translate('chat.cap.acp'),
    ]
  }

  return [
    translate('chat.cap.desconhecido'),
    translate('chat.cap.configure'),
  ]
}
