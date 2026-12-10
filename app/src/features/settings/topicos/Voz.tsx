import { DictationSettingsSection } from '../../canvas/components/tools/DictationSettingsSection'
import { TopicSection } from './comum'

/** Tópico Voz: o ditado (motor, chave, microfone, custo, endereço e modelo). */
export function Voz() {
  return (
    <TopicSection id="ditado">
      <DictationSettingsSection />
    </TopicSection>
  )
}
