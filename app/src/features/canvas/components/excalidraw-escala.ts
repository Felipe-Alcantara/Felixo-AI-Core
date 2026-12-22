/**
 * O React Flow desenha o bloco dentro de um `transform: scale(zoom)`, e o Excalidraw não sabe disso: mede a si
 * mesmo com `getBoundingClientRect` (já encolhido) e lê o ponteiro como se a escala fosse 1. Com o canvas
 * afastado, a área desenhável cobria só um pedaço do bloco e o traço nascia longe do ponteiro.
 *
 * Aqui ele passa a medir o tamanho de layout, e o ponteiro chega nas mesmas medidas.
 */
const EVENTOS = ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'dblclick', 'contextmenu', 'wheel', 'drop'] as const

/** `reposicionar`: o Excalidraw só relê onde está em rolagem e redimensionamento; arrastar o canvas não conta. */
export function corrigirEscalaDoExcalidraw(area: HTMLElement, reposicionar: () => void): () => void {
  const documento = area.ownerDocument
  const naTela = (elemento: Element) => Element.prototype.getBoundingClientRect.call(elemento)
  let raiz: HTMLElement | null = null
  let emGesto = false

  // O editor monta depois do idioma carregar: espera a raiz dele aparecer.
  const procurar = () => {
    const achada = area.querySelector<HTMLElement>('.excalidraw-container')
    if (!achada) return
    observador.disconnect()
    raiz = achada
    achada.getBoundingClientRect = () => {
      const { left, top } = naTela(achada)
      const { offsetWidth: width, offsetHeight: height } = achada
      return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height, toJSON: () => ({}) }
    }
  }
  const observador = new MutationObserver(procurar)
  observador.observe(area, { childList: true, subtree: true })
  procurar()

  const converter = (event: Event) => {
    // Um traço começado dentro segue valendo quando o ponteiro sai.
    if (!raiz || (!emGesto && !raiz.contains(event.target as Node))) return
    if (event.type === 'pointerdown') {
      emGesto = true
      reposicionar()
    } else if (event.type === 'pointerup' || event.type === 'pointercancel') emGesto = false
    const { left, top, width } = naTela(raiz)
    const escala = raiz.offsetWidth ? width / raiz.offsetWidth : 1
    if (!escala || Math.abs(escala - 1) < 0.001) return
    const { clientX, clientY } = event as MouseEvent
    Object.defineProperties(event, {
      clientX: { configurable: true, value: left + (clientX - left) / escala },
      clientY: { configurable: true, value: top + (clientY - top) / escala },
    })
  }
  // No documento e na captura: antes dos manipuladores do React e dos da janela que o editor liga.
  for (const tipo of EVENTOS) documento.addEventListener(tipo, converter, true)
  return () => {
    observador.disconnect()
    for (const tipo of EVENTOS) documento.removeEventListener(tipo, converter, true)
  }
}
