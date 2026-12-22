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
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'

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
  const { t } = useI18n()
  const [preferences, change] = usePreferences()
  const [error, setError] = useState<string | null>(null)
  const muted = preferences.volume === 0

  const test = () => {
    setError(null)
    // Caminho relativo: o app empacotado carrega o renderer via file://.
    const audio = new Audio('./sounds/notification.mp3')
    audio.volume = preferences.volume
    void audio.play()?.catch(() => setError(translate('notificacoes.somBloqueado')))
  }

  return (
    <section aria-label={t('notificacoes.som')}>
      <SettingsHeader
        icon={muted ? VolumeX : Volume2}
        title={t('notificacoes.som')}
        action={
          <button type="button" onClick={test} disabled={muted} className="felixo-btn felixo-settings-btn">
            {t('notificacoes.testar')}
          </button>
        }
      >
        {t('notificacoes.volumeAjuda')}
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
          aria-label={t('notificacoes.volume')}
          className="h-1.5 min-w-0 flex-1"
        />
        <span className="w-10 shrink-0 text-right text-xs font-medium tabular-nums text-zinc-300">
          {muted ? t('notificacoes.mudo') : `${Math.round(preferences.volume * 100)}%`}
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
  const { t } = useI18n()
  const [preferences, change] = usePreferences()
  const { system } = preferences

  if (!window.felixo?.desktopAttention) {
    return <p className="text-xs text-zinc-500">{t('notificacoes.soApp')}</p>
  }

  return (
    <section aria-label={t('notificacoes.sistema')}>
      <SettingsHeader
        icon={BellRing}
        title={t('notificacoes.avisarFora')}
        action={
          <FelixoToggle
            checked={system.enabled}
            onChange={(enabled) => change({ ...preferences, system: { ...system, enabled } })}
            label={t('notificacoes.avisarFora')}
          />
        }
      >
        {t('notificacoes.avisarForaAjuda')}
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
                label={t('notificacoes.avisarCategoria', { category: NOTIFICATION_CATEGORY_LABELS[category] })}
              />
            </div>
          ))}
          {system.categories.finished && (
            <label className="felixo-settings-item flex flex-wrap items-center gap-2 text-xs text-zinc-400">
              {t('notificacoes.terminouSoDepois')}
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
                aria-label={t('notificacoes.tempoMinimo')}
                className="felixo-control w-20 text-xs"
              />
              {t('notificacoes.segundos')}
            </label>
          )}
        </div>
      )}
    </section>
  )
}
