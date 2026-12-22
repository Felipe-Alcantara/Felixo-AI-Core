import { useEffect, useState } from 'react'

import type { CanvasAgentReview } from '../types'

/** Revisões produtor × checador em aberto, atualizadas quando a pasta delas muda. */
export function useAgentReviews() {
  const [reviews, setReviews] = useState<CanvasAgentReview[]>([])

  useEffect(() => {
    let alive = true
    void window.felixo?.canvas
      ?.listReviews?.()
      .then((result) => {
        if (alive && result?.ok) setReviews(result.reviews ?? [])
      })
      // Sem a lista o painel só não aparece agora; o evento traz a próxima.
      .catch(() => {})
    const stop = window.felixo?.canvas?.onReviews?.((data) => setReviews(data.reviews ?? []))
    return () => {
      alive = false
      stop?.()
    }
  }, [])

  return [reviews, setReviews] as const
}
