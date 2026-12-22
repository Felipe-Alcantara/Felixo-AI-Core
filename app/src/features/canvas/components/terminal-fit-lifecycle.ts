/**
 * O acoplamento entre o container do drawer e o `fit()` do xterm, extraído do
 * `useEffect` de `TerminalDrawer.tsx` para poder ser testado sem montar um
 * componente (este repositório não usa jsdom/`@testing-library/react`;
 * `vitest.config.ts` só roda `.ts`, nunca `.tsx` — ver `useExitAnimation`/
 * `exit-animation-controller.ts` para o mesmo padrão).
 *
 * Não é um risco de retroalimentação: `store.fit(sessionId)` lê o tamanho do
 * CONTAINER (que o CSS/flex de fora decide) e ajusta linhas/colunas do
 * terminal por dentro dele — nunca escreve de volta no tamanho do container
 * que o `ResizeObserver` observa. Esta extração existe para provar (e manter
 * provado) que anexar/desmontar não duplica observer nem deixa RAF/observer
 * pendente — os critérios de aceite de "Canvas — unificar medição geométrica"
 * sobre cleanup, aplicados a este ponto específico.
 */

import { janelaDe } from '../../shared/janelas/multijanela'

export type TerminalFitStore = {
  attach: (sessionId: string, container: HTMLElement) => void
  fit: (sessionId: string) => void
}

export type TerminalFitLifecycleDeps = {
  requestAnimationFrame?: (callback: FrameRequestCallback) => number
  cancelAnimationFrame?: (handle: number) => void
  ResizeObserverImpl?: typeof ResizeObserver
}

/**
 * Anexa o terminal ao container e mantém o `fit()` em dia enquanto o efeito
 * viver. Devolve a função de limpeza (cancela o RAF e desconecta o
 * observer) — chamar exatamente uma vez, no cleanup do `useEffect`.
 */
export function attachTerminalFitLifecycle(
  container: HTMLElement,
  store: TerminalFitStore,
  sessionId: string,
  deps: TerminalFitLifecycleDeps = {},
): () => void {
  // Quadro e observador são os da janela onde o container está, não os da principal.
  const janela = () => janelaDe(container) as Window & typeof globalThis
  const raf = deps.requestAnimationFrame ?? ((callback: FrameRequestCallback) => janela().requestAnimationFrame(callback))
  const cancelRaf = deps.cancelAnimationFrame ?? ((handle: number) => janela().cancelAnimationFrame(handle))
  const ResizeObserverImpl = deps.ResizeObserverImpl ?? janela().ResizeObserver ?? ResizeObserver
  store.attach(sessionId, container)
  store.fit(sessionId)

  const rafId = raf(() => store.fit(sessionId))

  // Re-fit sempre que a caixa de montagem se assenta (fim da animação de
  // abrir, redimensionamento da janela, mudança de largura do drawer). Sem
  // isto a última linha pode ficar cortada porque o primeiro fit rodou no
  // meio da animação, numa caixa menor.
  const observer = new ResizeObserverImpl(() => store.fit(sessionId))
  observer.observe(container)

  // O `fit()` não age com a largura da gaveta animando, e o último aviso do observador pode cair dentro da animação.
  const gaveta = container.closest?.('[data-felixo-terminal-drawer-collapsed]')
  const aoAssentarGaveta = (event: Event) => {
    if (event.target === gaveta && (event as TransitionEvent).propertyName === 'width') store.fit(sessionId)
  }
  gaveta?.addEventListener('transitionend', aoAssentarGaveta)

  // Outro monitor, outra escala: a linha do xterm muda de altura, mas a caixa segue com o mesmo tamanho em px de
  // CSS e o observador se cala. A consulta vale para uma escala só, por isso é refeita; o encaixe espera o quadro
  // para o xterm, que ouve a mesma mudança, já ter medido a letra de novo.
  const vista = container.ownerDocument?.defaultView
  let escala: MediaQueryList | undefined
  let rafDaEscala: number | undefined
  const acompanharEscala = () => {
    escala = vista?.matchMedia?.(`(resolution: ${vista.devicePixelRatio}dppx)`)
    escala?.addEventListener('change', aoMudarEscala, { once: true })
  }
  const aoMudarEscala = () => {
    rafDaEscala = raf(() => store.fit(sessionId))
    acompanharEscala()
  }
  acompanharEscala()

  let disposed = false
  return () => {
    if (disposed) return // idempotente: um segundo cleanup não desconecta de novo à toa
    disposed = true
    cancelRaf(rafId)
    observer.disconnect()
    gaveta?.removeEventListener('transitionend', aoAssentarGaveta)
    escala?.removeEventListener('change', aoMudarEscala)
    if (rafDaEscala !== undefined) cancelRaf(rafDaEscala)
  }
}
