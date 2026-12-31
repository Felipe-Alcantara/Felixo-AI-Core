import { useEffect, useEffectEvent } from 'react'
import type { Node } from '@xyflow/react'
import { translate } from '../../i18n/i18n-store'
import type { CanvasNodeType, PhoneSessionNodeData } from '../types'

const TITLE_LENGTH = 60

type Options = {
  /** Os blocos salvos já carregaram: antes disso, a carga apagaria um bloco novo. */
  ready: boolean
  nodes: readonly Node[]
  addNode: (type: CanvasNodeType, data?: Record<string, unknown>) => string
  removeNode: (nodeId: string) => void
}

/**
 * Um bloco para cada conversa começada no celular, sem clique e sem mexer na seleção nem na câmera: a pessoa
 * está longe do computador, ou fazendo outra coisa nele. Quem guarda o que já virou bloco é o processo
 * principal, para o bloco fechado não voltar.
 */
export function usePhoneSessionNodes({ ready, nodes, addNode, removeNode }: Options): void {
  const remove = useEffectEvent(removeNode)
  const place = useEffectEvent(({ id, title }: { id: string; title: string }) => {
    if (nodes.some((node) => node.type === 'phone-session' && (node.data as PhoneSessionNodeData).phoneSessionId === id)) return
    const short = title.length > TITLE_LENGTH ? `${title.slice(0, TITLE_LENGTH - 1)}…` : title
    const label = short ? translate('blocos.celular.titulo', { titulo: short }) : translate('blocos.celular.nome')
    addNode('phone-session', { label, phoneSessionId: id })
  })

  useEffect(() => {
    const bridge = window.felixo?.phoneSessions
    if (!ready || !bridge) return
    let cancelled = false
    let queue = Promise.resolve()
    const check = async () => {
      // Uma por vez: o lugar livre da seguinte depende de a anterior já estar no canvas.
      for (const session of (await bridge.list()).sessions ?? []) {
        if (cancelled) return
        place(session)
        await bridge.placed(session.id)
      }
    }
    // Em fila: dois avisos colados leriam a mesma lista antes do `placed` do primeiro.
    const enqueue = () => {
      queue = queue.then(check).catch(() => {})
    }
    enqueue()
    const stopSession = bridge.onSession(enqueue)
    // O bloco do terminal da resposta já cumpriu o papel; guardado, ele rodaria o servidor de novo ao reabrir o app.
    const stopAnswered = bridge.onAnswered(({ nodeId }) => remove(nodeId))
    return () => {
      cancelled = true
      stopSession()
      stopAnswered()
    }
  }, [ready])
}
