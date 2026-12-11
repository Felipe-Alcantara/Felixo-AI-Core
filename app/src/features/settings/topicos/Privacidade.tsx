import { CostConsentsSection } from '../../canvas/components/tools/CostConsentsSection'
import { CofreDoSistemaSection } from './CofreDoSistema'
import { TopicSection } from './comum'

/** Tópico Privacidade e segurança: o que o app deixou de perguntar e onde as chaves estão guardadas. */
export function Privacidade() {
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="avisos-de-custo">
        <CostConsentsSection />
      </TopicSection>
      <TopicSection id="cofre-do-sistema">
        <CofreDoSistemaSection />
      </TopicSection>
    </div>
  )
}
