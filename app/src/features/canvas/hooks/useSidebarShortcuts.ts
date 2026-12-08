import { useCallback, useSyncExternalStore } from 'react'
import { SIDEBAR_SHORTCUTS_KEY, readSidebarShortcuts, type SidebarShortcutAction, type SidebarShortcuts } from '../services/sidebar-shortcuts'

const CHANGED_EVENT = 'felixo:sidebar-shortcuts-changed'
const EMPTY: SidebarShortcuts = {}

// Cache por texto cru: o useSyncExternalStore exige o mesmo objeto enquanto nada mudou.
let cache: { raw: string | null; value: SidebarShortcuts } | null = null

function read(): SidebarShortcuts {
  let raw: string | null
  try {
    raw = window.localStorage.getItem(SIDEBAR_SHORTCUTS_KEY)
  } catch {
    return EMPTY
  }
  if (!cache || cache.raw !== raw) cache = { raw, value: readSidebarShortcuts(raw) }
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

/** Atalhos das ações de Organizar: quem mostra (a seção Atalhos) e quem escuta (o canvas) leem o mesmo. */
export function useSidebarShortcuts() {
  const shortcuts = useSyncExternalStore(subscribe, read, () => EMPTY)
  /** `null` remove o atalho da ação. */
  const setShortcut = useCallback((action: SidebarShortcutAction, shortcut: string | null) => {
    const next = { ...read() }
    if (shortcut) next[action] = shortcut
    else delete next[action]
    try {
      window.localStorage.setItem(SIDEBAR_SHORTCUTS_KEY, JSON.stringify(next))
    } catch {
      // Sem localStorage o atalho só vale até recarregar.
    }
    window.dispatchEvent(new Event(CHANGED_EVENT))
  }, [])
  return { shortcuts, setShortcut }
}
