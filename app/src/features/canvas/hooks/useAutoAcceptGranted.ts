import { useEffect, useMemo, useRef, useState } from 'react'
import type { AgentGrantNote } from '../types'

/**
 * Atende sem clique os pedidos que o main marcou como liberados pela pessoa e devolve só os que ela
 * precisa ver. O que não deu para atender (bloco fechado, terminal ocupado, teto de custo) aparece
 * como um pedido comum. `accept` devolve se deu certo; o main confere a permissão de novo.
 */
export function useAutoAcceptGranted<T extends AgentGrantNote & { id: string }>(
  requests: T[],
  accept: (request: T) => Promise<boolean>,
): T[] {
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const triedRef = useRef(new Set<string>())
  const acceptRef = useRef(accept)
  useEffect(() => {
    acceptRef.current = accept
  })

  useEffect(() => {
    for (const request of requests) {
      if (!request.liberado || triedRef.current.has(request.id)) continue
      triedRef.current.add(request.id)
      void acceptRef
        .current(request)
        .catch(() => false)
        .then((accepted) => {
          if (!accepted) setFailed((current) => new Set(current).add(request.id))
        })
    }
  }, [requests])

  return useMemo(() => requests.filter((request) => !request.liberado || failed.has(request.id)), [requests, failed])
}
