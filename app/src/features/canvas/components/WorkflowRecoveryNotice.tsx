import { translate } from '../../i18n/i18n-store'
import { useI18n } from '../../i18n/useI18n'
import { RotateCcw } from 'lucide-react'
import type { Edge, Node } from '@xyflow/react'
import { useEffect, useRef, useState, type RefObject } from 'react'

import { NoticeToast } from '../../shared/hardware/HardwareNotices'
import { useWorkflowRecovery } from '../hooks/useWorkflowRecovery'
import { MAX_PARALLEL_RESUMES, READY_TIMEOUT_MS } from '../services/workflow-recovery'

const MAX_NAMES = 4

function describeNames(labels: string[]): string {
  const shown = labels.slice(0, MAX_NAMES).join(', ')
  return labels.length > MAX_NAMES ? translate('blocos.retomada.eMais', { nomes: shown, n: labels.length - MAX_NAMES }) : shown
}

type Props = {
  ready: boolean
  holdable: ReadonlySet<string>
  nodesRef: RefObject<Node[]>
  edges: readonly Edge[]
  updateNodeData: (nodeId: string, patch: Record<string, unknown>) => void
  onFocusNode: (nodeId: string) => void
  /** Monta até os blocos fora da tela: é o cartão do bloco que sobe o agente. */
  onWakeAgents: (wake: boolean) => void
}

/** Primeira abertura depois de atualizar, com a opção ligada? `null` até o processo principal responder. */
function useContinueNow(): boolean | null {
  const [continueNow, setContinueNow] = useState<boolean | null>(null)
  useEffect(() => {
    let alive = true
    void Promise.resolve(window.felixo?.agentsAfterUpdate?.get())
      .catch(() => undefined)
      .then((result) => {
        if (alive) setContinueNow(result?.continueNow === true)
      })
    return () => {
      alive = false
    }
  }, [])
  return continueNow
}

/**
 * Aviso de que o app fechou com agentes no meio do trabalho, com o botão que
 * manda cada um continuar. Quem não tem conversa associada entra numa linha à
 * parte, fora do botão, com o atalho até o bloco. Só envia sem o clique na
 * primeira abertura depois de uma atualização, e aí mostra o andamento.
 */
export function WorkflowRecoveryNotice(props: Props) {
  const { t } = useI18n()
  const continueNow = useContinueNow()
  const { interrupted, unlinked, run, resume, dismiss, automatic } = useWorkflowRecovery({ ...props, autoContinue: continueNow })
  const [hidden, setHidden] = useState(false)

  const { ready, onWakeAgents } = props
  const running = run !== null
  const wake = ready && (running || (continueNow === true && interrupted.length > 0))
  useEffect(() => {
    if (!wake) return
    onWakeAgents(true)
    const timer = setTimeout(() => onWakeAgents(false), READY_TIMEOUT_MS)
    return () => {
      clearTimeout(timer)
      onWakeAgents(false)
    }
  }, [wake, onWakeAgents])

  // Só depois de todos terem tido tempo de subir, e sem envio em andamento: até lá, reabrir o app continua sozinho.
  const settling = ready && continueNow === true && !running
  // Sem nada para retomar desde a abertura, encerra já: um aviso tardio cairia no meio do uso (e do tutorial).
  const hadWork = useRef(false)
  const pending = interrupted.length > 0 || running
  useEffect(() => {
    if (pending) hadWork.current = true
    if (!settling) return
    const timer = setTimeout(() => void window.felixo?.agentsAfterUpdate?.done?.(), hadWork.current ? READY_TIMEOUT_MS : 0)
    return () => clearTimeout(timer)
  }, [pending, settling])

  if (continueNow === null || (interrupted.length === 0 && unlinked.length === 0) || (hidden && run)) return null

  const names = describeNames(interrupted.map((agent) => agent.label))
  const count = interrupted.length
  const goTo = unlinked.length > 0 && (
    <ul aria-label={t('blocos.retomada.semConversaLista')} className="mt-2 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
      {unlinked.map((agent) => (
        <li key={agent.id}>
          <button
            type="button"
            onClick={() => props.onFocusNode(agent.id)}
            className="felixo-btn rounded-md border border-white/10 px-2 py-1 text-xs text-slate-300 transition hover:bg-white/10"
          >
            {t('blocos.retomada.irAte', { nome: agent.label })}
          </button>
        </li>
      ))}
    </ul>
  )
  const leftOut = goTo && (
    <>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">{t('blocos.retomada.fora')}</p>
      {goTo}
    </>
  )

  if (run) {
    const sent = run.order.filter(
      (id) => run.entries[id].phase !== 'waiting' && run.entries[id].phase !== 'skipped',
    ).length
    const total = run.order.length
    const inRun = describeNames(interrupted.filter((agent) => run.order.includes(agent.id)).map((agent) => agent.label))
    return (
      <NoticeToast
        icon={<RotateCcw size={18} aria-hidden="true" />}
        title={t(automatic ? 'blocos.retomada.atualizado' : 'blocos.retomada.retomando')}
        description={t(total === 1 ? 'blocos.retomada.enviados.um' : 'blocos.retomada.enviados.varios', { enviados: sent, n: total, nomes: inRun })}
        secondaryLabel={t('blocos.retomada.ocultar')}
        onSecondary={() => setHidden(true)}
        dismissLabel={t('blocos.retomada.ocultarAndamento')}
      >
        {leftOut}
      </NoticeToast>
    )
  }

  if (count === 0) {
    const lost = unlinked.length
    return (
      <NoticeToast
        icon={<RotateCcw size={18} aria-hidden="true" />}
        title={t('blocos.retomada.interrompido')}
        description={t(lost === 1 ? 'blocos.retomada.semConversa.um' : 'blocos.retomada.semConversa.varios', { n: lost })}
        secondaryLabel={t('blocos.retomada.dispensar')}
        onSecondary={dismiss}
        dismissLabel={t('blocos.retomada.dispensarAviso')}
      >
        {goTo}
      </NoticeToast>
    )
  }

  return (
    <NoticeToast
      icon={<RotateCcw size={18} aria-hidden="true" />}
      title={t('blocos.retomada.interrompido')}
      description={t(count === 1 ? 'blocos.retomada.descricao.um' : 'blocos.retomada.descricao.varios', { n: count, nomes: names, porVez: MAX_PARALLEL_RESUMES })}
      primaryLabel={t('blocos.retomada.retomar')}
      onPrimary={() => {
        setHidden(false)
        resume()
      }}
      secondaryLabel={t('blocos.agoraNao')}
      onSecondary={dismiss}
      dismissLabel={t('blocos.retomada.dispensarAviso')}
    >
      {leftOut}
    </NoticeToast>
  )
}
