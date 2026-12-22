import { useCallback, useEffect, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { FelixoSelect } from '../../../shared/components/FelixoSelect'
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

const PERIODS = [
  { value: 'day', label: 'Dia' },
  { value: 'week', label: 'Semana' },
  { value: 'month', label: 'Mês' },
  { value: 'year', label: 'Ano' },
]
const FORMATS = [
  { value: 'csv', label: 'CSV (planilha)' },
  { value: 'json', label: 'JSON' },
]

/**
 * Aba "Resumo": o que cada agente do canvas fez no período, agrupado por pessoa
 * responsável (campo do bloco), e a exportação do registro. Sob demanda: só lê o
 * registro de sessões quando a aba abre, o período ou a data mudam, ou a pessoa
 * clica em Atualizar ou Exportar. Nada sai do app sozinho.
 */
export function AgentDailySummary() {
  const [day, setDay] = useState(localDateString)
  const [period, setPeriod] = useState<SummaryPeriod>('day')
  const [format, setFormat] = useState<'csv' | 'json'>('csv')
  const [exporting, setExporting] = useState(false)
  const [exportResult, setExportResult] = useState<{ ok: boolean; text: string } | null>(null)
  const [summary, setSummary] = useState<AgentDailySummaryData | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const load = useCallback(async () => {
    const bounds = localPeriodBounds(day, period)
    const api = window.felixo?.agentSessionLog
    if (!bounds) {
      setMessage('Escolha uma data válida.')
      return
    }
    if (!api?.dailySummary) {
      setMessage('Este resumo só funciona no app desktop.')
      return
    }
    setLoading(true)
    try {
      const result = await api.dailySummary(bounds)
      if (result.ok && result.summary) {
        setSummary(result.summary)
        setMessage(null)
      } else {
        setMessage(result.message ?? 'Não foi possível montar o resumo.')
      }
    } catch {
      setMessage('Não foi possível falar com o processo principal.')
    } finally {
      setLoading(false)
    }
  }, [day, period])

  useEffect(() => {
    // Leitura sob demanda: abrir a aba ou trocar o período ou a data é o pedido da pessoa.
    const timerId = window.setTimeout(() => void load(), 0)
    return () => window.clearTimeout(timerId)
  }, [load])

  const exportLog = async () => {
    const bounds = localPeriodBounds(day, period)
    const log = window.felixo?.agentSessionLog
    const files = window.felixo?.files
    setExportResult(null)
    if (!bounds) return setExportResult({ ok: false, text: 'Escolha uma data válida.' })
    if (!log?.export || !files?.saveTextFile) {
      return setExportResult({ ok: false, text: 'A exportação só funciona no app desktop.' })
    }
    setExporting(true)
    try {
      const exported = await log.export({ ...bounds, format })
      if (!exported.ok || exported.content === undefined) {
        return setExportResult({ ok: false, text: exported.message ?? 'Não foi possível exportar o registro.' })
      }
      const saved = await files.saveTextFile({
        defaultPath: exportFileName(bounds.from, bounds.to, format),
        content: exported.content,
        filters: [{ name: format.toUpperCase(), extensions: [format] }],
      })
      if (saved.ok) setExportResult({ ok: true, text: 'Registro exportado.' })
      else if (!saved.canceled) setExportResult({ ok: false, text: saved.message ?? 'Não foi possível salvar o arquivo.' })
    } catch {
      setExportResult({ ok: false, text: 'Não foi possível falar com o processo principal.' })
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-28">
          <FelixoSelect
            aria-label="Período"
            value={period}
            options={PERIODS}
            onChange={(value) => setPeriod(value as SummaryPeriod)}
          />
        </div>
        <label htmlFor="agent-daily-summary-day" className="text-[11px] text-zinc-400">
          Data
        </label>
        <input
          id="agent-daily-summary-day"
          type="date"
          value={day}
          max={localDateString()}
          onChange={(event) => setDay(event.target.value)}
          className="rounded-sm border border-white/10 bg-black/20 px-1.5 py-0.5 text-[11px] text-zinc-200"
        />
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="felixo-btn ml-auto flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/6 disabled:opacity-50"
        >
          <RefreshCw size={12} className={loading ? 'animate-spin motion-reduce:animate-none' : undefined} />
          Atualizar
        </button>
      </div>

      {message && (
        <p role="alert" className="text-[11px] text-theme-error">
          {message}
        </p>
      )}

      {summary?.from && summary.to && summary.people.length > 0 && (
        <p className="text-[11px] text-zinc-300">
          Total de {periodLabel(summary.from, summary.to)}: {summary.sessions} sessão(ões) ·{' '}
          {summary.people.reduce((total, person) => total + person.interactions, 0)} interação(ões) ·{' '}
          {formatActiveTime(summary.people.reduce((total, person) => total + person.active_ms, 0))} ativo
        </p>
      )}

      {summary === null ? (
        !message && <p className="text-[11px] text-zinc-500">Carregando o resumo…</p>
      ) : summary.people.length === 0 ? (
        <p className="rounded-md border border-white/10 bg-white/2 px-3 py-3 text-center text-[11px] text-zinc-500">
          Nenhuma sessão de agente registrada neste período.
        </p>
      ) : (
        <ul aria-label="Resumo do período por pessoa" className="space-y-1.5">
          {summary.people.map((person) => {
            const alerts = personAlerts(person)
            return (
              <li key={person.responsible} className="rounded-md border border-white/10 bg-white/2 px-2.5 py-2">
                <p className="text-[12px] font-medium text-zinc-100">{person.responsible}</p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  {person.sessions} sessão(ões) · {person.interactions} interação(ões) · {formatActiveTime(person.active_ms)} ativo
                </p>
                <ul className="mt-1 space-y-0.5 text-[11px] text-zinc-300">
                  {person.agents.map((agent) => (
                    <li key={`${agent.agent}|${agent.model}`}>
                      {agent.agent ?? 'agente'}
                      {agent.model ? ` · ${agent.model}` : ''}: {agent.sessions} sessão(ões), {agent.interactions} interação(ões)
                      {agent.changed > 0 && `, ${agent.changed} com modelo ou esforço trocado`}
                    </li>
                  ))}
                </ul>
                {alerts.length > 0 && <p className="mt-1 text-[11px] text-amber-300">Atenção: {alerts.join('; ')}.</p>}
              </li>
            )
          })}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-36">
          <FelixoSelect aria-label="Formato" value={format} options={FORMATS} onChange={(value) => setFormat(value as 'csv' | 'json')} />
        </div>
        <button
          type="button"
          onClick={() => void exportLog()}
          disabled={exporting}
          className="felixo-btn flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] text-zinc-300 hover:bg-white/6 disabled:opacity-50"
        >
          <Download size={12} />
          Exportar registro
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
      <p className="text-[10px] text-zinc-500">
        O registro guarda só metadados: o resultado das tarefas e aprovações pendentes não aparecem aqui.
      </p>
    </div>
  )
}
