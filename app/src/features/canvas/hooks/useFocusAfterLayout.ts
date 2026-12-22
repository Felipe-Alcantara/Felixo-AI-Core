import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/** Quadros seguidos com a mesma largura para o canvas contar como parado. */
const STABLE_FRAMES = 3

/**
 * `focusNode` para quem pode abrir a gaveta no mesmo clique. Ela encolhe o
 * canvas, com animação de largura: centralizar na hora usaria a área de antes
 * e deixaria o bloco fora do centro. O pedido espera a largura parar; um
 * pedido novo substitui o anterior.
 */
export function useFocusAfterLayout(
  containerRef: RefObject<HTMLElement | null>,
  focusNode: (nodeId: string) => void,
): (nodeId: string) => void {
  const [request, setRequest] = useState<{ nodeId: string } | null>(null)
  // Sempre o `focusNode` da última renderização: o da hora do clique ainda tem a área sem a gaveta.
  const focusNodeRef = useRef(focusNode)
  useEffect(() => {
    focusNodeRef.current = focusNode
  })

  useEffect(() => {
    if (!request) return
    let lastWidth: number | undefined
    let stableFrames = 0
    let frame = 0
    const check = () => {
      const width = containerRef.current?.getBoundingClientRect().width
      stableFrames = width === lastWidth ? stableFrames + 1 : 1
      lastWidth = width
      if (stableFrames >= STABLE_FRAMES) {
        focusNodeRef.current(request.nodeId)
        return
      }
      frame = window.requestAnimationFrame(check)
    }
    frame = window.requestAnimationFrame(check)
    return () => window.cancelAnimationFrame(frame)
  }, [containerRef, request])

  return useCallback((nodeId: string) => setRequest({ nodeId }), [])
}
