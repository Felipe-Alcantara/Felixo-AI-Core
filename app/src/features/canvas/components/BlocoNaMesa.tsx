/**
 * Faz um bloco do canvas poder ir para a mesa. O conteúdo é desenhado numa
 * caixa que só muda de lugar, sem remontar; o cartão continua no canvas dizendo
 * "Na mesa". A Página Web não pode mudar de lugar no DOM (o `<webview>`
 * recarregaria): ela fica onde está e sobe para a camada do topo, ancorada no
 * painel.
 */
import { memo, useEffect, useLayoutEffect, useRef, type ComponentType, type RefObject } from 'react'
import { useUpdateNodeInternals, type NodeProps, type NodeTypes } from '@xyflow/react'
import { FLOATING_LAYER_ATTRIBUTE, FLOATING_LAYER_SELECTOR } from '../../shared/focus/floating-layer'
import { useSuperficie } from '../../shared/janelas/superficie-contexto'
import { NODE_DRAG_HANDLE_CLASS } from './NodeHeader'
import { aoSairDaMesa, useEstaNaMesa, useLugarNaMesa } from './bloco-na-mesa'

/** O que precisa aparecer por cima de um bloco que está na camada do topo. */
const CAMADAS = `[role=menu], [role=listbox], [role=dialog], [role=alertdialog], dialog[open], .felixo-notice-stack > *, ${FLOATING_LAYER_SELECTOR}`
const CONFERIR_CAMADAS_MS = 150

/** `moveBefore` leva junto o foco e a rolagem; `appendChild` é a reserva. */
function mover(pai: HTMLElement, filho: HTMLElement): void {
  const atomico = (pai as HTMLElement & { moveBefore?: (no: Node, antes: Node | null) => void }).moveBefore
  if (atomico && pai.isConnected && filho.isConnected) atomico.call(pai, filho, null)
  else pai.appendChild(filho)
}

/** Há menu, diálogo ou aviso desenhado sobre o painel? (A camada do topo os esconderia.) */
function temCamadaPorCima(lugar: HTMLElement, conteudo: HTMLElement): boolean {
  const documento = lugar.ownerDocument
  if (!documento.elementsFromPoint) return false
  const area = lugar.getBoundingClientRect()
  return [...documento.querySelectorAll<HTMLElement>(CAMADAS)].some((camada) => {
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

function subirAoTopo(caixa: HTMLElement, lugar: HTMLElement, id: string): () => void {
  const ancora = `--felixo-mesa-${id.replace(/[^a-z0-9-]/gi, '-')}`
  lugar.style.setProperty('anchor-name', ancora)
  caixa.id = `felixo-mesa-${id}`
  // O leitor de tela lê a página dentro do painel, e não no meio do canvas.
  lugar.setAttribute('aria-owns', caixa.id)
  caixa.style.setProperty('position-anchor', ancora)
  caixa.setAttribute('popover', 'manual')
  // Clicar nela não é "clicar fora" da gaveta.
  caixa.setAttribute(FLOATING_LAYER_ATTRIBUTE, '')
  caixa.showPopover?.()
  // shortcut: conferido por tempo enquanto há página na mesa; um registro de camadas abertas, se pesar.
  const relogio = window.setInterval(() => {
    caixa.style.visibility = temCamadaPorCima(lugar, caixa) ? 'hidden' : ''
  }, CONFERIR_CAMADAS_MS)
  return () => {
    window.clearInterval(relogio)
    caixa.hidePopover?.()
    caixa.removeAttribute('popover')
    caixa.removeAttribute(FLOATING_LAYER_ATTRIBUTE)
    caixa.removeAttribute('id')
    lugar.removeAttribute('aria-owns')
    lugar.style.removeProperty('anchor-name')
  }
}

/** O que um bloco só precisa enquanto está na mesa: levar a caixa ao painel e trazê-la de volta. */
function NaMesa({ id, type, casaRef, caixaRef }: { id: string; type: string; casaRef: RefObject<HTMLDivElement | null>; caixaRef: RefObject<HTMLDivElement | null> }) {
  // As telas extras montam o mesmo bloco de novo (dentro de uma superfície): lá fica só o aviso.
  const telaExtra = useSuperficie() !== null
  const lugar = useLugarNaMesa(id)
  const atualizarLigacoes = useUpdateNodeInternals()

  useLayoutEffect(() => {
    // Guardadas aqui: quando o bloco é excluído, as referências somem antes desta limpeza.
    const casa = casaRef.current
    const caixa = caixaRef.current
    if (!casa || !caixa) return undefined
    const voltarAoCartao = () => {
      caixa.className = ''
      delete caixa.dataset.felixoMesaBloco
      caixa.style.cssText = 'display:contents'
    }
    // Sem painel à vista (zoom em outro, gaveta recolhida), o conteúdo espera escondido.
    if (telaExtra || !lugar) {
      caixa.style.display = 'none'
      return voltarAoCartao
    }
    caixa.style.cssText = ''
    // nodrag/nopan/nowheel: o React Flow não arrasta nem dá zoom a partir da mesa.
    // nokey: o conteúdo segue filho do nó na árvore do React; sem isto, Delete e as setas num
    // botão do painel apagavam e moviam o cartão no canvas.
    caixa.className = 'felixo-mesa-bloco nodrag nopan nowheel nokey'
    caixa.dataset.felixoMesaBloco = id
    const desligar = lugar.conectar(caixa)
    let desfazer: () => void
    if (type === 'webpage') {
      desfazer = subirAoTopo(caixa, lugar.elemento, id)
    } else {
      mover(lugar.elemento, caixa)
      const devolver = () => {
        if (caixa.parentElement !== casa) mover(casa, caixa)
      }
      const esquecer = aoSairDaMesa(id, devolver)
      desfazer = () => {
        esquecer()
        devolver()
      }
    }
    return () => {
      desligar()
      desfazer()
      voltarAoCartao()
    }
  }, [lugar, telaExtra, type, id, casaRef, caixaRef])

  // Se o cartão foi medido sem o conteúdo, as ligações perderam os pontos: mede de novo na volta.
  useEffect(() => () => atualizarLigacoes(id), [id, atualizarLigacoes])

  return (
    <div
      data-felixo-na-mesa
      className={`${NODE_DRAG_HANDLE_CLASS} flex h-full w-full cursor-grab flex-col items-center justify-center rounded-lg border border-dashed border-white/20 bg-(--f-core-graphite) p-3 text-center text-xs text-zinc-300`}
    >
      Na mesa
    </div>
  )
}

export function comMesa(Bloco: ComponentType<NodeProps>) {
  // Todo bloco do canvas passa por aqui: fora da mesa, o custo é uma inscrição e duas caixas.
  function BlocoNaMesa(props: NodeProps) {
    const naMesa = useEstaNaMesa(props.id)
    const casaRef = useRef<HTMLDivElement>(null)
    const caixaRef = useRef<HTMLDivElement>(null)
    return (
      <>
        {/* A casa fica; a caixa vai ao painel e volta. Sem portal: o React liga mais de cem ouvintes em cada um. */}
        <div ref={casaRef} style={{ display: 'contents' }}>
          <div ref={caixaRef} style={{ display: 'contents' }}>
            <Bloco {...props} />
          </div>
        </div>
        {naMesa && <NaMesa id={props.id} type={props.type} casaRef={casaRef} caixaRef={caixaRef} />}
      </>
    )
  }
  return memo(BlocoNaMesa)
}

/** O terminal vai para a gaveta pelo xterm e o grupo não vai; todos os outros blocos, por aqui. */
export function comMesaNosBlocos(tipos: NodeTypes): NodeTypes {
  return Object.fromEntries(
    Object.entries(tipos).map(([tipo, Bloco]) => [tipo, tipo === 'terminal' || tipo === 'group' ? Bloco : comMesa(Bloco)]),
  )
}
