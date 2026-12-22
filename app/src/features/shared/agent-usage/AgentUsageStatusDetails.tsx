import {
  getAgentUsageStatusDetails,
  type AgentUsageSample,
  type AgentUsageStatusDetailValue,
} from './agent-usage'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { useI18n } from '../../i18n/useI18n'

const DETAIL_LABELS: Record<string, MessageKey> = {
  status: 'uso.detalhe.status',
  usage: 'uso.detalhe.usage',
  version: 'uso.detalhe.version',
  sessionName: 'uso.detalhe.sessionName',
  sessionId: 'uso.detalhe.sessionId',
  sessionKind: 'uso.detalhe.sessionKind',
  peerAddress: 'uso.detalhe.peerAddress',
  cwd: 'uso.detalhe.cwd',
  loginMethod: 'uso.detalhe.loginMethod',
  organization: 'uso.detalhe.organization',
  email: 'uso.detalhe.email',
  web: 'uso.detalhe.web',
  model: 'uso.detalhe.model',
  settingSources: 'uso.detalhe.settingSources',
  lines: 'uso.detalhe.lines',
  sessionStats: 'uso.detalhe.sessionStats',
  totalCost: 'uso.detalhe.totalCost',
  totalDurationApi: 'uso.detalhe.totalDurationApi',
  totalDurationWall: 'uso.detalhe.totalDurationWall',
  totalCodeChanges: 'uso.detalhe.totalCodeChanges',
  usageByModel: 'uso.detalhe.usageByModel',
  currentSession: 'uso.detalhe.currentSession',
  currentWeek: 'uso.detalhe.currentWeek',
  used: 'uso.detalhe.used',
  resetAt: 'uso.detalhe.resetAt',
  resetText: 'uso.detalhe.resetText',
  promotion: 'uso.detalhe.promotion',
  explanation: 'uso.detalhe.explanation',
  attribution: 'uso.detalhe.attribution',
  activity: 'uso.detalhe.activity',
  usageCredits: 'uso.detalhe.usageCredits',
  availableCount: 'uso.detalhe.availableCount',
  credits: 'uso.detalhe.credits',
  title: 'uso.detalhe.title',
  description: 'uso.detalhe.description',
  resetType: 'uso.detalhe.resetType',
  grantedAt: 'uso.detalhe.grantedAt',
  expiresAt: 'uso.detalhe.expiresAt',
  id: 'uso.detalhe.id',
  // Codex (codex-status-details.cjs no processo principal).
  usagePage: 'uso.detalhe.usagePage',
  account: 'uso.detalhe.account',
  authMode: 'uso.detalhe.authMode',
  plan: 'uso.detalhe.plan',
  configuration: 'uso.detalhe.configuration',
  reasoningEffort: 'uso.detalhe.reasoningEffort',
  reasoningSummary: 'uso.detalhe.reasoningSummary',
  verbosity: 'uso.detalhe.verbosity',
  modelProvider: 'uso.detalhe.modelProvider',
  serviceTier: 'uso.detalhe.serviceTier',
  approvalPolicy: 'uso.detalhe.approvalPolicy',
  sandboxMode: 'uso.detalhe.sandboxMode',
  contextWindow: 'uso.detalhe.contextWindow',
  autoCompactLimit: 'uso.detalhe.autoCompactLimit',
  webSearch: 'uso.detalhe.webSearch',
  profile: 'uso.detalhe.profile',
  accountState: 'uso.detalhe.accountState',
  ordinaryUsage: 'uso.detalhe.ordinaryUsage',
  limitReached: 'uso.detalhe.limitReached',
  spendControl: 'uso.detalhe.spendControl',
  individualLimit: 'uso.detalhe.individualLimit',
  extraCredits: 'uso.detalhe.extraCredits',
  blockingWarning: 'uso.detalhe.blockingWarning',
  models: 'uso.detalhe.models',
  tokenUsage: 'uso.detalhe.tokenUsage',
  lifetimeTokens: 'uso.detalhe.lifetimeTokens',
  peakDailyTokens: 'uso.detalhe.peakDailyTokens',
  longestTurn: 'uso.detalhe.longestTurn',
  currentStreak: 'uso.detalhe.currentStreak',
  longestStreak: 'uso.detalhe.longestStreak',
  recentDays: 'uso.detalhe.recentDays',
  screen: 'uso.detalhe.screen',
  unavailable: 'uso.detalhe.unavailable',
}

/** Só endereço https vira link; qualquer outra coisa continua texto. */
function isSafeExternalUrl(value: AgentUsageStatusDetailValue): value is string {
  return typeof value === 'string' && /^https:\/\/[^\s]+$/.test(value)
}

/**
 * O retorno seguro do `/status`, sem despejar a saída bruta do PTY. Fechado: é o detalhe do detalhe.
 */
export function AgentUsageStatusDetailsView({
  sample,
  excludeKeys = [],
  footnote,
}: {
  sample: AgentUsageSample | null
  excludeKeys?: string[]
  footnote?: string
}) {
  const { t } = useI18n()
  const details = getAgentUsageStatusDetails(sample)
  if (!details) {
    return null
  }

  const visibleDetails = Object.fromEntries(
    Object.entries(details).filter(([key]) => !excludeKeys.includes(key)),
  )
  if (Object.keys(visibleDetails).length === 0) {
    return null
  }

  return (
    <details className="felixo-settings-item py-2">
      <summary className="cursor-pointer text-xs font-medium text-zinc-300">
        {t('uso.dadosCompletos')}
      </summary>
      <div className="mt-2 border-t border-white/6 pt-2">
        <DetailValue value={visibleDetails} />
        {footnote && <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">{footnote}</p>}
      </div>
    </details>
  )
}

function DetailValue({
  value,
  depth = 0,
}: {
  value: AgentUsageStatusDetailValue
  depth?: number
}) {
  const { t } = useI18n()
  if (Array.isArray(value)) {
    return (
      <ul className="space-y-0.5 text-[11px] text-zinc-500">
        {value.map((item, index) => (
          <li key={`${index}-${String(item)}`} className="wrap-break-word">
            {typeof item === 'object' ? <DetailValue value={item} depth={depth + 1} /> : String(item)}
          </li>
        ))}
      </ul>
    )
  }

  if (typeof value === 'object' && value !== null) {
    return (
      <div className={depth > 0 ? 'ml-2 space-y-1 border-l border-white/6 pl-2' : 'space-y-1'}>
        {Object.entries(value).map(([key, item]) => (
          key === 'lines' ? (
            <details key={key} open className="rounded-sm border border-white/5 px-1.5 py-1">
              <summary className="cursor-pointer text-[11px] text-zinc-500">
                {t('uso.textoCompletoCli')}
              </summary>
              <div className="mt-1">
                <DetailValue value={item} depth={depth + 1} />
              </div>
            </details>
          ) : key === 'usagePage' && isSafeExternalUrl(item) ? (
            <div key={key} className="min-w-0">
              <span className="text-[11px] text-zinc-500">{t(DETAIL_LABELS[key])}: </span>
              <a
                href={item}
                target="_blank"
                rel="noopener noreferrer"
                className="wrap-break-word text-[11px] text-zinc-400 underline decoration-white/20 hover:text-zinc-200"
              >
                {item}
              </a>
            </div>
          ) : (
            <div key={key} className="min-w-0">
              <span className="text-[11px] text-zinc-500">{DETAIL_LABELS[key] ? t(DETAIL_LABELS[key]) : key}: </span>
              <DetailValue value={item} depth={depth + 1} />
            </div>
          )
        ))}
      </div>
    )
  }

  return <span className="wrap-break-word text-[11px] text-zinc-500">{String(value)}</span>
}
