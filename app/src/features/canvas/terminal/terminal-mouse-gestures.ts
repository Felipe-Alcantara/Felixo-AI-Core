import type { Terminal } from '@xterm/xterm'
import type { LinkChooserAnchor } from '../../shared/links/link-chooser-store'
import { isElementNode } from './terminal-container'
import { isAllowedTerminalExternalLink, isTerminalLinkGesture } from './terminal-external-link'
import {
  buildForcedSelectionEventInit,
  buildReplayEventInit,
  exceedsDragThreshold,
  isMacPlatform,
  neighborCellClientX,
  shouldDeferMouseDown,
  xtermAlreadyForcesSelection,
  type PointerPosition,
} from './terminal-mouse-selection'

/** O que o gesto do mouse lê e anota na sessão do terminal. */
type MouseSession = {
  terminal: Terminal
  mouseSelectionBound: boolean
  hoveredLink?: string
  linkGestureOrigin?: PointerPosition
  offMouseSelection?: () => void
}

/**
 * Decide, por gesto, quem fica com o mouse: a CLI (clique) ou a seleção
 * (arrasto) — ver `terminal-mouse-selection.ts` para o porquê de a decisão
 * não poder sair no `mousedown`.
 *
 * A fase de captura garante que este listener roda antes dos `mousedown` do
 * próprio xterm.js, que estão presos ao mesmo elemento em fase de bolha
 * (`CoreBrowserTerminal` os registra em `element`, um para o relatório de
 * mouse e outro para a seleção). Retemos o evento, esperamos o gesto se
 * revelar e então redisparamos o que for o caso. Os sintéticos passam de novo
 * por aqui, mas `shouldDeferMouseDown` os deixa seguir (`isTrusted: false`).
 */
export function bindTerminalMouseGestures(session: MouseSession, openChooser: (url: string, anchor: LinkChooserAnchor) => void): void {
  const element = session.terminal.element

  if (!element || session.mouseSelectionBound) {
    return
  }

  session.mouseSelectionBound = true
  const isMac = isMacPlatform(window.navigator)

  // O `mousedown` retido, à espera de virar clique ou arrasto. Enquanto ele
  // existe, o gesto está indefinido e ninguém — nem a CLI, nem a seleção —
  // recebeu nada.
  let pendingDown: MouseEvent | null = null
  // O link da web em que o gesto retido começou: esse clique não vai à CLI.
  let pendingLink: string | undefined

  // O documento/janela onde o gesto começou: o xterm pode estar numa janela
  // auxiliar, e o `document` global é o da principal.
  let gestureDocument: Document | null = null
  const forget = (): void => {
    pendingDown = null
    const doc = gestureDocument ?? document
    doc.removeEventListener('mousemove', onDocumentMove, true)
    doc.removeEventListener('mouseup', onDocumentUp, true)
    ;(doc.defaultView ?? window).removeEventListener('blur', onWindowBlur)
  }

  // Andou o bastante: é arrasto. A seleção nasce ancorada em onde o gesto
  // COMEÇOU, não em onde o ponteiro está agora — senão os primeiros pixels
  // do arrasto ficariam de fora da seleção.
  function onDocumentMove(event: Event): void {
    const origin = pendingDown
    if (!origin || !exceedsDragThreshold(origin, event as MouseEvent)) {
      return
    }

    forget()
    redispatch(origin, 'mousedown', buildForcedSelectionEventInit(origin, isMac))
    // Se o ponteiro já saiu do elemento, o movimento original tem `document`
    // como alvo e o xterm.js não o verá. Reenviar o primeiro movimento ao
    // alvo do `mousedown` mantém a seleção ancorada e inicia o trecho que
    // ultrapassou o limiar.
    redispatch(origin, 'mousemove', buildReplayEventInit(event as MouseEvent))
  }

  // Soltou sem sair do lugar: é clique, e fora de um link a CLI precisa dele inteiro. O par
  // é devolvido na ordem original, sem modificador nenhum; o `mouseup` real
  // é engolido no lugar dele para o processo não receber duas soltas.
  function onDocumentUp(event: Event): void {
    const origin = pendingDown
    const up = event as MouseEvent
    if (!origin || up.button !== 0) {
      return
    }

    forget()
    event.preventDefault()
    event.stopImmediatePropagation()
    if (pendingLink) {
      // Com o mouse ligado, Claude Code e Codex abrem o link sozinhos ao receber o clique (o Codex, até o
      // simples). Quem decide é o menu do app; o clique simples só foca o terminal.
      session.terminal.focus()
      if (isTerminalLinkGesture(origin, isMac)) openChooser(pendingLink, { x: up.clientX, y: up.clientY })
      return
    }
    redispatch(origin, 'mousedown', buildReplayEventInit(origin))
    redispatch(origin, 'mouseup', buildReplayEventInit(up))
  }

  // A janela perdeu o foco no meio do gesto: não haverá `mouseup` para
  // fechá-lo. Descartar é melhor que deixar um gesto pendente que
  // transformaria o próximo movimento do ponteiro numa seleção fantasma.
  function onWindowBlur(): void {
    forget()
  }

  function redispatch(origin: MouseEvent, type: string, init: MouseEventInit): void {
    // Sem teste de classe: um terminal reiniciado numa janela auxiliar tem nós dela, que a principal não
    // reconhece como `EventTarget`, e o clique retido era descartado.
    origin.target?.dispatchEvent(new MouseEvent(type, init))
  }

  // Toque ou caneta: antes do `mousemove` que o Chromium sintetiza, move o
  // "mouse" para a célula vizinha, para o Linkifier do xterm consultar os
  // links na célula tocada mesmo que o mouse tenha parado nela por último
  // (ver `neighborCellClientX`). Capturado em `pointerdown`, que vem antes
  // dos eventos de mouse compatíveis.
  element.addEventListener(
    'pointerdown',
    (event) => {
      const pointer = event as PointerEvent
      const target = pointer.target
      if (pointer.pointerType === 'mouse' || !isElementNode(target) || target.closest('.xterm-hover')) {
        return
      }
      const screen = (element.querySelector('.xterm-screen') ?? element).getBoundingClientRect()
      if (screen.width === 0) return
      target.dispatchEvent(
        new MouseEvent('mousemove', {
          bubbles: true,
          clientX: neighborCellClientX(pointer.clientX, screen, session.terminal.cols),
          clientY: pointer.clientY,
        }),
      )
    },
    { capture: true },
  )

  element.addEventListener(
    'mousedown',
    (event) => {
      const mouseEvent = event as MouseEvent

      // Origem do gesto para o portão dos links (`linkEvents.activate`),
      // guardada antes de qualquer retenção e com ou sem mouse tracking: o
      // xterm ativa o link nos dois casos. O sintético que redisparamos
      // depois traz as coordenadas do original, então passar de novo por
      // aqui não muda o ponto.
      if (mouseEvent.button === 0) {
        session.linkGestureOrigin = { clientX: mouseEvent.clientX, clientY: mouseEvent.clientY }
      }

      const mouseTrackingActive = session.terminal.modes.mouseTrackingMode !== 'none'

      const link = session.hoveredLink
      const webLink =
        mouseTrackingActive && mouseEvent.button === 0 && link && isAllowedTerminalExternalLink(link) ? link : undefined
      // No macOS o Ctrl+clique não é retido (é o secundário, e o menu vem do `contextmenu`), mas
      // sobre um link também não pode chegar à CLI.
      if (webLink && isMac && mouseEvent.ctrlKey) {
        event.stopImmediatePropagation()
        return
      }

      if (
        !shouldDeferMouseDown(mouseEvent, mouseTrackingActive, isMac) ||
        xtermAlreadyForcesSelection(mouseEvent, isMac)
      ) {
        return
      }

      event.preventDefault()
      event.stopImmediatePropagation()

      pendingDown = mouseEvent
      pendingLink = webLink
      // No documento, e em captura: o gesto continua valendo se o ponteiro
      // sair do terminal, e a decisão precisa acontecer antes de qualquer
      // outro interessado no mesmo evento.
      const doc = (gestureDocument = element.ownerDocument ?? document)
      doc.addEventListener('mousemove', onDocumentMove, true)
      doc.addEventListener('mouseup', onDocumentUp, true)
      ;(doc.defaultView ?? window).addEventListener('blur', onWindowBlur)
    },
    { capture: true },
  )

  session.offMouseSelection = forget
}
