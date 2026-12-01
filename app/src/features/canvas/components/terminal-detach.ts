import { abrirJanelaAuxiliar, acompanharJanela, clonarEstilos } from '../../shared/janelas/multijanela'
import { eAtalhoDeVoltar } from '../../shared/janelas/atalhos-de-janela'
import { esquecerJanela, esquecerJanelaDepois, lembrarJanela } from './detached-windows-memory'
import { attachTerminalFitLifecycle, type TerminalFitStore } from './terminal-fit-lifecycle'

/**
 * Terminal numa janela própria. O xterm vivo troca de hospedeiro com `moveTo`
 * (nunca `remove()`, que mataria o PTY): PID, histórico e digitação continuam
 * os mesmos. A janela é auxiliar (mesmo renderer), então não há `window.felixo`
 * nela: quem desenha é o renderer da principal.
 */

export type DetachStore = TerminalFitStore & {
  moveTo: (sessionId: string, container: HTMLElement) => boolean
  release: (sessionId: string) => void
}

/** `janela`: janela comum ao lado do app. `pip`: pequena, sempre no topo, visível com o app na bandeja. */
export type DetachMode = 'janela' | 'pip'

export type DetachedTerminal = {
  modo: DetachMode
  container: HTMLElement
  /** Lugar da barra (voltar, manter por cima) na janela; a PiP não tem. */
  barra: HTMLElement | null
  /** Move o terminal de volta para o painel e fecha a janela. */
  bringBack: () => void
  /** Refaz o encaixe na janela (depois de um Reiniciar, que troca o xterm). */
  rebind: () => void
  /** Fecha a janela sem mover o terminal (o painel foi desmontado). */
  discard: () => void
}

export type DetachOptions = {
  sessionId: string
  title: string
  modo?: DetachMode
  store: DetachStore
  /** Onde o terminal mora quando não está destacado (o encaixe do painel). */
  getHome: () => HTMLElement | null
  /** A janela foi fechada por fora (X da janela): o terminal já voltou ao painel. */
  onClosed: () => void
  /** Ctrl+Shift+W ou ⌘+W dentro da janela. */
  onReturnShortcut?: () => void
  open?: (id: string) => Window | null
}

const slug = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'terminal'

/**
 * O id da janela auxiliar deste terminal: o mesmo nome reaproveita a mesma janela.
 * O prefixo `pip-` é o que o processo principal lê para abrir pequena e sempre no topo.
 */
export const auxIdDoTerminal = (sessionId: string, modo: DetachMode = 'janela') =>
  `${modo === 'pip' ? 'pip' : 't'}-${slug(sessionId)}`

/** Quais terminais estão numa janela agora: o cartão mostra o selo "em janela". */
let abertos: ReadonlyMap<string, DetachMode> = new Map()
const ouvintes = new Set<() => void>()
export const terminaisEmJanela = () => abertos
export function assinarTerminaisEmJanela(ouvinte: () => void): () => void {
  ouvintes.add(ouvinte)
  return () => ouvintes.delete(ouvinte)
}
function marcarAberto(sessionId: string, modo: DetachMode | null): void {
  const novo = new Map(abertos)
  if (modo) novo.set(sessionId, modo)
  else novo.delete(sessionId)
  abertos = novo
  ouvintes.forEach((ouvinte) => ouvinte())
}

/** Abre a janela do terminal; devolve null se o processo principal negou. */
export function detachTerminal({
  sessionId,
  title,
  modo = 'janela',
  store,
  getHome,
  onClosed,
  onReturnShortcut,
  open = abrirJanelaAuxiliar,
}: DetachOptions): DetachedTerminal | null {
  const win = open(auxIdDoTerminal(sessionId, modo))
  if (!win) return null

  const doc = win.document
  doc.title = modo === 'pip' ? `${title} — picture-in-picture` : `${title} — Felixo AI Core`
  doc.body.style.cssText = 'margin:0;overflow:hidden;background:#0a0a0a;display:flex;flex-direction:column;height:100vh'
  const stopStyles = clonarEstilos(document, doc)
  const barra = modo === 'pip' ? null : doc.createElement('div')
  if (barra) doc.body.appendChild(barra)

  const container = doc.createElement('div')
  container.setAttribute('data-felixo-terminal-mount', '')
  container.style.cssText = `box-sizing:border-box;flex:1;min-height:0;width:100vw;padding:${modo === 'pip' ? '2px' : '4px 4px 8px'}`
  doc.body.appendChild(container)

  // O encaixe usa o rAF e o ResizeObserver da janela onde o terminal está.
  const stopFit = attachTerminalFitLifecycle(container, store, sessionId, {
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserverImpl: (win as Window & { ResizeObserver: typeof ResizeObserver }).ResizeObserver,
  })

  const soltarJanela = acompanharJanela(win)
  // O Ctrl+W continua sendo do shell; quem volta é ⌘+W ou Ctrl+Shift+W.
  const aoTeclar = (event: KeyboardEvent) => {
    if (!eAtalhoDeVoltar(event, { terminal: true })) return
    event.preventDefault()
    event.stopPropagation()
    onReturnShortcut?.()
  }
  doc.addEventListener('keydown', aoTeclar, true)

  let finished = false
  // O xterm sai da janela sempre, com ou sem painel esperando por ele.
  const sendHome = () => {
    const home = getHome()
    if (home) store.moveTo(sessionId, home)
    else store.release(sessionId)
  }
  const finish = () => {
    if (finished) return false
    finished = true
    win.removeEventListener('pagehide', onGone)
    doc.removeEventListener('keydown', aoTeclar, true)
    soltarJanela()
    marcarAberto(sessionId, null)
    stopFit()
    stopStyles()
    return true
  }
  // `pagehide` ainda vê o documento vivo: dá tempo de tirar o xterm de lá.
  function onGone() {
    if (!finish()) return
    sendHome()
    // Pode ser o app saindo: ver `ESPERA_PARA_ESQUECER_MS`.
    esquecerJanelaDepois(sessionId)
    onClosed()
  }
  win.addEventListener('pagehide', onGone)
  lembrarJanela(sessionId, modo)
  marcarAberto(sessionId, modo)

  return {
    modo,
    container,
    barra,
    bringBack() {
      if (!finish()) return
      sendHome()
      esquecerJanela(sessionId)
      win.close()
    },
    rebind() {
      if (finished) return
      store.moveTo(sessionId, container)
      store.fit(sessionId)
    },
    discard() {
      if (!finish()) return
      store.release(sessionId)
      esquecerJanela(sessionId)
      win.close()
    },
  }
}
