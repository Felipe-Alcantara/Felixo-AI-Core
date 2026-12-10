import { CircleAlert, Palette } from 'lucide-react'
import { useReducedMotionPreference } from '../shared/accessibility/reduced-motion-preference'
import { LanguageField } from '../i18n/LanguageField'
import { AutoStartSection } from '../shared/autostart/AutoStartSection'
import { DictationSettingsSection } from '../canvas/components/tools/DictationSettingsSection'
import { WebviewSitePermissionsSection } from '../canvas/components/tools/WebviewSitePermissionsSection'
import { McpServersSection } from '../canvas/components/tools/McpServersSection'
import { McpCatalogSection } from '../canvas/components/tools/McpCatalogSection'
import { GithubSessionsSection } from '../canvas/components/tools/GithubSessionsSection'
import { FelixoSelect } from '../shared/components/FelixoSelect'
import { useAppTheme } from '../shared/theme/theme-context'
import type { AppTheme } from '../shared/theme/theme-storage'
import { THEME_OPTIONS } from '../shared/theme/theme-options'
import { SettingsSection } from './SettingsSection'

/** Moldura de cada seção: o `id` é o do registro, e a busca do diálogo leva até ela por `data-settings-id`. */
const DIVIDER = <div className="my-3 border-t border-white/10" />

/**
 * As configurações que ainda não têm tópico próprio, em uma rolagem: o conteúdo
 * do tópico "Todas" do diálogo de Configurações. Cada seção sai daqui quando o
 * tópico dela ganha conteúdo (`topicos/`); Agentes e Terminal do Claude já saíram.
 */
export function SettingsPanel() {
  const prefersReducedMotion = useReducedMotionPreference()

  return (
    <div className="flex flex-col">
      {prefersReducedMotion && <ReducedMotionNotice />}

      <SettingsSection id="tema">
        <ThemeField />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="idioma">
        <LanguageField />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="iniciar-com-o-sistema">
        <AutoStartSection />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="ditado">
        <DictationSettingsSection />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="permissoes-de-sites">
        <WebviewSitePermissionsSection />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="mcp-catalogo">
        <McpCatalogSection />
      </SettingsSection>
      <SettingsSection id="mcp-servidores">
        <McpServersSection />
      </SettingsSection>

      {DIVIDER}

      <SettingsSection id="github">
        <GithubSessionsSection />
      </SettingsSection>
    </div>
  )
}

/**
 * Escolha do tema. Estava só na tela de chat, então quem trabalha no canvas
 * não tinha como sair do escuro nem ligar o alto contraste.
 */
function ThemeField() {
  const { theme, setTheme } = useAppTheme()

  return (
    <div className="block text-xs text-zinc-400">
      <span className="mb-1 flex items-center gap-1.5 text-zinc-300">
        <Palette size={13} aria-hidden="true" />
        Tema
      </span>
      <FelixoSelect
        value={theme}
        options={THEME_OPTIONS}
        onChange={(value) => setTheme(value as AppTheme)}
        aria-label="Tema"
      />
    </div>
  )
}

function ReducedMotionNotice() {
  return (
    <div
      role="status"
      className="mb-3 rounded-sm border border-white/10 bg-[color-mix(in_srgb,var(--f-core-white)_8%,transparent)] p-2.5 text-xs leading-relaxed text-(--f-core-white)/90"
    >
      <div className="flex gap-2">
        <CircleAlert className="mt-0.5 shrink-0 text-(--f-core-white-soft)" size={15} />
        <div>
          <p className="font-medium text-(--f-core-white)">As animações estão desligadas pelo sistema.</p>
          <p className="mt-1 text-(--f-core-white)/75">
            Isso não é um defeito: o Felixo respeita a preferência de movimento
            reduzido do seu sistema.
          </p>
          <p className="mt-1 text-(--f-core-white)/75">
            No Windows, ajuste em Configurações → Acessibilidade → Efeitos visuais
            → Efeitos de animação.
          </p>
        </div>
      </div>
    </div>
  )
}
