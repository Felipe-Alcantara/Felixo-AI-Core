/** Ajudas de DOM do container que hospeda o xterm. */

/**
 * `instanceof Element` falha para um nó de outra janela (cada janela tem o seu
 * `Element`): o xterm movido para uma auxiliar entrega nós que a principal não reconhece.
 */
export function isElementNode(node: EventTarget | null): node is Element {
  return (node as Node | null)?.nodeType === 1
}

/**
 * Tira do container de montagem tudo que não for `keep` (o xterm a mostrar).
 * O container é só dos terminais: a gaveta o reaproveita entre blocos, e um
 * xterm que ficasse ali continuaria recebendo cliques e teclas.
 */
export function clearTerminalContainer(container: HTMLElement, keep?: Element | null): void {
  for (const child of Array.from(container.children)) {
    if (child !== keep) {
      container.removeChild(child)
    }
  }
}

/**
 * Gaveta recolhida, ou com a largura ainda animando: a caixa do terminal tem poucas colunas, e encaixar nela apara a
 * linha que estava sendo digitada. O `transitionend` da gaveta (`terminal-fit-lifecycle.ts`) refaz o encaixe.
 */
export function isInNarrowDrawer(element: HTMLElement): boolean {
  const drawer = element.closest?.<HTMLElement>('[data-felixo-terminal-drawer-collapsed]')
  if (!drawer) return false
  return (
    drawer.dataset.felixoTerminalDrawerCollapsed === 'true' ||
    Boolean(drawer.getAnimations?.().some((animation) => (animation as CSSTransition).transitionProperty === 'width'))
  )
}
