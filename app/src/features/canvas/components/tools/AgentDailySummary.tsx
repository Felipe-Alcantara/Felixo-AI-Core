import { useCallback, useEffect, useState } from 'react'
import { Copy, Download, FileText, RefreshCw } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
import { copiarTexto } from '../../../shared/ipc/copy-text'
import {
  type AgentDailySummaryData,
  type SummaryPeriod,
  exportFileName,
  formatActiveTime,
  localDateString,
  localPeriodBounds,
  periodLabel,
  personAlerts,
} from '../../services/agent-daily-summary'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'

const PERIODS = [
  { value: 'day', get label() { return translate('diario.periodo.dia') } },
  { value: 'week', get label() { return translate('diario.periodo.semana') } },
  { value: 'month', get label() { return translate('diario.periodo.mes') } },
  { value: 'year', get label() { return translate('diario.periodo.ano') } },
  { value: 'range', get label() { return translate('diario.periodo.intervalo') } },
]
const FORMATS = [
  { value: 'csv', get label() { return translate('diario.formato.csv') } },
  { value: 'json', label: 'JSON' },
]
// Num mês ou ano as entregas passam de centenas: a tela mostra as últimas, a exportação traz todas.
const SHOWN_RESULTS = 5
const DATE_INPUT = 'rounded-sm border border-white/10 bg-black/20 px-1.5 py-0.5 text-[11px] text-zinc-200'
const ACTION = 'felixo-btn flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/6 disabled:opacity-50'

/**
 * Relatório da sessão do período da aba (horas ativas, pausas e tempo por frente). Só é gerado
 * no clique, e o texto só sai do app se a pessoa copiar ou salvar. A `key` no pai descarta o
 * texto quando o período muda.
 */
function SessionReport({ from, to }: { from: string; to: string }) {
  const { t } = useI18n()
  const [markdown, setMarkdown] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  const generate = async () => {
    const log = window.felixo?.agentSessionLog
    setResult(null)
    if (!log?.report) return setResult({ ok: false, text: translate('diario.relatorio.soDesktop') })
    setBusy(true)
    try {
      const generated = await log.report({ from, to, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone })
      if (generated.ok && generated.markdown !== undefined) setMarkdown(generated.markdown)
      else setResult({ ok: false, text: generated.message ?? translate('diario.relatorio.erro') })
    } catch {
      setResult({ ok: false, text: translate('conta.semProcesso') })
    } finally {
      setBusy(false)
    }
  }

  const copy = async (text: string) => {
    const copied = await copiarTexto(text)
    setResult(copied.ok ? { ok: true, text: translate('diario.relatorio.copiado') } : { ok: false, text: copied.message })
  }

  const save = async (content: string) => {
    const files = window.felixo?.files
    setResult(null)
    if (!files?.saveTextFile) return setResult({ ok: false, text: translate('diario.salvar.soDesktop') })
    try {
      const saved = await files.saveTextFile({
        defaultPath: exportFileName(from, to, 'md', 'relatorio-da-sessao'),
        content,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (saved.ok) setResult({ ok: true, text: translate('diario.relatorio.salvo') })
      else if (!saved.canceled) setResult({ ok: false, text: saved.message ?? translate('diario.erroSalvar') })
    } catch {
      setResult({ ok: false, text: translate('conta.semProcesso') })
    }
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => void generate()} disabled={busy} className={ACTION}>
          <FileText size={12} />
          {t('diario.relatorio.gerar')}
        </button>
        {markdown !== null && (
          <>
            <button type="button" onClick={() => void copy(markdown)} className={ACTION}>
              <Copy size={12} />
              {t('diario.relatorio.copiar')}
            </button>
            <button type="button" onClick={() => void save(markdown)} className={ACTION}>
              <Download size={12} />
              {t('diario.relatorio.salvar')}
            </button>
          </>
        )}
        {result && (
          <p role={result.ok ? 'status' : 'alert'} className={`text-[11px] ${result.ok ? 'text-zinc-400' : 'text-theme-error'}`}>
            {result.text}
          </p>
        )}
      </div>
      {markdown !== null && (
        // `div`, não `pre`: o tema só estiliza a barra de rolagem de `div`.
        <div
          role="region"
          aria-label={t('diario.relatorio.sessao')}
          tabIndex={0}
          className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-md border border-white/10 bg-black/20 px-2.5 py-2 text-[11px] text-zinc-300"
        >
          {markdown}
        </div>
      )}
    </div>
  )
}

/**
 * Aba "Resumo": o que cada agente do canvas fez no período, agrupado por pessoa
 * responsável (campo do bloco), a exportação do registro e o relatório da sessão.
 * Sob demanda: só lê o registro de sessões quando a aba abre, o período ou a data
 * mudam, ou a pessoa clica em Atualizar, Exportar ou Gerar. Nada sai do app sozinho.
 */
export function AgentDailySummary() {
  const { t } = useI18n()
  const [day, setDay] = useState(localDateString)
  const [until, setUntil] = useState(localDateString)
  const [period, setPeriod] = useState<SummaryPeriod>('day')
  const [format, setFormat] = useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [summary, setSummary] = useState<AgentDailySummaryData | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const bounds = localPeriodBounds(day, period, until)
  const invalidDate =
    period === 'range' ? t('diario.datasInvalidas') : t('diario.dataInvalida')

  const load = useCallback(async () => {
    const bounds = localPeriodBounds(day, period, until)
    const api = window.felixo?.agentSessionLog
    if (!bounds) {
      setMessage(invalidDate)
      return
    }
    if (!api?.dailySummary) {
      setMessage(translate('diario.soDesktop'))
      return
    }
    setLoading(true)
    try {
      const result = await api.dailySummary(bounds)
      if (result.ok && result.summary) {
        setSummary(result.summary)
        setMessage(null)
      } else {
        setMessage(result.message ?? translate('diario.erroMontar'))
      }
    } catch {
      setMessage(translate('conta.semProcesso'))
    } finally {
      setLoading(false)
    }
  }, [day, period, until, invalidDate])

  useEffect(() => {
    // Leitura sob demanda: abrir a aba ou trocar o período ou a data é o pedido da pessoa.
    const timerId = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timerId)
  }, [load])

  const exportLog = async () => {
    const log = window.felixo?.agentSessionLog
    const files = window.felixo?.files
    setExportResult(null)
    if (!bounds) return setExportResult({ ok: false, text: invalidDate })
    if (!log?.export || !files?.saveTextFile) {
      return setExportResult({ ok: false, text: translate('diario.exportar.soDesktop') })
    }
    setExporting(true)
    try {
      const exported = await log.export({ ...bounds, format })
      if (!exported.ok || exported.content === undefined) {
        return setExportResult({ ok: false, text: exported.message ?? translate('diario.exportar.erro') })
      }
      const saved = await files.saveTextFile({
        defaultPath: exportFileName(bounds.from, bounds.to, format),
        content: exported.content,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      })
      if (saved.ok) setExportResult({ ok: true, text: translate('diario.exportar.feito') })
      else if (!saved.canceled) setExportResult({ ok: false, text: saved.message ?? translate('diario.erroSalvar') })
    } catch {
      setExportResult({ ok: false, text: translate('conta.semProcesso') })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-28">
          <FelixoSelect
            aria-label={t('diario.periodo.rotulo')}
            value={period}
            options={PERIODS}
            onChange={(value) => setPeriod(value as SummaryPeriod)}
          />
        </div>
        <label htmlFor="agent-daily-summary-day" className="text-[11px] text-zinc-400">
          {period === 'range' ? t('diario.de') : t('diario.data')}
        </label>
        <input
          id="agent-daily-summary-day"
          type="date"
          value={day}
          max={localDateString()}
          onChange={(event) => setDay(event.target.value)}
          className={DATE_INPUT}
        />
        {period === 'range' && (
          <>
            <label htmlFor="agent-daily-summary-until" className="text-[11px] text-zinc-400">
              {t('diario.ate')}
            </label>
            <input
              id="agent-daily-summary-until"
              type="date"
              value={until}
              max={localDateString()}
              onChange={(event) => setUntil(event.target.value)}
              className={DATE_INPUT}
            />
          </>
        )}
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="felixo-btn ml-auto flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/6 disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin motion-reduce:animate-none' : undefined} />
          {t('conta.atualizar')}
        </button>
      </div>

      {message && (
        <p role="alert" className="text-[11px] text-theme-error">
          {message}
        </p>
      )}

      {summary?.from && summary.to && summary.people.length > 0 && (
        <p className="text-[11px] text-zinc-300">
          {t('diario.total', {
            periodo: periodLabel(summary.from, summary.to),
            sessoes: summary.sessions,
            interacoes: summary.people.reduce((total, person) => total + person.interactions, 0),
            tempo: formatActiveTime(summary.people.reduce((total, person) => total + person.active_ms, 0)),
          })}
        </p>
      )}

      {summary === null ? (
        !message && <p className="text-[11px] text-zinc-500">{t('diario.carregando')}</p>
      ) : summary.people.length === 0 ? (
        <p className="rounded-md border border-white/10 bg-white/2 px-3 py-3 text-center text-[11px] text-zinc-500">
          {t('diario.nenhuma')}
        </p>
      ) : (
        <ul aria-label={t('diario.porPessoa')} className="space-y-1.5">
          {summary.people.map((person) => {
            const alerts = personAlerts(person)
            return (
              <li key={person.responsible} className="rounded-md border border-white/10 bg-white/2 px-2.5 py-2">
                <p className="text-[12px] font-medium text-zinc-100">{person.responsible}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {t('diario.pessoa', { sessoes: person.sessions, interacoes: person.interactions, tempo: formatActiveTime(person.active_ms) })}
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] text-zinc-300">
                  {person.agents.map((agent) => (
                    <li key={`${agent.agent}|${agent.model}`}>
                      {agent.agent ?? t('diario.agente')}
                      {agent.model ? ` · ${agent.model}` : ''}: {t('diario.porAgente', { sessoes: agent.sessions, interacoes: agent.interactions })}
                      {agent.changed > 0 && t('diario.trocados', { total: agent.changed })}
                      <ul className="ml-3 break-words text-zinc-400">
                        {agent.results.length > SHOWN_RESULTS && (
                          <li>{t('diario.anteriores', { total: agent.results.length - SHOWN_RESULTS })}</li>
                        )}
                        {agent.results.slice(-SHOWN_RESULTS).map((result) => (
                          <li key={result}>{result}</li>
                        ))}
                        {agent.no_result > 0 && <li>{t('diario.semResultado', { total: agent.no_result })}</li>}
                      </ul>
                    </li>
                  ))}
                </ul>
                {alerts.length > 0 && <p className="mt-1 text-[11px] text-amber-300">{t('diario.atencao')} {alerts.join('; ')}.</p>}
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-36">
          <FelixoSelect aria-label={t('diario.formato.rotulo')} value={format} options={FORMATS} onChange={(value) => setFormat(value as 'csv' | 'json')} />
        </div>
        <button type="button" onClick={() => void exportLog()} disabled={exporting} className={ACTION}>
          <Download size={12} />
          {t('diario.exportar.botao')}
        </button>
        {exportResult && (
          <p
            role={exportResult.ok ? 'status' : 'alert'}
            className={`text-[11px] ${exportResult.ok ? 'text-zinc-400' : 'text-theme-error'}`}
          >
            {exportResult.text}
          </p>
        )}
      </div>
      {bounds && <SessionReport key={`${bounds.from}|${bounds.to}`} {...bounds} />}
      <p className="text-[10px] text-zinc-500">
        {t('diario.rodape')}
      </p>
    </div>
  )
}
