import { OrchestratorSettingsSection } from '../../canvas/components/tools/OrchestratorSettingsFields'
import { TopicSection } from './comum'

/** Tópico Orquestrador: modo, limites, modelos, contexto e memórias de quem delega tarefas. */
export function Orquestrador() {
  return (
    <TopicSection id="orquestrador">
      <OrchestratorSettingsSection />
    </TopicSection>
  )
}
