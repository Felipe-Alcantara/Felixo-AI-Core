// Rede de segurança contra laço de layout: uma largura que vai e volta sem parar.
//
// Só registra; nunca trava nem reverte o valor. O aviso do `ResizeObserver`
// (`renderer-error-reporting.ts`) não vê um laço que passa só por efeitos do React.

import type { QaLogEntryInput } from '../../shared/types/qa-log'

const WINDOW_MS = 1_000
/** Um laço a 30 quadros por segundo dá 30; a mão sacudindo o mouse fica abaixo de 10. */
const INVERSIONS_PER_WINDOW = 20
const NOTICE_INTERVAL_MS = 10_000

type Source = { value: number; direction: number; inversions: number[]; noticedAt: number }

export function createLayoutLoopDetector(now: () => number = () => performance.now()) {
  const sources = new Map<string, Source>()

  return {
    /** Recebe o valor já consolidado de uma fonte; devolve a entrada de log quando há laço. */
    record(name: string, value: number): QaLogEntryInput | null {
      const source = sources.get(name)
      if (!source) {
        sources.set(name, { value, direction: 0, inversions: [], noticedAt: Number.NEGATIVE_INFINITY })
        return null
      }
      if (value === source.value) return null

      const t = now()
      const previous = source.value
      const direction = Math.sign(value - previous)
      if (source.direction && direction !== source.direction) {
        source.inversions.push(t)
        if (source.inversions.length > INVERSIONS_PER_WINDOW) source.inversions.shift()
      }
      source.value = value
      source.direction = direction

      const looping = source.inversions.length === INVERSIONS_PER_WINDOW && t - source.inversions[0] < WINDOW_MS
      if (!looping || t - source.noticedAt < NOTICE_INTERVAL_MS) return null

      source.noticedAt = t
      return {
        level: 'warn',
        scope: 'canvas:layout-loop',
        message: 'Uma medida do layout está indo e voltando sem parar: possível laço entre superfícies.',
        details: { fonte: name, valores: [previous, value] },
      }
    },
  }
}
