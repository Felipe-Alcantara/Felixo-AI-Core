import { useSyncExternalStore } from 'react'
import { agentUsageLiveStore as store } from '../../shared/agent-usage/agent-usage-live-store'
import { ptySessionIdForNode } from '../terminal/pty-session-id'

/** A parte do consumo ao vivo que interessa a um bloco: um bloco muda sem redesenhar os outros. */
export function useAgentUsage(providerId: string, accountId: string | null | undefined, nodeId: string) {
  const sessionId = ptySessionIdForNode(nodeId)
  const reading = useSyncExternalStore(store.subscribe, () => store.session(sessionId))
  // Sem conta no bloco, vale a da leitura (login do sistema ou a conta em que o processo nasceu).
  const account = accountId ?? reading?.accountId ?? null
  const window = useSyncExternalStore(store.subscribe, () => store.accountWindow(providerId, account))
  const share = useSyncExternalStore(store.subscribe, () => store.share(sessionId))
  const now = useSyncExternalStore(store.subscribe, store.now)
  return { reading, window, share, now }
}
