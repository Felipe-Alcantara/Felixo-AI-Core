import { useRef, useState } from 'react'
import { ListChecks } from 'lucide-react'

import { useAgentReviews } from '../hooks/useAgentReviews'
import type { CanvasAgentReview } from '../types'

const STATE_LABEL: Record<CanvasAgentReview['estado'], string> = {
  pendente: 'Esperando o checador',
  recusada: 'Recusada, o produtor precisa reenviar',
  escalada: 'Parada, espera você',
  reaberta: 'Liberada por você: peça ao produtor para enviar de novo',
}

const FAILURE = 'Não foi possível liberar a revisão.'

/**
 * Revisões produtor × checador em aberto e recusadas. Depois do limite de
 * recusas, é aqui (e só aqui) que a pessoa libera uma nova rodada.
 */
export function AgentReviewsPanel() {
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
      if (!result?.ok) return setError({ id, message: result?.message ?? FAILURE })
      // O botão some junto com o estado: sem isto o foco cai no canvas, e o Delete apaga blocos.
      toggleRef.current?.focus()
      setReviews(result.reviews ?? [])
    } catch {
      setError({ id, message: FAILURE })
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section
      aria-label="Revisões dos agentes"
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
          {reviews.length === 1 ? '1 revisão de agente' : `${reviews.length} revisões de agentes`}
        </span>
        {waiting > 0 && <span className="ml-auto text-[11px] text-(--color-warning)">{waiting} esperando você</span>}
      </button>
      {open && (
        <ul className="flex max-h-[30vh] flex-col gap-3 overflow-y-auto border-t border-white/10 p-3">
          {reviews.map((review) => (
            <li key={review.id} className="flex flex-col gap-1">
              <p className="break-all text-sm font-medium" title={review.arquivo}>
                {review.nome}
              </p>
              <p className="text-[11px] opacity-70">
                {STATE_LABEL[review.estado]} · rodada {review.rodada}
                {review.papel ? ` · de ${review.papel}` : ''}
              </p>
              {review.motivo && <p className="whitespace-pre-wrap text-xs opacity-70">Motivo: {review.motivo}</p>}
              {review.estado === 'escalada' && (
                // `aria-disabled`, não `disabled`: o botão focado que some do foco manda o Delete ao canvas.
                <button
                  type="button"
                  aria-disabled={busyId !== null}
                  onClick={() => void release(review.id)}
                  className="felixo-btn self-start rounded-sm border border-emerald-400/40 bg-emerald-400/10 px-3 py-1.5 text-xs hover:bg-emerald-400/20 aria-disabled:opacity-50"
                >
                  Liberar nova rodada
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
    </section>
  )
}

/** Faixa no cartão do bloco checador: o que está parado no pareamento. */
export function CheckerReviewNotice() {
  const [reviews] = useAgentReviews()
  const pending = reviews.filter((review) => review.estado === 'pendente').length
  const stuck = reviews.filter((review) => review.estado === 'escalada').length
  if (pending === 0 && stuck === 0) return null

  return (
    <div
      role="status"
      className="shrink-0 border-b border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-2 py-1 text-[10px] leading-snug text-(--color-warning)"
    >
      {pending > 0 && <p>{pending === 1 ? '1 revisão esperando o checador.' : `${pending} revisões esperando o checador.`}</p>}
      {stuck > 0 && <p>{stuck === 1 ? '1 revisão parada' : `${stuck} revisões paradas`}: libere no painel de revisões.</p>}
    </div>
  )
}
