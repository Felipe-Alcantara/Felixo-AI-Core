import { Flame } from 'lucide-react'
import { nodeIdFromPtySessionId } from '../../canvas/services/account-chain-view'
import { useI18n } from '../../i18n/useI18n'
import { ProviderMark } from '../brand/ProviderMark'
import type { AgentUsageBoard } from './agent-usage-live-store'
import { describeSessionPart, findUsageAccount, sessionSpend } from './session-usage'
import { describeUsageAccount } from './usage-view'

/** Os agentes do app que estão gastando agora, cada um com a conta que ele gasta; um clique leva ao bloco. */
export function UsageSpenders({
  board,
  nodeLabels,
  onFocusNode,
}: {
  board: AgentUsageBoard
  nodeLabels?: ReadonlyMap<string, string | undefined>
  onFocusNode?: (nodeId: string) => void
}) {
  const { t } = useI18n()
  const providers = new Map((board.dashboard.providers ?? []).map((provider) => [provider.id, provider]))
  const rows = [...board.sessions.values()]
    .map((reading) => {
      const account = findUsageAccount(board.dashboard.accounts ?? [], reading.providerId, reading.accountId)
      return {
        reading,
        nodeId: nodeIdFromPtySessionId(reading.ptySessionId),
        accountName: account ? describeUsageAccount(account, providers.get(account.providerId), board.now).name : null,
        part: describeSessionPart(reading, reading.providerId, board.now),
      }
    })
    // Custo e tokens não se comparam: agrupa por conta e, dentro dela, do que mais gastou para o que menos.
    .sort((a, b) => a.reading.providerId.localeCompare(b.reading.providerId) || (a.accountName ?? '').localeCompare(b.accountName ?? '') || sessionSpend(b.reading) - sessionSpend(a.reading))
  if (rows.length === 0) return null

  return (
    <section aria-label={t('limites.gastando')}>
      <h3 className="flex items-center gap-2 px-1 text-xs font-semibold text-zinc-200">
        <span className="flex w-4 justify-center text-zinc-400">
          <Flame size={14} aria-hidden="true" />
        </span>
        {t('limites.gastando')}
      </h3>
      <ul className="felixo-settings-item mt-2 p-1.5">
        {rows.map(({ reading, nodeId, accountName, part }) => (
          <li key={reading.ptySessionId}>
            <button
              type="button"
              disabled={!nodeId || !onFocusNode}
              onClick={() => nodeId && onFocusNode?.(nodeId)}
              title={part.title}
              className="felixo-btn flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs enabled:hover:bg-white/8"
            >
              <ProviderMark command={reading.providerId} size={14} />
              <span className="min-w-0 flex-1 truncate text-zinc-100">
                {(nodeId && nodeLabels?.get(nodeId)) || t('limites.semNome')}
                {accountName && <span className="text-zinc-500"> · {accountName}</span>}
              </span>
              <span className="shrink-0 text-zinc-400 tabular-nums">{[part.context, part.value, part.age].filter(Boolean).join(' · ')}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
