import { RotateCcw } from 'lucide-react'
import type { Edge, Node } from '@xyflow/react'
import { useState, type RefObject } from 'react'

import { NoticeToast } from '../../shared/hardware/HardwareNotices'
import { useWorkflowRecovery } from '../hooks/useWorkflowRecovery'
import { MAX_PARALLEL_RESUMES } from '../services/workflow-recovery'

const MAX_NAMES = 4

function describeNames(labels: string[]): string {
  const shown = labels.slice(0, MAX_NAMES).join(', ')
  return labels.length > MAX_NAMES ? `${shown} e mais ${labels.length - MAX_NAMES}` : shown
}

/**
 * Aviso de que o app fechou com agentes no meio do trabalho, com o botão que
 * manda cada um continuar. Quem não tem conversa associada entra numa linha à
 * parte, fora do botão, com o atalho até o bloco. Nunca envia nada sozinho.
 */
export function WorkflowRecoveryNotice(props: {
  ready: boolean
  holdable: ReadonlySet<string>
  nodesRef: RefObject<Node[]>
  edgesRef: RefObject<Edge[]>
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void
  onFocusNode: (nodeId: string) => void
}) {
  const { interrupted, unlinked, run, resume, dismiss } = useWorkflowRecovery(props)
  const [hidden, setHidden] = useState(false)
  if ((interrupted.length === 0 && unlinked.length === 0) || (hidden && run)) return null

  const names = describeNames(interrupted.map((agent) => agent.label))
  const count = interrupted.length
  const noun = count === 1 ? 'agente' : 'agentes'
  const goTo = unlinked.length > 0 && (
    <ul aria-label="Agentes sem conversa associada" className="mt-2 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
      {unlinked.map((agent) => (
        <li key={agent.id}>
          <button
            type="button"
            onClick={() => props.onFocusNode(agent.id)}
            className="felixo-btn rounded-md border border-white/10 px-2 py-1 text-xs text-slate-300 transition hover:bg-white/10"
          >
            Ir até {agent.label}
          </button>
        </li>
      ))}
    </ul>
  )
  const leftOut = goTo && (
    <>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">Sem conversa associada, fora da retomada:</p>
      {goTo}
    </>
  )

  if (run) {
    const sent = run.order.filter(
      (id) => run.entries[id].phase !== 'waiting' && run.entries[id].phase !== 'skipped',
    ).length
    return (
      <NoticeToast
        placement="left"
        icon={<RotateCcw size={18} aria-hidden="true" />}
        title="Retomando o workflow"
        description={`${sent} de ${count} ${noun} já receberam o pedido para continuar (${names}).`}
        secondaryLabel="Ocultar"
        onSecondary={() => setHidden(true)}
        dismissLabel="Ocultar o andamento da retomada"
      >
        {leftOut}
      </NoticeToast>
    )
  }

  if (count === 0) {
    const lost = unlinked.length
    return (
      <NoticeToast
        placement="left"
        icon={<RotateCcw size={18} aria-hidden="true" />}
        title="Workflow interrompido"
        description={`${lost} ${lost === 1 ? 'agente estava' : 'agentes estavam'} no meio do trabalho quando o app fechou, sem conversa associada: não dá para retomar daqui.`}
        secondaryLabel="Dispensar"
        onSecondary={dismiss}
        dismissLabel="Dispensar a retomada do workflow"
      >
        {goTo}
      </NoticeToast>
    )
  }

  return (
    <NoticeToast
      placement="left"
      icon={<RotateCcw size={18} aria-hidden="true" />}
      title="Workflow interrompido"
      description={`${count} ${noun} ${count === 1 ? 'estava' : 'estavam'} no meio do trabalho quando o app fechou: ${names}. Retomar manda cada um continuar de onde parou, ${MAX_PARALLEL_RESUMES} por vez, sem refazer o que já terminou.`}
      primaryLabel="Retomar workflow"
      onPrimary={() => {
        setHidden(false)
        resume()
      }}
      secondaryLabel="Agora não"
      onSecondary={dismiss}
      dismissLabel="Dispensar a retomada do workflow"
    >
      {leftOut}
    </NoticeToast>
  )
}
