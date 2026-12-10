import { FixedShortcutsList, ShortcutsEditor } from '../../canvas/components/tools/ShortcutsEditor'
import { TopicSection } from './comum'

/** Tópico Atalhos: os que a pessoa escolhe, com a conferência de conflito, e os fixos para consulta. */
export function Atalhos() {
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="atalhos-configuraveis">
        <ShortcutsEditor />
      </TopicSection>
      <TopicSection id="atalhos-fixos">
        <FixedShortcutsList />
      </TopicSection>
    </div>
  )
}
