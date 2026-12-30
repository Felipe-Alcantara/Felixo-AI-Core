/** Um tema que a pessoa importou (`temas-importados.ts`): vale a base dele em `data-theme`, com as cores dele por cima. */
export type TemaImportadoId = `tema:${string}`

/** As paletas de fato, as únicas que existem em `data-theme`. */
export type ResolvedTheme = 'dark' | 'light' | 'high_contrast'

/** `system` segue o tema do sistema (`prefers-color-scheme`). */
export type AppTheme = ResolvedTheme | 'system' | TemaImportadoId

/**
 * Fonte única da escolha do tema: o localStorage do renderer, lido também pelo
 * script do `<head>` do index.html antes do React montar. O processo principal
 * guarda só um espelho (`app.theme`) para pintar o fundo da janela antes de o
 * renderer existir e para devolver a escolha se o localStorage chegar vazio.
 */
export const THEME_STORAGE_KEY = 'felixo-ai-core.theme'

/** Consulta que o `system` acompanha; o `<head>` do index.html usa a mesma. */
export const SYSTEM_DARK_QUERY = '(prefers-color-scheme: dark)'

const APP_THEMES: readonly AppTheme[] = ['dark', 'light', 'high_contrast', 'system']

export const isTemaImportado = (value: unknown): value is TemaImportadoId => typeof value === 'string' && value.startsWith('tema:')

/** A escolha gravada, ou `null` quando não há nenhuma válida (primeira abertura, dados limpos). */
export function readStoredTheme(): AppTheme | null {
  try {
    const theme = window.localStorage.getItem(THEME_STORAGE_KEY)
    return isAppTheme(theme) ? theme : null
  } catch {
    return null
  }
}

export function loadTheme(): AppTheme {
  return readStoredTheme() ?? 'dark'
}

export function saveTheme(theme: AppTheme) {
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme)
  } catch {
    // Sem localStorage o tema vale só para esta sessão; não é motivo de erro.
  }
}

export function isAppTheme(value: unknown): value is AppTheme {
  return (APP_THEMES as readonly unknown[]).includes(value) || isTemaImportado(value)
}

/** A paleta que vale agora: "Sistema" vira escuro ou claro conforme o sistema. */
export function resolveTheme(theme: Exclude<AppTheme, TemaImportadoId>, systemPrefersDark: boolean): ResolvedTheme {
  if (theme !== 'system') return theme
  return systemPrefersDark ? 'dark' : 'light'
}
