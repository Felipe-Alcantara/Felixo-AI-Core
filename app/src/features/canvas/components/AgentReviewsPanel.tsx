import { useRef, useState } from 'react'
import { ListChecks } from 'lucide-react'

import { useAgentReviews } from '../hooks/useAgentReviews'
import type { CanvasAgentReview } from '../types'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'
import { ExitPresence } from '../../shared/components/ExitPresence'

const STATE_LABEL: Record<CanvasAgentReview['estado'], MessageKey> = {
  pendente: 'agentes.revisoes.estado.pendente',
  recusada: 'agentes.revisoes.estado.recusada',
  escalada: 'agentes.revisoes.estado.escalada',
  reaberta: 'agentes.revisoes.estado.reaberta',
}

const FAILURE = 'agentes.revisoes.falhaLiberar' as const

/**
 * Revisões produtor × checador em aberto e recusadas. Depois do limite de
 * recusas, é aqui (e só aqui) que a pessoa libera uma nova rodada.
 */
export function AgentReviewsPanel() {
  const { t } = useI18n()
  const [reviews, setReviews] = useAgentReviews()
  const [open, setOpen] = useState(false)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<{ id: string; message: string } | null>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  if (reviews.length === 0) return null

  const waiting = reviews.filter((review) => review.estado === 'escalada').length

  const release = async (id: string) => {
    if (busyId !== null) return
    setBusyId(id)
    setError(null)
    try {
      const result = await window.felixo?.canvas?.releaseReview({ id })
      if (!result?.ok) return setError({ id, message: result?.message ?? t(FAILURE) })
      // O botão some junto com o estado: sem isto o foco cai no canvas, e o Delete apaga blocos.
      toggleRef.current?.focus()
      setReviews(result.reviews ?? [])
    } catch {
      setError({ id, message: t(FAILURE) })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section
      aria-label={t('agentes.revisoes.titulo')}
      className="pointer-events-auto w-full max-w-md felixo-flyout rounded-xl border border-white/10 bg-(--f-surface-panel) text-(--f-core-white-soft) shadow-2xl"
    >
      <button
        ref={toggleRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className="felixo-btn flex w-full items-center gap-2 px-3 py-2 text-left text-sm"
      >
        <ListChecks size={15} aria-hidden />
        <span className="font-medium">
          {t(reviews.length === 1 ? 'agentes.revisoes.total.um' : 'agentes.revisoes.total.varios', { total: reviews.length })}
        </span>
        {waiting > 0 && <span className="ml-auto text-[11px] text-(--color-warning)">{t('agentes.revisoes.esperandoVoce', { total: waiting })}</span>}
      </button>
      <ExitPresence>
        {open && (
          <ul className="felixo-anim-menu-in flex max-h-[30vh] flex-col gap-3 overflow-y-auto border-t border-white/10 p-3">
            {reviews.map((review) => (
              <li key={review.id} className="flex flex-col gap-1">
                <p className="break-all text-sm font-medium" title={review.arquivo}>
                  {review.nome}
                </p>
                <p className="text-[11px] opacity-70">
                  {t(STATE_LABEL[review.estado])} · {t('agentes.revisoes.rodada', { rodada: review.rodada })}
                  {review.papel ? ` · ${t('agentes.revisoes.de', { papel: review.papel })}` : ''}
                </p>
                {review.motivo && <p className="whitespace-pre-wrap text-xs opacity-70">{t('agentes.revisoes.motivo', { motivo: review.motivo })}</p>}
                {review.estado === 'escalada' && (
                  // `aria-disabled`, não `disabled`: o botão focado que some do foco manda o Delete ao canvas.
                  <button
                    type="button"
                    aria-disabled={busyId !== null}
                    onClick={() => void release(review.id)}
                    className="felixo-btn self-start rounded-sm border border-emerald-400/40 bg-emerald-400/10 px-3 py-1.5 text-xs hover:bg-emerald-400/20 aria-disabled:opacity-50"
                  >
                    {t('agentes.revisoes.liberar')}
                  </button>
                )}
                {error?.id === review.id && (
                  <p role="alert" className="rounded-sm bg-red-500/10 p-2 text-xs text-red-400">
                    {error.message}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </ExitPresence>
    </section>
  )
}

/** Faixa no cartão do bloco checador: o que está parado no pareamento. */
export function CheckerReviewNotice() {
  const { t } = useI18n()
  const [reviews] = useAgentReviews()
  const pending = reviews.filter((review) => review.estado === 'pendente').length
  const stuck = reviews.filter((review) => review.estado === 'escalada').length
  if (pending === 0 && stuck === 0) return null

  return (
    <div
      role="status"
      className="shrink-0 border-b border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1 text-[10px] leading-snug text-(--color-warning)"
    >
      {pending > 0 && <p>{t(pending === 1 ? 'agentes.revisoes.pendentes.um' : 'agentes.revisoes.pendentes.varios', { total: pending })}</p>}
      {stuck > 0 && <p>{t(stuck === 1 ? 'agentes.revisoes.paradas.um' : 'agentes.revisoes.paradas.varios', { total: stuck })}</p>}
    </div>
  )
}
