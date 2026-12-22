import { Keyboard } from 'lucide-react'
import { FixedShortcutsList, ShortcutsEditor } from '../../canvas/components/tools/ShortcutsEditor'
import { useI18n } from '../../i18n/useI18n'
import { SettingsHeader } from '../SettingsSection'
import { TopicSection } from './comum'

/** Tópico Atalhos: os que a pessoa escolhe, com a conferência de conflito, e os fixos para consulta. */
export function Atalhos() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="atalhos-configuraveis">
        <SettingsHeader icon={Keyboard} title={t('config.atalhos.titulo')} />
        <div className="mt-2">
          <ShortcutsEditor />
        </div>
      </TopicSection>
      <TopicSection id="atalhos-fixos">
        <FixedShortcutsList />
      </TopicSection>
    </div>
  )
}
