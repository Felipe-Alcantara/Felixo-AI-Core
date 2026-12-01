/** Arrasto de um painel da gaveta pelo cabeçalho. */
export const PANE_DRAG_TYPE = 'application/x-felixo-pane'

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
