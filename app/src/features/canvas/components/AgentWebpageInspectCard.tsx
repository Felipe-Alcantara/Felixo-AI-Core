import { useCallback, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react'
import { Eye, X } from 'lucide-react'

import { BROWSER_REQUEST_ARM_MS, isRepeatedClick } from './agent-browser-request'
import { describeGuestAddress, useWebpageGuest, waitForWebpageGuest, type WebpageGuestInfo } from '../services/webpage-guest-registry'
import { AlwaysAllowButton } from './AlwaysAllowButton'
import { useAutoAcceptGranted } from '../hooks/useAutoAcceptGranted'
import type { CanvasAgentWebpageInspectRequest } from '../types'
import { useI18n } from '../../i18n/useI18n'
import { ExitPresence } from '../../shared/components/ExitPresence'

const BUTTON_CLASS =
  'felixo-btn flex items-center gap-1.5 rounded-sm border px-2.5 py-1.5 text-xs disabled:opacity-50'

/**
 * Cartão dos pedidos de agente para olhar um bloco Página Web
 * (`felixo browser capture` / `read`).
 *
 * A página pode estar logada como a pessoa, e o que o agente vê vai ao
 * provedor dele: nada acontece sem o clique em "Permitir", e cada permissão
 * vale para um pedido, a não ser que ela já tenha liberado esse tipo de agente. O cartão diz qual endereço (sem query nem hash) e qual
 * perfil, e se o bloco não está aberto só deixa recusar. Só olhar: o agente
 * não clica, não digita e não lê cookies nem senhas.
 *
 * Mesmas travas do cartão de abertura: não rouba o foco, e os botões esperam
 * `BROWSER_REQUEST_ARM_MS` depois de o cartão mostrar um pedido novo.
 */
export function AgentWebpageInspectCard() {
  const { t } = useI18n()
  const [requests, setRequests] = useState<CanvasAgentWebpageInspectRequest[]>([])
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
    const result = await window.felixo?.canvas?.listWebpageInspectRequests?.()
    if (mountedRef.current && result?.ok) setRequests(result.requests ?? [])
  }, [])

  useEffect(() => {
    void load()
    return window.felixo?.canvas?.onWebpageInspectRequests?.((data) => setRequests(data.requests ?? []))
  }, [load])

  const decide = useCallback(
    async (target: CanvasAgentWebpageInspectRequest, aprovar: boolean, guest?: WebpageGuestInfo | null, endereco?: string, automatico = false) => {
      setBusy(true)
      setError(null)
      let restore: (() => void) | undefined
      try {
        if (aprovar && target.tipo === 'captura') restore = await guest?.prepareCapture?.()
        const webContentsId = aprovar ? guest?.guestId : undefined
        const result = await window.felixo?.canvas?.decideWebpageInspectRequest?.({
          id: target.id,
          aprovar,
          idDoElemento: target.idDoElemento,
          tipo: target.tipo,
          ...(webContentsId !== undefined ? { webContentsId, endereco } : {}),
          ...(automatico ? { automatico } : {}),
        })
        if (!result?.ok && mountedRef.current) {
          setError({ requestId: target.id, message: result?.message ?? t('agentes.acao.falhaAtender') })
        }
        return result?.ok === true
      } finally {
        restore?.()
        if (mountedRef.current) setBusy(false)
        void load()
      }
    },
    [load, t],
  )

  const waiting = useAutoAcceptGranted(requests, async (target) => {
    const targetGuest = await waitForWebpageGuest(target.idDoElemento)
    return targetGuest ? decide(target, true, targetGuest, targetGuest.getUrl(), true) : false
  })
  const request = waiting[0] ?? null
  // O endereço de agora, não o de quando o bloco abriu: o cartão acompanha a página.
  const guest = useWebpageGuest(request?.idDoElemento)
  const endereco = guest?.getUrl() ?? ''
  // O endereço entra na trava: um redirecionamento no instante do clique não herda a permissão da página anterior.
  const armKey = request ? `${request.id} ${endereco}` : null
  useEffect(() => {
    if (armKey === null) return undefined
    const timer = window.setTimeout(() => setArmedId(armKey), BROWSER_REQUEST_ARM_MS)
    return () => window.clearTimeout(timer)
  }, [armKey])

  if (!request) return <ExitPresence>{null}</ExitPresence>

  const what =
    request.tipo === 'captura' ? t('agentes.inspecao.captura') : request.tipo === 'logs'
      ? t('agentes.inspecao.logs')
      : request.tipo === 'estrutura'
        ? t('agentes.inspecao.estrutura')
        : request.tipo === 'rede'
          ? t('agentes.inspecao.rede')
          : t('agentes.inspecao.conteudo')
  const disabled = busy || armedId !== armKey
  // Recusar só espera o cartão: uma página que não para de navegar não pode prender a pessoa nele.
  const recusarTravado = busy || !armedId?.startsWith(request.id)
  const shownError = error?.requestId === request.id ? error.message : null

  const onClick = (aprovar: boolean) => (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (isRepeatedClick(event.detail)) return
    void decide(request, aprovar, guest, endereco)
  }

  return (
    <ExitPresence>
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex justify-center px-4">
        <section
          aria-labelledby="agent-webpage-inspect-title"
          className="felixo-anim-menu-in pointer-events-auto w-full max-w-md rounded-xl border border-white/10 bg-(--f-surface-panel) p-3 text-(--f-core-white-soft) shadow-2xl"
          data-felixo-agent-webpage-inspect={request.id}
          data-felixo-floating-layer
        >
          <div className="flex items-start gap-2">
            <Eye size={14} className="mt-0.5 shrink-0" aria-hidden />
            <div className="min-w-0 flex-1">
              <h2 id="agent-webpage-inspect-title" className="text-sm font-medium text-(--f-core-white)">
                {t('agentes.acao.titulo', { acao: what })}
                {waiting.length > 1 && (
                  <span className="ml-2 text-xs font-normal text-(--f-core-secondary)">
                    {t('agentes.cartoes.naFila', { total: waiting.length - 1 })}
                  </span>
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
                <p className="break-all font-mono text-[11px] text-(--f-core-white)">
                  {describeGuestAddress(guest.getUrl())}
                </p>
                <p className="mt-0.5 text-[11px] text-(--f-core-secondary)">{t('agentes.cartoes.perfil', { perfil: guest.profileName })}</p>
              </>
            ) : (
              <p className="text-xs text-(--color-warning)">
                {t('agentes.cartoes.blocoFechado', { bloco: request.idDoElemento })}
              </p>
            )}
          </div>

          <p className="mt-1.5 text-[11px] text-(--f-core-secondary)">
            {request.tipo === 'captura'
              ? t('agentes.inspecao.avisoCaptura')
              : request.tipo === 'estrutura'
                ? t('agentes.inspecao.avisoEstrutura')
                : request.tipo === 'logs'
                  ? t('agentes.inspecao.avisoLogs')
                  : request.tipo === 'rede'
                    ? t('agentes.inspecao.avisoRede')
                    : t('agentes.inspecao.avisoConteudo')}
            {` ${t('agentes.inspecao.naoClica')}`}
          </p>

          <div className="mt-2 flex flex-wrap items-center gap-2">
            {guest && (
              <button
                type="button"
                disabled={disabled}
                onClick={onClick(true)}
                className={`${BUTTON_CLASS} border-white/40 bg-white/12 text-(--f-core-white) hover:bg-white/16`}
              >
                <Eye size={12} aria-hidden /> {t('agentes.api.permitir')}
              </button>
            )}
            {guest && (
              <AlwaysAllowButton
                request={request}
                acao="pagina-inspecionar"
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
