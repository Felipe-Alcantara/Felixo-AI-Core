import { useEffect, useId, useState } from 'react'
import { CircleAlert, Minus, Palette, Plus, Sparkles, ZoomIn } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import { useReducedMotionPreference } from '../../shared/accessibility/reduced-motion-preference'
import { useAppTheme } from '../../shared/theme/theme-context'
import { coresDoTema } from '../../shared/theme/tema-cores'
import { idDoTema, useTemasImportados } from '../../shared/theme/temas-importados'
import { THEME_OPTIONS } from '../../shared/theme/theme-options'
import { isAppTheme } from '../../shared/theme/theme-storage'
import { openSettings } from '../settings-events'
import { SettingsHeader } from '../SettingsSection'
import { TopicSection } from './comum'
import { EstiloField } from './EstiloField'
import { RemoverTema, TemasImportados } from './TemasImportados'

/**
 * Escolha do tema do app inteiro (canvas e chat). Grava ao mudar e vale na hora, sem
 * recarregar nada. "Sistema" acompanha o tema do sistema, inclusive quando ele muda com o
 * app aberto. Os temas que a pessoa importou entram na mesma lista, com o botão de remover.
 * A escolha mora no localStorage (uma fonte só; ver `theme-storage.ts`).
 */
export function ThemeField() {
  const { theme, resolvedTheme, setTheme } = useAppTheme()
  const importados = useTemasImportados()
  const name = useId()

  const { t } = useI18n()

  const opcoes = [
    ...THEME_OPTIONS.map(({ value, label }) => ({ value, label, cores: value === 'system' ? [PREVIEW_COLORS.dark, PREVIEW_COLORS.light] : [PREVIEW_COLORS[value]], tema: null })),
    ...importados.map((tema) => {
      const { surface, border, text, accent } = coresDoTema(tema).cores
      return { value: idDoTema(tema), label: tema.name, cores: [[surface, border, text, accent] as const], tema }
    }),
  ]

  return (
    <div>
      <SettingsHeader icon={Palette} title={t('aparencia.tema')}>
        {t('aparencia.temaAjuda')}
      </SettingsHeader>
      <div role="radiogroup" aria-label={t('aparencia.tema')} className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
        {opcoes.map(({ value, label, cores, tema }) => (
          <div key={value} className="relative">
            <label className="felixo-settings-item felixo-settings-choice h-full">
              <ThemePreview cores={cores} />
              <span className={`mt-2.5 flex items-center gap-2 text-xs font-medium text-zinc-100 ${tema ? 'pr-6' : ''}`}>
                <input
                  type="radio"
                  name={name}
                  value={value}
                  checked={theme === value}
                  onChange={() => {
                    if (isAppTheme(value)) setTheme(value)
                  }}
                />
                <span className="min-w-0 truncate" title={tema?.author ? t('aparencia.temas.autor', { autor: tema.author }) : undefined}>{label}</span>
              </span>
            </label>
            {tema && <RemoverTema tema={tema} />}
          </div>
        ))}
      </div>
      {theme === 'system' && (
        <p role="status" className="mt-2 text-xs leading-relaxed text-zinc-400">
          {t('aparencia.seguindoSistema', { tema: t(`aparencia.tema.${resolvedTheme}`) })}
        </p>
      )}
      <TemasImportados />
    </div>
  )
}

/** Fundo, borda, tinta e, no tema importado, o destaque: cores fixas, porque a miniatura mostra um tema que não é o ligado. */
type CoresDaMiniatura = readonly [string, string, string, string?]
const PREVIEW_COLORS: Record<string, CoresDaMiniatura> = {
  dark: ['#111214', '#3a3a3f', '#e4e4e7'],
  light: ['#f7f7f5', '#cfcfca', '#1b1b1d'],
  high_contrast: ['#0b1120', '#67e8f9', '#ffffff'],
}

/** Miniatura do app no tema; "Sistema" mostra metade escura, metade clara. */
function ThemePreview({ cores }: { cores: readonly CoresDaMiniatura[] }) {
  return (
    <span className="flex h-16 overflow-hidden rounded-lg" aria-hidden="true">
      {cores.map(([background, border, ink, accent]) => {
        return (
          <span
            key={background}
            className="flex min-w-0 flex-1 flex-col gap-1.5 border p-2.5"
            style={{ background, borderColor: border, borderRadius: cores.length === 1 ? 8 : 0 }}
          >
            <span className="h-1.5 w-3/5 rounded-full" style={{ background: ink }} />
            <span className="h-1.5 w-4/5 rounded-full opacity-45" style={{ background: ink }} />
            <span className="mt-auto h-3 w-full rounded-sm border" style={{ borderColor: accent ?? border, background: accent }} />
          </span>
        )
      })}
    </span>
  )
}

const readZoomPercent = () => Math.round((window.felixo?.windowZoom?.getFactor() ?? 1) * 100)

/** Zoom da janela inteira. Quem aplica, limita e grava é o processo principal. */
export function ZoomField() {
  const { t } = useI18n()
  const [percent, setPercent] = useState(readZoomPercent)

  // O zoom também muda pelo atalho e pelo menu; toda mudança redimensiona a página.
  useEffect(() => {
    const update = () => setPercent(readZoomPercent())
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])

  const apply = (action: 'in' | 'out' | 'reset') => window.felixo?.windowZoom?.apply(action)

  return (
    <div>
      <SettingsHeader icon={ZoomIn} title={t('aparencia.zoom')}>
        {t('aparencia.zoomAjuda')}
      </SettingsHeader>
      <div role="group" aria-label={t('aparencia.zoom')} className="mt-3 flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => apply('out')} aria-label={t('aparencia.zoomDiminuir')} className="felixo-btn felixo-settings-btn">
          <Minus size={14} aria-hidden="true" />
        </button>
        <output className="min-w-12 text-center text-xs font-medium tabular-nums text-zinc-100">{percent}%</output>
        <button type="button" onClick={() => apply('in')} aria-label={t('aparencia.zoomAumentar')} className="felixo-btn felixo-settings-btn">
          <Plus size={14} aria-hidden="true" />
        </button>
        <button type="button" onClick={() => apply('reset')} className="felixo-btn felixo-settings-btn">
          {t('aparencia.zoomRestaurar')}
        </button>
      </div>
    </div>
  )
}

export function Aparencia() {
  const prefersReducedMotion = useReducedMotionPreference()
  const { t } = useI18n()

  return (
    <div className="flex flex-col gap-3">
      {prefersReducedMotion && <ReducedMotionNotice />}
      <TopicSection id="estilo">
        <EstiloField />
      </TopicSection>
      <TopicSection id="tema">
        <ThemeField />
      </TopicSection>
      <TopicSection id="zoom">
        <ZoomField />
      </TopicSection>
      <div className="felixo-settings-card">
        <SettingsHeader
          icon={Sparkles}
          title={t('aparencia.movimento')}
          action={
            <button type="button" onClick={() => openSettings('desempenho', 'modo-performance')} className="felixo-btn felixo-settings-btn">
              {t('aparencia.abrirDesempenho')}
            </button>
          }
        >
          {t('aparencia.movimentoAjuda')}
        </SettingsHeader>
      </div>
    </div>
  )
}

function ReducedMotionNotice() {
  const { t } = useI18n()
  return (
    <div
      role="note"
      className="rounded-xl border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_8%,transparent)] p-2.5 text-xs leading-relaxed text-(--f-core-white)/90"
    >
      <div className="flex gap-2">
        <CircleAlert className="mt-0.5 shrink-0 text-(--f-core-white-soft)" size={15} />
        <div>
          <p className="font-medium text-(--f-core-white)">{t('aparencia.movimentoSistema')}</p>
          <p className="mt-1 text-(--f-core-white)/75">
            {t('aparencia.movimentoSistema.explica')}
          </p>
          <p className="mt-1 text-(--f-core-white)/75">
            {t('aparencia.movimentoSistema.windows')}
          </p>
        </div>
      </div>
    </div>
  )
}
