import { useEffect, useMemo, useSyncExternalStore, type RefObject } from 'react'
import { isContinuousEnabled, registerContinuousWindow, subscribeContinuous, type ContinuousWindow } from '../services/canvas-continuous'
import { MAIN_VIEW_ID, screenNumberOf } from '../services/canvas-screens'
import type { FlowPositionMapper } from './useSafeViewport'

/**
 * A principal no modo contínuo: entra no plano das telas e devolve as opções do
 * React Flow. Com o canvas atravessando as telas, a borda da janela não é a
 * borda do canvas, e arrastar até ela não pode rolar a vista.
 */
export function useContinuousCanvas(
  containerRef: RefObject<HTMLElement | null>,
  instanceRef: RefObject<FlowPositionMapper | null>,
  usableArea: ContinuousWindow['usableArea'],
  surfaces: readonly { id: string }[],
) {
  useEffect(
    () =>
      registerContinuousWindow(MAIN_VIEW_ID, {
        layoutKey: MAIN_VIEW_ID,
        container: () => containerRef.current,
        usableArea,
        view: () => instanceRef.current?.getViewport?.() ?? null,
        setView: (view) => void instanceRef.current?.setViewport?.(view),
      }),
    [containerRef, instanceRef, usableArea],
  )
  const enabled = useSyncExternalStore(subscribeContinuous, isContinuousEnabled)
  const autoPan = !(enabled && surfaces.some((item) => screenNumberOf(item.id) !== null))
  return useMemo(() => ({ autoPanOnNodeDrag: autoPan, autoPanOnConnect: autoPan, autoPanOnSelection: autoPan }), [autoPan])
}
