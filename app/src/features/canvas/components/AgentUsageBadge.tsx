import { providerIdentity, configuredAgentModel } from '../../shared/brand/provider-identity'
import { formatAgentUsageAge } from '../../shared/agent-usage/agent-usage'
import { describeAccountPart, describeSessionPart, describeZapierActions, formatTokens } from '../../shared/agent-usage/session-usage'
import { useAgentUsage } from '../hooks/useAgentUsage'

const SOURCES: Record<string, string> = {
  'claude-statusline': 'status line do Claude',
  'codex-rollout': 'arquivo da conversa do Codex',
  'gemini-session': 'arquivo da conversa do Gemini',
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
    `Conta: ${conta.text}${level === 'critico' ? ', no limite' : level === 'atencao' ? ', perto do limite' : ''}.`,
    `Sessão: ${sessionSentence}${sessionSentence.endsWith('.') ? '' : '.'}`,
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
          title="Estimativa: parte da alta da janela da conta, desde que o app abriu, dividida pelo gasto de cada agente do app. Uso fora do app entra na conta e distorce o número."
        >
          ≈{Math.round(share)}% est.
        </span>
      )}
    </span>
  )
}

/** A seção "Uso desta sessão" dos detalhes do terminal. */
export function SessionUsageDetails({ nodeId, command, args }: { nodeId: string; command?: string; args?: string[] }) {
  const providerId = providerIdentity(command).id
  const { reading, share, now } = useAgentUsage(providerId, null, nodeId)
  if (providerId === 'terminal') return null

  const summary = describeSessionPart(reading, providerId, now)
  const number = (value: number | null | undefined) => (value === null || value === undefined ? '—' : value.toLocaleString('pt-BR'))
  const configured = configuredAgentModel(command, args)
  const rows: [string, string][] = []
  if (reading) {
    const { session } = reading
    if (session.tokens) {
      rows.push([
        'Tokens',
        `${formatTokens(session.tokens.total ?? 0)} · entrada ${number(session.tokens.input)} · saída ${number(session.tokens.output)} · cache lido ${number(session.tokens.cacheRead)} · raciocínio ${number(session.tokens.reasoning)}`,
      ])
    }
    if (summary.context) rows.push(['Contexto', `${summary.context} · ${number(session.contextTokens)} de ${number(session.contextWindowTokens)} tokens`])
    if (session.costUsdEquivalent !== null) {
      rows.push(['Custo equivalente', `${summary.value} (estimativa da CLI a preço de tabela; zera no /clear)`])
    }
    if (session.model) {
      const differs = configured && !semJanela(session.model).includes(semJanela(configured)) ? ` — difere do configurado (${configured})` : ''
      rows.push(['Modelo agora', `${session.model}${differs}`])
    }
    if (session.effort || session.fastMode) rows.push(['Esforço', [session.effort, session.fastMode ? 'fast ligado' : ''].filter(Boolean).join(' · ')])
    const zapier = describeZapierActions(reading)
    if (zapier) rows.push(['Zapier', zapier.title])
    if (share !== null) rows.push(['Fatia da janela', `≈${Math.round(share)}% (estimativa desde que o app abriu)`])
    rows.push(['Fonte', `${SOURCES[reading.source] ?? reading.source}, ${formatAgentUsageAge(reading.measuredAt, now)}`])
  }

  return (
    <section aria-label="Uso desta sessão" className="space-y-1 border-t border-white/10 pt-2">
      <div className="text-[10px] uppercase tracking-wide text-zinc-500">Uso desta sessão</div>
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
