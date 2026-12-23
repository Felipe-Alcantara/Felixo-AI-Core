import { CalendarClock } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { CanvasRoutine } from '../../canvas/types'
import { getLocale, translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { SettingsHeader } from '../../settings/SettingsSection'

const formatWhen = (value: number | string) =>
  new Date(value).toLocaleString(getLocale() === 'en' ? 'en-US' : 'pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

function describeState(routine: CanvasRoutine): string {
  if (routine.concluida) return translate('rotinas.concluida')
  if (routine.pausada) return translate('rotinas.pausada')
  if (!routine.noSistema) return translate('rotinas.foraDoAgendador')
  return routine.proxima ? translate('rotinas.proxima', { quando: formatWhen(routine.proxima) }) : translate('rotinas.ativa')
}

function describeLastRun(last: CanvasRoutine['ultima']): string {
  if (!last) return translate('rotinas.naoRodou')
  return last.ok
    ? translate('rotinas.ultimaOk', { quando: formatWhen(last.em) })
    : translate('rotinas.ultimaFalha', { quando: formatWhen(last.em), mensagem: last.mensagem ?? '' })
}

/** Tudo o que o app registrou no agendador do sistema, com pausar e remover. */
export function RoutinesSection() {
  const [routines, setRoutines] = useState<CanvasRoutine[] | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const { t } = useI18n()

  const run = async (request: (() => Promise<{ ok: boolean; message?: string; rotinas?: CanvasRoutine[] }>) | undefined) => {
    if (!request) return
    setBusy(true)
    const result = await request().catch(() => ({ ok: false, message: undefined, rotinas: undefined }))
    setBusy(false)
    setMessage(result.ok ? '' : (result.message ?? translate('rotinas.semAgendador')))
    if (result.rotinas) setRoutines(result.rotinas)
  }

  useEffect(() => {
    let cancelled = false
    void window.felixo?.routines
      ?.list()
      .then((result) => {
        if (cancelled) return
        if (result.ok) setRoutines(result.rotinas ?? [])
        else setMessage(result.message ?? translate('rotinas.semLer'))
      })
      .catch(() => {
        if (!cancelled) setMessage(translate('rotinas.semLer'))
      })
    return () => {
      cancelled = true
    }
  }, [])

  const bridge = typeof window === 'undefined' ? undefined : window.felixo?.routines
  if (!bridge) return null

  return (
    <section>
      <SettingsHeader icon={CalendarClock} title={t('rotinas.titulo')}>
        {t('rotinas.descricao')}
      </SettingsHeader>
      {message && (
        <p role="alert" data-tone="warn" className="felixo-settings-notice mt-3">{message}</p>
      )}
      {routines?.length === 0 && (
        <p className="mt-3 text-xs leading-relaxed text-zinc-500">
          {t('rotinas.vazio')}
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
                  aria-label={t(routine.pausada || !routine.noSistema ? 'rotinas.ligarNome' : 'rotinas.pausarNome', { nome: routine.nome })}
                  onClick={() => void run(() => bridge.setPaused(routine.id, !routine.pausada && routine.noSistema))}
                >
                  {t(routine.pausada || !routine.noSistema ? 'rotinas.ligar' : 'rotinas.pausar')}
                </button>
              )}
              <button
                type="button"
                className="felixo-btn felixo-settings-btn"
                disabled={busy}
                aria-label={t('rotinas.removerNome', { nome: routine.nome })}
                onClick={() => void run(() => bridge.remove(routine.id))}
              >
                {t('rotinas.remover')}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}
