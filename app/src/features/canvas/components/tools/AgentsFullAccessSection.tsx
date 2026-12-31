import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { changeAgentsFullAccess, loadAgentsFullAccess } from '../../services/agents-full-access-preference'
import { useI18n } from '../../../i18n/useI18n'

/**
 * t('conta.acessoTotal.titulo'): o padrão da caixa de acesso total (yolo) nos
 * blocos novos e na troca de conta. Em cada abertura a pessoa ainda pode mudar.
 */
export function AgentsFullAccessSection() {
  const { t } = useI18n()
  const [enabled, setEnabled] = useState(() => loadAgentsFullAccess())

  async function change(next: boolean) {
    if (await changeAgentsFullAccess(next)) setEnabled(next)
  }

  return (
    <section>
      <SettingsHeader
        icon={ShieldAlert}
        title={t('conta.acessoTotal.titulo')}
        action={<FelixoToggle checked={enabled} onChange={(next) => void change(next)} label={t('conta.acessoTotal.titulo')} />}
      >
        {t('conta.acessoTotal.ajuda')}
      </SettingsHeader>
    </section>
  )
}
