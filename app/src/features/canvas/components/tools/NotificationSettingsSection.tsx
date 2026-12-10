import { useState } from 'react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import {
  readNotificationPreferences,
  updateNotificationPreferences,
  withVolume,
  type NotificationPreferences,
} from '../../services/notification-preferences'
import { NOTIFICATION_CATEGORY_LABELS } from '../../terminal/notification-category'

function usePreferences() {
  const [preferences, setPreferences] = useState(readNotificationPreferences)
  const change = (next: NotificationPreferences) => {
    setPreferences(next)
    updateNotificationPreferences(next)
  }
  return [preferences, change] as const
}

/** Volume das notificações (0 é mudo) e o botão para ouvir. O mudo rápido continua no painel de notificações. */
export function NotificationSoundSettings() {
  const [preferences, change] = usePreferences()
  const [error, setError] = useState<string | null>(null)
  const muted = preferences.volume === 0

  const test = () => {
    setError(null)
    // Caminho relativo: o app empacotado carrega o renderer via file://.
    const audio = new Audio('./sounds/notification.mp3')
    audio.volume = preferences.volume
    void audio.play()?.catch(() => setError('O som foi bloqueado pelo sistema. Clique no app e tente de novo.'))
  }

  return (
    <section aria-label="Som das notificações">
      <h3 className="text-xs font-medium text-zinc-200">Som das notificações</h3>
      <div className="mt-2 flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(preferences.volume * 100)}
          onChange={(event) =>
            change({ ...preferences, ...withVolume(preferences, Number(event.target.value) / 100) })
          }
          aria-label="Volume das notificações"
          className="h-1.5 flex-1 accent-sky-400"
        />
        <span className="w-10 shrink-0 text-right text-[11px] text-zinc-500">
          {muted ? 'Mudo' : `${Math.round(preferences.volume * 100)}%`}
        </span>
        <button
          type="button"
          onClick={test}
          disabled={muted}
          className="felixo-btn shrink-0 rounded-md bg-zinc-800 px-2 py-1 text-[11px] text-zinc-200 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
        >
          Testar som
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-xs text-theme-error">
          {error}
        </p>
      )}
    </section>
  )
}

/** Aviso nativo do sistema quando o app está fora de foco, por categoria. */
export function SystemNotificationSettings() {
  const [preferences, change] = usePreferences()
  const { system } = preferences

  if (!window.felixo?.desktopAttention) {
    return <p className="text-xs text-zinc-500">Os avisos pelo sistema só existem no app instalado.</p>
  }

  return (
    <section aria-label="Avisos pelo sistema" className="flex flex-col gap-1.5 text-[11px] text-zinc-400">
      <div className="flex items-center justify-between gap-2 text-xs text-zinc-200">
        Avisar pelo sistema com o app fora de foco
        <FelixoToggle
          checked={system.enabled}
          onChange={(enabled) => change({ ...preferences, system: { ...system, enabled } })}
          label="Avisar pelo sistema com o app fora de foco"
        />
      </div>
      <p className="text-zinc-500">Mostra a notificação do sistema e pisca o ícone na barra de tarefas ou no Dock.</p>
      {system.enabled &&
        (['needs-response', 'failed', 'finished'] as const).map((category) => (
          <div key={category} className="ml-3 flex items-center justify-between gap-2">
            {NOTIFICATION_CATEGORY_LABELS[category]}
            <FelixoToggle
              checked={system.categories[category]}
              onChange={(checked) =>
                change({ ...preferences, system: { ...system, categories: { ...system.categories, [category]: checked } } })
              }
              label={`Avisar o sistema: ${NOTIFICATION_CATEGORY_LABELS[category]}`}
            />
          </div>
        ))}
    </section>
  )
}
