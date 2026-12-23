/** Prompts marcados no painel Prompts: continuam marcados ao fechar e abrir o painel, e o app. */
const STORAGE_KEY = 'felixo-ai-core.prompts-selected'

export function loadSelectedPrompts(): Set<string> {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '[]')
    return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [])
  } catch {
    return new Set()
  }
}

export function saveSelectedPrompts(ids: ReadonlySet<string>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ids]))
  } catch {
    // Sem armazenamento a seleção vale só até fechar o painel.
  }
}
