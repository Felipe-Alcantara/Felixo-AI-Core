import { useEffect, useEffectEvent } from 'react'
import { matchesShortcut } from '../canvas/services/dictation'
import { isCapturingShortcut } from '../canvas/services/canvas-shortcuts'
import { ATALHO_MODO_TEXTO, lerModoInterface, trocarModoInterface } from './modo-interface'

/** Do terminal do agente de volta à linha de comando (o Esc é da CLI). */
export const ATALHO_VOLTAR = 'Mod+Shift+L'

/** Escuta antes do xterm, que consumiria a tecla. */
export function useAtalhoGlobal(atalho: string, agir: () => void): void {
  const aoApertar = useEffectEvent((event: KeyboardEvent) => {
    if (isCapturingShortcut(event.target) || !matchesShortcut(event, atalho, window.felixo?.platform ?? 'linux')) return
    event.preventDefault()
    event.stopPropagation()
    agir()
  })
  useEffect(() => {
    const ouvir = (event: KeyboardEvent) => aoApertar(event)
    window.addEventListener('keydown', ouvir, true)
    return () => window.removeEventListener('keydown', ouvir, true)
  }, [])
}

/** Alterna gráfico ↔ texto. Os agentes seguem rodando no processo principal. */
export function useAtalhoDoModo(): void {
  useAtalhoGlobal(ATALHO_MODO_TEXTO, () => trocarModoInterface(lerModoInterface() === 'texto' ? 'grafico' : 'texto'))
}
