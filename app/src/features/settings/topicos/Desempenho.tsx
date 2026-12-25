import { GraphicsRecommendationBanner } from '../../shared/graphics/GraphicsRecommendationBanner'
import { GraphicsRecoverySection } from '../../shared/graphics/GraphicsRecoverySection'
import { PerformanceModeSection } from '../../shared/performance/PerformanceModeSection'
import { ModoTextoField } from '../../modo-texto/ModoTextoField'
import { AdvancedOptions, TopicSection } from './comum'

/**
 * Tópico Desempenho: Modo Performance e Modo texto (valem na hora) e, atrás de "Mostrar opções
 * avançadas", a Renderização (modo gráfico e placa de vídeo, que só valem ao
 * reabrir o app). A recomendação de modo compatível fica no topo, fora do
 * avançado, para não passar despercebida.
 */
export function Desempenho() {
  return (
    <div className="flex flex-col gap-3">
      <GraphicsRecommendationBanner />

      <TopicSection id="modo-performance">
        <PerformanceModeSection />
      </TopicSection>

      <TopicSection id="modo-texto">
        <ModoTextoField />
      </TopicSection>

      <AdvancedOptions>
        <TopicSection id="renderizacao">
          <GraphicsRecoverySection showRecommendation={false} />
        </TopicSection>
      </AdvancedOptions>
    </div>
  )
}
