import { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { getLocale, translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import { COST_ORIGIN_LABELS } from '../../../shared/agent-usage/claude-cost'
import {
  formatDuration,
  localDay,
  summarizeUsage,
  type CalendarDay,
  type StatsPeriod,
  type UsageStatsResult,
} from '../../../shared/agent-usage/usage-stats'

const PERIODS: ReadonlyArray<{ id: StatsPeriod; label: MessageKey }> = [
  { id: 'all', label: 'estat.tudo' },
  { id: '30', label: 'estat.dias30' },
  { id: '7', label: 'estat.dias7' },
]
const LEVELS = ['bg-white/5', 'bg-emerald-500/25', 'bg-emerald-500/45', 'bg-emerald-500/70', 'bg-emerald-400']
const RECENT = 15

const compact = (value: number) => value.toLocaleString(getLocale(), { notation: 'compact', maximumFractionDigits: 1 })
const percent = (value: number) => value.toLocaleString(getLocale(), { style: 'percent', maximumFractionDigits: 1 })
const shortDay = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString(getLocale(), { timeZone: 'UTC' })

function Stat({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return (
    <div className="rounded-md bg-white/5 px-2 py-1.5">
      <dt className="text-zinc-500">{label}</dt>
      <dd className="truncate text-sm text-zinc-100" title={value}>{value}</dd>
      {detail && <dd className="truncate text-zinc-500" title={detail}>{detail}</dd>}
    </div>
  )
}

/** Um quadrado por dia, em colunas de semana (domingo no alto). */
function ActivityMap({ days }: { days: CalendarDay[] }) {
  const { t } = useI18n()
  const active = days.filter((day) => day.level > 0).length
  return (
    <div
      className="overflow-x-auto pb-1"
      // O dia mais recente fica à direita: começa a rolagem nele.
      ref={(element) => {
        if (element) element.scrollLeft = element.scrollWidth
      }}
    >
      <div
        role="img"
        aria-label={t('estat.mapaResumo', { v1: active, v2: days.length })}
        className="grid w-max grid-flow-col gap-0.5"
        style={{ gridTemplateRows: 'repeat(7, 10px)', gridAutoColumns: '10px' }}
      >
        {days.map((day, index) => (
          <span
            key={day.day}
            title={t('estat.diaDetalhe', { v1: shortDay(day.day), v2: compact(day.tokens), v3: formatDuration(day.ms) })}
            className={`rounded-[2px] ${LEVELS[day.level]}`}
            style={index === 0 ? { gridRowStart: new Date(`${day.day}T00:00:00Z`).getUTCDay() + 1 } : undefined}
          />
        ))}
      </div>
    </div>
  )
}

/**
 * Aba "Estatísticas": tokens e tempo de trabalho por modelo e por sessão, do registro que o app
 * guarda (conversas do Claude e do Codex). O período é recortado aqui, sem reler.
 */
export function UsageStatsTab() {
  const { t } = useI18n()
  const [period, setPeriod] = useState<StatsPeriod>('all')
  const [result, setResult] = useState<UsageStatsResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [today, setToday] = useState('')

  const load = useCallback(async () => {
    const bridge = window.felixo?.agentUsage
    if (!bridge?.usageStats) {
      setResult({ ok: false, message: translate('custo.soApp') })
      return
    }
    setLoading(true)
    try {
      const read = await bridge.usageStats()
      setToday(localDay(Date.now()))
      setResult(read)
    } catch {
      setResult({ ok: false, message: translate('custo.falhaPrincipal') })
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const timerId = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timerId)
  }, [load])

  const summary = useMemo(() => (result?.ok ? summarizeUsage(result.sessions, period, today) : null), [result, period, today])
  const days = (count: number) => t('estat.nDias', { v1: count })

  return (
    <div className="flex flex-col gap-3 text-xs text-zinc-300">
      <div className="flex flex-wrap items-center gap-2">
        {PERIODS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={period === item.id}
            onClick={() => setPeriod(item.id)}
            className={`felixo-btn rounded-sm px-2 py-1 ${period === item.id ? 'bg-white/10 text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'}`}
          >
            {t(item.label)}
          </button>
        ))}
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="felixo-btn ml-auto flex items-center gap-1.5 rounded-md bg-zinc-800 px-2 py-1 text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin' : undefined} />
          {t('custo.atualizar')}
        </button>
      </div>

      {!result && <p className="text-zinc-500">{t('estat.lendo')}</p>}
      {result && !result.ok && <p role="alert" className="text-amber-300">{result.message}</p>}
      {result?.ok && result.warning && (
        <p role="alert" className="text-amber-300">{t(result.warning === 'recovered' ? 'estat.recuperado' : 'estat.naoGravou')}</p>
      )}
      {result?.ok && result.truncated && <p className="text-amber-300">{t('custo.limite')}</p>}

      {summary && summary.sessions === 0 && <p className="text-zinc-500">{t('estat.nada')}</p>}

      {summary && summary.sessions > 0 && (
        <>
          <dl className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
            <Stat label={t('estat.tokens')} value={compact(summary.tokens)} />
            <Stat label={t('estat.tempo')} value={formatDuration(summary.ms)} />
            <Stat label={t('estat.sessoes')} value={summary.sessions.toLocaleString(getLocale())} />
            <Stat label={t('estat.diasAtivos')} value={days(summary.activeDays)} />
            <Stat label={t('estat.sequencia')} value={days(summary.currentStreak)} />
            <Stat label={t('estat.maiorSequencia')} value={days(summary.longestStreak)} />
            {summary.longest && <Stat label={t('estat.maiorSessao')} value={formatDuration(summary.longest.ms)} detail={summary.longest.project} />}
            {summary.favorite && <Stat label={t('estat.favorito')} value={summary.favorite.model} />}
          </dl>

          <ActivityMap days={summary.calendar} />

          <div className="overflow-x-auto">
            <table className="w-full text-left" aria-label={t('estat.modelos')}>
              <thead className="text-zinc-500">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-normal">{t('estat.modelo')}</th>
                  <th scope="col" className="py-1 pr-2 text-right font-normal">{t('estat.entrada')}</th>
                  <th scope="col" className="py-1 pr-2 text-right font-normal">{t('estat.saida')}</th>
                  <th scope="col" className="py-1 pr-2 text-right font-normal">{t('estat.cache')}</th>
                  <th scope="col" className="py-1 pr-2 text-right font-normal">{t('estat.tempoCurto')}</th>
                  <th scope="col" className="py-1 text-right font-normal">{t('estat.sessoes')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.models.map((model) => (
                  <tr key={`${model.origin} ${model.model}`} className="border-t border-white/5">
                    <th scope="row" className="py-1 pr-2 font-normal">
                      {model.model} <span className="text-zinc-500">· {COST_ORIGIN_LABELS[model.origin]}</span>
                      <span className="flex items-center gap-1.5">
                        <span className="h-1 w-24 rounded-full bg-white/5" aria-hidden="true">
                          <span className="block h-1 rounded-full bg-emerald-500/70" style={{ width: `${model.share * 100}%` }} />
                        </span>
                        <span className="tabular-nums text-zinc-500">{percent(model.share)}</span>
                      </span>
                    </th>
                    <td className="py-1 pr-2 text-right tabular-nums">{compact(model.input)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums">{compact(model.output)}</td>
                    <td className="py-1 pr-2 text-right tabular-nums" title={t('estat.cacheDetalhe', { v1: compact(model.cacheRead), v2: compact(model.cacheWrite) })}>
                      {compact(model.cacheRead + model.cacheWrite)}
                    </td>
                    <td className="py-1 pr-2 text-right tabular-nums">{formatDuration(model.ms)}</td>
                    <td className="py-1 text-right tabular-nums">{model.sessions.toLocaleString(getLocale())}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left" aria-label={t('estat.recentes')}>
              <caption className="pb-1 text-left text-zinc-400">{t('estat.recentes')}</caption>
              <thead className="text-zinc-500">
                <tr>
                  <th scope="col" className="py-1 pr-2 font-normal">{t('estat.quando')}</th>
                  <th scope="col" className="py-1 pr-2 font-normal">{t('estat.projeto')}</th>
                  <th scope="col" className="py-1 pr-2 font-normal">{t('estat.modelos')}</th>
                  <th scope="col" className="py-1 pr-2 text-right font-normal">{t('estat.tempoCurto')}</th>
                  <th scope="col" className="py-1 text-right font-normal">{t('estat.tokensCurto')}</th>
                </tr>
              </thead>
              <tbody>
                {summary.recent.slice(0, RECENT).map((session) => (
                  <tr key={session.id} className="border-t border-white/5">
                    <td className="py-1 pr-2 whitespace-nowrap">{new Date(session.end).toLocaleString(getLocale(), { dateStyle: 'short', timeStyle: 'short' })}</td>
                    <td className="py-1 pr-2">{session.project}</td>
                    <td className="py-1 pr-2">{session.models.join(', ')}</td>
                    <td className="py-1 pr-2 text-right whitespace-nowrap tabular-nums">{formatDuration(session.ms)}</td>
                    <td className="py-1 text-right tabular-nums">{compact(session.tokens)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      <p className="text-zinc-500">{t('estat.regraTempo')}</p>
      <p className="text-zinc-500">{t('estat.regraTokens')}</p>
    </div>
  )
}
