import { createElement, Fragment, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { abrirJanelaAuxiliar, acompanharJanela, clonarEstilos } from '../../shared/janelas/multijanela'
import { eAtalhoDeVoltar } from '../../shared/janelas/atalhos-de-janela'
import { BarraDestacada } from '../../shared/janelas/BarraDestacada'
import { AvisoDePergunta } from './AvisoDePergunta'
import {
  esquecerJanela,
  esquecerJanelaDepois,
  lembrarJanela,
  marcarPorCimaDoTerminal,
  porCimaDoTerminal,
} from './detached-windows-memory'
import { attachTerminalFitLifecycle, type TerminalFitStore } from './terminal-fit-lifecycle'

/**
 * Terminal numa janela própria. O xterm vivo troca de hospedeiro com `moveTo`
 * (nunca `remove()`, que mataria o PTY): PID, histórico e digitação continuam
 * os mesmos. A janela é auxiliar (mesmo renderer), então não há `window.felixo`
 * nela: quem desenha é o renderer da principal.
 *
 * A janela vive enquanto o agente vive, não enquanto o painel da gaveta: fechar
 * a gaveta, dar zoom em outro painel ou trocar o agente do painel só a deixa sem
 * casa (`soltar`). Ela fecha pelo X, pelo Voltar ou quando a sessão acaba.
 */

export type DetachStore = TerminalFitStore & {
  moveTo: (sessionId: string, container: HTMLElement) => boolean
  release: (sessionId: string) => void
  focus?: (sessionId: string) => void
  /** Com os dois, a janela acompanha o Reiniciar e fecha sozinha quando a sessão some. */
  subscribeAll?: (listener: () => void) => () => void
  getSnapshot?: (sessionId: string) => { generation?: number } | undefined
}

/** `janela`: janela comum ao lado do app. `pip`: pequena, sempre no topo, visível com o app na bandeja. */
export type DetachMode = 'janela' | 'pip'

/** O painel da gaveta que mostra este agente: para onde o terminal volta. */
export type CasaDoTerminal = {
  getHome: () => HTMLElement | null
  /** A janela fechou (X, Voltar ou sessão encerrada): o terminal já voltou ao painel ou ficou solto. */
  onClosed: () => void
}

export type DetachedTerminal = {
  modo: DetachMode
  container: HTMLElement
  /** Lugar da barra (voltar, manter por cima) na janela; a PiP não tem. */
  barra: HTMLElement | null
  /** Move o terminal de volta para o painel e fecha a janela. */
  bringBack: () => void
  /** Refaz o encaixe na janela (depois de um Reiniciar, que troca o xterm). */
  rebind: () => void
  /** Fecha a janela sem casa para o terminal (a sessão acabou). */
  discard: () => void
  /** Um painel (de novo) mostra este agente: ele vira a casa do terminal. */
  adotar: (casa: CasaDoTerminal) => void
  /** O painel saiu: a janela continua, e o terminal fica nela. */
  soltar: () => void
}

export type DetachOptions = CasaDoTerminal & {
  sessionId: string
  title: string
  modo?: DetachMode
  store: DetachStore
  /** Pasta do agente: o aviso de pergunta da barra casa por ela. */
  cwd?: string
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

/** As janelas abertas, por sessão: o painel que volta a mostrar o agente adota a dele. */
const janelas = new Map<string, DetachedTerminal>()
export const janelaDoTerminal = (sessionId: string): DetachedTerminal | null => janelas.get(sessionId) ?? null
/** O bloco foi apagado: a janela fecha, com o xterm fora dela antes. */
export const fecharJanelaDoTerminal = (sessionId: string): void => janelas.get(sessionId)?.discard()

const SEM_CASA: CasaDoTerminal = { getHome: () => null, onClosed: () => {} }

function BarraDoTerminal({ auxId, sessionId, cwd, voltar }: { auxId: string; sessionId: string; cwd?: string; voltar: () => void }) {
  const [porCima, setPorCima] = useState(() => porCimaDoTerminal(sessionId))
  return createElement(
    Fragment,
    null,
    createElement(BarraDestacada, {
      auxId,
      porCima,
      onPorCima: (valor: boolean) => {
        setPorCima(valor)
        marcarPorCimaDoTerminal(sessionId, valor)
      },
      onVoltar: voltar,
      atalho: 'Ctrl+Shift+W ou ⌘+W',
    }),
    createElement(AvisoDePergunta, { cwd }),
  )
}

/** Abre a janela do terminal; devolve null se o processo principal negou. */
export function detachTerminal({
  sessionId,
  title,
  modo = 'janela',
  store,
  cwd,
  getHome,
  onClosed,
  open = abrirJanelaAuxiliar,
}: DetachOptions): DetachedTerminal | null {
  const auxId = auxIdDoTerminal(sessionId, modo)
  const win = open(auxId)
  if (!win) return null
  let casa: CasaDoTerminal = { getHome, onClosed }

  const doc = win.document
  doc.title = modo === 'pip' ? `${title} — picture-in-picture` : `${title} — Felixo AI Core`
  doc.body.style.cssText = 'margin:0;overflow:hidden;background:var(--f-terminal-screen,#0a0a0a);display:flex;flex-direction:column;height:100vh'
  const stopStyles = clonarEstilos(document, doc)
  const barra = modo === 'pip' ? null : doc.createElement('div')
  if (barra) doc.body.appendChild(barra)

  const container = doc.createElement('div')
  container.setAttribute('data-felixo-terminal-mount', '')
  // `content-box`: o encaixe do xterm lê a altura calculada; com a margem dentro dela, sobrava uma linha cortada.
  container.style.cssText = `box-sizing:content-box;flex:1;min-height:0;min-width:0;padding:${modo === 'pip' ? '2px' : '4px 4px 8px'}`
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
    voltarDaJanela()
  }
  doc.addEventListener('keydown', aoTeclar, true)

  let finished = false
  // O xterm sai da janela sempre, com ou sem painel esperando por ele.
  const sendHome = () => {
    const home = casa.getHome()
    if (home) store.moveTo(sessionId, home)
    else store.release(sessionId)
  }
  // Reiniciar troca o xterm sob o mesmo id (a janela recebe o novo); sessão encerrada fecha a janela.
  let geracao = store.getSnapshot?.(sessionId)?.generation
  const pararDeOuvir =
    store.subscribeAll && store.getSnapshot
      ? store.subscribeAll(() => {
          // Depois da tarefa: o Reiniciar tira e recria a sessão na mesma chamada.
          queueMicrotask(() => {
            if (finished) return
            const snapshot = store.getSnapshot?.(sessionId)
            if (!snapshot) handle.discard()
            else if (snapshot.generation !== geracao) {
              geracao = snapshot.generation
              handle.rebind()
            }
          })
        })
      : () => {}
  const raizDaBarra = barra ? createRoot(barra) : null
  const finish = () => {
    if (finished) return false
    finished = true
    win.removeEventListener('pagehide', onGone)
    doc.removeEventListener('keydown', aoTeclar, true)
    pararDeOuvir()
    soltarJanela()
    marcarAberto(sessionId, null)
    if (janelas.get(sessionId) === handle) janelas.delete(sessionId)
    stopFit()
    stopStyles()
    // Fora da fase de commit: quem fecha pode estar no meio de um efeito do React.
    queueMicrotask(() => raizDaBarra?.unmount())
    return true
  }
  // `pagehide` ainda vê o documento vivo: dá tempo de tirar o xterm de lá.
  function onGone() {
    if (!finish()) return
    sendHome()
    // Pode ser o app saindo: ver `ESPERA_PARA_ESQUECER_MS`.
    esquecerJanelaDepois(sessionId)
    casa.onClosed()
  }
  win.addEventListener('pagehide', onGone)
  lembrarJanela(sessionId, modo)
  marcarAberto(sessionId, modo)

  const handle: DetachedTerminal = {
    modo,
    container,
    barra,
    bringBack() {
      if (!finish()) return
      sendHome()
      esquecerJanela(sessionId)
      win.close()
      casa.onClosed()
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
      casa.onClosed()
    },
    adotar(nova) {
      casa = nova
    },
    soltar() {
      casa = SEM_CASA
    },
  }
  // Pela barra ou pelo atalho, dentro da janela: o terminal volta e a principal vem para a frente.
  function voltarDaJanela() {
    handle.bringBack()
    void window.felixo?.auxWindows?.showMain()
  }
  janelas.set(sessionId, handle)
  raizDaBarra?.render(createElement(BarraDoTerminal, { auxId, sessionId, cwd, voltar: voltarDaJanela }))

  // A janela nasce com o foco do sistema; sem isto o teclado caía no corpo vazio até um clique.
  win.focus()
  store.focus?.(sessionId)
  return handle
}
