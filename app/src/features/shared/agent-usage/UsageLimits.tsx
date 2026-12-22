import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { ChevronRight, CircleCheck, Hourglass, LogIn, RefreshCw } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { ProviderMark } from '../brand/ProviderMark'
import { getAgentUsageLoginTerminal, type AgentUsageLoginTerminal } from './agent-usage'
import { agentUsageLiveStore as store, type AgentUsageBoard } from './agent-usage-live-store'
import { UsageAccountDetails } from './UsageAccountDetails'
import { UsageMeters } from './UsageMeters'
import { UsageSpenders } from './UsageSpenders'
import { describeAge, describeUsageBoard, describeWhen, type UsageAccountView, type UsageBoardView } from './usage-view'
import { useAgentUsageRefreshScheduler } from './useAgentUsageRefreshScheduler'

const BUTTON = 'felixo-btn felixo-settings-btn'
/** A partir de quantas contas a busca aparece; abaixo disso a lista cabe em uma ou duas telas. */
const SEARCH_FROM = 6

export type UsageLimitsProps = {
  consumerId: 'canvas-panel' | 'chat-modal'
  /** Nome de cada bloco do canvas, para dizer quem está gastando. */
  nodeLabels?: ReadonlyMap<string, string | undefined>
  onFocusNode?: (nodeId: string) => void
  /** Abre um terminal no canvas: é onde a pessoa entra na conta. */
  onOpenLogin: (terminal: AgentUsageLoginTerminal) => void
  onManageAccounts: () => void
}

/**
 * Limites de uso das contas: qual usar agora, quanto falta em cada uma, quando volta e quem está gastando.
 * É a única tela disso no app; o painel do canvas e o diálogo do Chat só mudam a moldura.
 */
export function UsageLimits({ consumerId, nodeLabels, onFocusNode, onOpenLogin, onManageAccounts }: UsageLimitsProps) {
  const { t } = useI18n()
  useAgentUsageRefreshScheduler(consumerId, true)
  const board = useSyncExternalStore(store.subscribe, store.board)
  const [query, setQuery] = useState('')
  const view = describeUsageBoard(board.dashboard, board.now, query)

  // O timeout tira a primeira publicação da store de dentro do corpo do efeito.
  useEffect(() => {
    const timer = window.setTimeout(() => void store.open(), 0)
    return () => window.clearTimeout(timer)
  }, [])

  const row = { board, onOpenLogin, onManageAccounts }

  return (
    <div className="felixo-usage flex flex-col gap-3">
      <RefreshBar board={board} />

      {board.message && (
        <p role="status" data-tone="warn" className="felixo-settings-notice">
          {board.message}
        </p>
      )}

      {!board.loaded ? (
        <Loading text={t('limites.carregando')} />
      ) : view.total === 0 && view.notes.length === 0 ? (
        <p className="felixo-settings-notice text-center">{t('limites.vazio')}</p>
      ) : (
        <>
          <BestAccount view={view} refreshing={board.refreshing} now={board.now} />
          <UsageSpenders board={board} nodeLabels={nodeLabels} onFocusNode={onFocusNode} />

          {(view.total >= SEARCH_FROM || query) && (
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t('limites.buscar')}
              placeholder={t('limites.buscar')}
              data-felixo-agent-usage-filter=""
              className="felixo-control w-full text-xs"
            />
          )}
          {query && view.tools.length === 0 && view.needsYou.length === 0 && (
            <p role="status" className="felixo-settings-notice text-center">
              {t('limites.nenhumaNaBusca', { texto: query })}
            </p>
          )}

          {view.needsYou.length > 0 && (
            <Group title={t('limites.precisa')} icon={<LogIn size={15} aria-hidden="true" />}>
              {view.needsYou.map((item) => (
                <NeedsYouRow key={item.account.id} view={item} {...row} />
              ))}
            </Group>
          )}

          {view.tools.map((tool) => (
            <Group
              key={tool.id}
              title={tool.name}
              icon={<ProviderMark command={tool.command} size={16} />}
              aside={tool.accounts.length === 1 ? t('limites.umaConta') : t('limites.contas', { n: tool.accounts.length })}
            >
              {tool.accounts.map((item) => (
                <AccountRow key={item.account.id} view={item} {...row} />
              ))}
            </Group>
          ))}

          {view.notes.map((note) => (
            <p key={note} className="px-1 text-xs text-zinc-500">
              {note}
            </p>
          ))}
        </>
      )}
    </div>
  )
}

function Loading({ text }: { text: string }) {
  return (
    <div role="status" aria-label={text} className="flex flex-col gap-2">
      {[0, 1, 2].map((item) => (
        <span key={item} className="felixo-settings-item block h-16 animate-pulse" aria-hidden="true" />
      ))}
    </div>
  )
}

function RefreshBar({ board }: { board: AgentUsageBoard }) {
  const { t } = useI18n()
  const { progress, refreshing, dashboard, now } = board
  const refreshedAt = dashboard.refreshedAt ? Date.parse(dashboard.refreshedAt) : null
  // A pessoa vê contas, não logins: a que está em duas pastas conta uma vez, e só acaba com as duas lidas.
  const accounts = (dashboard.accounts ?? []).filter((account) => account.logins.length > 0)
  const done = accounts.filter((account) => !account.logins.some((login) => progress.pending.includes(login.id))).length
  const running = refreshing && progress.pending.length > 0
  const text = running
    ? t('limites.atualizando', { feitas: done, total: accounts.length })
    : refreshing
      ? t('limites.conferindo')
      : refreshedAt === null
        ? t('limites.naoConferidas')
        : t('limites.conferidas', { idade: describeAge(refreshedAt, now) })

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <p role="status" title={t('limites.automatico')} className="min-w-32 flex-1 text-xs text-zinc-400 tabular-nums">
          {text}
        </p>
        {refreshing && (
          <button type="button" title={t('limites.recomecarAjuda')} onClick={() => void store.restart()} className={`${BUTTON} felixo-settings-btn-quiet`}>
            {t('limites.recomecar')}
          </button>
        )}
        <button
          type="button"
          // `aria-disabled`, não `disabled`: desabilitado, ele perderia o foco e o Esc deixaria de fechar o painel.
          onClick={() => {
            if (!refreshing) void store.refreshAll()
          }}
          aria-disabled={refreshing}
          className={`${BUTTON} aria-disabled:opacity-60`}
        >
          <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
          {t('limites.atualizar')}
        </button>
      </div>
      {refreshing && (
        <div className="felixo-usage-progress mt-2" aria-hidden="true">
          <span style={{ width: `${progress.total === 0 ? 4 : Math.max(4, (progress.done / progress.total) * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

function BestAccount({ view, refreshing, now }: { view: UsageBoardView; refreshing: boolean; now: number }) {
  const { t } = useI18n()
  const { best, others, why, firstBack } = view

  if (!best) {
    // Só contas sem login, ou nenhuma: "Precisa de você" já diz o que fazer.
    if (!why) return null
    const spent = why === 'spent'
    return (
      <section aria-label={t('limites.melhor')} className="felixo-settings-card flex items-start gap-3" data-felixo-usage-best="">
        <span className="felixo-settings-icon">
          <Hourglass size={15} aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-zinc-100">
            {spent ? t('limites.semMelhor') : refreshing ? t('limites.conferindo') : t('limites.semRecente')}
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">
            {!spent
              ? t('limites.semRecenteAjuda')
              : firstBack && t('limites.semMelhorVolta', { conta: firstBack.fullName, quando: t('limites.volta', { quando: describeWhen(firstBack.backAt!, now) }) })}
          </p>
        </div>
      </section>
    )
  }

  return (
    <section aria-label={t('limites.melhor')} title={t('limites.melhorAjuda')} className="felixo-settings-card" data-tone={best.tone} data-felixo-usage-best="">
      <p className="flex items-center gap-1.5 text-xs font-medium text-(--color-success)">
        <CircleCheck size={14} aria-hidden="true" />
        {t('limites.melhor')}
      </p>
      {/* Só o resumo: as barras dela estão na lista, logo abaixo. */}
      <div className="mt-2 flex items-center gap-3">
        <span className="felixo-settings-icon">
          <ProviderMark command={best.command} size={18} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold break-words text-zinc-50">{best.fullName}</p>
          <p className="text-xs leading-relaxed text-zinc-400">{best.meters.map((meter) => `${meter.name}: ${meter.text}`).join(' · ')}</p>
        </div>
        {best.left !== null && (
          <p className="shrink-0 text-right">
            <span className="block text-xl leading-tight font-semibold text-zinc-50 tabular-nums">{Math.round(best.left)}%</span>
            <span className="block text-[11px] text-zinc-400">{t('limites.sobrando')}</span>
          </p>
        )}
      </div>
      {others.length > 0 && (
        <p className="mt-3 border-t border-white/8 pt-2.5 text-xs leading-relaxed text-zinc-400">
          {t('limites.outras')}:{' '}
          {others.map((other, index) => (
            <span key={other.account.id}>
              {index > 0 && ' · '}
              <span className="font-medium text-zinc-200">{other.fullName}</span>
              {other.left !== null && `, ${t('limites.livreCurto', { n: Math.round(other.left) })}`}
            </span>
          ))}
        </p>
      )}
    </section>
  )
}

function Group({ title, icon, aside, children }: { title: string; icon: ReactNode; aside?: string; children: ReactNode }) {
  return (
    <section aria-label={title}>
      <h3 className="flex items-center gap-2 px-1 text-xs font-semibold text-zinc-200">
        <span className="flex w-4 justify-center text-zinc-400">{icon}</span>
        {title}
        {aside && <span className="font-normal text-zinc-500">{aside}</span>}
      </h3>
      <ul className="felixo-usage-list mt-2">{children}</ul>
    </section>
  )
}

type RowProps = {
  view: UsageAccountView
  board: AgentUsageBoard
  onOpenLogin: (terminal: AgentUsageLoginTerminal) => void
  onManageAccounts: () => void
}

function NeedsYouRow({ view, board, onOpenLogin, onManageAccounts }: RowProps) {
  const { t } = useI18n()
  const terminal = getAgentUsageLoginTerminal(view.account)
  const neverEntered = view.account.identityDisplay === null

  return (
    <li className="felixo-settings-item flex flex-wrap items-center gap-3">
      <ProviderMark command={view.command} size={18} />
      <div className="min-w-32 flex-1">
        <p className="text-xs font-medium break-words text-zinc-100">{view.name}</p>
        <p className="text-xs text-zinc-400">{view.label}</p>
      </div>
      {terminal ? (
        <button type="button" title={t('limites.entrarAjuda')} onClick={() => onOpenLogin(terminal)} className={`${BUTTON} felixo-settings-btn-primary`}>
          {t(neverEntered ? 'limites.entrar' : 'limites.entrarDeNovo')}
        </button>
      ) : (
        <button type="button" onClick={onManageAccounts} className={BUTTON}>
          {t('limites.gerenciar')}
        </button>
      )}
      <RefreshAccountButton view={view} board={board} />
    </li>
  )
}

function RefreshAccountButton({ view, board }: { view: UsageAccountView; board: AgentUsageBoard }) {
  const { t } = useI18n()
  const refreshing = view.account.logins.some((login) => board.progress.pending.includes(login.id))
  const label = t('limites.atualizarConta', { conta: view.name })

  return (
    <button
      type="button"
      onClick={() => {
        if (!refreshing) void store.refreshAccount(view.account.id)
      }}
      aria-disabled={refreshing}
      aria-busy={refreshing}
      aria-label={label}
      title={refreshing ? t('limites.atualizandoConta') : label}
      data-felixo-agent-usage-refresh-account=""
      className="felixo-btn -mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-white/8 hover:text-zinc-200"
    >
      <RefreshCw size={13} aria-hidden="true" className={refreshing ? 'animate-spin' : undefined} />
    </button>
  )
}

function AccountRow({ view, board, onOpenLogin, onManageAccounts }: RowProps) {
  const { t } = useI18n()
  const { account } = view

  return (
    <li className="felixo-settings-item" data-felixo-usage-account={account.id} data-situation={view.situation}>
      <div className="flex items-start gap-2">
        <Identity view={view} />
        <span data-tone={view.tone === 'unknown' ? undefined : view.tone} className="felixo-settings-pill mt-px">
          {view.label}
        </span>
        {account.logins.length > 0 && <RefreshAccountButton view={view} board={board} />}
      </div>

      <UsageMeters meters={view.meters} faded={view.situation === 'old' || view.situation === 'orphan'} />

      {view.problem && <p className="mt-2 text-xs leading-relaxed break-words text-zinc-400">{view.problem}</p>}

      <details className="group mt-2">
        <summary className="flex cursor-pointer list-none items-center gap-1 rounded-md text-xs text-zinc-500 hover:text-zinc-200 [&::-webkit-details-marker]:hidden">
          <ChevronRight size={13} aria-hidden="true" className="felixo-settings-chevron shrink-0 group-open:rotate-90" />
          {t('limites.detalhes')}
          {/* No número velho a idade já é a situação da conta: não repete. */}
          {view.age && view.situation !== 'old' && <span className="ml-auto text-zinc-500">{t('limites.medido', { idade: view.age }).toLowerCase()}</span>}
        </summary>
        <UsageAccountDetails view={view} now={board.now} onOpenLogin={onOpenLogin} onManageAccounts={onManageAccounts} />
      </details>
    </li>
  )
}

function Identity({ view }: { view: UsageAccountView }) {
  return (
    <div className="min-w-0 flex-1">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium">
        <span className="min-w-0 break-words text-zinc-50">{view.name}</span>
        {view.plan && <span className="text-[11px] font-normal text-zinc-500 capitalize">{view.plan}</span>}
      </p>
      {view.detail && <p className="text-[11px] break-words text-zinc-500">{view.detail}</p>}
    </div>
  )
}
