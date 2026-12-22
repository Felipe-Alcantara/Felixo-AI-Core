import { useEffect, useState } from 'react'

import { announceAgentScheduleChange, formatScheduleTime, type AgentSchedule } from '../services/agent-schedule'

const DAYS = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6]
const FIELD = 'w-full rounded-sm border border-white/5 bg-black/20 px-2 py-1.5 text-xs text-zinc-200'
const LABEL = 'text-[10px] uppercase tracking-wide text-zinc-500'
const BUTTON = 'felixo-btn rounded-sm border border-white/10 px-2 py-1 text-[11px] text-zinc-200 hover:bg-white/10'

/** "9:00, 18:00" → ['09:00', '18:00']; o main valida o formato. */
function parseTimes(text: string) {
  return text
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((time) => (/^\d:\d\d$/.test(time) ? `0${time}` : time))
}

/** Marca o agente com horários, fuso, dias e pedido fixo (nos Detalhes do terminal). */
export function AgentScheduleDetails({ nodeId }: { nodeId: string }) {
  const [times, setTimes] = useState('')
  const [timeZone, setTimeZone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [weekdays, setWeekdays] = useState(EVERY_DAY)
  const [prompt, setPrompt] = useState('')
  const [saved, setSaved] = useState<AgentSchedule | null>(null)
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null)

  useEffect(() => {
    let cancelled = false
    void window.felixo?.agentSchedule?.list().then((result) => {
      if (cancelled) return
      if (!result.ok) {
        setMessage({ text: result.message ?? 'Não foi possível ler o agendamento.', error: true })
        return
      }
      const found = result.schedules?.find((schedule) => schedule.nodeId === nodeId)
      if (!found) return
      setSaved(found)
      setTimes(found.times.join(', '))
      setTimeZone(found.timeZone)
      setWeekdays(found.weekdays)
      setPrompt(found.prompt)
    })
    return () => {
      cancelled = true
    }
  }, [nodeId])

  const zones = Intl.supportedValuesOf('timeZone')
  const toggleDay = (day: number) =>
    setWeekdays((current) => (current.includes(day) ? current.filter((item) => item !== day) : [...current, day]))

  const save = async () => {
    const result = await window.felixo?.agentSchedule?.save({
      nodeId,
      prompt,
      times: parseTimes(times),
      timeZone,
      weekdays,
    })
    if (!result?.ok || !result.schedule) {
      setMessage({ text: result?.message ?? 'Não foi possível salvar o agendamento.', error: true })
      return
    }
    setSaved(result.schedule)
    setTimes(result.schedule.times.join(', '))
    setMessage({ text: 'Horários salvos.', error: false })
    announceAgentScheduleChange(nodeId)
  }

  const remove = async () => {
    const result = await window.felixo?.agentSchedule?.remove(nodeId)
    if (!result?.ok) {
      setMessage({ text: result?.message ?? 'Não foi possível remover o agendamento.', error: true })
      return
    }
    setSaved(null)
    setMessage({ text: 'Agendamento removido.', error: false })
    announceAgentScheduleChange(nodeId)
  }

  const runs = saved?.runs?.slice(-5).reverse() ?? []

  return (
    <fieldset className="space-y-2 border-t border-white/10 pt-2">
      <legend className={LABEL}>Horário marcado</legend>
      <p className="text-[11px] leading-snug text-zinc-500">
        No horário o app só avisa; o pedido vai ao agente quando você clica em Rodar. Vale com o app aberto.
      </p>
      <label className="block space-y-1">
        <span className={LABEL}>Horários (HH:MM, separados por vírgula)</span>
        <input value={times} onChange={(event) => setTimes(event.target.value)} placeholder="09:00, 18:00" className={FIELD} />
      </label>
      <label className="block space-y-1">
        <span className={LABEL}>Fuso horário</span>
        <select value={timeZone} onChange={(event) => setTimeZone(event.target.value)} className={FIELD}>
          {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
      </label>
      <div role="group" aria-label="Dias da semana" className="flex flex-wrap gap-x-3 gap-y-1">
        {DAYS.map((label, day) => (
          <label key={label} className="flex items-center gap-1 text-[11px]">
            <input type="checkbox" checked={weekdays.includes(day)} onChange={() => toggleDay(day)} />
            {label}
          </label>
        ))}
      </div>
      <label className="block space-y-1">
        <span className={LABEL}>Pedido fixo</span>
        <textarea
          value={prompt}
          onChange={(event) => setPrompt(event.target.value)}
          maxLength={8000}
          rows={3}
          placeholder="O que o agente vai receber"
          className={FIELD}
        />
      </label>
      <div className="flex gap-2">
        <button type="button" className={BUTTON} onClick={() => void save()}>
          Salvar horários
        </button>
        {saved && (
          <button type="button" className={BUTTON} onClick={() => void remove()}>
            Remover horários
          </button>
        )}
      </div>
      {message && (
        <p role={message.error ? 'alert' : 'status'} className={`text-[11px] ${message.error ? 'text-theme-error' : 'text-zinc-400'}`}>
          {message.text}
        </p>
      )}
      {runs.length > 0 && (
        <div className="space-y-1">
          <div className={LABEL}>Últimas execuções</div>
          <ul className="space-y-0.5 text-[11px] text-zinc-400">
            {runs.map((run) => (
              <li key={`${run.at}-${run.slotAt}`}>
                {formatScheduleTime(run.slotAt)} · {run.outcome === 'confirmed' ? 'confirmado' : 'dispensado'}
                {run.missed ? ' (atrasado)' : ''}
              </li>
            ))}
          </ul>
        </div>
      )}
    </fieldset>
  )
}
