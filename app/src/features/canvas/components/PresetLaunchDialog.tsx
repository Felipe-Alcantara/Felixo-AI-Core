import { useI18n } from '../../i18n/useI18n'
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { useClosing } from '../../shared/components/closing-context'
import { X } from 'lucide-react'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { PendingPresetLaunch } from '../hooks/usePresetLaunch'
import { getFocusableElements, tabTrapTarget } from '../services/keyboard-focus'
import { describeCanvasBlock, initialInputValues } from '../services/preset-launch'
import { NotionDatabaseField, type NotionChoice } from './NotionDatabaseField'
import { presetInputLabel } from '../services/agent-preset'

export type PresetLaunchBlock = { id: string; type: string; label: string; fileName?: string; filePath?: string }

type Props = {
  launch: PendingPresetLaunch
  blocks: PresetLaunchBlock[]
}

const ROTULO = 'felixo-field-label'
const CAMPO = 'felixo-control w-full text-sm'

/**
 * O que um preset v2 pergunta antes de abrir o agente. Sem entradas, só confere
 * as ferramentas e fecha sozinho; fica na tela quando há algo a dizer.
 */
export function PresetLaunchDialog({ launch, blocks }: Props) {
  const { t } = useI18n()
  const preset = launch.options.presetSource
  const inputs = preset.inputs ?? []
  const [values, setValues] = useState(() => initialInputValues(preset))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  // Entrada `notion`: o texto para o agente e a conexão que vira credencial do terminal.
  const [notionChoices, setNotionChoices] = useState<Record<string, NotionChoice>>({})
  const painelRef = useRef<HTMLDivElement>(null)
  const closing = useClosing()
  const startedRef = useRef(false)
  const id = useId()
  const { submit, cancel } = launch

  const open = useCallback(
    async (current: Record<string, string>) => {
      setBusy(true)
      setError(undefined)
      const resolved = { ...current }
      let notionConnectionId: string | undefined
      for (const input of preset.inputs ?? []) {
        if (input.type === 'notion') {
          const choice = notionChoices[input.id]
          resolved[input.id] = choice?.description ?? ''
          notionConnectionId ??= choice?.connectionId
          continue
        }
        if (input.type !== 'bloco') continue
        const block = blocks.find((item) => item.id === current[input.id])
        if (!block) {
          resolved[input.id] = ''
          continue
        }
        const path = block.filePath ?? (block.fileName ? (await window.felixo?.canvasFiles?.resolve({ name: block.fileName }))?.path : undefined)
        resolved[input.id] = describeCanvasBlock(block, path)
      }
      const result = await submit(resolved, notionConnectionId)
      if (!result.ok) {
        setError(result.message)
        setBusy(false)
      }
    },
    [blocks, notionChoices, preset.inputs, submit],
  )

  useEffect(() => {
    if (startedRef.current || (preset.inputs ?? []).length > 0) return
    startedRef.current = true
    void open({})
  }, [open, preset.inputs])

  useEffect(() => {
    const dialog = painelRef.current
    if (!dialog || closing) return
    if (!dialog.contains(document.activeElement)) {
      const first = dialog.querySelector<HTMLElement>('textarea, input') ?? getFocusableElements(dialog)[0]
      ;(first ?? dialog).focus()
    }
    const aoTeclar = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        cancel()
        return
      }
      if (event.key !== 'Tab') return
      const elements = getFocusableElements(dialog)
      const current = document.activeElement
      const target = tabTrapTarget(elements, current instanceof HTMLElement ? current : null, event.shiftKey, current instanceof Node && dialog.contains(current))
      if (target || elements.length === 0) {
        event.preventDefault()
        ;(target ?? dialog).focus()
      }
    }
    document.addEventListener('keydown', aoTeclar)
    return () => document.removeEventListener('keydown', aoTeclar)
  }, [cancel, closing])

  const onSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (!busy) void open(values)
  }
  const change = (key: string, value: string) => setValues((current) => ({ ...current, [key]: value }))

  return (
    // `nokey`: Delete/Backspace no diálogo não apagam o bloco selecionado atrás. Clique fora não fecha, para não perder o texto digitado.
    <div className="nokey felixo-anim-backdrop-in fixed inset-0 z-60 flex items-center justify-center bg-black/60 p-4">
      <div
        ref={painelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-titulo`}
        tabIndex={-1}
        data-felixo-preset-launch
        className="felixo-anim-sequential-panel max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overscroll-contain felixo-flyout rounded-lg bg-zinc-800 p-5 classico:p-4 shadow-2xl ring-1 ring-white/10"
      >
        <div className="mb-3 flex items-start justify-between gap-2">
          <h2 id={`${id}-titulo`} className="text-sm font-semibold text-zinc-100">
            {t('blocos.presetAbrir.abrir')} {preset.icon ? `${preset.icon} ` : ''}
            {preset.name}
          </h2>
          <button type="button" onClick={cancel} className="felixo-btn-icon shrink-0 rounded-sm p-1 text-zinc-400 hover:bg-white/10 hover:text-zinc-100" aria-label={t('blocos.presetAbrir.fechar')}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={onSubmit}>
          {inputs.map((input) => {
            const fieldId = `${id}-${input.id}`
            const label = `${presetInputLabel(preset, input)}${input.required ? ' *' : ''}`
            const choices =
              input.type === 'escolha'
                ? (input.options ?? []).map((option) => ({ value: option, label: option }))
                : input.type === 'bloco'
                  ? blocks.map((block) => ({ value: block.id, label: block.label }))
                  : null
            return (
              <div key={input.id} className="mb-3">
                <label htmlFor={fieldId} className={ROTULO}>
                  {label}
                </label>
                {input.type === 'notion' ? (
                  <NotionDatabaseField
                    id={fieldId}
                    label={presetInputLabel(preset, input)}
                    value={values[input.id] ?? ''}
                    onChange={(value, choice) => {
                      change(input.id, value)
                      setNotionChoices((current) => ({ ...current, [input.id]: choice }))
                    }}
                  />
                ) : choices ? (
                  <FelixoSelect
                    id={fieldId}
                    value={values[input.id] ?? ''}
                    onChange={(value) => change(input.id, value)}
                    options={[{ value: '', label: input.type === 'bloco' ? t('blocos.presetAbrir.nenhumBloco') : t('blocos.presetAbrir.escolha') }, ...choices]}
                    menuLabel={presetInputLabel(preset, input)}
                    aria-label={presetInputLabel(preset, input)}
                  />
                ) : input.type === 'texto' ? (
                  <textarea id={fieldId} rows={6} maxLength={20000} required={input.required} value={values[input.id] ?? ''} onChange={(event) => change(input.id, event.target.value)} className={`${CAMPO} resize-y`} />
                ) : (
                  <input id={fieldId} type="text" maxLength={4000} required={input.required} value={values[input.id] ?? ''} onChange={(event) => change(input.id, event.target.value)} className={CAMPO} />
                )}
                {input.main && <p className="mt-1 text-[11px] text-zinc-400">{t('blocos.presetAbrir.principal')}</p>}
              </div>
            )
          })}

          {busy && <p role="status" className="mb-3 text-xs text-zinc-400">{t('blocos.presetAbrir.conferindo')}</p>}
          {error && <p role="alert" className="mb-3 text-xs break-words text-theme-error">{error}</p>}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={cancel} className="felixo-btn rounded-sm px-3 py-1.5 text-sm text-zinc-300 hover:bg-white/5">
              {t('blocos.cancelar')}
            </button>
            <button type="submit" disabled={busy} className="felixo-btn rounded-sm bg-sky-600 px-3 py-1.5 text-sm text-white hover:bg-sky-500 disabled:opacity-50">
              {inputs.length === 0 && error ? t('blocos.tentarDeNovo') : t('blocos.presetAbrir.abrirAgente')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
