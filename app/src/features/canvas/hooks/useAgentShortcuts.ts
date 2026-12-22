import { useCallback, useSyncExternalStore } from 'react'
import { DEFAULT_AGENT_SHORTCUTS, readAgentShortcuts, type AgentShortcutId, type AgentShortcuts } from '../services/canvas-shortcuts'

const STORAGE_KEY = 'felixo:agent-shortcuts'
const CHANGED_EVENT = 'felixo:agent-shortcuts-changed'

// Cache por texto cru: o useSyncExternalStore exige o mesmo objeto enquanto nada mudou.
let cache: { raw: string | null; value: AgentShortcuts } | null = null

function read(): AgentShortcuts {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    return DEFAULT_AGENT_SHORTCUTS
  }
  if (!cache || cache.raw !== raw) cache = { raw, value: readAgentShortcuts(raw) }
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

/** As teclas de pular entre agentes e dos painéis da gaveta: quem troca, quem mostra e quem escuta leem o mesmo. */
export function useAgentShortcuts() {
  const shortcuts = useSyncExternalStore(subscribe, read, () => DEFAULT_AGENT_SHORTCUTS)
  /** `null` volta à tecla de fábrica. */
  const setShortcut = useCallback((id: AgentShortcutId, shortcut: string | null) => {
    const next = { ...read(), [id]: shortcut ?? DEFAULT_AGENT_SHORTCUTS[id] }
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Sem localStorage fica a tecla de antes.
    }
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }, [])
  return { shortcuts, setShortcut }
}
