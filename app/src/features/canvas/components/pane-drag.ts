import type { MosaicSide } from './terminal-mosaic'

/** Arrasto de um painel da gaveta pelo cabeçalho. */
export const PANE_DRAG_TYPE = 'application/x-felixo-pane'

/** Marca o que se pega para arrastar para a gaveta (o nome na lista Elementos): pegar não é clicar fora dela. */
export const DRAG_SOURCE_ATTRIBUTE = 'data-felixo-drag-source'

/** Onde um painel arrastado cai sobre outro: numa borda (divide para aquele lado) ou no meio (troca os dois). */
export type PaneDropZone = 'left' | 'right' | 'top' | 'bottom' | 'center'

/** Faixa de cada borda, em fração do painel. No meio sobra a área de trocar. */
const BORDA = 0.25

/** Faixa em px junto à borda da gaveta inteira: solto ali, o painel atravessa a gaveta de fora a fora. */
const BORDA_DE_FORA = 16

/** A borda mais próxima de um ponto e a distância até ela, na unidade em que ele vier (fração ou px). */
function bordaMaisPerto(x: number, y: number, largura: number, altura: number): [MosaicSide, number] {
  const distancias: [MosaicSide, number][] = [
    ['left', x],
    ['right', largura - x],
    ['top', y],
    ['bottom', altura - y],
  ]
  return distancias.reduce((perto, item) => (item[1] < perto[1] ? item : perto))
}

/** A borda da gaveta inteira sob o ponteiro, se ele estiver encostado nela. */
export function outerDropSide(
  rect: { left: number; top: number; width: number; height: number },
  point: { clientX: number; clientY: number },
): MosaicSide | null {
  if (rect.width <= 0 || rect.height <= 0) return null
  const [lado, distancia] = bordaMaisPerto(point.clientX - rect.left, point.clientY - rect.top, rect.width, rect.height)
  return distancia < BORDA_DE_FORA ? lado : null
}

/** A zona sob o ponteiro. No canto vence a borda mais próxima, em proporção do painel. */
export function paneDropZone(
  rect: { left: number; top: number; width: number; height: number },
  point: { clientX: number; clientY: number },
): PaneDropZone {
  if (rect.width <= 0 || rect.height <= 0) return 'center'
  const [lado, distancia] = bordaMaisPerto((point.clientX - rect.left) / rect.width, (point.clientY - rect.top) / rect.height, 1, 1)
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
