import type { Node } from '@xyflow/react'
import { useCallback } from 'react'
import type { LinkableAgent } from '../components/FileNode'
import { agentLabelOf } from '../services/file-terminal-links'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import type { TerminalSessionStore } from '../terminal/terminal-session-store'

export type PedidoAoAgente = {
  /** Terminais abertos no canvas, a quem dá para pedir. */
  agents: LinkableAgent[]
  /** Envia o texto com Enter; `false` quando ele não chegou ao terminal. */
  onSendToAgent: (agentId: string, text: string) => Promise<boolean>
}

/** O que um bloco (hoje, o Diagrama) recebe para pedir algo a um agente aberto. */
export function usePedidoAoAgente(store: Pick<TerminalSessionStore, 'sendText'>): (terminals: readonly Node[]) => PedidoAoAgente {
  const onSendToAgent = useCallback(
    (agentId: string, text: string) =>
      store
        .sendText(agentId, toSubmittedTerminalText(text), { kind: 'manual-prompt' })
        .then((result) => result.delivered, () => false),
    [store],
  )
  return useCallback(
    (terminals) => ({ agents: terminals.map((terminal) => ({ id: terminal.id, label: agentLabelOf(terminal) })), onSendToAgent }),
    [onSendToAgent],
  )
}
