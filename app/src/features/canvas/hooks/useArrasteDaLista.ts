import { useCallback, useState, type DragEvent, type MutableRefObject } from 'react'
import { PANE_DRAG_TYPE, type PaneDropZone } from '../components/pane-drag'
import { MAX_DRAWER_PANES, type DrawerPanes, type DrawerPanesAction } from '../components/terminal-drawer-panes'
import type { MosaicRect } from '../components/terminal-mosaic'

type Abrir = (nodeId: string, options?: { sideBySide?: boolean; beside?: string; area?: MosaicRect; replace?: string }) => void

/**
 * O que se arrasta pelo nome na lista Elementos: a gaveta (ou o canvas, com ela
 * fechada) recebe o que for solto.
 */
export function useArrasteDaLista({
  drawerPanesRef,
  drawerAberta,
  openTerminal,
  commitDrawerPanes,
}: {
  drawerPanesRef: MutableRefObject<DrawerPanes | null>
  drawerAberta: boolean
  openTerminal: Abrir
  commitDrawerPanes: (action: DrawerPanesAction) => void
}) {
  const [listDrag, setListDrag] = useState<string | null>(null)

  const dropNodeOnDrawer = useCallback(
    (nodeId: string, target: string, zone: PaneDropZone, outer: boolean, area: MosaicRect) => {
      const cheia = (drawerPanesRef.current?.panes.length ?? 0) >= MAX_DRAWER_PANES
      // No meio do painel (ou sem lugar para mais um), o bloco ocupa o lugar dele.
      if (zone === 'center' || cheia) return openTerminal(nodeId, { replace: target })
      openTerminal(nodeId, { sideBySide: true, beside: target, area })
      commitDrawerPanes({ type: 'move', id: nodeId, target: outer ? null : target, side: zone, area })
    },
    [commitDrawerPanes, drawerPanesRef, openTerminal],
  )

  // Com a gaveta fechada, soltar no canvas um bloco da lista o abre nela; o próximo já divide.
  const aceita = (event: DragEvent) =>
    listDrag !== null && !drawerAberta && event.dataTransfer.types.includes(PANE_DRAG_TYPE)
  const canvasDragProps = {
    onDragOver: (event: DragEvent) => {
      if (!aceita(event)) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'move'
    },
    onDrop: (event: DragEvent) => {
      if (!aceita(event) || listDrag === null) return
      event.preventDefault()
      openTerminal(listDrag)
      setListDrag(null)
    },
  }

  return { listDrag, setListDrag, dropNodeOnDrawer, canvasDragProps }
}
