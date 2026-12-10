import { useState } from 'react'
import { ShieldAlert } from 'lucide-react'
import { FelixoToggle } from '../../../shared/components/FelixoToggle'
import { loadAgentsFullAccess, saveAgentsFullAccess } from '../../services/agents-full-access-preference'

/**
 * "Agentes nascem com acesso total": o padrão da caixa de acesso total (yolo) nos
 * blocos novos e na troca de conta. Em cada abertura a pessoa ainda pode mudar.
 */
export function AgentsFullAccessSection() {
  const [enabled, setEnabled] = useState(() => loadAgentsFullAccess())

  function change(next: boolean) {
    setEnabled(next)
    saveAgentsFullAccess(next)
  }

  return (
    <section className="rounded-2xl border border-white/8 bg-black/10 p-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-zinc-300">
            <ShieldAlert size={14} aria-hidden="true" />
            Agentes nascem com acesso total
          </div>
          <p className="mt-2 text-xs leading-relaxed text-zinc-500">
            Ligado, os blocos novos de agente e a troca de conta já vêm com acesso total, sem pedir
            confirmações. Desligado, o agente pede as confirmações do provedor. Em cada abertura você
            ainda pode mudar. Blocos já abertos não mudam.
          </p>
        </div>
        <FelixoToggle checked={enabled} onChange={change} label="Agentes nascem com acesso total" />
      </div>
    </section>
  )
}
