import { useState } from 'react'
import { BellRing, Volume2, VolumeX } from 'lucide-react'
import { SettingsHeader } from '../../../settings/SettingsSection'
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
      <SettingsHeader
        icon={muted ? VolumeX : Volume2}
        title="Som das notificações"
        action={
          <button type="button" onClick={test} disabled={muted} className="felixo-btn felixo-settings-btn">
            Testar som
          </button>
        }
      >
        Volume do aviso sonoro. Em zero, fica mudo.
      </SettingsHeader>
      <div className="mt-3 flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(preferences.volume * 100)}
          onChange={(event) =>
            change({ ...preferences, ...withVolume(preferences, Number(event.target.value) / 100) })
          }
          aria-label="Volume das notificações"
          className="h-1.5 min-w-0 flex-1"
        />
        <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums text-zinc-300">
          {muted ? 'Mudo' : `${Math.round(preferences.volume * 100)}%`}
        </span>
      </div>
      {error && (
        <p role="alert" data-tone="error" className="felixo-settings-notice mt-3">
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
    <section aria-label="Avisos pelo sistema">
      <SettingsHeader
        icon={BellRing}
        title="Avisar pelo sistema com o app fora de foco"
        action={
          <FelixoToggle
            checked={system.enabled}
            onChange={(enabled) => change({ ...preferences, system: { ...system, enabled } })}
            label="Avisar pelo sistema com o app fora de foco"
          />
        }
      >
        Mostra a notificação do sistema e pisca o ícone na barra de tarefas ou no Dock.
      </SettingsHeader>
      {system.enabled && (
        <div className="felixo-anim-settings-in mt-3 flex flex-col gap-1.5">
          {(['needs-response', 'failed', 'finished'] as const).map((category) => (
            <div key={category} className="felixo-settings-item flex items-center justify-between gap-3 text-xs text-zinc-200">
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
          {system.categories.finished && (
            <label className="felixo-settings-item flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              “Terminou” só avisa depois de
              <input
                type="number"
                min={0}
                step={1}
                // Sem `value`: apagar para digitar outro número não vira 0 no meio do caminho.
                defaultValue={system.finishedMinSeconds}
                onChange={(event) => {
                  const seconds = event.target.valueAsNumber
                  if (seconds >= 0) change({ ...preferences, system: { ...system, finishedMinSeconds: seconds } })
                }}
                aria-label="Tempo mínimo de trabalho, em segundos, para avisar Terminou"
                className="felixo-control w-20 text-xs"
              />
              segundos de trabalho (0 avisa sempre)
            </label>
          )}
        </div>
      )}
    </section>
  )
}
