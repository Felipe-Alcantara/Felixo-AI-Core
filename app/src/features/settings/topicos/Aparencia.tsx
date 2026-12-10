import { Palette } from 'lucide-react'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import { useAppTheme } from '../../shared/theme/theme-context'
import { THEME_OPTIONS } from '../../shared/theme/theme-options'
import { isAppTheme } from '../../shared/theme/theme-storage'
import { SettingRow } from '../SettingsParts'

const RESOLVED_LABELS = { dark: 'escuro', light: 'claro', high_contrast: 'alto contraste' } as const

/**
 * Escolha do tema do app inteiro (canvas e chat). Grava ao mudar e vale na hora, sem
 * recarregar nada. "Sistema" acompanha o tema do sistema, inclusive quando ele muda com o
 * app aberto. A escolha mora no localStorage (uma fonte só; ver `theme-storage.ts`).
 */
export function ThemeField() {
  const { theme, resolvedTheme, setTheme } = useAppTheme()

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <Palette size={13} aria-hidden="true" />
        Tema
      </span>
      <FelixoSelect
        value={theme}
        options={THEME_OPTIONS}
        onChange={(value) => {
          if (isAppTheme(value)) setTheme(value)
        }}
        aria-label="Tema"
      />
      {theme === 'system' && (
        <p role="status" className="mt-1 text-[11px] leading-relaxed text-zinc-500">
          Seguindo o tema do sistema: agora {RESOLVED_LABELS[resolvedTheme]}. Muda sozinho quando o sistema mudar.
        </p>
      )}
    </div>
  )
}

export function Aparencia() {
  return (
    <div className="flex flex-col gap-3">
      <SettingRow id="tema">
        <ThemeField />
      </SettingRow>
    </div>
  )
}
