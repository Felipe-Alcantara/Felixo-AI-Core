import { ChevronDown, ChevronRight } from 'lucide-react'
import { useId, useState } from 'react'
import { GraphicsRecommendationBanner } from '../../shared/graphics/GraphicsRecommendationBanner'
import { GraphicsRecoverySection } from '../../shared/graphics/GraphicsRecoverySection'
import { PerformanceModeSection } from '../../shared/performance/PerformanceModeSection'
import { SettingsSection, WhenAppliesBadge } from '../SettingsSection'

/**
 * Tópico Desempenho: Modo Performance (vale na hora) e, atrás de "Mostrar opções
 * avançadas", a Renderização (modo gráfico e placa de vídeo, que só valem ao
 * reabrir o app). A recomendação de modo compatível fica no topo, fora do
 * avançado, para não passar despercebida.
 */
export function Desempenho() {
  const [showAdvanced, setShowAdvanced] = useState(false)
  const advancedId = useId()
  const Chevron = showAdvanced ? ChevronDown : ChevronRight

  return (
    <div className="flex flex-col gap-3">
      <GraphicsRecommendationBanner />

      <SettingsSection id="modo-performance">
        <div className="mb-1.5 flex justify-end">
          <WhenAppliesBadge id="modo-performance" />
        </div>
        <PerformanceModeSection />
      </SettingsSection>

      <div className="border-t border-white/10 pt-3">
        {/* A âncora fica sempre na tela: a busca leva até aqui mesmo com o avançado fechado, e o botão está ao lado. */}
        <SettingsSection id="renderizacao">
          <div className="mb-2 flex items-center justify-between gap-3">
            <button
              type="button"
              aria-expanded={showAdvanced}
              aria-controls={advancedId}
              onClick={() => setShowAdvanced((open) => !open)}
              className="felixo-btn flex items-center gap-1.5 rounded-md text-xs font-medium text-zinc-300 hover:text-zinc-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--color-accent)"
            >
              <Chevron size={14} aria-hidden="true" />
              {showAdvanced ? 'Ocultar opções avançadas' : 'Mostrar opções avançadas'}
            </button>
            <WhenAppliesBadge id="renderizacao" />
          </div>
          <div id={advancedId}>
            {showAdvanced ? (
              <GraphicsRecoverySection showRecommendation={false} />
            ) : (
              <p className="text-[11px] leading-relaxed text-zinc-500">
                Avançado: modo gráfico e placa de vídeo. Só valem ao reabrir o app.
              </p>
            )}
          </div>
        </SettingsSection>
      </div>
    </div>
  )
}
