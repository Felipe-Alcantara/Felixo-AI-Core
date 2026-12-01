import { useSyncExternalStore } from 'react'
import { agentUsageLiveStore as store } from '../../../shared/agent-usage/agent-usage-live-store'
import { describeSessionPart } from '../../../shared/agent-usage/session-usage'
import { nodeIdFromPtySessionId } from '../../services/account-chain-view'

type Props = {
  providerId: string
  /** `null` = o login da máquina. */
  accountId: string | null
  nodeLabels: ReadonlyMap<string, string | undefined>
  onFocusNode: (nodeId: string) => void
}

/** Os agentes do app que estão gastando a janela desta conta, do maior consumo para o menor. */
export function AccountSpenders({ providerId, accountId, nodeLabels, onFocusNode }: Props) {
  // O instante da última publicação é o sinal de que a lista pode ter mudado.
  const now = useSyncExternalStore(store.subscribe, store.now)
  const readings = store
    .accountSessions(providerId, accountId)
    .sort((a, b) => (b.session.tokens?.total ?? 0) - (a.session.tokens?.total ?? 0))
  if (readings.length === 0) return null

  return (
    <div className="px-2 pb-1.5 text-[11px]">
      <div className="text-zinc-500">Gastando esta conta agora</div>
      <ul aria-label="Agentes gastando esta conta">
        {readings.map((reading) => {
          const nodeId = nodeIdFromPtySessionId(reading.ptySessionId)
          const part = describeSessionPart(reading, providerId, now)
          return (
            <li key={reading.ptySessionId}>
              <button
                type="button"
                disabled={!nodeId}
                onClick={() => nodeId && onFocusNode(nodeId)}
                title={part.title}
                className="flex w-full items-center justify-between gap-2 rounded-sm px-1 py-0.5 text-left text-zinc-300 hover:bg-white/10"
              >
                <span className="truncate">{(nodeId && nodeLabels.get(nodeId)) || 'Terminal sem nome'}</span>
                <span className="shrink-0 tabular-nums text-zinc-400">{[part.context, part.value, part.age].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
