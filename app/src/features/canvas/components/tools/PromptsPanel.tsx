import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { reportActionFailure } from '../../services/canvas-persistence-status'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { Check, CircleAlert, Download, Eye, FolderUp, ListFilter, Plus, SendHorizontal, Sparkles, Trash2, Upload, Wand2 } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { createDebouncedSaveQueue } from '../../services/debounced-save-queue'
import { loadSelectedPrompts, saveSelectedPrompts } from '../../services/prompt-selection-preference'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { PromptDetailPanel } from './PromptDetailPanel'
import { PromptGeneratorForm } from './PromptGeneratorForm'
import { useI18n } from '../../../i18n/useI18n'
import { withReplyLanguage } from '../../../i18n/reply-language'
import { PromptImportPreview } from './PromptImportPreview'
import { defaultAutomations } from '../../../shared/data/automations'
import { loadAutomationsMigratingLocal } from '../../../chat/services/automation-storage'
import {
  buildOverridesById,
  buildPresetIds,
  resolveVisiblePrompts,
  discardPromptEditsMessage,
  upsertPresetOverride,
} from '../../services/prompt-overrides'
import { AUTOMATION_SCOPE_LABELS, AUTOMATION_SCOPES } from '../../../shared/types/automations'
import type { AutomationDefinition, AutomationScope, PromptGeneratorFields } from '../../../shared/types/automations'
import type { SkillActivationResult } from './SkillsPanel'
import {
  composeSelectedPromptInsertion,
} from '../../services/prompt-composition'
import {
  createCatalogPromptInsertion,
  createGeneratedPromptInsertion,
  type PromptInsertion,
} from '../../../shared/types/prompt-insertion'
import {
  describeCombinedInsertFeedback,
  describeSingleInsertFeedback,
} from '../../services/prompt-delivery-feedback'
import {
  createCustomAutomation,
  customAutomationTextRequired,
} from '../../services/custom-automation-creation'
import {
  buildImportedPrompt,
  defaultImportAction,
  planPromptImport,
  promptFileName,
  PROMPT_FILE_EXTENSION,
  serializePromptMarkdown,
  uniquePromptFileNames,
  type PromptImportAction,
  type PromptImportRow,
  type PromptOrigin,
} from '../../services/prompt-markdown'
import { translate } from '../../../i18n/i18n-store'

type PromptsPanelProps = {
  onClose: () => void
  /** Sends the prompt to the expanded terminal, or copies it as a fallback. */
  onInsertPrompt: (prompt: PromptInsertion | string) => Promise<SkillActivationResult>
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
}

const SAVE_DEBOUNCE_MS = 500

/** Um .md de prompt tem poucos KB; acima disso não é prompt (e travaria a prévia). */
const IMPORT_FILE_MAX_BYTES = 1024 * 1024
const IMPORT_MAX_FILES = 200

const SCOPES = AUTOMATION_SCOPES

/** Função, e não constante: o rótulo segue o idioma ligado. */
const scopeOptions = (): FelixoSelectOption[] => SCOPES.map((scope) => ({
  value: scope,
  label: AUTOMATION_SCOPE_LABELS[scope],
}))

/** Altura inicial do texto no cartão: mostra o prompt curto inteiro, e o longo sem tomar a lista. A pessoa ainda pode arrastar. */
function promptRows(text: string) {
  // shortcut: ~70 caracteres por linha na largura padrão do painel; medir de verdade se a fonte do campo mudar.
  const lines = text.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / 70)), 0)
  return Math.min(6, Math.max(2, lines))
}

function createAutomationId() {
  return `automation-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`
}

/**
 * Canvas-side prompt library — the chat's pre-built prompts (automations),
 * default + custom. Each prompt is inserted directly into the expanded
 * terminal's agent if one is open; otherwise it falls back to the clipboard
 * for manual pasting, same behavior as SkillsPanel's "Ativar".
 *
 * Custom automations can be created, edited (debounced autosave) and removed
 * here directly via IPC. Default (preset) automations are read-only in this
 * list, but clicking "Ver" swaps the list for PromptDetailPanel (same
 * CanvasPanel frame) where the prompt text can be viewed and edited —
 * editing a preset persists an override under the same id, so it replaces
 * the built-in text everywhere it's read from without losing the ability to
 * fall back to a fresh preset later (the built-in definition in
 * defaultAutomations never changes).
 */
export function PromptsPanel({
  onClose,
  onInsertPrompt,
  toolsMenuOpen,
}: PromptsPanelProps) {
  const { t } = useI18n()
  const [custom, setCustom] = useState<AutomationDefinition[]>([])
  // Gerador aberto: `source` é o prompt salvo que ele edita (null = novo); `run` remonta o formulário.
  const [generator, setGenerator] = useState<{ source: AutomationDefinition | null; run: number } | null>(null)
  const [draft, setDraft] = useState<AutomationDefinition | null>(null)
  const [isCreatingDraft, setIsCreatingDraft] = useState(false)
  const [feedbackId, setFeedbackId] = useState<string | null>(null)
  const [feedbackText, setFeedbackText] = useState('')
  const [feedbackIsError, setFeedbackIsError] = useState(false)
  const [feedbackResult, setFeedbackResult] = useState<SkillActivationResult>('sent')
  // Id ('combined' for the multi-select send) currently awaiting sendText's
  // real confirmation — never assumed "sent" before the PTY actually replied.
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  // "Salvo" do detalhe: aqui, porque a primeira gravação troca a `key` do detalhe e o remonta.
  const [detailSaved, setDetailSaved] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(loadSelectedPrompts)
  useEffect(() => saveSelectedPrompts(selectedIds), [selectedIds])
  const [query, setQuery] = useState('')
  const [transfer, setTransfer] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)
  const [importRows, setImportRows] = useState<PromptImportRow[] | null>(null)
  const [importActions, setImportActions] = useState<PromptImportAction[]>([])
  const [isImporting, setIsImporting] = useState(false)
  // Há rascunho não salvo no detalhe? Esc e Fechar perguntam antes de sair.
  const detailDirtyRef = useRef(false)
  const setDetailDirty = useCallback((dirty: boolean) => {
    detailDirtyRef.current = dirty
  }, [])
  // O salvamento real (com o aviso de falha) é ligado à fila logo abaixo de
  // `persistAutomation`; assim a saída do painel também grava o pendente.
  const [saveQueue] = useState(() =>
    createDebouncedSaveQueue<AutomationDefinition>(() => undefined, SAVE_DEBOUNCE_MS),
  )

  useEffect(() => {
    let cancelled = false
    void loadAutomationsMigratingLocal().then((loaded) => {
      if (cancelled) return
      if (loaded) {
        setCustom(loaded)
        return
      }
      setTransfer({
        tone: 'error',
        text: translate('prompts.erro.carregar'),
      })
    })
    // Fechar o app não desmonta o painel: sem isto, a edição ainda no debounce se perdia.
    const flush = () => saveQueue.flush()
    window.addEventListener('pagehide', flush)
    return () => {
      cancelled = true
      window.removeEventListener('pagehide', flush)
      // Fechar o painel ou trocar de ferramenta não pode levar a edição junto.
      saveQueue.flush()
    }
  }, [saveQueue])

  // `isPreset` (via presetIds) tracks a prompt's built-in origin regardless
  // of whether it's been overridden, so the list still routes it through the
  // detail-panel edit flow instead of the free-form custom-automation inputs.
  const presetIds = buildPresetIds(defaultAutomations)
  const overridesById = buildOverridesById(custom)
  const prompts = resolveVisiblePrompts(defaultAutomations, custom)
  const filteredPrompts = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase()
    if (!normalizedQuery) return prompts
    return prompts.filter((prompt) =>
      [
        prompt.name,
        prompt.description,
        prompt.prompt,
        AUTOMATION_SCOPE_LABELS[prompt.scope],
      ]
        .join('\n')
        .toLocaleLowerCase()
        .includes(normalizedQuery),
    )
  }, [prompts, query])
  const groupedPrompts = useMemo(
    () =>
      SCOPES.map((scope) => ({
        scope,
        prompts: filteredPrompts.filter((prompt) => prompt.scope === scope),
      })).filter((group) => group.prompts.length > 0),
    [filteredPrompts],
  )
  const selectedPrompts = prompts.filter((prompt) => selectedIds.has(prompt.id))
  const detailPrompt = detailId ? prompts.find((prompt) => prompt.id === detailId) ?? null : null
  const detailPresetFallback = detailId
    ? defaultAutomations.find((preset) => preset.id === detailId) ?? null
    : null

  // Tudo o que sai deste painel vai para um agente: leva o idioma de resposta.
  const deliver = useCallback(
    (insertion: PromptInsertion) => onInsertPrompt({ ...insertion, content: withReplyLanguage(insertion.content) }),
    [onInsertPrompt],
  )

  const insertPrompt = async (prompt: AutomationDefinition) => {
    setPendingId(prompt.id)
    let result: SkillActivationResult
    try {
      // Só digita, sem Enter: a pessoa revisa e envia.
      result = await deliver(createCatalogPromptInsertion(prompt, prompt.prompt, { autoSubmit: false }))
    } catch {
      // Rejeição (IPC, clipboard): é falha, com o aviso em vermelho, e não uma promessa solta.
      result = 'failed'
    } finally {
      setPendingId((id) => (id === prompt.id ? null : id))
    }
    const feedback = describeSingleInsertFeedback(result)
    setFeedbackId(prompt.id)
    setFeedbackIsError(feedback.isError)
    setFeedbackResult(result)
    setFeedbackText(feedback.text)
    // Um erro fica visível até a pessoa tentar de novo (ou trocar de prompt);
    // um sucesso soma-se ao "Feito" temporário, como já era.
    if (result !== 'failed') {
      window.setTimeout(() => setFeedbackId((id) => (id === prompt.id ? null : id)), 2500)
    }
  }

  const togglePrompt = (promptId: string) => {
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(promptId)) next.delete(promptId)
      else next.add(promptId)
      return next
    })
  }

  const insertSelected = async () => {
    const combined = composeSelectedPromptInsertion(selectedPrompts, { autoSubmit: false })
    if (!combined.content) return
    setPendingId('combined')
    let result: SkillActivationResult
    try {
      result = await deliver(combined)
    } finally {
      setPendingId((id) => (id === 'combined' ? null : id))
    }
    // Conta o que entrou no texto: um prompt marcado mas vazio fica de fora.
    const feedback = describeCombinedInsertFeedback(result, combined.combinedNames.length)
    setFeedbackId('combined')
    setFeedbackIsError(feedback.isError)
    setFeedbackResult(result)
    setFeedbackText(feedback.text)
    if (result !== 'failed') {
      window.setTimeout(() => setFeedbackId((id) => (id === 'combined' ? null : id)), 2500)
    }
  }

  const originOf = (prompt: AutomationDefinition): PromptOrigin =>
    !presetIds.has(prompt.id)
      ? 'personalizado'
      : overridesById.has(prompt.id)
        ? 'catalogo-editado'
        : 'catalogo'

  // Exportar é sempre ação explícita: os marcados, ou o catálogo todo se nada estiver marcado.
  const exportPrompts = async () => {
    const list = selectedPrompts.length > 0 ? selectedPrompts : prompts
    const toFile = (prompt: AutomationDefinition) => serializePromptMarkdown(prompt, originOf(prompt))
    try {
      if (list.length === 1) {
        const result = await window.felixo?.files?.saveTextFile({
          defaultPath: promptFileName(list[0]),
          content: toFile(list[0]),
          filters: [{ name: translate('prompts.filtro'), extensions: [PROMPT_FILE_EXTENSION] }],
        })
        if (result?.ok) {
          setTransfer({ tone: 'ok', text: translate('prompts.exportado', { nome: list[0].name }) })
        } else if (result && !result.canceled) {
          setTransfer({ tone: 'error', text: result.message ?? translate('diario.erroSalvar') })
        }
        return
      }
      const names = uniquePromptFileNames(list)
      const result = await window.felixo?.files?.saveTextFolder({
        files: list.map((prompt, index) => ({ name: names[index], content: toFile(prompt) })),
      })
      if (result?.ok) {
        setTransfer({ tone: 'ok', text: translate('prompts.exportados', { total: list.length }) })
      } else if (result && !result.canceled) {
        setTransfer({ tone: 'error', text: result.message ?? translate('prompts.erro.salvarArquivos') })
      }
    } catch (error) {
      setTransfer({
        tone: 'error',
        text: error instanceof Error ? error.message : translate('preset.erro.exportar'),
      })
    }
  }

  const readImportFiles = async (event: ChangeEvent<HTMLInputElement>) => {
    // A pasta escolhida traz tudo o que há dentro; só os .md entram.
    const files = Array.from(event.target.files ?? []).filter((file) =>
      /\.(md|markdown)$/i.test(file.name),
    )
    event.target.value = ''
    if (files.length === 0) {
      setTransfer({ tone: 'error', text: translate('prompts.erro.semMd') })
      return
    }
    if (files.length > IMPORT_MAX_FILES) {
      setTransfer({ tone: 'error', text: translate('prompts.erro.muitos', { total: files.length, maximo: IMPORT_MAX_FILES }) })
      return
    }
    const usable = files.filter((file) => file.size <= IMPORT_FILE_MAX_BYTES)
    if (usable.length === 0) {
      setTransfer({ tone: 'error', text: translate('prompts.erro.grandes') })
      return
    }
    try {
      const read = await Promise.all(
        usable.map(async (file) => ({ name: file.name, content: await file.text() })),
      )
      const rows = planPromptImport(read, prompts)
      const skipped = files.length - usable.length
      setTransfer(
        skipped > 0
          ? { tone: 'error', text: translate('prompts.erro.acima', { total: skipped }) }
          : null,
      )
      setImportRows(rows)
      setImportActions(rows.map(defaultImportAction))
    } catch {
      setTransfer({ tone: 'error', text: translate('prompts.erro.lerArquivos') })
    }
  }

  const confirmImport = async () => {
    if (!importRows || isImporting) return
    setIsImporting(true)
    const now = new Date().toISOString()
    const saved: AutomationDefinition[] = []
    let failed = 0
    try {
      for (const [index, row] of importRows.entries()) {
        const item = buildImportedPrompt(row, importActions[index], createAutomationId, now)
        if (!item) continue
        // Uma edição pendente do mesmo prompt gravaria por cima do que acabou de chegar.
        saveQueue.cancel(item.id)
        try {
          const result = await window.felixo?.automations?.save(item)
          if (result?.ok) saved.push(result.automation ?? item)
          else failed += 1
        } catch {
          failed += 1
        }
      }
    } finally {
      setIsImporting(false)
    }
    setCustom((current) => {
      const next = [...current]
      for (const item of saved) {
        const at = next.findIndex((automation) => automation.id === item.id)
        if (at >= 0) next[at] = item
        else next.push(item)
      }
      return next
    })
    setImportRows(null)
    setTransfer({
      tone: failed > 0 ? 'error' : 'ok',
      text:
        failed > 0
          ? translate('prompts.importados.comFalha', { total: saved.length, falhas: failed })
          : translate(saved.length === 1 ? 'prompts.importados.um' : 'prompts.importados.varios', { total: saved.length }),
    })
  }

  const persistAutomation = useCallback(async (automation: AutomationDefinition) => {
    try {
      const result = await window.felixo?.automations?.save({
        ...automation,
        updatedAt: new Date().toISOString(),
      })
      if (result?.ok) {
        return
      }
    } catch {
      // The same actionable message below covers IPC failures and rejections.
    }

    setFeedbackId(automation.id)
    setFeedbackIsError(true)
    setFeedbackText(translate('prompts.erro.salvar'))
    window.setTimeout(
      () => setFeedbackId((id) => (id === automation.id ? null : id)),
      2500,
    )
  }, [])

  useEffect(() => {
    saveQueue.setSave((_id, automation) => void persistAutomation(automation))
  }, [persistAutomation, saveQueue])

  const schedulePersist = useCallback(
    (automationId: string, automation: AutomationDefinition) =>
      saveQueue.schedule(automationId, automation),
    [saveQueue],
  )

  const editCustomAutomation = useCallback(
    (automationId: string, patch: Partial<AutomationDefinition>) => {
      setCustom((current) => {
        const next = current.map((automation) =>
          automation.id === automationId ? { ...automation, ...patch } : automation,
        )
        const edited = next.find((automation) => automation.id === automationId)
        if (edited) {
          schedulePersist(automationId, edited)
        }
        return next
      })
    },
    [schedulePersist],
  )

  // Editing a preset (default automation) upserts it into `custom` under the
  // same id, so it overrides the built-in text without mutating
  // defaultAutomations. See prompt-overrides.ts for the merge/upsert rules.
  // Grava na hora (sem o debounce da edição inline) e só mostra o override depois de gravar: o detalhe diz "Salvo" ou a falha.
  const editPreset = useCallback(
    async (preset: AutomationDefinition, patch: Partial<AutomationDefinition>): Promise<string | null> => {
      const next = upsertPresetOverride(custom, preset, patch)
      const edited = next.find((automation) => automation.id === preset.id)
      if (!edited) return translate('prompts.erro.salvar')
      saveQueue.cancel(preset.id)
      const saved = await resultadoDeIpc(
        () => window.felixo?.automations?.save({ ...edited, updatedAt: new Date().toISOString() }),
        translate('prompts.erro.salvar'),
      )
      if (!saved.ok) return saved.message
      setCustom(next)
      setDetailSaved(true)
      window.setTimeout(() => setDetailSaved(false), 1500)
      return null
    },
    [custom, saveQueue],
  )

  const startCustomAutomation = useCallback(() => {
    const now = new Date().toISOString()
    setFeedbackId(null)
    setGenerator(null)
    setIsCreatingDraft(false)
    setDraft({
      id: createAutomationId(),
      name: translate('prompts.novo'),
      description: '',
      prompt: '',
      scope: 'chat',
      createdAt: now,
      updatedAt: now,
    })
  }, [])

  const createDraftAutomation = useCallback(async () => {
    if (!draft || isCreatingDraft) return

    setIsCreatingDraft(true)
    try {
      const result = await createCustomAutomation(
        draft,
        async (automation) => window.felixo?.automations?.save(automation),
      )

      if (result.status === 'saved') {
        setCustom((current) => [...current, result.automation])
        setDraft(null)
        return
      }

      setFeedbackId('draft')
      setFeedbackIsError(true)
      setFeedbackText(result.message)
    } finally {
      setIsCreatingDraft(false)
    }
  }, [draft, isCreatingDraft])

  const openGenerator = useCallback((source: AutomationDefinition | null) => {
    setDraft(null)
    setGenerator((current) => ({ source, run: (current?.run ?? 0) + 1 }))
  }, [])

  const sendGenerated = useCallback(
    (prompt: { name: string; content: string }) =>
      // Só digita, sem Enter, como o catálogo: a pessoa revisa e envia.
      deliver(createGeneratedPromptInsertion(prompt, { autoSubmit: false })),
    [deliver],
  )

  const saveGenerated = useCallback(
    async (input: {
      name: string
      content: string
      scope: AutomationScope
      fields: PromptGeneratorFields
    }): Promise<string | null> => {
      const now = new Date().toISOString()
      const source = generator?.source
      const id = source?.id ?? createAutomationId()
      // Uma edição inline pendente do mesmo prompt gravaria por cima do que acabou de sair do gerador.
      saveQueue.cancel(id)
      const result = await createCustomAutomation(
        {
          id,
          name: input.name,
          description: source?.description ?? '',
          prompt: input.content,
          scope: input.scope,
          generatorFields: input.fields,
          createdAt: source?.createdAt ?? now,
          updatedAt: now,
        },
        async (automation) => window.felixo?.automations?.save(automation),
      )
      if (result.status !== 'saved') return result.message
      const saved = result.automation
      setCustom((current) =>
        current.some((automation) => automation.id === saved.id)
          ? current.map((automation) => (automation.id === saved.id ? saved : automation))
          : [...current, saved],
      )
      // Salvar de novo atualiza este prompt, em vez de criar outro igual.
      setGenerator((current) => (current ? { ...current, source: saved } : current))
      return null
    },
    [generator?.source, saveQueue],
  )

  const updateDraft = useCallback((patch: Partial<AutomationDefinition>) => {
    setFeedbackId((id) => (id === 'draft' ? null : id))
    setDraft((current) => (current ? { ...current, ...patch } : current))
  }, [])

  const removeCustomAutomation = useCallback(async (automationId: string) => {
    saveQueue.cancel(automationId)
    const removed = await resultadoDeIpc(() => window.felixo?.automations?.delete(automationId), translate('prompts.erro.apagar'))
    if (!removed.ok) {
      // Continua na lista: não foi apagada (e voltaria ao reabrir o painel).
      reportActionFailure('apagar-automacao', removed.message)
      return
    }
    setCustom((current) => current.filter((automation) => automation.id !== automationId))
  }, [saveQueue])

  if (detailPrompt) {
    return (
      <CanvasPanel
        title={detailPrompt.name}
        icon={<Sparkles size={15} />}
        onClose={onClose}
        confirmClose={() => !detailDirtyRef.current || window.confirm(discardPromptEditsMessage())}
        panelId="prompt-detail"
        size="xl"
        toolsMenuOpen={toolsMenuOpen}
      >
        <PromptDetailPanel
          key={`${detailPrompt.id}:${overridesById.has(detailPrompt.id) ? 'override' : 'preset'}`}
          prompt={detailPrompt}
          canResetToPreset={Boolean(detailPresetFallback) && overridesById.has(detailPrompt.id)}
          onBack={() => setDetailId(null)}
          onDirtyChange={setDetailDirty}
          onSave={(patch) => editPreset(detailPrompt, patch)}
          justSaved={detailSaved}
          inserting={pendingId === detailPrompt.id}
          insertFeedback={feedbackId === detailPrompt.id ? { text: feedbackText, isError: feedbackIsError } : null}
          onReset={() => {
            if (detailPresetFallback) {
              void removeCustomAutomation(detailPrompt.id)
            }
          }}
          onInsert={() => void insertPrompt(detailPrompt)}
        />
      </CanvasPanel>
    )
  }

  return (
    <CanvasPanel
      title="Prompts"
      icon={<Sparkles size={15} />}
      onClose={onClose}
      panelId="prompts"
      size="xl"
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <label className="flex min-w-56 flex-1 items-center gap-2 rounded-sm bg-zinc-800/70 px-2 py-1.5 text-xs text-zinc-400">
          <ListFilter size={14} />
          <span className="sr-only">{t('prompts.filtrar')}</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('prompts.filtrarDica')}
            className="min-w-0 flex-1 bg-transparent text-zinc-200 outline-hidden placeholder:text-zinc-600"
          />
        </label>
        <button
          type="button"
          onClick={startCustomAutomation}
          disabled={Boolean(draft)}
          className="felixo-btn flex items-center gap-1 rounded-sm felixo-primary-action px-2 py-1.5 text-xs font-medium text-white hover:bg-white/16"
        >
          <Plus size={13} />
          {t('prompts.novo')}
        </button>
        <button
          type="button"
          onClick={() => openGenerator(null)}
          className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
        >
          <Wand2 size={13} />
          {t('gerador.abrir')}
        </button>
        <button
          type="button"
          onClick={() => void exportPrompts()}
          className="felixo-btn flex items-center gap-1 rounded-sm px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
          title={t('prompts.exportarDica')}
        >
          <Download size={13} />
          {selectedPrompts.length > 0 ? t('prompts.exportarN', { total: selectedPrompts.length }) : t('prompts.exportarTodos')}
        </button>
        <label
          className="felixo-btn flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
          title={t('prompts.importarMdDica')}
        >
          <Upload size={13} />
          {t('prompts.importarMd')}
          <input
            type="file"
            accept=".md,.markdown"
            multiple
            className="sr-only"
            aria-label={t('prompts.importarMdRotulo')}
            onChange={(event) => void readImportFiles(event)}
          />
        </label>
        <label
          className="felixo-btn flex cursor-pointer items-center gap-1 rounded-sm px-2 py-1.5 text-xs text-zinc-300 hover:bg-white/10"
          title={t('prompts.importarPastaDica')}
        >
          <FolderUp size={13} />
          {t('prompts.importarPasta')}
          <input
            type="file"
            // @ts-expect-error webkitdirectory é do Chromium e não está nos tipos do React.
            webkitdirectory=""
            className="sr-only"
            aria-label={t('prompts.importarPastaRotulo')}
            onChange={(event) => void readImportFiles(event)}
          />
        </label>
      </div>

      {transfer && (
        <p
          role="status"
          className={`mb-3 flex items-center gap-1 rounded-sm p-2 text-xs ${transfer.tone === 'error' ? 'text-theme-error' : 'text-(--f-core-white-soft)'}`}
        >
          {transfer.tone === 'error' ? <CircleAlert size={12} /> : <Check size={12} />}
          {transfer.text}
        </p>
      )}

      {importRows && (
        <PromptImportPreview
          rows={importRows}
          actions={importActions}
          busy={isImporting}
          onActionChange={(index, action) =>
            setImportActions((current) => current.map((item, i) => (i === index ? action : item)))
          }
          onConfirm={() => void confirmImport()}
          onCancel={() => setImportRows(null)}
        />
      )}

      {generator && (
        <PromptGeneratorForm
          key={generator.run}
          initialFields={generator.source?.generatorFields}
          initialName={generator.source?.name}
          initialScope={generator.source?.scope}
          editing={Boolean(generator.source)}
          scopeOptions={scopeOptions()}
          onSend={sendGenerated}
          onSave={saveGenerated}
          onClose={() => setGenerator(null)}
        />
      )}

      {draft && (
        <section className="mb-3 rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_6%,transparent)] p-2.5">
          <div className="mb-1 flex items-center gap-2">
            <input
              value={draft.name}
              onChange={(event) => updateDraft({ name: event.target.value })}
              placeholder={t('prompts.nome')}
              className="min-w-0 flex-1 bg-transparent text-sm font-medium text-zinc-100 outline-hidden"
            />
            <button
              type="button"
              onClick={() => setDraft(null)}
              className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100"
              aria-label={t('prompts.cancelarNovo')}
            >
              ×
            </button>
          </div>
          <input
            value={draft.description}
            onChange={(event) => updateDraft({ description: event.target.value })}
            placeholder={t('prompts.descricaoCurta')}
            className="mb-1 w-full bg-transparent text-xs text-zinc-500 outline-hidden placeholder:text-zinc-600"
          />
          <textarea
            value={draft.prompt}
            onChange={(event) => updateDraft({ prompt: event.target.value })}
            placeholder={t('prompts.texto')}
            rows={promptRows(draft.prompt)}
            className="mb-1 w-full resize-y rounded-sm bg-zinc-900/60 p-2 text-xs text-zinc-300 outline-hidden placeholder:text-zinc-600"
          />
          <div className="flex items-center justify-between gap-2">
            <FelixoSelect
              value={draft.scope}
              options={scopeOptions()}
              onChange={(value) => updateDraft({ scope: value as AutomationScope })}
              aria-label={t('prompts.escopoRotulo')}
              className="min-w-44"
            />
            <button
              type="button"
              onClick={() => void createDraftAutomation()}
              disabled={isCreatingDraft}
              className="felixo-btn shrink-0 whitespace-nowrap rounded-sm felixo-primary-action px-2 py-1 text-xs font-medium text-white hover:bg-white/16"
            >
              {isCreatingDraft ? t('prompts.criando') : t('prompts.criar')}
            </button>
          </div>
          {feedbackId === 'draft' ? (
            <p className="mt-1 flex items-center gap-1 text-[11px] text-theme-error">
              <CircleAlert size={11} />
              {feedbackText}
            </p>
          ) : !draft.prompt.trim() ? (
            <p className="mt-1 text-[11px] text-zinc-400">
              {customAutomationTextRequired()}
            </p>
          ) : null}
        </section>
      )}

      <div className="mb-3 rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_6%,transparent)] p-2.5 text-xs leading-relaxed text-(--f-core-white)/80">
        {t('prompts.conjuntoAjuda')}
        <div className="mt-2 flex items-center justify-between gap-2">
          <span className="text-(--f-core-white)/60">
            {selectedPrompts.length === 0
              ? t('prompts.nenhumSelecionado')
              : t(selectedPrompts.length === 1 ? 'prompts.selecionado.um' : 'prompts.selecionado.varios', { total: selectedPrompts.length })}
          </span>
          {selectedPrompts.length > 0 && (
            <button
              type="button"
              onClick={() => setSelectedIds(new Set())}
              className="felixo-btn ml-auto rounded-sm px-2 py-1 text-xs hover:bg-white/10"
            >
              {t('prompts.desmarcarTodos')}
            </button>
          )}
          <button
            type="button"
            onClick={() => void insertSelected()}
            disabled={selectedPrompts.length === 0 || pendingId === 'combined'}
            className="felixo-btn flex items-center gap-1 rounded-sm felixo-primary-action px-2 py-1 text-xs font-medium text-white hover:bg-white/16 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pendingId === 'combined' ? (
              <SendHorizontal size={13} className="animate-pulse" />
            ) : feedbackId === 'combined' && !feedbackIsError ? (
              <Check size={13} />
            ) : (
              <SendHorizontal size={13} />
            )}
            {pendingId === 'combined'
              ? t('escrita.enviando')
              : feedbackId === 'combined' && !feedbackIsError
                ? t('prompts.feito')
                : feedbackId === 'combined' && feedbackIsError
                  ? t('prompts.tentar')
                  : t('prompts.enviarConjunto')}
          </button>
        </div>
        {feedbackId === 'combined' && (
          <p
            role="status"
            data-felixo-delivery-feedback={feedbackResult}
            className={`mt-1 flex items-center gap-1 text-[11px] ${feedbackIsError ? 'text-theme-error' : 'text-(--f-core-white-soft)'}`}
          >
            {feedbackIsError ? <CircleAlert size={11} /> : <Check size={11} />}
            {feedbackText}
          </p>
        )}
      </div>

      <div className="felixo-anim-stagger-list flex flex-col gap-4">
        {groupedPrompts.map(({ scope, prompts: scopePrompts }) => (
          <section key={scope}>
            <h2 className="mb-1.5 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
              <span>{AUTOMATION_SCOPE_LABELS[scope]}</span>
              <span className="font-normal text-zinc-600">{scopePrompts.length}</span>
            </h2>
            <ul className="flex flex-col gap-2">
              {scopePrompts.map((prompt) => {
          const isPreset = presetIds.has(prompt.id)
          const isOverridden = isPreset && overridesById.has(prompt.id)
          const isFreeCustom = !isPreset
          const inserted = feedbackId === prompt.id && !feedbackIsError
          const failed = feedbackId === prompt.id && feedbackIsError
          const isPending = pendingId === prompt.id

          return (
            <li key={prompt.id} data-felixo-prompt-id={prompt.id} className="rounded-sm bg-zinc-800/60 p-2">
              {/* "Tentar de novo" é largo: na falha os botões descem de linha em vez de espremer o nome */}
              <div className={`mb-1 flex items-center gap-2${failed ? ' flex-wrap' : ''}`}>
                <input
                  type="checkbox"
                  checked={selectedIds.has(prompt.id)}
                  onChange={() => togglePrompt(prompt.id)}
                  className="h-3.5 w-3.5 shrink-0 accent-sky-500"
                  aria-label={t('prompts.selecionar', { nome: prompt.name })}
                />
                {isFreeCustom ? (
                  <input
                    value={prompt.name}
                    onChange={(event) =>
                      editCustomAutomation(prompt.id, { name: event.target.value })
                    }
                    placeholder={t('prompts.nome')}
                    title={prompt.name}
                    className={`${failed ? 'min-w-20' : 'min-w-0'} flex-1 truncate bg-transparent text-sm font-medium text-zinc-100 outline-hidden`}
                  />
                ) : (
                  <span className={`${failed ? 'min-w-20' : 'min-w-0'} flex-1 wrap-break-word text-sm font-medium text-zinc-100`}>
                    {prompt.name}
                    {isOverridden && (
                      <span className="ml-1.5 rounded-full border border-white/10 px-1.5 py-0.5 text-[10px] font-normal text-zinc-500">
                        {t('prompts.editado')}
                      </span>
                    )}
                  </span>
                )}
                {isPreset && (
                  <button
                    type="button"
                    onClick={() => setDetailId(prompt.id)}
                    className="felixo-btn flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-white/10"
                    title={t('prompts.verDica')}
                  >
                    <Eye size={13} />
                    {t('prompts.ver')}
                  </button>
                )}
                <button
                  type="button"
                  data-felixo-prompt-insert
                  onClick={() => void insertPrompt(prompt)}
                  disabled={isPending}
                  className="felixo-btn flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-60"
                  title={
                    failed
                      ? t('prompts.naoConfirmou')
                      : t('prompts.inserirDica')
                  }
                >
                  {isPending ? (
                    <>
                      <SendHorizontal size={13} className="animate-pulse" />
                      {t('escrita.enviando')}
                    </>
                  ) : inserted ? (
                    <>
                      <Check size={13} className="text-(--f-core-white-soft)" />
                      {t('prompts.feito')}
                    </>
                  ) : failed ? (
                    <>
                      <CircleAlert size={13} className="text-theme-error" />
                      {t('prompts.tentar')}
                    </>
                  ) : (
                    <>
                      <SendHorizontal size={13} />
                      {t('prompts.inserir')}
                    </>
                  )}
                </button>
                {isFreeCustom && prompt.generatorFields && (
                  <button
                    type="button"
                    onClick={() => openGenerator(prompt)}
                    className="felixo-btn flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs text-zinc-300 hover:bg-white/10"
                  >
                    <Wand2 size={13} />
                    {t('gerador.editarNoGerador')}
                  </button>
                )}
                {isFreeCustom && (
                  <button
                    type="button"
                    onClick={() => void removeCustomAutomation(prompt.id)}
                    className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-theme-error"
                    aria-label={t('prompts.remover')}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>

              {isFreeCustom ? (
                <>
                  <input
                    value={prompt.description}
                    onChange={(event) =>
                      editCustomAutomation(prompt.id, { description: event.target.value })
                    }
                    placeholder={t('prompts.descricaoCurta')}
                    className="mb-1 w-full bg-transparent text-xs text-zinc-500 outline-hidden placeholder:text-zinc-600"
                  />
                  <textarea
                    value={prompt.prompt}
                    onChange={(event) =>
                      editCustomAutomation(prompt.id, { prompt: event.target.value })
                    }
                    placeholder={t('prompts.texto')}
                    rows={promptRows(prompt.prompt)}
                    className="mb-1 w-full resize-y rounded-sm bg-zinc-900/60 p-2 text-xs text-zinc-300 outline-hidden placeholder:text-zinc-600"
                  />
                  <FelixoSelect
                    value={prompt.scope}
                    options={scopeOptions()}
                    onChange={(value) =>
                      editCustomAutomation(prompt.id, {
                        scope: value as AutomationScope,
                      })
                    }
                    aria-label={t('prompts.escopoRotulo')}
                    className="min-w-44"
                  />
                </>
              ) : (
                prompt.description && (
                  <p className="text-xs text-zinc-500">{prompt.description}</p>
                )
              )}

              {feedbackId === prompt.id && (
                <p
                  role="status"
                  data-felixo-delivery-feedback={feedbackResult}
                  className={`mt-1 flex items-center gap-1 text-[11px] ${feedbackIsError ? 'text-theme-error' : 'text-(--f-core-white-soft)'}`}
                >
                  {feedbackIsError ? <CircleAlert size={11} /> : <Check size={11} />}
                  {feedbackText}
                </p>
              )}
            </li>
              )
            })}
            </ul>
          </section>
        ))}
      </div>
    </CanvasPanel>
  )
}
