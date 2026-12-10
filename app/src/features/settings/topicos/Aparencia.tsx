import { CircleAlert, Palette } from 'lucide-react'
import { useReducedMotionPreference } from '../../shared/accessibility/reduced-motion-preference'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import { useAppTheme } from '../../shared/theme/theme-context'
import { THEME_OPTIONS } from '../../shared/theme/theme-options'
import { isAppTheme } from '../../shared/theme/theme-storage'
import { SettingRow } from './comum'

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
  const prefersReducedMotion = useReducedMotionPreference()

  return (
    <div className="flex flex-col gap-3">
      {prefersReducedMotion && <ReducedMotionNotice />}
      <SettingRow id="tema">
        <ThemeField />
      </SettingRow>
    </div>
  )
}

function ReducedMotionNotice() {
  return (
    <div
      role="note"
      className="rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_8%,transparent)] p-2.5 text-xs leading-relaxed text-(--f-core-white)/90"
    >
      <div className="flex gap-2">
        <CircleAlert className="mt-0.5 shrink-0 text-(--f-core-white-soft)" size={15} />
        <div>
          <p className="font-medium text-(--f-core-white)">As animações estão desligadas pelo sistema.</p>
          <p className="mt-1 text-(--f-core-white)/75">
            Isso não é um defeito: o Felixo respeita a preferência de movimento reduzido do seu sistema.
          </p>
          <p className="mt-1 text-(--f-core-white)/75">
            No Windows, ajuste em Configurações → Acessibilidade → Efeitos visuais → Efeitos de animação.
          </p>
        </div>
      </div>
    </div>
  )
}
