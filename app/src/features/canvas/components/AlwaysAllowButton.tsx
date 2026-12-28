import type { MouseEvent as ReactMouseEvent } from 'react'
import { ShieldCheck } from 'lucide-react'

import { isRepeatedClick } from './agent-browser-request'
import { agentKindName, setAgentPermission } from '../services/agent-permissions'
import { reportActionFailure } from '../services/canvas-persistence-status'
import type { AgentGrantNote } from '../types'
import { useI18n } from '../../i18n/useI18n'

/**
 * "Sempre permitir ao Claude" dos cartões de pedido: libera a ação para aquele tipo de agente, e o
 * próprio pedido segue sozinho em seguida (`useAutoAcceptGranted`). Não aparece quando o app não tem
 * como provar qual agente pediu, nem no que sempre pergunta (campo de senha ou de pagamento).
 */
export function AlwaysAllowButton({
  request,
  acao,
  disabled,
  className,
}: {
  request: AgentGrantNote
  acao: string
  disabled: boolean
  className: string
}) {
  const { t } = useI18n()
  const { agente, liberado } = request
  if (!agente || liberado) return null

  const allow = async (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (isRepeatedClick(event.detail)) return
    const result = await setAgentPermission(agente, [acao], true)
    if (!result.ok) reportActionFailure('permissao-do-agente', result.message)
  }

  return (
    <button type="button" disabled={disabled} title={t('semPerguntar.sempreDica', { agente: agentKindName(agente) })} onClick={(event) => void allow(event)} className={className}>
      <ShieldCheck size={12} aria-hidden /> {t('semPerguntar.sempre', { agente: agentKindName(agente) })}
    </button>
  )
}
