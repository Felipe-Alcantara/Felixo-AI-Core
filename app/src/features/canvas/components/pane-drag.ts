/** Arrasto de um painel da gaveta pelo cabeçalho. */
export const PANE_DRAG_TYPE = 'application/x-felixo-pane'

/** Onde um painel arrastado cai sobre outro: numa borda (divide para aquele lado) ou no meio (troca os dois). */
export type PaneDropZone = 'left' | 'right' | 'top' | 'bottom' | 'center'

/** Faixa de cada borda, em fração do painel. No meio sobra a área de trocar. */
const BORDA = 0.25

/** A zona sob o ponteiro. No canto vence a borda mais próxima, em proporção do painel. */
export function paneDropZone(
  rect: { left: number; top: number; width: number; height: number },
  point: { clientX: number; clientY: number },
): PaneDropZone {
  if (rect.width <= 0 || rect.height <= 0) return 'center'
  const x = (point.clientX - rect.left) / rect.width
  const y = (point.clientY - rect.top) / rect.height
  const distancias: [PaneDropZone, number][] = [
    ['left', x],
    ['right', 1 - x],
    ['top', y],
    ['bottom', 1 - y],
  ]
  const [lado, distancia] = distancias.reduce((perto, item) => (item[1] < perto[1] ? item : perto))
  return distancia < BORDA ? lado : 'center'
}

/**
 * O arrasto terminou fora da janela do app? É o gesto de desencaixar. Um
 * cancelamento (Esc) termina dentro ou em (0, 0), que conta como dentro.
 */
export function droppedOutside(
  point: { clientX: number; clientY: number },
  view: { innerWidth: number; innerHeight: number },
): boolean {
  return point.clientX < 0 || point.clientY < 0 || point.clientX > view.innerWidth || point.clientY > view.innerHeight
}
