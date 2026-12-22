const STORAGE_KEY = 'felixo:notification-preferences'

import type { NotificationCategory } from '../terminal/notification-category'

/** Aviso pelo sistema operacional (notificação nativa, barra de tarefas, Dock). */
export type SystemNotificationPreferences = {
  enabled: boolean
  categories: Record<NotificationCategory, boolean>
  /** "Terminou" só avisa se o agente trabalhou pelo menos isto; 0 avisa sempre. */
  finishedMinSeconds: number
}

/** Som das notificações: um estado só. `volume` 0 é mudo; `lastVolume` (sempre > 0) é o que volta ao desmutar. */
export type NotificationSound = {
  volume: number
  lastVolume: number
}

export type NotificationPreferences = NotificationSound & {
  system: SystemNotificationPreferences
}

// Desligado por padrão: o aviso do sistema aparece fora do app (até na tela
// bloqueada) e a pessoa precisa escolher recebê-lo. "Terminou" é a categoria
// mais frequente e a única que não pede ação, então começa desmarcada.
export const DEFAULT_SYSTEM_NOTIFICATION_PREFERENCES: SystemNotificationPreferences = {
  enabled: false,
  categories: { 'needs-response': true, failed: true, finished: false },
  finishedMinSeconds: 60,
}

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  volume: 1,
  lastVolume: 1,
  system: DEFAULT_SYSTEM_NOTIFICATION_PREFERENCES,
}

function readSystem(value: unknown): SystemNotificationPreferences {
  const defaults = DEFAULT_SYSTEM_NOTIFICATION_PREFERENCES
  const record = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
  const categories =
    typeof record.categories === 'object' && record.categories !== null
      ? (record.categories as Record<string, unknown>)
      : {}
  const pick = (key: NotificationCategory) =>
    typeof categories[key] === 'boolean' ? categories[key] : defaults.categories[key]
  return {
    enabled: record.enabled === true,
    categories: {
      'needs-response': pick('needs-response'),
      failed: pick('failed'),
      finished: pick('finished'),
    },
    finishedMinSeconds:
      typeof record.finishedMinSeconds === 'number' && Number.isFinite(record.finishedMinSeconds) && record.finishedMinSeconds >= 0
        ? record.finishedMinSeconds
        : defaults.finishedMinSeconds,
  }
}

function clampVolume(value: unknown): number {
  const num = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(num)) return DEFAULT_NOTIFICATION_PREFERENCES.volume
  return Math.min(1, Math.max(0, num))
}

export function withVolume(sound: NotificationSound, volume: number): NotificationSound {
  const next = clampVolume(volume)
  return { volume: next, lastVolume: next > 0 ? next : sound.lastVolume }
}

export function toggleMuted(sound: NotificationSound): NotificationSound {
  return sound.volume > 0 ? { ...sound, volume: 0 } : { ...sound, volume: sound.lastVolume }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

function getStorage(): StorageLike | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage
  } catch {
    return undefined
  }
}

export function readNotificationPreferences(
  storage: StorageLike | undefined = getStorage(),
): NotificationPreferences {
  if (!storage) return DEFAULT_NOTIFICATION_PREFERENCES
  try {
    const parsed: unknown = JSON.parse(storage.getItem(STORAGE_KEY) ?? '{}')
    const record = typeof parsed === 'object' && parsed !== null ? (parsed as Record<string, unknown>) : {}
    const stored = 'volume' in record ? clampVolume(record.volume) : DEFAULT_NOTIFICATION_PREFERENCES.volume
    // Formato antigo: `soundEnabled: false` + `volume` separados. Mudo vira volume 0
    // e o volume que a pessoa tinha fica como o de retorno.
    const volume = record.soundEnabled === false ? 0 : stored
    const lastVolume = clampVolume(record.lastVolume)
    return {
      volume,
      lastVolume: 'lastVolume' in record && lastVolume > 0 ? lastVolume : stored > 0 ? stored : 1,
      system: readSystem(record.system),
    }
  } catch {
    return DEFAULT_NOTIFICATION_PREFERENCES
  }
}

export function saveNotificationPreferences(
  preferences: NotificationPreferences,
  storage: StorageLike | undefined = getStorage(),
): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(preferences))
  } catch {
    // Preferences are best effort; a restricted storage must not break the app.
  }
}

const CHANGED_EVENT = 'felixo:notification-preferences-changed'

/** Mudança feita fora do canvas (Configurações): grava e avisa quem mantém o próprio estado. */
export function updateNotificationPreferences(preferences: NotificationPreferences): void {
  saveNotificationPreferences(preferences)
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent<NotificationPreferences>(CHANGED_EVENT, { detail: preferences }))
}

export function onNotificationPreferencesChanged(listener: (preferences: NotificationPreferences) => void): () => void {
  const handler = (event: Event) => listener((event as CustomEvent<NotificationPreferences>).detail)
  window.addEventListener(CHANGED_EVENT, handler)
  return () => window.removeEventListener(CHANGED_EVENT, handler)
}
