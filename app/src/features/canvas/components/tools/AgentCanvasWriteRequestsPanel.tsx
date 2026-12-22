import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, PenLine } from 'lucide-react'
import type { Node } from '@xyflow/react'
import { CanvasPanel } from './CanvasPanel'
import {
  applyWriteRequestResult,
  deliverAgentSend,
  describeSendRequest,
  describeWriteRequest,
  formatWriteRequestTime,
  pickPendingWriteRequest,
  previewWriteContent,
  sendBlocker,
} from './canvas-write-agent-requests'
import { useSessionSnapshot, useTerminalSessions } from '../../terminal/terminal-session-context'
import { translate } from '../../../i18n/i18n-store'
import { useI18n } from '../../../i18n/useI18n'
import type { CanvasAgentInputRequest } from '../../types'

type AgentCanvasWriteRequestsPanelProps = {
  onClose: () => void
  toolsMenuOpen?: boolean
  nodes: Node[]
}

/**
 * Onde a pessoa vê e confirma pedidos de escrita que um agente deixou com
 * `felixo canvas escrever` (nota) ou `felixo canvas enviar` (terminal) — o
 * "maior risco de segurança do app" que a task original nomeia (prompt
 * injection tentando mandar escrever em outro lugar). Nada é escrito nem
 * digitado sem um clique explícito aqui.
 *
 * Só um pedido por vez fica em destaque, como o Fetch All já faz: a fila é
 * atendida em ordem, e a pessoa nunca autoriza no escuro — o conteúdo a
 * escrever fica visível antes do clique, não só o id do elemento.
 */
export function AgentCanvasWriteRequestsPanel({
  onClose,
  toolsMenuOpen,
  nodes,
}: AgentCanvasWriteRequestsPanelProps) {
  const { t } = useI18n()
  const [requests, setRequests] = useState<CanvasAgentInputRequest[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [lastApplied, setLastApplied] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const loadRequests = useCallback(async () => {
    const result = await window.felixo?.canvas?.listWriteRequests()
    if (mountedRef.current && result?.ok) {
      setRequests(result.requests ?? [])
    }
  }, [])

  useEffect(() => {
    void loadRequests()
    return window.felixo?.canvas?.onWriteRequests((data) => {
      setRequests(data.requests ?? [])
    })
  }, [loadRequests])

  const pendingRequest = useMemo(() => pickPendingWriteRequest(requests), [requests])
  const envio = pendingRequest?.acao === 'canvas-enviar' ? pendingRequest : null
  const store = useTerminalSessions()
  // A assinatura só redesenha; o valor é lido do store, porque um destino sem sessão não emite nada
  // e o hook seguraria o estado do destino anterior.
  useSessionSnapshot(envio?.idDoElemento ?? '')
  const bloqueio = envio ? sendBlocker(store.getSnapshot(envio.idDoElemento)?.activity) : null

  const resolveRequest = useCallback(
    async (request: CanvasAgentInputRequest, aceito: boolean) => {
      setBusy(true)
      setError(null)
      setLastApplied(null)

      try {
        const result = await window.felixo?.canvas?.resolveWriteRequest({ id: request.id, aceito })
        // O main libera o envio uma vez só; o que se digita é o texto que a pessoa leu no cartão.
        // Sem checar se o painel segue aberto: o que foi aceito precisa chegar.
        if (request.acao === 'canvas-enviar' && aceito && result?.ok && result.resultado?.ok) {
          const entrega = await deliverAgentSend(store, request, result.remetente ?? translate('escrita.doCanvas'))
          const message = entrega.delivered
            ? undefined
            : (entrega.message ?? translate('escrita.naoChegou'))
          await window.felixo?.canvas?.reportSendDelivery({ id: request.id, entregue: entrega.delivered, message })
          if (!mountedRef.current) return
          if (message) setError(message)
          else setLastApplied(translate('escrita.textoEnviado'))
          return
        }
        if (!mountedRef.current) return
        const uiUpdate = applyWriteRequestResult(result, aceito)
        if (uiUpdate.error) {
          setError(uiUpdate.error)
          return
        }
        if (uiUpdate.applied) setLastApplied(translate('escrita.aplicada'))
      } finally {
        if (mountedRef.current) setBusy(false)
        void loadRequests()
      }
    },
    [loadRequests, store],
  )

  return (
    <CanvasPanel
      title={t('escrita.titulo')}
      icon={<PenLine size={15} />}
      onClose={onClose}
      panelId="agent-canvas-write-requests"
      size="md"
      toolsMenuOpen={toolsMenuOpen}
    >
      {lastApplied && !pendingRequest && (
        <p className="mb-3 rounded-sm bg-emerald-500/10 p-2 text-xs text-emerald-400">
          {lastApplied}
        </p>
      )}

      {error && (
        <p className="mb-3 rounded-sm bg-red-500/10 p-2 text-xs text-red-400">{error}</p>
      )}

      {pendingRequest ? (
        <div className="rounded-sm border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] p-2.5">
          <div className="flex items-start gap-2">
            <AlertTriangle size={14} className="mt-0.5 shrink-0 text-(--color-warning)" />
            <div className="min-w-0 flex-1">
              <p className="text-xs leading-relaxed text-(--color-warning)">
                {pendingRequest.acao === 'canvas-enviar'
                  ? describeSendRequest(pendingRequest, nodes)
                  : describeWriteRequest(pendingRequest, nodes)}
              </p>
              <p className="mt-1 text-[11px] text-(--color-warning)">
                {t('escrita.pedidoAs', { hora: formatWriteRequestTime(pendingRequest) })}
              </p>
            </div>
          </div>

          {/* O envio aparece inteiro: ninguém confirma o que não leu. */}
          <pre
            tabIndex={0}
            aria-label={envio ? t('escrita.textoAEnviar') : t('escrita.conteudo')}
            className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-sm bg-black/20 p-2 text-[11px] text-zinc-200"
          >
            {pendingRequest.acao === 'canvas-enviar'
              ? pendingRequest.texto
              : previewWriteContent(pendingRequest) || t('escrita.vazio')}
          </pre>

          {bloqueio && <p className="mt-2 text-[11px] text-(--color-warning)">{bloqueio}</p>}

          <div className="mt-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => void resolveRequest(pendingRequest, true)}
              disabled={busy || bloqueio !== null}
              className="felixo-btn flex-1 rounded-sm bg-(--color-warning) px-3 py-1.5 text-sm font-medium text-zinc-900 hover:bg-[color-mix(in_srgb,var(--color-warning)_24%,transparent)] disabled:opacity-50"
            >
              {envio ? (busy ? t('escrita.enviando') : t('escrita.aceitarEnviar')) : busy ? t('escrita.aplicando') : t('escrita.aceitarEscrever')}
            </button>
            <button
              type="button"
              onClick={() => void resolveRequest(pendingRequest, false)}
              disabled={busy}
              className="felixo-btn rounded-sm bg-zinc-800 px-3 py-1.5 text-sm text-zinc-300 ring-1 ring-white/10 hover:bg-zinc-700 disabled:opacity-50"
            >
              {t('escrita.recusar')}
            </button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-zinc-500">
          {t('escrita.nenhum')}{' '}
          <code className="rounded-sm bg-zinc-800 px-1 py-0.5">felixo canvas escrever</code> {t('escrita.nota')}{' '}
          <code className="rounded-sm bg-zinc-800 px-1 py-0.5">felixo canvas enviar</code> {t('escrita.terminal')}
        </p>
      )}
    </CanvasPanel>
  )
}
