import { translate } from '../../i18n/i18n-store'
import { useEffect, useState } from 'react'

type GraphicsBridge = NonNullable<NonNullable<typeof window.felixo>['graphics']>
export type GraphicsConfig = NonNullable<Awaited<ReturnType<GraphicsBridge['getConfig']>>['config']>

const CHANGED_EVENT = 'felixo:graphics-config-changed'

/** Avisa o banner e o bloco de Renderização (que vivem em lugares diferentes da tela) de que o modo gráfico salvo mudou. */
export function announceGraphicsConfigChanged() {
  window.dispatchEvent(new Event(CHANGED_EVENT))
}

/**
 * Lê do processo principal o modo gráfico salvo (`persistedMode`) e o desta
 * abertura (`mode`), e relê quando alguém salva ou descarta a recomendação.
 */
export function useGraphicsConfig() {
  const [config, setConfig] = useState<GraphicsConfig | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    const bridge = window.felixo?.graphics
    if (!bridge) return undefined
    let cancelled = false
    const load = () => {
      void bridge
        .getConfig()
        .then((result) => {
          if (cancelled || !result.ok || !result.config) return
          setConfig(result.config)
          setError('')
        })
        .catch(() => {
          if (!cancelled) setError(translate('gpu.falhaLerModo'))
        })
    }
    load()
    window.addEventListener(CHANGED_EVENT, load)
    return () => {
      cancelled = true
      window.removeEventListener(CHANGED_EVENT, load)
    }
  }, [])

  return { config, error }
}
