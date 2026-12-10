import { CircleAlert } from 'lucide-react'
import { useReducedMotionPreference } from '../shared/accessibility/reduced-motion-preference'
import { DictationSettingsSection } from '../canvas/components/tools/DictationSettingsSection'
import { SettingsSection } from './SettingsSection'

/**
 * As configurações que ainda não têm tópico próprio, em uma rolagem: o conteúdo
 * do tópico "Todas" do diálogo de Configurações. Cada seção sai daqui quando o
 * tópico dela ganha conteúdo (`topicos/`); Desempenho, Agentes, Terminal do Claude, Geral, Aparência, GitHub, Navegador, Contas e limites e Integrações já saíram.
 */
export function SettingsPanel() {
  const prefersReducedMotion = useReducedMotionPreference()

  return (
    <div className="flex flex-col">
      {prefersReducedMotion && <ReducedMotionNotice />}

      <SettingsSection id="ditado">
        <DictationSettingsSection />
      </SettingsSection>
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
