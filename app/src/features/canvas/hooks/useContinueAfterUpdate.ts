import { useEffect, useRef, useState } from 'react'

import { READY_TIMEOUT_MS } from '../services/workflow-recovery'

/** Primeira abertura depois de atualizar, com a opção ligada? `null` até o processo principal responder. */
export function useContinueNow(): boolean | null {
  const [continueNow, setContinueNow] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    void Promise.resolve(window.felixo?.agentsAfterUpdate?.get())
      .catch(() => undefined)
      .then((result) => {
        if (alive) setContinueNow(result?.continueNow === true)
      })
    return () => {
      alive = false
    }
  }, [])
  return continueNow
}

/**
 * Dá a continuação por feita só depois de todos terem tido tempo de subir, e sem envio em andamento:
 * até lá, reabrir o app continua sozinho. `pending`: há agente interrompido na lista ou recebendo o pedido.
 */
export function useSettleAfterUpdate({ ready, continueNow, running, pending }: {
  ready: boolean
  continueNow: boolean | null
  running: boolean
  pending: boolean
}): void {
  const settling = ready && continueNow === true && !running
  // Sem nada para retomar desde a abertura, encerra já: um aviso tardio cairia no meio do uso (e do tutorial).
  const hadWork = useRef(false)
  useEffect(() => {
    if (pending) hadWork.current = true
    if (!settling) return
    const timer = setTimeout(() => void window.felixo?.agentsAfterUpdate?.done?.(), hadWork.current ? READY_TIMEOUT_MS : 0)
    return () => clearTimeout(timer)
  }, [pending, settling])
}
