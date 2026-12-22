/**
 * Há algo do Felixo desenhado sobre um painel? Serve a quem fica por cima de
 * tudo e precisa sair da frente: a Página Web na camada do topo e a janela de
 * outro programa encaixada.
 */
import { FLOATING_LAYER_SELECTOR } from '../../shared/focus/floating-layer'

/** O que precisa aparecer por cima: menus e diálogos. */
export const CAMADAS_SEM_AVISOS = `[role=menu], [role=listbox], [role=dialog], [role=alertdialog], dialog[open], ${FLOATING_LAYER_SELECTOR}`
/** E os avisos de baixo, para quem não tem como tirá-los da frente. */
const CAMADAS = `${CAMADAS_SEM_AVISOS}, .felixo-notice-stack > *`

export function temCamadaPorCima(lugar: HTMLElement, conteudo: HTMLElement, camadas = CAMADAS): boolean {
  const documento = lugar.ownerDocument
  if (!documento.elementsFromPoint) return false
  const area = lugar.getBoundingClientRect()
  return [...documento.querySelectorAll<HTMLElement>(camadas)].some((camada) => {
    if (conteudo.contains(camada) || camada.contains(lugar)) return false
    const box = camada.getBoundingClientRect()
    const left = Math.max(area.left, box.left)
    const right = Math.min(area.right, box.right)
    const top = Math.max(area.top, box.top)
    const bottom = Math.min(area.bottom, box.bottom)
    if (right <= left || bottom <= top) return false
    const pilha = documento.elementsFromPoint((left + right) / 2, (top + bottom) / 2)
    const daCamada = pilha.findIndex((elemento) => camada.contains(elemento))
    const doLugar = pilha.findIndex((elemento) => lugar.contains(elemento))
    return daCamada >= 0 && (doLugar < 0 || daCamada < doLugar)
  })
}
