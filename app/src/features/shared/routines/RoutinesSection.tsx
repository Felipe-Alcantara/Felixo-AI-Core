import { CalendarClock } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CanvasRoutine } from '../../canvas/types'
import { SettingsHeader } from '../../settings/SettingsSection'

const formatWhen = (value: number | string) =>
  new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function describeState(routine: CanvasRoutine): string {
  if (routine.concluida) return 'Concluída'
  if (routine.pausada) return 'Pausada'
  if (!routine.noSistema) return 'Não está mais no agendador do computador'
  return routine.proxima ? `Próxima: ${formatWhen(routine.proxima)}` : 'Ativa'
}

function describeLastRun(last: CanvasRoutine['ultima']): string {
  if (!last) return 'Ainda não rodou.'
  return last.ok ? `Última execução: ${formatWhen(last.em)}, deu certo.` : `Última execução: ${formatWhen(last.em)}, falhou. ${last.mensagem ?? ''}`
}

/** Tudo o que o app registrou no agendador do sistema, com pausar e remover. */
export function RoutinesSection() {
  const [routines, setRoutines] = useState<CanvasRoutine[] | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const run = async (request: (() => Promise<{ ok: boolean; message?: string; rotinas?: CanvasRoutine[] }>) | undefined) => {
    if (!request) return
    setBusy(true)
    const result = await request().catch(() => ({ ok: false, message: undefined, rotinas: undefined }))
    setBusy(false)
    setMessage(result.ok ? '' : (result.message ?? 'Não foi possível falar com o agendador.'))
    if (result.rotinas) setRoutines(result.rotinas)
  }

  useEffect(() => {
    let cancelled = false
    void window.felixo?.routines
      ?.list()
      .then((result) => {
        if (cancelled) return
        if (result.ok) setRoutines(result.rotinas ?? [])
        else setMessage(result.message ?? 'Não foi possível ler as rotinas.')
      })
      .catch(() => {
        if (!cancelled) setMessage('Não foi possível ler as rotinas.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.routines
  if (!bridge) return null

  return (
    <section>
      <SettingsHeader icon={CalendarClock} title="Rotinas">
        O que o app agendou neste computador. Roda mesmo com o app fechado.
      </SettingsHeader>
      {message && (
        <p role="alert" data-tone="warn" className="felixo-settings-notice mt-3">{message}</p>
      )}
      {routines?.length === 0 && (
        <p className="mt-3 text-xs leading-relaxed text-zinc-500">
          Nenhuma rotina. Peça a um agente, por exemplo: &ldquo;abre o OBS quando eu ligar o computador&rdquo;.
        </p>
      )}
      <ul className="mt-3 space-y-2">
        {routines?.map((routine) => (
          <li key={routine.id} className="flex flex-wrap items-start justify-between gap-2 text-xs leading-relaxed text-zinc-500">
            <div className="min-w-0 flex-1 break-words">
              <p className="text-sm text-zinc-200">{routine.nome}</p>
              <p>{routine.oque}. {routine.quando}.</p>
              <p>{describeState(routine)}. {describeLastRun(routine.ultima)}</p>
            </div>
            <div className="flex gap-2">
              {!routine.concluida && (
                <button
                  type="button"
                  className="felixo-btn felixo-settings-btn"
                  disabled={busy}
                  aria-label={`${routine.pausada || !routine.noSistema ? 'Ligar' : 'Pausar'} a rotina ${routine.nome}`}
                  onClick={() => void run(() => bridge.setPaused(routine.id, !routine.pausada && routine.noSistema))}
                >
                  {routine.pausada || !routine.noSistema ? 'Ligar' : 'Pausar'}
                </button>
              )}
              <button
                type="button"
                className="felixo-btn felixo-settings-btn"
                disabled={busy}
                aria-label={`Remover a rotina ${routine.nome}`}
                onClick={() => void run(() => bridge.remove(routine.id))}
              >
                Remover
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
