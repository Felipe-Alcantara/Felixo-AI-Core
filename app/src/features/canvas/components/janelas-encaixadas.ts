/**
 * Quem está encaixado em qual painel vazio da mesa. A tela só guarda e manda o
 * estado inteiro ao processo principal (`window-dock:sync`), que encaixa, move,
 * minimiza e solta. Nada é gravado: o identificador da janela não sobrevive a
 * reabrir o app, e o painel volta vazio.
 */
import { useSyncExternalStore } from 'react'
import { DEFAULT_AGENT_SHORTCUTS } from '../services/canvas-shortcuts'

export type JanelaDoSistema = { id: string; title: string; app: string; unavailable?: string }
export type Retangulo = { x: number; y: number; width: number; height: number }
export type Encaixe = {
  janela?: JanelaDoSistema
  /** O programa não aceita ficar do tamanho do painel. */
  naoCabe?: boolean
  /** Por que o último encaixe deste painel não deu certo. */
  erro?: string
}

const encaixes = new Map<string, Encaixe>()
/** Onde cada painel com janela está; ausente é "minimizar". */
const lugares = new Map<string, Retangulo>()
const ouvintes = new Set<() => void>()
let atalho = DEFAULT_AGENT_SHORTCUTS['mesa-voltar']
let atalhoOcupado = false
let envio: number | undefined
let ligado = false

const assinar = (ouvinte: () => void) => {
  ouvintes.add(ouvinte)
  return () => void ouvintes.delete(ouvinte)
}
const avisar = () => ouvintes.forEach((ouvinte) => ouvinte())

function enviar(): void {
  envio = undefined
  const windows = [...encaixes].flatMap(([paneId, { janela }]) => (janela ? [{ id: janela.id, rect: lugares.get(paneId) ?? null }] : []))
  void window.felixo?.windowDock?.sync({ windows, shortcut: atalho }).then(({ shortcutOk }) => {
    if (atalhoOcupado === !shortcutOk) return
    atalhoOcupado = !shortcutOk
    avisar()
  })
}

/** Um envio por quadro, mesmo com vários painéis mudando juntos (timer: o quadro para na janela coberta). */
export function agendarEnvio(): void {
  envio ??= window.setTimeout(enviar, 16)
}

function ouvirOPrincipal(): void {
  if (ligado) return
  ligado = true
  window.felixo?.windowDock?.onEvent((event) => {
    // Só a imagem ao vivo usa: a encaixada é minimizada pelo processo principal.
    if (event.type === 'host-hidden') return
    for (const [paneId, encaixe] of encaixes) {
      if (encaixe.janela?.id !== event.id) continue
      if (event.type === 'size') encaixes.set(paneId, { ...encaixe, naoCabe: event.tooBig })
      else {
        lugares.delete(paneId)
        if (event.type === 'failed') encaixes.set(paneId, { erro: event.message })
        else encaixes.delete(paneId)
      }
    }
    avisar()
    agendarEnvio()
  })
}

export function encaixar(paneId: string, janela: JanelaDoSistema): void {
  ouvirOPrincipal()
  for (const [outro, encaixe] of encaixes) if (encaixe.janela?.id === janela.id) soltar(outro)
  encaixes.set(paneId, { janela })
  avisar()
  agendarEnvio()
}

export function soltar(paneId: string): void {
  lugares.delete(paneId)
  if (!encaixes.delete(paneId)) return
  avisar()
  agendarEnvio()
}

/** Painel fechado, preenchido por um bloco ou gaveta fechada: solta a janela. */
export function soltarAusentes(paneIds: readonly string[]): void {
  for (const paneId of [...encaixes.keys()]) if (!paneIds.includes(paneId)) soltar(paneId)
}

/** `null`: o painel não está à vista (fora da tela cheia, coberto, escondido pelo zoom). */
export function medirJanela(paneId: string, rect: Retangulo | null): void {
  const antes = lugares.get(paneId)
  if (!rect) {
    if (!lugares.delete(paneId)) return
  } else {
    if (antes && antes.x === rect.x && antes.y === rect.y && antes.width === rect.width && antes.height === rect.height) return
    lugares.set(paneId, rect)
  }
  agendarEnvio()
}

export function definirAtalhoDeVoltar(novo: string): void {
  if (novo === atalho) return
  atalho = novo
  if (encaixes.size > 0) agendarEnvio()
}

/** Os retângulos das janelas à vista, para os avisos saírem de cima delas. */
export const janelasAVista = (): Retangulo[] => [...lugares.values()]

let telaCheiaPedida = false
const gavetas = new Set<() => void>()

/** "Janela de outro programa", na seção Criar: a gaveta precisa abrir em tela cheia, onde o encaixe funciona. */
export function pedirTelaCheia(): void {
  telaCheiaPedida = true
  gavetas.forEach((conferir) => conferir())
}

/** Entrega o pedido uma vez só, à gaveta aberta ou à que abrir em seguida. */
export function aoPedirTelaCheia(atender: () => void): () => void {
  const conferir = () => {
    if (!telaCheiaPedida) return
    telaCheiaPedida = false
    atender()
  }
  gavetas.add(conferir)
  conferir()
  return () => void gavetas.delete(conferir)
}

export const useEncaixe = (paneId: string) => useSyncExternalStore(assinar, () => encaixes.get(paneId))
export const useAtalhoOcupado = () => useSyncExternalStore(assinar, () => atalhoOcupado)

const CANTOS = ['inferior-direito', 'inferior-esquerdo', 'superior-direito', 'superior-esquerdo'] as const
export type Canto = (typeof CANTOS)[number]

/** O primeiro canto da tela em que um aviso deste tamanho não passa por cima de nenhuma janela. */
export function cantoLivre(ocupados: readonly Retangulo[], aviso: { width: number; height: number }, tela: { width: number; height: number }): Canto | null {
  const margem = 16
  return (
    CANTOS.find((canto) => {
      const x = canto.endsWith('direito') ? tela.width - aviso.width - margem : margem
      const y = canto.startsWith('inferior') ? tela.height - aviso.height - margem : margem
      return ocupados.every((o) => x >= o.x + o.width || x + aviso.width <= o.x || y >= o.y + o.height || y + aviso.height <= o.y)
    }) ?? null
  )
}

const notificados = new WeakSet<Element>()

/**
 * Os avisos de baixo não podem ficar atrás de uma janela encaixada: a pilha vai
 * para um canto livre e, sem canto, cada aviso novo sai pelo sistema.
 */
export function posicionarAvisos(documento: Document): void {
  const pilha = documento.body.querySelector(':scope > .felixo-notice-stack')
  const ocupados = janelasAVista()
  let canto: Canto | null = null
  if (pilha?.childElementCount && ocupados.length > 0) {
    const caixa = pilha.getBoundingClientRect()
    canto = cantoLivre(ocupados, { width: caixa.width || 280, height: caixa.height || 120 }, { width: window.innerWidth, height: window.innerHeight })
    if (!canto) {
      for (const aviso of pilha.children) {
        if (notificados.has(aviso)) continue
        notificados.add(aviso)
        const texto = (aviso.querySelector('p') ?? aviso).textContent?.trim()
        if (texto) void window.felixo?.desktopAttention?.notify({ title: 'Felixo AI Core', body: texto, whileFocused: true })
      }
    }
  }
  // Com janela à vista a pilha vai para o canto calculado, acima da gaveta em tela cheia.
  if (canto) documento.body.dataset.felixoAvisos = canto
  else delete documento.body.dataset.felixoAvisos
}
