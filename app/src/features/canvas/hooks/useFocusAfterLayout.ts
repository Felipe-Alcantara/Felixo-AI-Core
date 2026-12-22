import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'

/** Quadros seguidos com a mesma largura para o canvas contar como parado. */
const STABLE_FRAMES = 3
/** Quadros à espera da gaveta (~1 s). Gaveta noutra janela não ocupa o canvas: depois disso, centraliza. */
const QUADROS_SEM_LARGURA = 60

const gavetaAnimando = () => (document.querySelector('[data-canvas-terminal-drawer]')?.getAnimations?.().length ?? 0) > 0

/**
 * `focusNode` para quem pode abrir a gaveta no mesmo clique. Ela encolhe o
 * canvas, com animação de largura: centralizar na hora usaria a área de antes
 * e deixaria o bloco fora do centro. O pedido espera a largura parar; um
 * pedido novo substitui o anterior.
 *
 * `gavetaSemLargura`: a gaveta está aberta e ainda não ocupou o canvas. Ela monta com largura zero, e a animação só
 * parte quando o navegador apresenta o primeiro quadro: numa máquina lenta a largura inicial durava os três quadros
 * e passava por parada. Por isso a contagem também espera a gaveta não ter animação em curso.
 */
export function useFocusAfterLayout(
  containerRef: RefObject<HTMLElement | null>,
  focusNode: (nodeId: string) => void,
  gavetaSemLargura = false,
): (nodeId: string) => void {
  const [request, setRequest] = useState<{ nodeId: string } | null>(null)
  // Sempre o `focusNode` da última renderização: o da hora do clique ainda tem a área sem a gaveta.
  const focusNodeRef = useRef(focusNode)
  const gavetaSemLarguraRef = useRef(gavetaSemLargura)
  useEffect(() => {
    focusNodeRef.current = focusNode
    gavetaSemLarguraRef.current = gavetaSemLargura
  })

  useEffect(() => {
    if (!request) return
    let lastWidth: number | undefined
    let stableFrames = 0
    let frame = 0
    let esperas = 0
    const check = () => {
      const width = containerRef.current?.getBoundingClientRect().width
      const esperando = (gavetaSemLarguraRef.current || gavetaAnimando()) && (esperas += 1) <= QUADROS_SEM_LARGURA
      stableFrames = width === lastWidth && !esperando ? stableFrames + 1 : 1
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
