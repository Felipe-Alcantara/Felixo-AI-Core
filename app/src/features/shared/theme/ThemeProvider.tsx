import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { aplicarEstiloVisual, lerEstiloVisual } from './estilo-visual'
import { ThemeContext } from './theme-context'
import {
  SYSTEM_DARK_QUERY,
  isAppTheme,
  loadTheme,
  readStoredTheme,
  resolveTheme,
  saveTheme,
  type AppTheme,
} from './theme-storage'

/** O sistema está no tema escuro? Acompanha a mudança sem recarregar nada (sem `matchMedia`, escuro). */
function useSystemPrefersDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia?.(SYSTEM_DARK_QUERY).matches ?? true)

  useEffect(() => {
    const query = window.matchMedia?.(SYSTEM_DARK_QUERY)
    if (!query) return undefined
    const onChange = (event: MediaQueryListEvent) => setDark(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return dark
}

/**
 * Tema do app inteiro.
 *
 * Ficava dentro da tela de chat, o que amarrava a aparência a uma tela só: com
 * o canvas aberto o `data-theme` nunca era aplicado e a escolha da pessoa
 * simplesmente não valia. Aqui ele é aplicado no elemento raiz, uma vez, valha
 * qual tela estiver montada.
 *
 * A escolha mora só no localStorage (`theme-storage.ts`); o processo principal
 * recebe um espelho dela para pintar a janela. Se o localStorage chega vazio mas
 * o espelho tem uma escolha (origem nova, dados limpos), a escolha volta daí em
 * vez de a pessoa cair no escuro. "Sistema" segue `prefers-color-scheme`.
 */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() => loadTheme())
  // Só espelha no processo principal depois de haver uma escolha: o padrão "escuro" de quem nunca escolheu não apaga o espelho.
  const [chosen, setChosen] = useState(() => readStoredTheme() !== null)
  const systemDark = useSystemPrefersDark()
  const resolvedTheme = resolveTheme(theme, systemDark)

  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
  }, [resolvedTheme])

  useEffect(() => aplicarEstiloVisual(lerEstiloVisual()), [])

  useEffect(() => {
    if (chosen) window.felixo?.settings?.setTheme?.(theme)
  }, [chosen, theme])

  useEffect(() => {
    if (readStoredTheme() !== null) return undefined
    let cancelled = false
    void Promise.resolve(window.felixo?.settings?.getTheme?.())
      .then((saved) => {
        if (cancelled || !isAppTheme(saved) || readStoredTheme() !== null) return
        saveTheme(saved)
        setThemeState(saved)
        setChosen(true)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [])

  const setTheme = useCallback((next: AppTheme) => {
    saveTheme(next)
    setThemeState(next)
    setChosen(true)
  }, [])
  const value = useMemo(() => ({ theme, resolvedTheme, setTheme }), [resolvedTheme, setTheme, theme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
