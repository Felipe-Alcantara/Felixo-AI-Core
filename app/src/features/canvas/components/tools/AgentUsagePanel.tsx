import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { resultadoDeIpc } from '../../../shared/ipc/ipc-result'
import { ChevronRight, ExternalLink, Gauge, PlugZap, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { CanvasPanel } from './CanvasPanel'
import { AccountChainSection } from './AccountChainSection'
import { AccountSwitchHistory } from './AccountSwitchHistory'
import { ClaudeCostTab } from './ClaudeCostTab'
import { AiPricingTab } from './AiPricingTab'
import { AgentDailySummary } from './AgentDailySummary'
import { CodexSessionFieldsNotice, ProviderSummaryTable } from './AgentUsageProviderSummary'
import { rovingIndex } from '../../services/keyboard-focus'
import {
  consumeRequestedAgentUsageTab,
  subscribeAgentUsageTabRequests,
  type AgentUsagePanelTab,
} from '../../services/agent-usage-panel-tab'
import type { NewTerminalOptions } from '../../services/new-terminal-options'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { AgentUsageFilterBar } from '../../../shared/agent-usage/AgentUsageFilterBar'
import { AgentUsageResetCreditsView } from '../../../shared/agent-usage/AgentUsageResetCredits'
import { AgentUsageStatusDetailsView } from '../../../shared/agent-usage/AgentUsageStatusDetails'
import { useAgentUsageAccountRefresh } from '../../../shared/agent-usage/useAgentUsageAccountRefresh'
import { useAgentUsageRefreshScheduler } from '../../../shared/agent-usage/useAgentUsageRefreshScheduler'
import { AccountSpenders } from './AccountSpenders'
import {
  AGENT_USAGE_STATUS_CLASSES,
  EMPTY_AGENT_USAGE_FILTER,
  agentUsagePercent,
  countAgentUsageAccountsNeedingAttention,
  filterAgentUsageGroups,
  formatAgentUsageDate,
  formatAgentUsageNumber,
  formatAgentUsageReset,
  formatAgentUsageStatus,
  canRemoveAgentUsageAccount,
  describeDisplayedAgentUsage,
  getAccountStatus,
  getAgentUsageLoginTerminal,
  getAgentUsageMeasuredAt,
  getAgentUsagePlan,
  groupAgentUsageAccounts,
  replaceAgentUsageAccount,
  shouldRefreshAgentUsageOnOpen,
  shouldShowAgentUsageFilter,
  summarizeProviderAccounts,
} from '../../../shared/agent-usage/agent-usage'
import type {
  AgentUsageAccount,
  AgentUsageDashboard,
  AgentUsageFilter,
  AgentUsageMutationResult,
  AgentUsageMetric,
  AgentUsageProviderGroup,
  AgentUsageSample,
  ClaudeStatuslineState,
} from '../../../shared/agent-usage/agent-usage'

type AgentUsagePanelProps = {
  onClose: () => void
  /** Widens the toolbar column; the panel slides over to clear it. */
  toolsMenuOpen?: boolean
  /** "Ir para o bloco" da aba Trocas; só foca, não abre nada. */
  onFocusNode?: (nodeId: string) => void
  /** Blocos que ainda existem, para não oferecer ir a um bloco já fechado. */
  existingNodeIds?: ReadonlySet<string>
  /** Nome de cada bloco, para a lista de quem está gastando cada conta. */
  nodeLabels?: ReadonlyMap<string, string | undefined>
  /** Abre um terminal no canvas: o "Abrir terminal da conta" da conta sem sessão. */
  onAddTerminal?: (options: NewTerminalOptions) => void
}

type UsageTab = AgentUsagePanelTab

const USAGE_TABS: ReadonlyArray<{ id: UsageTab; label: string }> = [
  { id: 'uso', label: 'Uso agora' },
  { id: 'cadeia', label: 'Cadeia' },
  { id: 'trocas', label: 'Trocas' },
  { id: 'custo', label: 'Custo' },
  { id: 'precos', label: 'Preços' },
  { id: 'resumo', label: 'Resumo' },
]

/**
 * Limites e uso das CLIs, no canvas.
 *
 * Cada provider abre com um resumo das contas dele (plano, quanto sobra em
 * cada janela e o status), para comparar contas do mesmo provedor de uma vez.
 * O /status completo de cada conta — barras com reset, fonte, resets bancados
 * e os dados seguros que a CLI publica — fica recolhido logo abaixo, e abre
 * com um clique. O painel abre com o que está salvo e dispara uma coleta em
 * seguida, porque consultar as CLIs leva segundos e uma tela vazia nesse
 * intervalo passa a impressão de que a função não existe.
 *
 * Claude e Codex expõem o `/status` inteiro de cada conta, sem reaproveitar a
 * sessão de outro perfil. A regra da fonte continua valendo: número só
 * aparece quando a CLI publicou — ausência vira a limitação escrita por
 * extenso, nunca zero.
 */
export function AgentUsagePanel({
  onClose,
  toolsMenuOpen,
  onFocusNode,
  existingNodeIds,
  nodeLabels,
  onAddTerminal,
}: AgentUsagePanelProps) {
  const [requestedTab] = useState(consumeRequestedAgentUsageTab)
  const [tab, setTab] = useState<UsageTab>(requestedTab ?? 'uso')
  const tabsId = useId()
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([])

  // A aba pedida por "Configurar cadeia" ganha o foco, ao montar ou com o
  // painel já aberto: o diálogo de troca fecha sem devolver o foco a ninguém.
  const focusTab = useCallback((next: UsageTab) => {
    const index = USAGE_TABS.findIndex((item) => item.id === next)
    window.requestAnimationFrame(() => tabRefs.current[index]?.focus())
  }, [])
  useEffect(() => {
    if (requestedTab) focusTab(requestedTab)
  }, [focusTab, requestedTab])
  useEffect(
    () =>
      subscribeAgentUsageTabRequests((next) => {
        setTab(next)
        focusTab(next)
      }),
    [focusTab],
  )
  const [dashboard, setDashboard] = useState<AgentUsageDashboard>({ ok: true })
  const [loading, setLoading] = useState(true)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [isAddingAccount, setIsAddingAccount] = useState(false)
  const [statusline, setStatusline] = useState<ClaudeStatuslineState | null>(null)
  const [liveAt, setLiveAt] = useState<Date | null>(null)
  const mounted = useRef(true)
  // Só a resposta do pedido mais recente vale: a rodada abandonada pelo
  // Reconectar ainda responde depois, e não pode sobrescrever a nova.
  const latestRequest = useRef(0)

  useAgentUsageRefreshScheduler('canvas-panel', true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const load = useCallback(async (mode: boolean | 'reconnect'): Promise<AgentUsageDashboard | null> => {
    const refreshNow = mode !== false
    const request = ++latestRequest.current
    const api = window.felixo?.agentUsage
    if (!api) {
      setLoading(false)
      setStatusMessage('Este painel só funciona no app desktop.')
      return null
    }

    setLoading(true)
    setStatusMessage(null)

    try {
      const result =
        mode === 'reconnect' ? await api.reconnect() : refreshNow ? await api.refresh() : await api.list()
      if (!mounted.current || request !== latestRequest.current) {
        return null
      }

      if (!result.ok) {
        setStatusMessage(result.message ?? 'Não foi possível carregar o painel.')
        return null
      }

      setDashboard(result)
      // Rodada que estourou o teto: o painel volta com o que já sabia, e o
      // motivo fica escrito em vez de o botão girar para sempre.
      if (result.refreshError) {
        setStatusMessage(result.refreshError)
      } else if (refreshNow) {
        setLiveAt(new Date())
      }
      return result
    } catch {
      if (mounted.current && request === latestRequest.current) {
        setStatusMessage('Não foi possível falar com o processo principal.')
      }
      return null
    } finally {
      if (mounted.current && request === latestRequest.current) {
        setLoading(false)
      }
    }
  }, [])

  // Primeiro o que já está salvo (instantâneo), depois a coleta real, só se a
  // última coleta completa tiver 5 min ou mais (shouldRefreshAgentUsageOnOpen).
  // Recente, ela vale como a coleta desta abertura, com a hora dela no selo
  // "ao vivo". O timeout tira o primeiro setState de dentro do corpo do efeito.
  useEffect(() => {
    const timerId = window.setTimeout(() => {
      void load(false).then((saved) => {
        if (saved?.refreshedAt && !shouldRefreshAgentUsageOnOpen(saved.refreshedAt, Date.now())) {
          if (mounted.current) {
            setLiveAt(new Date(saved.refreshedAt))
          }
          return null
        }
        return load(true)
      })
    }, 0)

    return () => window.clearTimeout(timerId)
  }, [load])

  useEffect(() => {
    let cancelled = false

    void window.felixo?.agentUsage?.claudeStatuslineStatus().then((state) => {
      if (!cancelled) {
        setStatusline(state)
      }
    })

    return () => {
      cancelled = true
    }
  }, [])

  const toggleStatusline = useCallback(
    async (enable: boolean): Promise<string | null> => {
      const api = window.felixo?.agentUsage
      // `{ ok: false, message }` e rejeição são a mesma falha. O estado anterior fica: o resultado de erro não traz
      // `settingsReadable`, e trocá-lo escondia o botão atrás de "Não foi possível ler ~/.claude/settings.json".
      const outcome = await resultadoDeIpc(
        () => (enable ? api?.enableClaudeStatusline() : api?.disableClaudeStatusline()),
        'Não foi possível alterar a coleta do rate limit.',
      )
      if (outcome.ok) setStatusline(outcome.value)

      await load(true)
      return outcome.ok ? null : outcome.message
    },
    [load],
  )

  // Aviso do processo principal: a CLI gravou um número novo. Chega sem custo
  // de comando, então é o caminho que acompanha consumo mudando em segundos.
  useEffect(() => {
    return window.felixo?.agentUsage?.onChanged((next) => {
      if (mounted.current) {
        setDashboard(next)
        setLiveAt(new Date())
      }
    })
  }, [])

  // A status line (ou o rollout) avisa uma conta só: número novo, ou o mesmo valor confirmado
  // com o painel aberto. Antes, o painel inteiro vinha a cada resposta do Claude.
  useEffect(() => {
    return window.felixo?.agentUsage?.onAccountChanged?.((account) => {
      if (mounted.current) {
        setDashboard((current) => replaceAgentUsageAccount(current, account))
        setLiveAt(new Date())
      }
    })
  }, [])

  const groups = useMemo(
    () =>
      groupAgentUsageAccounts(
        dashboard.providers ?? [],
        dashboard.accounts ?? [],
      ),
    [dashboard.accounts, dashboard.providers],
  )

  const { refreshingIds, refreshAccount } = useAgentUsageAccountRefresh({
    onDashboard: setDashboard,
    onMessage: setStatusMessage,
  })

  // Sem memo: "precisa de atenção" depende do relógio (o tick de 30 s do painel).
  const [filter, setFilter] = useState<AgentUsageFilter>(EMPTY_AGENT_USAGE_FILTER)
  const allAccounts = dashboard.accounts ?? []
  const visibleGroups = filterAgentUsageGroups(groups, filter)
  const visibleAccountCount = visibleGroups.reduce((sum, group) => sum + group.accounts.length, 0)

  const removeAccount = useCallback(
    async (account: AgentUsageAccount) => {
      if (
        !window.confirm(
          `Remover a conta "${account.label}" do painel? O histórico de uso local ` +
            'será apagado; o perfil de login dos terminais não será alterado.',
        )
      ) {
        return
      }

      const api = window.felixo?.agentUsage
      try {
        const result = await api?.removeAccount(account.id)
        if (!result?.ok) {
          setStatusMessage(result?.message ?? 'Não foi possível remover a conta do painel.')
          return
        }

        setStatusMessage(null)
        if (result.dashboard) {
          setDashboard(result.dashboard)
        }
      } catch {
        setStatusMessage('Não foi possível remover a conta do painel.')
      }
    },
    [],
  )

  const useResetCredit = useCallback(
    async (
      account: AgentUsageAccount,
      creditId: string,
    ): Promise<AgentUsageMutationResult> => {
      const api = window.felixo?.agentUsage
      if (!api) {
        return { ok: false, message: 'Este painel só funciona no app desktop.' }
      }

      try {
        const result = await api.consumeResetCredit({
          accountId: account.id,
          creditId,
        })
        if (!result.ok) {
          setStatusMessage(result.message ?? 'Não foi possível usar o reset desta conta.')
          if (result.dashboard) {
            setDashboard(result.dashboard)
          }
          return result
        }

        setStatusMessage(result.message ?? 'Reset aplicado com sucesso.')
        if (result.dashboard) {
          setDashboard(result.dashboard)
        }
        setLiveAt(new Date())
        return result
      } catch {
        const result = {
          ok: false,
          message: 'Não foi possível comunicar com o processo principal.',
        }
        setStatusMessage(result.message)
        return result
      }
    },
    [],
  )

  const hasContent = groups.length > 0

  return (
    <CanvasPanel
      title="Limites e uso"
      icon={<Gauge size={15} />}
      onClose={onClose}
      panelId="agent-usage"
      size="lg"
      toolsMenuOpen={toolsMenuOpen}
    >
      <div
        role="tablist"
        aria-label="Seções de limites e uso"
        className="mb-3 flex items-center gap-1 border-b border-white/10 pb-1.5"
        onKeyDown={(event: KeyboardEvent<HTMLDivElement>) => {
          const current = USAGE_TABS.findIndex((item) => item.id === tab)
          const next = rovingIndex(current, event.key, USAGE_TABS.length)
          if (next === null) return
          event.preventDefault()
          setTab(USAGE_TABS[next].id)
          tabRefs.current[next]?.focus()
        }}
      >
        {USAGE_TABS.map((item, index) => (
          <button
            key={item.id}
            ref={(element) => {
              tabRefs.current[index] = element
            }}
            type="button"
            role="tab"
            id={`${tabsId}-tab-${item.id}`}
            aria-selected={tab === item.id}
            aria-controls={`${tabsId}-panel-${item.id}`}
            tabIndex={tab === item.id ? 0 : -1}
            onClick={() => setTab(item.id)}
            className={`felixo-btn rounded-sm px-2 py-1 text-[11px] transition-colors ${
              tab === item.id ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'cadeia' && (
        <div role="tabpanel" id={`${tabsId}-panel-cadeia`} aria-labelledby={`${tabsId}-tab-cadeia`}>
          <AccountChainSection />
        </div>
      )}

      {tab === 'resumo' && (
        <div role="tabpanel" id={`${tabsId}-panel-resumo`} aria-labelledby={`${tabsId}-tab-resumo`}>
          <AgentDailySummary />
        </div>
      )}

      {tab === 'trocas' && (
        <div role="tabpanel" id={`${tabsId}-panel-trocas`} aria-labelledby={`${tabsId}-tab-trocas`}>
          <AccountSwitchHistory onFocusNode={onFocusNode} existingNodeIds={existingNodeIds} />
        </div>
      )}

      {tab === 'custo' && (
        <div role="tabpanel" id={`${tabsId}-panel-custo`} aria-labelledby={`${tabsId}-tab-custo`}>
          <ClaudeCostTab />
        </div>
      )}

      {tab === 'precos' && (
        <div role="tabpanel" id={`${tabsId}-panel-precos`} aria-labelledby={`${tabsId}-tab-precos`}>
          <AiPricingTab />
        </div>
      )}

      {tab === 'uso' && (
        <div role="tabpanel" id={`${tabsId}-panel-uso`} aria-labelledby={`${tabsId}-tab-uso`}>
        <div className="mb-3 flex items-center gap-2">
          <button
            type="button"
            onClick={() => void load(true)}
            disabled={loading}
            className="felixo-btn flex items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1 text-xs text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
          >
            <RefreshCw size={12} className={loading ? 'animate-spin' : undefined} />
            Atualizar
          </button>

          {/* Habilitado mesmo carregando: é exatamente quando a rodada trava
              que ele serve. Encerra a consulta em andamento e refaz do zero. */}
          <button
            type="button"
            onClick={() => void load('reconnect')}
            title="Encerra a consulta em andamento e consulta de novo, sem reiniciar o app"
            className="felixo-btn flex items-center gap-1.5 rounded-md px-2 py-1 text-xs text-zinc-400 ring-1 ring-white/10 hover:bg-zinc-800 hover:text-zinc-200"
          >
            <PlugZap size={12} aria-hidden="true" />
            Reconectar
          </button>

          {liveAt && (
            <span
              title={`Última atualização ao vivo às ${liveAt.toLocaleTimeString('pt-BR')}`}
              className="flex items-center gap-1 text-[10px] text-theme-success"
            >
              <span className="inline-block h-1.5 w-1.5 rounded-full bg-theme-success" />
              ao vivo
            </span>
          )}

          <span className="ml-auto text-[11px] text-zinc-500" title="Atualização automática: 30 s no modo Normal e 5 min no Modo Performance; também desacelera em ociosidade ou bateria e pausa em segundo plano ou durante suspensão. Atualizar manualmente continua disponível.">
            Atualização automática: base de 30 s
          </span>
        </div>

        {statusMessage && (
          <p className="mb-3 rounded-md border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1.5 text-[11px] text-(--color-warning)">
            {statusMessage}
          </p>
        )}

        {!hasContent && (
          <p className="rounded-md border border-white/10 bg-white/2 px-3 py-4 text-center text-[12px] text-zinc-500">
            {loading ? 'Consultando as CLIs instaladas…' : 'Nenhuma CLI foi detectada nesta máquina.'}
          </p>
        )}

        {shouldShowAgentUsageFilter(allAccounts.length, filter) && (
          <AgentUsageFilterBar
            filter={filter}
            onChange={setFilter}
            shown={visibleAccountCount}
            total={allAccounts.length}
            attentionCount={countAgentUsageAccountsNeedingAttention(allAccounts)}
          />
        )}

        {hasContent && visibleGroups.length === 0 && (
          <p className="rounded-md border border-white/10 bg-white/2 px-3 py-4 text-center text-[12px] text-zinc-500">
            Nenhuma conta corresponde ao filtro.
          </p>
        )}

        <div className="space-y-2.5">
          {visibleGroups.map((group) => (
            <ProviderCard
              key={group.id}
              group={group}
              onRemoveAccount={removeAccount}
              onUseResetCredit={useResetCredit}
              onRefreshAccount={refreshAccount}
              refreshingIds={refreshingIds}
              // Rodada completa em andamento: ela já lê todas as contas.
              refreshDisabled={loading}
              onAddTerminal={onAddTerminal}
              statusline={group.id === 'claude' ? statusline : null}
              onToggleStatusline={toggleStatusline}
              nodeLabels={nodeLabels}
              onFocusNode={onFocusNode}
            />
          ))}
        </div>

        {hasContent && (
          <AddAccountForm
            isOpen={isAddingAccount}
            providers={groups}
            onToggle={() => setIsAddingAccount((value) => !value)}
            onAdded={(next) => {
              setDashboard(next)
              setIsAddingAccount(false)
            }}
          />
        )}
        </div>
      )}
    </CanvasPanel>
  )
}

function ProviderCard({
  group,
  onRemoveAccount,
  onUseResetCredit,
  onRefreshAccount,
  refreshingIds,
  refreshDisabled,
  onAddTerminal,
  statusline,
  onToggleStatusline,
  nodeLabels,
  onFocusNode,
}: {
  nodeLabels?: ReadonlyMap<string, string | undefined>
  onFocusNode?: (nodeId: string) => void
  group: AgentUsageProviderGroup
  onRemoveAccount: (account: AgentUsageAccount) => Promise<void>
  onUseResetCredit: (
    account: AgentUsageAccount,
    creditId: string,
  ) => Promise<AgentUsageMutationResult>
  onRefreshAccount: (account: AgentUsageAccount) => void
  refreshingIds: ReadonlySet<string>
  refreshDisabled: boolean
  onAddTerminal?: (options: NewTerminalOptions) => void
  /** Só o Claude tem coleta por status line; nos demais vem nulo. */
  statusline: ClaudeStatuslineState | null
  onToggleStatusline: (enable: boolean) => Promise<string | null>
}) {
  // Sem memo: o status de cada conta envelhece pelo relógio (o tick de 30 s
  // do painel), não só quando o dashboard muda.
  const summary = summarizeProviderAccounts(group)

  return (
    <section className="rounded-lg border border-white/10 bg-white/2 p-2.5">
      <header className="flex items-center gap-2">
        <span className="text-[13px] font-medium text-zinc-100">{group.name}</span>
        {group.detected ? (
          group.version && (
            <span className="rounded-sm bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-400">
              v{group.version}
            </span>
          )
        ) : (
          <span className="rounded-sm bg-white/6 px-1.5 py-0.5 text-[10px] text-zinc-500">
            não instalada
          </span>
        )}
        {group.usageSource.docsUrl && (
          <a
            href={group.usageSource.docsUrl}
            target="_blank"
            rel="noreferrer"
            title={group.usageSource.label}
            className="ml-auto text-zinc-500 hover:text-zinc-300"
          >
            <ExternalLink size={12} />
          </a>
        )}
      </header>

      {group.accounts.length === 0 ? (
        <p className="mt-2 text-[11px] text-zinc-500">
          Nenhuma conta vinculada a este provider.
        </p>
      ) : (
        <>
          <ProviderSummaryTable
            providerName={group.name}
            summary={summary}
            onRefreshAccount={onRefreshAccount}
            refreshingIds={refreshingIds}
            refreshDisabled={refreshDisabled}
          />
          <div className="mt-2 space-y-1.5">
            {group.accounts.map((account) => (
              // Sem `open` controlado: aberto ou fechado, o estado fica no
              // próprio elemento e sobrevive a cada nova coleta.
              <div key={account.id}>
              <details className="group rounded-md border border-white/6 bg-black/20">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] text-zinc-400 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/30 [&::-webkit-details-marker]:hidden">
                  <ChevronRight
                    size={12}
                    aria-hidden="true"
                    className="shrink-0 transition-transform group-open:rotate-90"
                  />
                  <span className="truncate text-zinc-200" title={account.label}>
                    {account.identityDisplay ?? account.label}
                  </span>
                  <span className="shrink-0 text-zinc-500">— /status completo</span>
                </summary>
                <AccountRow
                  account={account}
                  limitation={group.usageSource.limitation}
                  sourceLabel={group.usageSource.label}
                  onRemove={() => void onRemoveAccount(account)}
                  onUseResetCredit={(creditId) => onUseResetCredit(account, creditId)}
                  onAddTerminal={onAddTerminal}
                />
              </details>
              {/* Duas contas sem pasta própria dividem o login da máquina: não há como saber de qual é o consumo. */}
              {(account.ownLogin || group.accounts.filter((item) => !item.ownLogin).length === 1) && (
                <AccountSpenders
                  providerId={group.id}
                  accountId={account.ownLogin ? account.id : null}
                  nodeLabels={nodeLabels ?? new Map()}
                  onFocusNode={onFocusNode ?? (() => {})}
                />
              )}
              </div>
            ))}
          </div>
          {group.id === 'codex' && <CodexSessionFieldsNotice />}
        </>
      )}

      {statusline && (
        <ClaudeStatuslineControl
          state={statusline}
          onToggle={onToggleStatusline}
        />
      )}
    </section>
  )
}

/**
 * Liga e desliga a captura do rate limit do Claude.
 *
 * O botão existe porque a coleta escreve em `~/.claude/settings.json`, que é
 * configuração da pessoa e não do app: isso se pede, não se faz por conta.
 */
function ClaudeStatuslineControl({
  state,
  onToggle,
}: {
  state: ClaudeStatuslineState
  onToggle: (enable: boolean) => Promise<string | null>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function toggle(enable: boolean) {
    setBusy(true)
    setError(null)
    try {
      setError(await onToggle(enable))
    } finally {
      setBusy(false)
    }
  }

  if (!state.settingsReadable) {
    return (
      <p className="mt-2 text-[10px] leading-snug text-zinc-600">
        Não foi possível ler ~/.claude/settings.json, então a coleta do rate
        limit não pode ser ligada daqui.
      </p>
    )
  }

  if (state.conflictingStatusLine) {
    return (
      <p className="mt-2 text-[10px] leading-snug text-(--color-warning)">
        Você já tem uma status line configurada no Claude Code. O app não
        sobrescreve a sua — remova-a para poder ligar a coleta aqui.
      </p>
    )
  }

  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      {error && (
        <p role="alert" className="w-full text-[10px] leading-snug text-theme-error">
          {error}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void toggle(!state.installed)}
        className="felixo-btn rounded-md bg-zinc-800 px-2 py-1 text-[10px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
      >
        {state.installed ? 'Desligar coleta' : 'Ligar coleta do rate limit'}
      </button>
      <span className="text-[10px] leading-snug text-zinc-600">
        {state.installed
          ? 'Fallback: atualiza a captura quando uma sessão responde.'
          : 'Opcional: registra um fallback no seu ~/.claude/settings.json.'}
      </span>
    </div>
  )
}

function AccountRow({
  account,
  limitation,
  sourceLabel,
  onRemove,
  onUseResetCredit,
  onAddTerminal,
}: {
  account: AgentUsageAccount
  limitation: string
  sourceLabel: string
  onRemove: () => void
  onUseResetCredit: (creditId: string) => Promise<AgentUsageMutationResult>
  onAddTerminal?: (options: NewTerminalOptions) => void
}) {
  const status = getAccountStatus(account)
  const display = describeDisplayedAgentUsage(account)
  const sample: AgentUsageSample | null = display.sample
  const loginTerminal = getAgentUsageLoginTerminal(account)
  const detailsSample = account.latestSample?.metadata.statusDetails
    ? account.latestSample
    : sample?.metadata.statusDetails
      ? sample
      : null
  const plan = getAgentUsagePlan(sample)
  const measuredAt = getAgentUsageMeasuredAt(sample)
  // Razão específica (sessão, rede, CLI, tempo): o texto fixo basta. A falha genérica
  // mantém a mensagem da própria rodada, que é o único detalhe que existe.
  const specificReason = Boolean(display.notice) && account.availability.state !== 'query-failed'

  return (
    <div className="border-t border-white/6 p-2">
      <div className="flex items-center gap-1.5">
        <span className="truncate text-[12px] text-zinc-200" title={account.label}>
          {account.identityDisplay ?? account.label}
        </span>
        {plan && (
          <span className="rounded-sm bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-1.5 py-0.5 text-[10px] uppercase text-(--color-warning)">
            {plan}
          </span>
        )}
        <span
          className={`ml-auto shrink-0 rounded-sm border px-1.5 py-0.5 text-[10px] ${AGENT_USAGE_STATUS_CLASSES[status]}`}
        >
          {formatAgentUsageStatus(status)}
        </span>
        {canRemoveAgentUsageAccount(account) && (
          <button
            type="button"
            onClick={onRemove}
            title={`Remover "${account.label}" do painel`}
            aria-label={`Remover a conta "${account.label}" do painel`}
            className="felixo-btn flex shrink-0 items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] text-zinc-500 hover:bg-theme-error/10 hover:text-theme-error"
          >
            <Trash2 size={12} aria-hidden="true" />
            Remover
          </button>
        )}
      </div>

      {sample?.metrics.length ? (
        // Barras esmaecidas: o número na tela é o último valor conhecido, não a leitura de agora.
        <div
          className={`mt-2 space-y-2 ${display.isLastKnown ? 'opacity-60' : ''}`}
          data-felixo-agent-usage-last-known={display.isLastKnown ? '' : undefined}
        >
          {sample.metrics.map((metric) => (
            <MetricBar key={metric.key} metric={metric} />
          ))}
        </div>
      ) : (
        <p className="mt-1.5 text-[11px] leading-snug text-zinc-500">
          {specificReason
            ? display.notice
            : account.latestSample?.errorMessage ?? display.notice ?? limitation}
        </p>
      )}

      {/* Com o último valor conhecido na tela, a falha da rodada atual sumiria
          atrás dele: a idade do número e o motivo ficam escritos no card, com o horário da falha. */}
      {display.isLastKnown && display.notice && (
        <p
          role="status"
          data-felixo-agent-usage-notice
          className="mt-2 text-[10px] leading-snug text-(--color-warning)"
        >
          {display.notice}
          {display.failedAt && ` (consulta de ${formatAgentUsageDate(display.failedAt)})`}
        </p>
      )}

      {loginTerminal && onAddTerminal && (
        <button
          type="button"
          onClick={() => onAddTerminal(loginTerminal)}
          title="Abre um terminal com o login da CLI nesta conta. O app não faz o login por você."
          className="felixo-btn mt-2 rounded-md bg-zinc-800 px-2 py-1 text-[10px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700"
        >
          Abrir terminal da conta
        </button>
      )}

      <p className="mt-2 text-[10px] leading-snug text-zinc-600">
        {sample?.sourceLabel ?? sourceLabel}
        {measuredAt && ` · medido ${formatAgentUsageDate(measuredAt)}`}
        {sample && ` · lido ${formatAgentUsageDate(sample.collectedAt)}`}
      </p>

      <AgentUsageResetCreditsView
        sample={detailsSample}
        showUnavailable={account.providerId === 'codex'}
        canUse={
          account.providerId === 'codex' &&
          detailsSample?.id === account.latestSample?.id &&
          account.latestSample?.status !== 'stale' &&
          account.latestSample?.status !== 'error'
        }
        onUse={onUseResetCredit}
      />

      <AgentUsageStatusDetailsView
        sample={detailsSample}
        excludeKeys={['usageCredits']}
      />
    </div>
  )
}

function MetricBar({ metric }: { metric: AgentUsageMetric }) {
  const percent = agentUsagePercent(metric)
  const reset = formatAgentUsageReset(metric.resetAt)

  return (
    <div>
      <div className="flex items-baseline gap-2 text-[11px]">
        <span className="text-zinc-400">{metric.label}</span>
        {metric.scope === 'model' && (
          <span
            className="rounded-sm bg-white/6 px-1 py-px text-[9px] text-zinc-400"
            title="Limite de um modelo só: zerado, ele para aquele modelo, não a conta. A cadeia de contas não o usa."
          >
            só este modelo
          </span>
        )}
        <span className="ml-auto font-medium text-zinc-100">
          {formatMetricValue(metric)}
        </span>
      </div>

      {percent !== null && (
        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div
            style={{ width: `${percent}%` }}
            className={`h-full rounded-full ${barToneClass(percent)}`}
          />
        </div>
      )}

      {(reset || remainingLabel(metric)) && (
        <p className="mt-0.5 text-[10px] text-zinc-600">
          {reset ?? remainingLabel(metric)}
        </p>
      )}
    </div>
  )
}

/**
 * Em percentual o número já se explica sozinho. Em qualquer outra unidade,
 * mostrar só o consumo deixaria a barra sem referência: a pessoa veria a barra
 * quase cheia sem saber cheia de quê.
 */
function formatMetricValue(metric: AgentUsageMetric): string {
  if (metric.used === null) {
    return formatAgentUsageNumber(metric.remaining, metric.unit)
  }

  if (metric.unit === '%' || metric.limit === null) {
    return formatAgentUsageNumber(metric.used, metric.unit)
  }

  return `${formatAgentUsageNumber(metric.used)} / ${formatAgentUsageNumber(
    metric.limit,
    metric.unit,
  )}`
}

/** Só aparece quando não há reset para contar — não empilha duas linhas. */
function remainingLabel(metric: AgentUsageMetric): string | null {
  if (metric.remaining === null || metric.unit === '%') {
    return null
  }

  return `Resta ${formatAgentUsageNumber(metric.remaining, metric.unit)}`
}

/** Verde até a metade, âmbar depois, vermelho quando o limite está perto. */
function barToneClass(percent: number): string {
  if (percent >= 90) {
    return 'bg-theme-error'
  }

  if (percent >= 60) {
    return 'bg-(--color-warning)'
  }

  return 'bg-theme-success'
}

function AddAccountForm({
  isOpen,
  providers,
  onToggle,
  onAdded,
}: {
  isOpen: boolean
  providers: AgentUsageProviderGroup[]
  onToggle: () => void
  onAdded: (dashboard: AgentUsageDashboard) => void
}) {
  const [providerId, setProviderId] = useState(providers[0]?.id ?? 'codex')
  const [label, setLabel] = useState('')
  const [identityHint, setIdentityHint] = useState('')
  const [message, setMessage] = useState<string | null>(null)

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setMessage(null)

    const result = await window.felixo?.agentUsage?.addAccount({
      providerId,
      label: label.trim(),
      identityHint: identityHint.trim() || undefined,
    })

    if (!result?.ok) {
      setMessage(result?.message ?? 'Não foi possível adicionar a conta.')
      return
    }

    setLabel('')
    setIdentityHint('')
    if (result.dashboard) {
      onAdded(result.dashboard)
    }
  }

  return (
    <div className="mt-3 border-t border-white/10 pt-2">
      <button
        type="button"
        onClick={onToggle}
        className="felixo-btn flex w-full items-center gap-1.5 rounded-md px-1 py-1 text-[11px] text-zinc-400 hover:bg-white/4 hover:text-zinc-200"
      >
        <Plus size={12} />
        Adicionar outra conta
      </button>

      {isOpen && (
        <form onSubmit={submit} className="mt-2 space-y-2">
          <p className="text-[10px] leading-snug text-zinc-600">
            A conta em uso já é detectada sozinha. Cadastre aqui só uma segunda
            conta do mesmo provider — informe um identificador público, como o
            e-mail; nunca chave, token ou senha.
          </p>

          <FelixoSelect
            value={providerId}
            options={providers.map((provider) => ({ value: provider.id, label: provider.name }))}
            onChange={setProviderId}
            aria-label="Provider da conta"
          />

          <input
            value={label}
            onChange={(event) => setLabel(event.target.value)}
            placeholder="Nome local (ex.: conta do trabalho)"
            className="w-full rounded-sm border border-white/10 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600"
          />

          <input
            value={identityHint}
            onChange={(event) => setIdentityHint(event.target.value)}
            placeholder="e-mail ou ID exibido pela CLI (opcional)"
            className="w-full rounded-sm border border-white/10 bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600"
          />

          {message && <p className="text-[10px] text-theme-error">{message}</p>}

          <button
            type="submit"
            disabled={!label.trim()}
            className="felixo-btn w-full rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-100 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-40"
          >
            Adicionar ao painel
          </button>
        </form>
      )}
    </div>
  )
}
