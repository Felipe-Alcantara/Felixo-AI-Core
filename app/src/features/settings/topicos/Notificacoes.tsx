import { NotificationSoundSettings, SystemNotificationSettings } from '../../canvas/components/tools/NotificationSettingsSection'
import { TopicSection } from './comum'

/** Tópico Notificações: o som e o aviso pelo sistema. A lista do que chegou continua no painel do canvas. */
export function Notificacoes() {
  return (
    <div className="flex flex-col gap-3">
      <TopicSection id="som-das-notificacoes">
        <NotificationSoundSettings />
      </TopicSection>
      <TopicSection id="avisos-do-sistema">
        <SystemNotificationSettings />
      </TopicSection>
    </div>
  )
}
