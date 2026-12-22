import { useCallback, useRef, useState } from 'react'
import { defaultAutomations } from '../../shared/data/automations'
import type { NewTerminalOptions, NewTerminalPreset } from '../services/new-terminal-options'
import { applyPresetLaunch, preparePresetLaunch, type PresetLaunchDeps } from '../services/preset-launch'
import { resolveVisiblePrompts } from '../services/prompt-overrides'
import { translate } from '../../i18n/i18n-store'

export type PendingPresetLaunch = {
  /** Muda a cada abertura, para o diálogo não herdar o texto da anterior. */
  key: number
  options: NewTerminalOptions & { presetSource: NonNullable<NewTerminalOptions['presetSource']> }
  /** Confere e monta; em caso de sucesso o bloco é criado e o diálogo fecha. */
  submit: (values: Record<string, string>, notionConnectionId?: string) => Promise<{ ok: true } | { ok: false; message: string }>
  cancel: () => void
}

export const checkAgentRequirements: PresetLaunchDeps['checkRequirements'] = async (ids) => {
  const result = await window.felixo?.agentTools?.check(ids)
  return result?.ok ? (result.results ?? []) : []
}

export async function loadCatalogPrompts() {
  const result = await window.felixo?.automations?.list()
  // Sem a lista própria não dá para saber se a pessoa editou um prompt: melhor não abrir do que abrir com o texto errado.
  if (!result?.ok || !Array.isArray(result.automations)) throw new Error(translate('preset.erro.catalogoPrompts'))
  return resolveVisiblePrompts(defaultAutomations, result.automations)
}

/**
 * Passo entre o clique e o bloco para presets com campos v2. `resolve` devolve as
 * opções prontas, ou `null` se a pessoa desistiu; as demais passam direto.
 */
export function usePresetLaunch() {
  const [pending, setPending] = useState<PendingPresetLaunch | null>(null)
  const cancelRef = useRef<(() => void) | null>(null)
  const keyRef = useRef(0)

  const ask = useCallback((options: PendingPresetLaunch['options']): Promise<NewTerminalPreset | null> => {
    const source = options.presetSource
    // Um pedido novo substitui o que estava aberto.
    cancelRef.current?.()
    return new Promise((done) => {
      let finished = false
      // Só a primeira resposta vale: cancelar durante a conferência não deixa o bloco nascer depois.
      const finish = (value: NewTerminalPreset | null) => {
        if (finished) return
        finished = true
        cancelRef.current = null
        setPending(null)
        done(value)
      }
      cancelRef.current = () => finish(null)
      keyRef.current += 1
      setPending({
        key: keyRef.current,
        options,
        cancel: () => finish(null),
        submit: async (values, notionConnectionId) => {
          try {
            const launch = await preparePresetLaunch(
              source,
              values,
              {
                prompts: source.promptIds ? await loadCatalogPrompts() : [],
                checkRequirements: checkAgentRequirements,
              },
              notionConnectionId,
            )
            if (!launch.ok) return launch
            finish(launch.preset)
            return { ok: true }
          } catch (error) {
            return { ok: false, message: error instanceof Error ? error.message : translate('preset.erro.preparar') }
          }
        },
      })
    })
  }, [])

  const resolve = useCallback(
    async (options: NewTerminalOptions): Promise<NewTerminalOptions | null> => {
      const source = options.presetSource
      if (!source) return options
      const launch = await ask({ ...options, presetSource: source })
      return launch ? applyPresetLaunch(options, launch) : null
    },
    [ask],
  )

  /** Fila e equipe: cada preset pergunta uma vez e a resposta vale para todos os blocos dele. */
  const resolveMany = useCallback(
    async (list: NewTerminalOptions[]): Promise<NewTerminalOptions[]> => {
      const answers = new Map<string, NewTerminalPreset | null>()
      const ready: NewTerminalOptions[] = []
      for (const options of list) {
        const source = options.presetSource
        if (!source) {
          ready.push(options)
          continue
        }
        if (!answers.has(source.id)) answers.set(source.id, await ask({ ...options, presetSource: source }))
        const launch = answers.get(source.id)
        if (launch) ready.push(applyPresetLaunch(options, launch))
      }
      return ready
    },
    [ask],
  )

  return { pending, resolve, resolveMany }
}
