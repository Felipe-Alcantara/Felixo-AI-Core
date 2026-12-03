import { useCallback, useSyncExternalStore } from 'react'
import {
  DEFAULT_QUICK_QUESTION_SETTINGS,
  QUICK_QUESTION_SETTINGS_KEY,
  readQuickQuestionSettings,
  type QuickQuestionSettings,
} from '../services/quick-question'

const CHANGED_EVENT = 'felixo:quick-question-settings-changed'

// Cache por texto cru: o useSyncExternalStore exige o mesmo objeto enquanto nada mudou.
let cache: { raw: string | null; value: QuickQuestionSettings } | null = null

function read(): QuickQuestionSettings {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(QUICK_QUESTION_SETTINGS_KEY)
  } catch {
    return DEFAULT_QUICK_QUESTION_SETTINGS
  }
  if (!cache || cache.raw !== raw) cache = { raw, value: readQuickQuestionSettings(raw) }
  return cache.value
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED_EVENT, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(CHANGED_EVENT, listener)
    window.removeEventListener('storage', listener)
  }
}

/** CLI, modelo, esforço e atalho da pergunta rápida, definidos antes nas Configurações. */
export function useQuickQuestionSettings() {
  const settings = useSyncExternalStore(subscribe, read, () => DEFAULT_QUICK_QUESTION_SETTINGS)
  const update = useCallback((patch: Partial<QuickQuestionSettings>) => {
    const next = readQuickQuestionSettings(JSON.stringify({ ...read(), ...patch }))
    try {
      window.localStorage.setItem(QUICK_QUESTION_SETTINGS_KEY, JSON.stringify(next))
    } catch {
      // Sem localStorage a escolha só vale até recarregar.
    }
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }, [])
  return { settings, update }
}
