import { CostConsentsSection } from '../../canvas/components/tools/CostConsentsSection'
import { TopicSection } from './comum'

/** Tópico Privacidade e segurança: o que o app deixou de perguntar. */
export function Privacidade() {
  return (
    <TopicSection id="avisos-de-custo">
      <CostConsentsSection />
    </TopicSection>
  )
}
