import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { SettingsHeader } from '../../../settings/SettingsSection'
import { loadAgentsFullAccess, updateAgentsFullAccess } from '../../services/agents-full-access-preference'

/**
 * "Agentes nascem com acesso total": o padrão da caixa de acesso total (yolo) nos
 * blocos novos e na troca de conta. Em cada abertura a pessoa ainda pode mudar.
 */
export function AgentsFullAccessSection() {
  const [enabled, setEnabled] = useState(() => loadAgentsFullAccess())

  function change(next: boolean) {
    setEnabled(next)
    updateAgentsFullAccess(next)
  }

  return (
    <section>
      <SettingsHeader
        icon={ShieldAlert}
        title="Agentes nascem com acesso total"
        action={<FelixoToggle checked={enabled} onChange={change} label="Agentes nascem com acesso total" />}
      >
        Ligado, os blocos novos de agente e a troca de conta já vêm com acesso total, sem pedir confirmações. Em cada
        abertura você ainda pode mudar. Blocos já abertos não mudam.
      </SettingsHeader>
    </section>
  )
}
