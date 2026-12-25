import { useState } from 'react'
import { ChevronDown, ExternalLink, FolderOpen, LayoutGrid, Settings2 } from 'lucide-react'
import { FelixoSelect, type FelixoSelectOption } from '../../../shared/components/FelixoSelect'
import { getLocale } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { DetailsSourceState } from '../../hooks/useNotionDetailsSource'
import type { RepoBoardSettings, RepoCard } from '../../services/notion-repo-board'
import { ExitPresence } from '../../../shared/components/ExitPresence'

type NotionRepoBoardProps = {
  cards: RepoCard[]
  /** Cartões antes da busca: distingue "busca sem resultado" de "database sem tarefas". */
  totalCards: number
  /** As tarefas carregadas são a database inteira (todos os estados, sem busca no Notion). */
  ready: boolean
  /** Tarefas da database: em múltipla escolha a soma dos cartões conta a mesma tarefa mais de uma vez. */
  taskCount: number
  groupBy: string
  groupOptions: FelixoSelectOption[]
  detailsVia: string
  detailsOptions: FelixoSelectOption[]
  /** Agrupando por ligação, os detalhes só podem vir dela mesma. */
  detailsLocked: boolean
  details: DetailsSourceState
  tagCandidates: string[]
  tagProperties: string[]
  showEmpty: boolean
  onOpenCard: (card: RepoCard) => void
  onOpenFolder: (folderPath: string) => void
  onChangeSettings: (patch: Partial<RepoBoardSettings>) => void
}

const formatNumber = (value: number) => new Intl.NumberFormat(getLocale()).format(value)

/**
 * Aba Painel do bloco Tarefas Notion: um cartão por valor da coluna de
 * agrupamento, com o placar das tarefas e, quando a database ligada tem a
 * linha correspondente, link e etiquetas. Clicar abre a tabela filtrada.
 */
export function NotionRepoBoard({
  cards,
  totalCards,
  ready,
  taskCount,
  groupBy,
  groupOptions,
  detailsVia,
  detailsOptions,
  detailsLocked,
  details,
  tagCandidates,
  tagProperties,
  showEmpty,
  onOpenCard,
  onOpenFolder,
  onChangeSettings,
}: NotionRepoBoardProps) {
  const { t } = useI18n()
  const [showSettings, setShowSettings] = useState(false)

  function toggleTag(name: string) {
    onChangeSettings({
      tagProperties: tagProperties.includes(name) ? tagProperties.filter((item) => item !== name) : [...tagProperties, name],
    })
  }

  return (
    <section className="mt-3 space-y-3" aria-label={t('notion.painel.rotulo')}>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500">
        <span>
          {groupBy ? t('notion.painel.um', { coluna: groupBy }) : t('notion.painel.escolha')}
          {ready && groupBy ? t('notion.painel.contagem', { cartoes: formatNumber(cards.length), tarefas: formatNumber(taskCount) }) : ''}
        </span>
        {detailsVia && (
          <span className={details.status === 'error' ? 'text-(--color-warning)' : ''} role={details.status === 'error' ? 'status' : undefined}>
            {details.status === 'loading' && !details.details
              ? t('notion.painel.lendo')
              : details.status === 'error'
                ? `${t('notion.painel.indisponiveis')}${details.details ? t('notion.painel.snapshot') : ''}: ${details.message}`
                : ''}
          </span>
        )}
        <button
          type="button"
          className="felixo-btn ml-auto flex items-center gap-1.5 rounded-md border border-white/10 px-2 py-1 text-[11px] text-zinc-300 hover:bg-white/5 hover:text-zinc-100"
          onClick={() => setShowSettings((value) => !value)}
          aria-expanded={showSettings}
          aria-label={t('notion.painel.configurar')}
        >
          <Settings2 size={12} /> {t('notion.painel.configurar')}
          <ChevronDown size={12} className={showSettings ? 'rotate-180 transition-transform' : 'transition-transform'} />
        </button>
      </div>

      <ExitPresence>
        {showSettings && (
          <div className="felixo-anim-menu-in grid gap-3 rounded-lg border border-white/10 bg-zinc-950/45 p-3 sm:grid-cols-2" aria-label={t('notion.painel.configuracao')}>
            <div className="min-w-0 space-y-1">
              <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{t('notion.painel.agruparPor')}</span>
              <FelixoSelect
                value={groupBy}
                options={groupOptions}
                onChange={(value) => onChangeSettings({ groupBy: value })}
                placeholder={t('notion.painel.semColuna')}
                disabled={groupOptions.length === 0}
                aria-label={t('notion.painel.agrupar')}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{t('notion.painel.detalhes')}</span>
              <FelixoSelect
                value={detailsVia}
                options={detailsOptions}
                onChange={(value) => onChangeSettings({ detailsVia: value })}
                disabled={detailsLocked}
                aria-label={t('notion.painel.ligacao')}
              />
            </div>
            <div className="min-w-0 space-y-1">
              <span className="block text-[10px] font-medium uppercase tracking-[0.12em] text-zinc-500">{t('notion.painel.etiquetas')}</span>
              {tagCandidates.length === 0 ? (
                <p className="text-[11px] text-zinc-500">{detailsVia ? t('notion.painel.semEscolha') : t('notion.painel.semDetalhes')}</p>
              ) : (
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {tagCandidates.map((name) => (
                    <label key={name} className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                      <input type="checkbox" checked={tagProperties.includes(name)} onChange={() => toggleTag(name)} />
                      <span className="truncate" title={name}>{name}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <label className="flex items-center gap-1.5 self-end text-[11px] text-zinc-300">
              <input type="checkbox" checked={showEmpty} onChange={(event) => onChangeSettings({ showEmpty: event.target.checked })} disabled={!detailsVia} />
              {t('notion.painel.semTarefas')}
            </label>
          </div>
        )}
      </ExitPresence>

      {!groupBy ? (
        <EmptyState text={t('notion.painel.semCartao')} />
      ) : !ready ? (
        <EmptyState text={t('notion.painel.carregando')} />
      ) : cards.length === 0 ? (
        <EmptyState text={totalCards > 0 ? t('notion.painel.semNome') : t('notion.painel.vazia')} />
      ) : (
        <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(13rem,1fr))]">
          {cards.map((card) => (
            <li key={card.key} className={`flex min-w-0 flex-col rounded-lg border border-white/10 bg-zinc-950/35 ${card.clickable ? 'hover:border-white/20 hover:bg-white/3' : 'opacity-70'}`}>
              {card.clickable ? (
                <button
                  type="button"
                  className="felixo-btn flex min-w-0 flex-1 flex-col gap-1.5 rounded-t-lg p-2.5 text-left"
                  onClick={() => onOpenCard(card)}
                  aria-label={t('notion.painel.abrirTarefas', { nome: card.label })}
                  title={t('notion.painel.abrirDica')}
                >
                  <CardBody card={card} />
                </button>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col gap-1.5 p-2.5"><CardBody card={card} /></div>
              )}
              {card.link && (
                <a
                  className="flex min-w-0 items-center gap-1 border-t border-white/[0.07] px-2.5 py-1.5 text-[11px] text-zinc-500 hover:text-(--f-core-white-soft)"
                  href={card.link}
                  target="_blank"
                  rel="noreferrer"
                  title={card.link}
                >
                  <ExternalLink size={11} className="shrink-0" />
                  <span className="truncate">{shortLink(card.link)}</span>
                </a>
              )}
              {card.localPath && (
                <button
                  type="button"
                  className="felixo-btn flex items-center gap-1 border-t border-white/[0.07] px-2.5 py-1.5 text-left text-[11px] text-zinc-500 last:rounded-b-lg hover:text-(--f-core-white-soft)"
                  onClick={() => onOpenFolder(card.localPath!)}
                  aria-label={t('notion.painel.abrirPastaDe', { nome: card.label })}
                  title={card.localPath}
                >
                  <FolderOpen size={11} className="shrink-0" />
                  {t('notion.painel.abrirPasta')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

function CardBody({ card }: { card: RepoCard }) {
  const { t } = useI18n()
  return (
    <>
      <span className="truncate text-[13px] font-medium text-zinc-100" title={card.label}>{card.label}</span>
      {card.total > 0 ? (
        <>
          <span className="h-1.5 w-full overflow-hidden rounded-full bg-white/10" aria-hidden="true">
            <span className="block h-full rounded-full bg-(--f-core-white-soft)" style={{ width: `${card.percent}%` }} />
          </span>
          <span className="text-[11px] text-zinc-400">
            {card.percent}% · {card.open === 0 ? t('notion.painel.tudoFeito') : t('notion.painel.paraFazer', { total: formatNumber(card.open) })}
            <span className="text-zinc-600"> · {t('notion.painel.noTotal', { total: formatNumber(card.total) })}</span>
          </span>
        </>
      ) : (
        <span className="text-[11px] text-zinc-500">{t('notion.painel.zero')}</span>
      )}
      {card.localPath === null && (
        <span className="text-[10px] text-zinc-500" title={t('notion.painel.foraProjetos')}>{t('notion.painel.semPasta')}</span>
      )}
      {card.localPath && (
        <span className="truncate text-[10px] text-zinc-500" title={card.localPath}>{t('notion.painel.pastaLocal')} · {card.localPath}</span>
      )}
      {card.tags.length > 0 && (
        <span className="flex flex-wrap gap-1">
          {card.tags.map((tag) => (
            <span key={tag} className="rounded-sm bg-white/8 px-1.5 py-0.5 text-[10px] text-zinc-300">{tag}</span>
          ))}
        </span>
      )}
    </>
  )
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="flex min-h-40 flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-white/10 text-center text-xs text-zinc-500">
      <LayoutGrid size={18} className="text-zinc-600" />
      {text}
    </div>
  )
}

/** `https://github.com/dono/repo/` → `github.com/dono/repo`. */
function shortLink(value: string): string {
  try {
    const url = new URL(value)
    return `${url.host}${url.pathname}`.replace(/\/$/, '')
  } catch {
    return value
  }
}
