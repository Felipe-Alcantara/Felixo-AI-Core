import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { RotateCcw, Save } from 'lucide-react'
import { resultadoDeIpc } from '../shared/ipc/ipc-result'
import { resolvePromptToSave } from '../canvas/services/file-link-prompt'
import {
  buildDefaultQualityStandardPrompt,
  isCustomizedQualityStandardPrompt,
  qualityStandardSourceFrom,
  type QualityStandardSource,
} from '../canvas/services/quality-standard-prompt'
import { subscribeSystemDesignConfig } from '../shared/system-design/system-design-events'
import { FelixoToggle } from '../shared/components/FelixoToggle'
import { announceSettingsPromptSaved } from './settings-events'
import { SettingsSection } from './SettingsSection'

/**
 * Instruções que o canvas entrega aos agentes (texto de arquivo ligado a um terminal, bootstrap e padrão
 * de qualidade, com o Workflow como subopção dele). Regra única de gravação (plano, 3.3): chave grava ao
 * mudar; só o texto longo tem "Salvar", e a tela avisa quando há edição não salva. O canvas é avisado por
 * evento (`announceSettingsPromptSaved`) e usa o texto novo sem recarregar.
 */

const SAVE_BUTTON =
  'felixo-btn flex flex-1 items-center justify-center gap-2 rounded-sm felixo-primary-action px-3 py-1.5 text-sm font-medium text-white hover:bg-white/16'
const DEFAULT_BUTTON =
  'felixo-btn flex items-center justify-center gap-2 rounded-sm bg-zinc-700 px-3 py-1.5 text-sm text-zinc-100 hover:bg-zinc-600'

/**
 * O "salvo!" que pisca por 1.5s depois de um save. Guarda o timer numa ref e limpa no unmount: sem isso,
 * salvar e fechar o diálogo antes do timer disparar chamava `setState` num componente já desmontado.
 */
function useSavedFlash(durationMs = 1500) {
  const [saved, setSaved] = useState(false)
  const timeoutRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    },
    [],
  )

  const flash = useCallback(() => {
    if (timeoutRef.current !== null) window.clearTimeout(timeoutRef.current)
    setSaved(true)
    timeoutRef.current = window.setTimeout(() => {
      timeoutRef.current = null
      setSaved(false)
    }, durationMs)
  }, [durationMs])

  return [saved, flash] as const
}

/** Aviso de texto editado e ainda não gravado: some quando o texto volta a ser o que está salvo. */
function UnsavedNotice({ dirty }: { dirty: boolean }) {
  return (
    <p role="status" data-settings-unsaved={dirty ? 'true' : undefined} className="mb-2 min-h-4 text-[11px] text-(--color-warning)">
      {dirty ? 'Edição não salva: clique em Salvar para valer.' : ''}
    </p>
  )
}

type PromptFieldProps = {
  label: string
  help: ReactNode
  defaultValue: string
  load: () => Promise<{ ok: boolean; prompt?: string | null }> | undefined
  persist: (value: string | null) => Promise<unknown> | undefined
  onSaved?: (value: string) => void
}

function PromptField({ label, help, defaultValue, load, persist, onSaved }: PromptFieldProps) {
  const fieldId = useId()
  const [value, setValue] = useState(defaultValue)
  // O que está gravado (ou o padrão): a diferença para `value` é a edição não salva.
  const [savedValue, setSavedValue] = useState(defaultValue)
  const [saved, flashSaved] = useSavedFlash()
  // O { ok } do IPC decide o "Salvo": falha do settings do SQLite deixa a instrução antiga valendo, e a tela diz isso.
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void load()?.then((result) => {
      if (!cancelled && result?.ok && typeof result.prompt === 'string' && result.prompt.trim()) {
        setValue(result.prompt)
        setSavedValue(result.prompt)
      }
    })
    return () => {
      cancelled = true
    }
    // load/persist are stable inline closures over the bridge; intentional.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // `next` existe para o botão "Padrão" gravar o padrão sem esperar o setState.
  const save = async (next = value) => {
    const resolved = resolvePromptToSave(next, defaultValue)
    if (!resolved.ok) {
      setSaveError(resolved.message)
      return
    }
    // `null` = sem personalização: a instrução acompanha o padrão de cada versão.
    const result = await resultadoDeIpc(() => persist(resolved.stored), 'Não foi possível salvar. A instrução anterior continua valendo.')
    if (!result.ok) {
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    setSavedValue(next)
    onSaved?.(resolved.effective)
    flashSaved()
  }

  return (
    <div>
      <label htmlFor={fieldId} className="mb-1 block text-xs font-medium text-zinc-400">
        {label}
      </label>
      <p className="mb-2 text-xs text-zinc-500">
        {help} Use <code className="text-zinc-300">{'{{path}}'}</code> e <code className="text-zinc-300">{'{{agent}}'}</code>.
      </p>
      <textarea
        id={fieldId}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        rows={10}
        className="mb-2 w-full resize-y rounded-sm bg-zinc-800/60 p-2 font-mono text-xs text-zinc-200 outline-hidden"
      />
      <UnsavedNotice dirty={value !== savedValue} />
      {saveError && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {saveError}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => void save()} className={SAVE_BUTTON}>
          <Save size={14} />
          {saved ? 'Salvo' : 'Salvar'}
        </button>
        <button
          type="button"
          onClick={() => {
            setValue(defaultValue)
            void save(defaultValue)
          }}
          className={DEFAULT_BUTTON}
          title="Restaurar o texto padrão e voltar a seguir o padrão do app"
        >
          <RotateCcw size={14} />
          Padrão
        </button>
      </div>
    </div>
  )
}

/**
 * Subopção do padrão de qualidade: entrega o Workflow no contexto inicial. Grava ao alternar, como o
 * liga/desliga do pai; só vale com o padrão de qualidade ligado (`disabled`). Nasce desligado.
 */
function WorkflowField({ disabled }: { disabled: boolean }) {
  const [enabled, setEnabled] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.felixo?.canvas?.getQualityStandard?.().then((quality) => {
      if (!cancelled && quality?.ok) setEnabled(quality.workflowEnabled === true)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const toggle = async (next: boolean) => {
    const previous = enabled
    setEnabled(next)
    const result = await resultadoDeIpc(
      () => window.felixo?.canvas?.setQualityStandard?.({ workflowEnabled: next }),
      'Não foi possível salvar. A escolha anterior continua valendo.',
    )
    if (!result.ok) {
      setEnabled(previous)
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    const current = await window.felixo?.canvas?.getQualityStandard?.()
    if (current?.ok) {
      announceSettingsPromptSaved({
        kind: 'quality',
        value: { prompt: current.prompt ?? '', enabled: current.enabled !== false, workflowEnabled: next },
      })
    }
  }

  return (
    <div className="mt-4 border-l border-white/10 pl-3">
      <div className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-zinc-400">
        Incluir o Workflow no contexto inicial
        <FelixoToggle
          checked={enabled}
          disabled={disabled}
          onChange={(next) => void toggle(next)}
          label="Incluir o Workflow no contexto inicial"
        />
      </div>
      <p className="text-xs text-zinc-500">
        Entrega aos agentes novos, como arquivo de leitura, o contrato de execução de onze etapas (WORKFLOW 3.0). Fica
        desligado até você ligar e só vale com o padrão de qualidade ligado.
      </p>
      {saveError && (
        <p role="alert" className="mt-2 text-xs text-theme-error">
          {saveError}
        </p>
      )}
    </div>
  )
}

function QualityStandardField() {
  const fieldId = useId()
  // `customText === null` significa "sem personalização": o texto mostrado é o padrão da fonte de System
  // Design que vale agora, e o que se grava é vazio. `savedCustom` é o que está gravado.
  const [customText, setCustomText] = useState<string | null>(null)
  const [savedCustom, setSavedCustom] = useState<string | null>(null)
  const [source, setSource] = useState<QualityStandardSource | null>(null)
  const [enabled, setEnabled] = useState(true)
  const [saved, flashSaved] = useSavedFlash()
  // O { ok } do IPC decide o "Salvo": falha do settings do SQLite deixa a instrução antiga valendo, e a tela diz isso.
  const [saveError, setSaveError] = useState<string | null>(null)
  const defaultPrompt = buildDefaultQualityStandardPrompt(source)
  const prompt = customText ?? defaultPrompt

  useEffect(() => {
    let cancelled = false
    void Promise.all([
      window.felixo?.canvas?.getQualityStandard?.(),
      window.felixo?.systemDesign?.getConfig?.(),
    ]).then(([quality, systemDesign]) => {
      if (cancelled) return
      const currentSource = systemDesign?.ok ? qualityStandardSourceFrom(systemDesign.config) : null
      setSource(currentSource)
      if (quality?.ok) {
        const custom = isCustomizedQualityStandardPrompt(quality.prompt, currentSource) ? (quality.prompt as string) : null
        setCustomText(custom)
        setSavedCustom(custom)
        setEnabled(quality.enabled !== false)
      }
    })
    const unsubscribe = subscribeSystemDesignConfig((config) => {
      setSource(qualityStandardSourceFrom(config))
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [])

  // O liga/desliga grava ao mudar; o texto (rascunho) só vai com "Salvar".
  const changeEnabled = async (next: boolean) => {
    const previous = enabled
    setEnabled(next)
    const result = await resultadoDeIpc(
      () => window.felixo?.canvas?.setQualityStandard?.({ enabled: next }),
      'Não foi possível salvar. A escolha anterior continua valendo.',
    )
    if (!result.ok) {
      setEnabled(previous)
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    announceSettingsPromptSaved({ kind: 'quality', value: { prompt: savedCustom ?? '', enabled: next } })
  }

  // `next` existe para o botão "Padrão" gravar o padrão sem esperar o setState.
  const save = async (next = customText) => {
    const toStore = next ?? ''
    const result = await resultadoDeIpc(
      () => window.felixo?.canvas?.setQualityStandard?.({ prompt: toStore }),
      'Não foi possível salvar. O padrão anterior continua valendo.',
    )
    if (!result.ok) {
      setSaveError(result.message)
      return
    }
    setSaveError(null)
    setSavedCustom(next)
    announceSettingsPromptSaved({ kind: 'quality', value: { prompt: toStore, enabled } })
    flashSaved()
  }

  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs font-medium text-zinc-400">
        Sempre lembrar o agente do padrão de qualidade
        <FelixoToggle
          checked={enabled}
          onChange={(next) => void changeEnabled(next)}
          label="Sempre lembrar o agente do padrão de qualidade"
        />
      </div>
      <p className="mb-2 text-xs text-zinc-500">
        Enviada ao abrir um terminal com um agente (Claude/Gemini/Codex), independente do prompt. Não é enviada para um
        shell puro.
      </p>
      <label htmlFor={fieldId} className="sr-only">
        Texto do padrão de qualidade
      </label>
      <textarea
        id={fieldId}
        value={prompt}
        onChange={(event) => setCustomText(event.target.value.trim() === defaultPrompt.trim() ? null : event.target.value)}
        rows={6}
        disabled={!enabled}
        className="mb-2 w-full resize-y rounded-sm bg-zinc-800/60 p-2 font-mono text-xs text-zinc-200 outline-hidden disabled:opacity-50"
      />
      <UnsavedNotice dirty={customText !== savedCustom} />
      {saveError && (
        <p role="alert" className="mb-2 text-xs text-theme-error">
          {saveError}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" onClick={() => void save()} className={SAVE_BUTTON}>
          <Save size={14} />
          {saved ? 'Salvo' : 'Salvar'}
        </button>
        <button
          type="button"
          onClick={() => {
            setCustomText(null)
            void save(null)
          }}
          className={DEFAULT_BUTTON}
          title="Restaurar o texto padrão e voltar a seguir o padrão do app"
        >
          <RotateCcw size={14} />
          Padrão
        </button>
      </div>

      <SettingsSection id="workflow">
        <WorkflowField disabled={!enabled} />
      </SettingsSection>
    </div>
  )
}

export { PromptField, QualityStandardField }
