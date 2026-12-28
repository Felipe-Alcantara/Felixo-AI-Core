import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { MousePointerClick, X } from 'lucide-react'

import { BROWSER_REQUEST_ARM_MS, isRepeatedClick } from './agent-browser-request'
import { describeGuestAddress, useWebpageGuest, waitForWebpageGuest } from '../services/webpage-guest-registry'
import { AlwaysAllowButton } from './AlwaysAllowButton'
import { useAutoAcceptGranted } from '../hooks/useAutoAcceptGranted'
import type { CanvasAgentWebpageActRequest } from '../types'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { ExitPresence } from '../../shared/components/ExitPresence'

const BUTTON_CLASS =
  'felixo-btn flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-xs disabled:opacity-50'

const CAMPO: Record<NonNullable<CanvasAgentWebpageActRequest['campoSensivel']>, MessageKey> = {
  senha: 'agentes.acao.campo.senha',
  pagamento: 'agentes.acao.campo.pagamento',
  quadro: 'agentes.acao.campo.quadro',
}

/**
 * Cartão dos pedidos de agente para clicar e digitar num bloco Página Web
 * (`felixo browser click` / `type`).
 *
 * Permitir abre uma sessão curta (5 min) naquele bloco: dentro dela o agente
 * age sem novo cartão, e o bloco mostra uma faixa com o botão de encerrar.
 * Digitar em campo de senha, de pagamento ou em quadro interno não entra na
 * sessão: o cartão volta a cada vez, pedindo a confirmação daquele campo. O
 * texto a digitar nunca aparece aqui, só quantos caracteres.
 */
export function AgentWebpageActCard() {
  const { t } = useI18n()
  const [requests, setRequests] = useState<CanvasAgentWebpageActRequest[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<{ requestId: string; message: string } | null>(null)
  const [armedId, setArmedId] = useState<string | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
    }
  }, [])

  const load = useCallback(async () => {
    const result = await window.felixo?.canvas?.listWebpageActRequests?.()
    if (mountedRef.current && result?.ok) setRequests(result.requests ?? [])
  }, [])

  useEffect(() => {
    void load()
    return window.felixo?.canvas?.onWebpageActRequests?.((data) => setRequests(data.requests ?? []))
  }, [load])

  const decide = useCallback(
    async (target: CanvasAgentWebpageActRequest, aprovar: boolean, webContentsId?: number, endereco?: string, automatico = false) => {
      setBusy(true)
      setError(null)
      try {
        const result = await window.felixo?.canvas?.decideWebpageActRequest?.({
          id: target.id,
          aprovar,
          idDoElemento: target.idDoElemento,
          tipo: target.tipo,
          ...(webContentsId !== undefined ? { webContentsId, endereco } : {}),
          ...(aprovar && target.campoSensivel ? { confirmarCampo: true } : {}),
          ...(automatico ? { automatico } : {}),
        })
        if (!result?.ok && mountedRef.current) {
          setError({ requestId: target.id, message: result?.message ?? t('agentes.acao.falhaAtender') })
        }
        return result?.ok === true
      } finally {
        if (mountedRef.current) setBusy(false)
        void load()
      }
    },
    [load, t],
  )

  const waiting = useAutoAcceptGranted(requests, async (target) => {
    const targetGuest = await waitForWebpageGuest(target.idDoElemento)
    return targetGuest ? decide(target, true, targetGuest.guestId, targetGuest.getUrl(), true) : false
  })
  const request = waiting[0] ?? null
  const guest = useWebpageGuest(request?.idDoElemento)
  const endereco = guest?.getUrl() ?? ''
  // O endereço entra na trava: um redirecionamento no instante do clique não herda a permissão da página anterior.
  const armKey = request ? `${request.id}:${request.campoSensivel ?? ''} ${endereco}` : null
  useEffect(() => {
    if (armKey === null) return undefined
    const timer = window.setTimeout(() => setArmedId(armKey), BROWSER_REQUEST_ARM_MS)
    return () => window.clearTimeout(timer)
  }, [armKey])

  if (!request) return <ExitPresence>{null}</ExitPresence>

  const sensivel = request.campoSensivel
  const what =
    request.tipo === 'clicar'
      ? t('agentes.acao.clicar', { x: String(request.x), y: String(request.y) })
      : request.tipo === 'rolar'
        ? t('agentes.acao.rolar', { dy: String(request.dy) })
        : request.tipo === 'tecla'
          ? t('agentes.acao.tecla', { tecla: String(request.tecla) })
          : t('agentes.acao.digitar', { total: String(request.caracteres), campo: sensivel ? t(CAMPO[sensivel]) : t('agentes.acao.umCampo') })
  const disabled = busy || armedId !== armKey
  // Recusar só espera o cartão: uma página que não para de navegar não pode prender a pessoa nele.
  const recusarTravado = busy || !armedId?.startsWith(request.id)
  const shownError = error?.requestId === request.id ? error.message : null

  const onClick = (aprovar: boolean) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (isRepeatedClick(event.detail)) return
    void decide(request, aprovar, aprovar ? guest?.guestId : undefined, endereco)
  }

  return (
    <ExitPresence>
      <div className="pointer-events-none fixed inset-x-0 bottom-28 z-50 flex justify-center px-4">
        <section
          aria-labelledby="agent-webpage-act-title"
          className="felixo-anim-menu-in pointer-events-auto w-full max-w-md rounded-xl border border-white/10 bg-(--f-surface-panel) p-3 text-(--f-core-white-soft) shadow-2xl"
          data-felixo-agent-webpage-act={request.id}
          data-felixo-floating-layer
        >
          <div className="flex items-start gap-2">
            <MousePointerClick size={14} className="mt-0.5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 id="agent-webpage-act-title" className="text-sm font-medium text-(--f-core-white)">
                {t('agentes.acao.titulo', { acao: what })}
                {waiting.length > 1 && (
                  <span className="ml-2 text-xs font-normal text-(--f-core-secondary)">{t('agentes.cartoes.naFila', { total: waiting.length - 1 })}</span>
                )}
              </h2>
              <p className="truncate text-[11px] text-(--f-core-secondary)" title={request.origem || undefined}>
                {request.origem ? t('agentes.cartoes.pedidoEm', { origem: request.origem }) : t('agentes.cartoes.pedido')}
              </p>
            </div>
          </div>

          <div className="mt-2 rounded-md border border-white/8 bg-black/15 px-2 py-1.5">
            {guest ? (
              <>
                <p className="break-all font-mono text-[11px] text-(--f-core-white)">{describeGuestAddress(guest.getUrl())}</p>
                <p className="mt-0.5 text-[11px] text-(--f-core-secondary)">{t('agentes.cartoes.perfil', { perfil: guest.profileName })}</p>
              </>
            ) : (
              <p className="text-xs text-(--color-warning)">
                {t('agentes.cartoes.blocoFechado', { bloco: request.idDoElemento })}
              </p>
            )}
          </div>

          <p className="mt-1.5 text-[11px] text-(--f-core-secondary)">
            {sensivel
              ? t('agentes.acao.avisoSensivel')
              : t('agentes.acao.avisoSessao')}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {guest && (
              <button
                type="button"
                disabled={disabled}
                onClick={onClick(true)}
                className={`${BUTTON_CLASS} border-white/40 bg-white/12 text-(--f-core-white) hover:bg-white/16`}
              >
                <MousePointerClick size={12} aria-hidden /> {sensivel ? t('agentes.acao.confirmarCampo') : t('agentes.acao.permitir5')}
              </button>
            )}
            {guest && (
              <AlwaysAllowButton
                request={request}
                acao="pagina-agir"
                disabled={disabled}
                className={`${BUTTON_CLASS} border-white/10 bg-white/4 text-(--f-core-white-soft) hover:border-white/25 hover:bg-white/10`}
              />
            )}
            <button
              type="button"
              disabled={recusarTravado}
              onClick={onClick(false)}
              className={`${BUTTON_CLASS} border-white/10 bg-white/4 text-(--f-core-white-soft) hover:border-white/25 hover:bg-white/10`}
            >
              <X size={12} aria-hidden /> {t('agentes.cartoes.recusar')}
            </button>
          </div>

          {shownError && (
            <p role="alert" className="mt-2 rounded-sm bg-red-500/10 p-2 text-xs text-red-400">
              {shownError}
            </p>
          )}
        </section>
        <p role="status" className="sr-only">
          {`${t('agentes.acao.titulo', { acao: what })}.`}
        </p>
      </div>
    </ExitPresence>
  )
}
