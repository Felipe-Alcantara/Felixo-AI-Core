import { memo, useEffect, useState } from 'react'
import { NodeResizer, useReactFlow, type NodeProps } from '@xyflow/react'
import { ChevronRight, Smartphone } from 'lucide-react'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { DeferredMarkdownContent } from '../../shared/components/DeferredMarkdownContent'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import type { PhoneConversation, PhoneConversationItem, PhoneConversationState } from '../../shared/types/phone-sessions'
import { useStickToBottom } from '../hooks/useStickToBottom'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import type { PhoneSessionNodeData } from '../types'
import { NodeHeader } from './NodeHeader'

type PhoneSessionNodeDataWithHandlers = PhoneSessionNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<PhoneSessionNodeData>) => void
}

const STATE_DOT: Record<PhoneConversationState, string> = {
  working: 'bg-(--f-core-active)',
  waiting: 'bg-(--color-warning)',
  idle: 'bg-(--f-core-structural)',
  ended: 'bg-(--f-core-structural)',
}

const TOOL_VERB: Partial<Record<string, MessageKey>> = {
  Read: 'blocos.celular.fez.leu',
  Edit: 'blocos.celular.fez.editou',
  Write: 'blocos.celular.fez.gravou',
  Bash: 'blocos.celular.fez.rodou',
  PowerShell: 'blocos.celular.fez.rodou',
  Grep: 'blocos.celular.fez.procurou',
  Glob: 'blocos.celular.fez.procurou',
  WebSearch: 'blocos.celular.fez.procurou',
}

// Cada leitura traz a lista inteira de novo, mas uma mensagem já gravada não muda: o id basta.
const ItemView = memo(
  function ItemView({ item }: { item: PhoneConversationItem }) {
    const { t } = useI18n()
    if (item.role === 'user') {
      return <div className="ml-8 self-end rounded-lg bg-(--f-chat-bubble) px-3 py-2 break-words whitespace-pre-wrap">{item.text}</div>
    }
    if (item.role === 'assistant') {
      return (
        <div className="felixo-markdown text-xs">
          <DeferredMarkdownContent content={item.text} />
        </div>
      )
    }
    const verb = item.text ? TOOL_VERB[item.name ?? ''] : undefined
    const line = verb ? t(verb, { detalhe: item.text }) : t('blocos.celular.fez.usou', { detalhe: item.name ?? '' })
    return (
      <p className="flex items-center gap-1 text-[11px] text-(--f-core-secondary)" title={item.text || undefined}>
        <ChevronRight size={11} className="shrink-0" aria-hidden />
        <span className="truncate">{line}</span>
      </p>
    )
  },
  (before, after) => before.item.id === after.item.id,
)

/**
 * Bloco "Celular": a conversa que a pessoa começou no **+** do app do Claude, lida do arquivo que o Claude
 * grava neste computador. Só leitura; fechar o bloco não encerra a conversa.
 */
function PhoneSessionNodeComponent({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const { deleteElements } = useReactFlow()
  const nodeData = data as PhoneSessionNodeDataWithHandlers
  const sessionId = nodeData.phoneSessionId
  const [conversation, setConversation] = useState<PhoneConversation | null>(null)
  const { listRef, contentRef, listProps } = useStickToBottom()

  useEffect(() => {
    const bridge = window.felixo?.phoneSessions
    let cancelled = false
    const read = async () => {
      // `{ ok: false }` traz o estado da conversa; só a ponte caída vira o texto daqui.
      const result = await resultadoDeIpc(async () => ({ value: await bridge?.conversation(sessionId ?? '') }), t('blocos.celular.falhaLer'))
      if (cancelled) return
      const value = result.ok ? result.value.value : undefined
      setConversation(value ?? { ok: false, state: 'ended', message: t('blocos.celular.falhaLer') })
    }
    void read()
    const stop = bridge?.onSession((session) => {
      if (session.id === sessionId) void read()
    })
    return () => {
      cancelled = true
      stop?.()
    }
  }, [sessionId, t])

  const omitted = conversation?.ok ? conversation.omitted : 0
  const mode = conversation?.ok ? conversation.mode : null

  return (
    <div className="felixo-canvas-card flex h-full w-full flex-col overflow-hidden rounded-lg border shadow-xl">
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE['phone-session'].width}
        minHeight={NODE_MIN_SIZE['phone-session'].height}
      />
      <NodeHeader
        icon={<Smartphone size={13} aria-hidden />}
        editableValue={nodeData.label ?? ''}
        placeholder={t('blocos.celular.nome')}
        onTitleChange={(label) => nodeData.onDataChange?.(id, { label })}
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      />

      <div
        ref={listRef}
        {...listProps}
        role="log"
        aria-label={t('blocos.celular.conversa')}
        className="felixo-sidebar-scroll nodrag nowheel nopan min-h-0 flex-1 select-text overflow-y-auto overflow-x-hidden overscroll-contain text-xs"
      >
        <div ref={contentRef} className="flex min-w-0 flex-col gap-2 p-3">
          {!conversation && <p className="text-[11px] text-(--f-core-secondary)">{t('blocos.celular.carregando')}</p>}
          {conversation && !conversation.ok && (
            <p role="alert" className="text-(--color-warning)">
              {conversation.message}
            </p>
          )}
          {omitted > 0 && (
            <p className="text-[11px] text-(--f-core-secondary)">
              {omitted === 1 ? t('blocos.celular.antigas.um') : t('blocos.celular.antigas.varios', { total: omitted })}
            </p>
          )}
          {conversation?.ok && conversation.items.map((item) => <ItemView key={item.id} item={item} />)}
        </div>
      </div>

      {conversation && (
        <div className="flex items-center gap-2 border-t border-(--f-node-border) px-3 py-1.5 text-[11px]">
          <span role="status" className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full ${STATE_DOT[conversation.state]}`} aria-hidden />
            {t(`blocos.celular.estado.${conversation.state}`)}
          </span>
          {mode && (
            <span className="ml-auto truncate text-(--f-core-secondary)">
              {mode === 'bypassPermissions' ? t('blocos.celular.acessoTotal') : t('blocos.celular.pergunta')}
            </span>
          )}
        </div>
      )}
    </div>
  )
}

export const PhoneSessionNode = memo(PhoneSessionNodeComponent)
