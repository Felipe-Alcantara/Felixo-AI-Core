import { useEffect } from 'react'
import type { NewTerminalOptions } from '../services/new-terminal-options'
import { onTerminalRequested, takePendingTerminal } from '../services/pending-terminal'

/** Abre o terminal pedido no Chat ou nas Configurações: só com os blocos salvos já na tela, senão a carga o apagaria. */
export function usePendingTerminal(ready: boolean, openTerminal: (options: NewTerminalOptions) => void): void {
  useEffect(() => {
    if (!ready) return
    const take = () => {
      const requested = takePendingTerminal()
      if (requested) openTerminal(requested)
    }
    take()
    return onTerminalRequested(take)
  }, [openTerminal, ready])
}
