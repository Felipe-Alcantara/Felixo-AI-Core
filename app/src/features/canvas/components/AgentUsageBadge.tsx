import { providerIdentity, configuredAgentModel } from '../../shared/brand/provider-identity'
import { formatAgentUsageAge } from '../../shared/agent-usage/agent-usage'
import { describeAccountPart, describeSessionPart, describeZapierActions, formatTokens } from '../../shared/agent-usage/session-usage'
import { useAgentUsage } from '../hooks/useAgentUsage'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { getLocale } from '../../i18n/i18n-store'

const SOURCES: Record<string, MessageKey> = {
  'claude-statusline': 'agentes.uso.fonte.claude',
  'codex-rollout': 'agentes.uso.fonte.codex',
  'gemini-session': 'agentes.uso.fonte.gemini',
}

/** `claude-opus-5-6[1m]` é o mesmo modelo com a janela de 1 milhão. */
const semJanela = (model: string) => model.replace(/\[1m\]$/i, '')

type Props = { nodeId: string; command?: string; accountId?: string | null }

/**
 * Janela da conta e consumo da sessão de um agente, lado a lado e sem somar.
 * Em bloco estreito o CSS esconde primeiro o consumo e depois o contexto; a
 * janela da conta fica.
 */
export function AgentUsageBadge({ nodeId, command, accountId }: Props) {
  const { t } = useI18n()
  const providerId = providerIdentity(command).id
  const { window: account, reading, share, now } = useAgentUsage(providerId, accountId, nodeId)
  if (providerId === 'terminal') return null

  const conta = describeAccountPart(account, now, providerId)
  const sessao = describeSessionPart(reading, providerId, now)
  const zapier = describeZapierActions(reading)
  const level = conta.percent === null ? 'normal' : conta.percent >= 95 ? 'critico' : conta.percent >= 80 ? 'atencao' : 'normal'
  const mark = level === 'critico' ? '!! ' : level === 'atencao' ? '! ' : ''
  const sessionText = [sessao.context, sessao.value, sessao.age].filter(Boolean).join(', ')
  const sessionSentence = sessionText === '—' ? sessao.title : sessionText
  const label = [
    `${t('agentes.uso.conta', { conta: conta.text })}${level === 'critico' ? t('agentes.uso.noLimite') : level === 'atencao' ? t('agentes.uso.pertoLimite') : ''}.`,
    `${t('agentes.uso.sessao', { texto: sessionSentence })}${sessionSentence.endsWith('.') ? '' : '.'}`,
    ...(zapier ? [`${zapier.text}.`] : []),
  ].join(' ')

  return (
    <span className="felixo-node-usage" role="group" aria-label={label}>
      <span className="felixo-node-usage-account" data-state={conta.state} data-level={level} title={conta.title}>
        {mark}
        {conta.text}
      </span>
      {sessao.context && (
        <span className="felixo-node-usage-context" data-state={sessao.state} title={sessao.title}>
          {sessao.context}
        </span>
      )}
      <span className="felixo-node-usage-value" data-state={sessao.state} title={sessao.title}>
        {sessao.value}
        {sessao.age ? ` · ${sessao.age}` : ''}
      </span>
      {zapier && (
        <span className="felixo-node-usage-share" title={zapier.title}>
          {zapier.text}
        </span>
      )}
      {share !== null && Math.round(share) >= 1 && (
        <span
          className="felixo-node-usage-share"
          title={t('agentes.uso.estimativa')}
        >
          ≈{Math.round(share)}% est.
        </span>
      )}
    </span>
  )
}

/** A seção "Uso desta sessão" dos detalhes do terminal. */
export function SessionUsageDetails({ nodeId, command, args }: { nodeId: string; command?: string; args?: string[] }) {
  const { t } = useI18n()
  const providerId = providerIdentity(command).id
  const { reading, share, now } = useAgentUsage(providerId, null, nodeId)
  if (providerId === 'terminal') return null

  const summary = describeSessionPart(reading, providerId, now)
  const number = (value: number | null | undefined) => (value === null || value === undefined ? '—' : value.toLocaleString(getLocale()))
  const configured = configuredAgentModel(command, args)
  const rows: [string, string][] = []
  if (reading) {
    const { session } = reading
    if (session.tokens) {
      rows.push([
        'Tokens',
        t('agentes.uso.tokens', { total: formatTokens(session.tokens.total ?? 0), entrada: number(session.tokens.input), saida: number(session.tokens.output), cache: number(session.tokens.cacheRead), raciocinio: number(session.tokens.reasoning) }),
      ])
    }
    if (summary.context) rows.push([t('agentes.uso.contexto'), t('agentes.uso.contextoValor', { resumo: summary.context, usados: number(session.contextTokens), janela: number(session.contextWindowTokens) })])
    if (session.costUsdEquivalent !== null) {
      rows.push([t('agentes.uso.custo'), t('agentes.uso.custoValor', { valor: summary.value })])
    }
    if (session.model) {
      const differs = configured && !semJanela(session.model).includes(semJanela(configured)) ? ` — ${t('agentes.uso.difere', { modelo: configured })}` : ''
      rows.push([t('agentes.uso.modeloAgora'), `${session.model}${differs}`])
    }
    if (session.effort || session.fastMode) rows.push([t('agentes.uso.esforco'), [session.effort, session.fastMode ? t('agentes.uso.fast') : ''].filter(Boolean).join(' · ')])
    const zapier = describeZapierActions(reading)
    if (zapier) rows.push(['Zapier', zapier.title])
    if (share !== null) rows.push([t('agentes.uso.fatia'), t('agentes.uso.fatiaValor', { valor: Math.round(share) })])
    rows.push([t('agentes.uso.fonteRotulo'), `${SOURCES[reading.source] ? t(SOURCES[reading.source]) : reading.source}, ${formatAgentUsageAge(reading.measuredAt, now)}`])
  }

  return (
    <section aria-label={t('agentes.uso.destaSessao')} className="space-y-1 border-t border-white/10 pt-2">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">{t('agentes.uso.destaSessao')}</div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-zinc-500">{summary.title}</p>
      ) : (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[11px]">
          {rows.map(([term, value]) => (
            <div key={term} className="contents">
              <dt className="text-zinc-500">{term}</dt>
              <dd className="min-w-0 wrap-break-word">{value}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
