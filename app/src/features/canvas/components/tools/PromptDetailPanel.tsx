import { useEffect, useState } from 'react'
import { ArrowLeft, Check, RotateCcw, SendHorizontal } from 'lucide-react'
import {
  AUTOMATION_SCOPE_LABELS,
  AUTOMATION_SCOPES,
} from '../../../shared/types/automations'
import type { AutomationDefinition, AutomationScope } from '../../../shared/types/automations'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { discardPromptEditsMessage } from '../../services/prompt-overrides'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

type PromptDetailPanelProps = {
  prompt: AutomationDefinition
  /** True when this preset already has a saved override to fall back from. */
  canResetToPreset: boolean
  /** Back to the prompt list. Confirms first if there's an unsaved draft. */
  onBack: () => void
  /**
   * Persists the full edited draft as an override. Only called on "Salvar". Resolve com a mensagem de falha, ou `null` quando
   * gravou de verdade: o "Salvo" só aparece depois disso.
   */
  onSave: (patch: Partial<AutomationDefinition>) => Promise<string | null>
  /** Discards the override and restores the built-in preset text. */
  onReset: () => void
  onInsert: () => void
  /** O pedido de inserir está esperando a resposta do terminal: o botão trava (sem duplo clique) e diz "Enviando…". */
  inserting?: boolean
  /** Desfecho da última inserção deste prompt (Feito ou o erro), vindo de quem entrega ao terminal. */
  insertFeedback?: { text: string; isError: boolean } | null
  /** "Salvo" vive em quem grava: a primeira gravação troca a `key` do detalhe (preset → override) e remonta este painel. */
  justSaved?: boolean
  /** Avisa quem fecha o painel por fora (Esc, Fechar) se há rascunho não salvo. */
  onDirtyChange?: (dirty: boolean) => void
}

/** Função, e não constante: o rótulo segue o idioma ligado. */
const scopeOptions = (): FelixoSelectOption[] => AUTOMATION_SCOPES.map((scope) => ({
  value: scope,
  label: AUTOMATION_SCOPE_LABELS[scope],
}))

/**
 * Full-text viewer/editor for a preset prompt, rendered inline inside
 * PromptsPanel (same CanvasPanel frame, swapped content) instead of a second
 * floating panel — a second absolutely-positioned panel didn't fit next to
 * the first one in narrow app windows and got clipped off-screen.
 *
 * Edits are held as a local draft, not autosaved — a stray keystroke or
 * accidental edit shouldn't silently overwrite a preset. "Salvar" pushes the
 * whole draft up through `onSave` at once; "Cancelar" reverts every field
 * back to `prompt` without persisting anything. Both only appear once the
 * draft actually differs from the saved prompt.
 */
export function PromptDetailPanel({
  prompt,
  canResetToPreset,
  onBack,
  onSave,
  onReset,
  onInsert,
  inserting = false,
  insertFeedback = null,
  justSaved = false,
  onDirtyChange,
}: PromptDetailPanelProps) {
  const { t } = useI18n()
  const [name, setName] = useState(prompt.name)
  const [description, setDescription] = useState(prompt.description)
  const [scope, setScope] = useState(prompt.scope)
  const [text, setText] = useState(prompt.prompt)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const isDirty =
    name !== prompt.name ||
    description !== prompt.description ||
    scope !== prompt.scope ||
    text !== prompt.prompt

  useEffect(() => {
    onDirtyChange?.(isDirty)
    return () => onDirtyChange?.(false)
  }, [isDirty, onDirtyChange])

  const cancelDraft = () => {
    setName(prompt.name)
    setDescription(prompt.description)
    setScope(prompt.scope)
    setText(prompt.prompt)
  }

  const saveDraft = async () => {
    if (saving) return
    setSaving(true)
    setSaveError(null)
    try {
      const failure = await onSave({ name, description, scope, prompt: text })
      if (failure) setSaveError(failure)
    } catch {
      setSaveError(translate('prompts.erro.salvar'))
    } finally {
      setSaving(false)
    }
  }

  const back = () => {
    if (isDirty && !window.confirm(discardPromptEditsMessage())) {
      return
    }
    onBack()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <button
        type="button"
        onClick={back}
        className="felixo-btn -mt-1 flex items-center gap-1 self-start rounded-sm px-1 py-0.5 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
      >
        <ArrowLeft size={13} />
        {t('prompts.voltar')}
      </button>

      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto">
        <label className="block text-xs text-zinc-500">
          {t('preset.nome')}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 w-full rounded-sm bg-zinc-800/60 px-2 py-1.5 text-sm text-zinc-100 outline-hidden focus:ring-1 focus:ring-white/25"
          />
        </label>

        <label className="block text-xs text-zinc-500">
          {t('preset.descricao')}
          <input
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={t('prompts.descricaoCurta')}
            className="mt-1 w-full rounded-sm bg-zinc-800/60 px-2 py-1.5 text-xs text-zinc-300 outline-hidden placeholder:text-zinc-600 focus:ring-1 focus:ring-white/25"
          />
        </label>

        <div className="block text-xs text-zinc-500">
          {t('prompts.escopo')}
          <FelixoSelect
            value={scope}
            options={scopeOptions()}
            onChange={(value) => setScope(value as AutomationScope)}
            aria-label={t('prompts.escopo')}
            className="mt-1"
          />
        </div>

        <label className="flex min-h-0 flex-1 flex-col text-xs text-zinc-500">
          {t('prompts.completo')}
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            rows={18}
            className="mt-1 min-h-80 flex-1 resize-y rounded-sm bg-zinc-800/60 p-2 font-mono text-xs leading-relaxed text-zinc-200 outline-hidden focus:ring-1 focus:ring-white/25"
          />
        </label>

        <p className="text-xs leading-relaxed text-zinc-600">
          {isDirty
            ? t('prompts.detalhe.naoSalvo')
            : t('prompts.detalhe.explica')}
        </p>
      </div>

      {isDirty && (
        <div className="-mx-3 flex items-center justify-end gap-2 border-t border-white/10 bg-[color-mix(in_srgb,var(--color-warning)_6%,transparent)] px-3 py-2">
          <button
            type="button"
            onClick={cancelDraft}
            className="felixo-btn rounded-sm px-2.5 py-1.5 text-xs font-medium text-zinc-300 hover:bg-white/10 hover:text-zinc-100"
          >
            {t('conta.cancelar')}
          </button>
          <button
            type="button"
            onClick={() => void saveDraft()}
            disabled={saving}
            className="felixo-btn flex items-center gap-1 rounded-sm felixo-primary-action px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:opacity-50"
          >
            <Check size={13} />
            {saving ? t('github.salvando') : t('conta.salvar')}
          </button>
        </div>
      )}

      {saveError && (
        <p role="alert" className="text-xs text-theme-error">
          {saveError}
        </p>
      )}
      {insertFeedback && (
        <p role={insertFeedback.isError ? 'alert' : 'status'} className={`text-xs ${insertFeedback.isError ? 'text-theme-error' : 'text-(--f-core-white-soft)'}`}>
          {insertFeedback.text}
        </p>
      )}

      <div className="-mx-3 -mb-3 flex items-center justify-between gap-2 border-t border-white/10 px-3 py-2">
        <button
          type="button"
          onClick={onReset}
          disabled={!canResetToPreset}
          className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-zinc-400 hover:bg-white/10 hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent"
          title={t('prompts.restaurarDica')}
        >
          <RotateCcw size={13} />
          {t('prompts.restaurar')}
        </button>
        <button
          type="button"
          onClick={onInsert}
          disabled={isDirty || inserting}
          title={
            isDirty
              ? t('prompts.pendentes')
              : t('prompts.inserirDica')
          }
          className="felixo-btn flex items-center gap-1 rounded-sm felixo-primary-action px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/16 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white/16!"
        >
          {justSaved ? (
            <>
              <Check size={13} />
              {t('prompts.salvo')}
            </>
          ) : (
            <>
              <SendHorizontal size={13} />
              {inserting ? t('escrita.enviando') : t('prompts.inserir')}
            </>
          )}
        </button>
      </div>
    </div>
  )
}
