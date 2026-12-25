// As telas extras do canvas: cada uma é uma janela própria, num monitor, com um
// segundo <ReactFlow> sobre os MESMOS blocos, com a SUA vista (x, y e zoom) e a
// SUA seleção. O estado dos blocos é um só (o da principal).
import { useI18n } from '../../i18n/useI18n'
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { Background, Panel, ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type Edge, type EdgeChange, type Node, type NodeChange, type NodeProps, type NodeTypes, type ReactFlowProps } from '@xyflow/react'
import { Expand, Maximize, Minus, MoveRight, Plus, Shrink } from 'lucide-react'
import { abrirJanelaAuxiliar } from '../../shared/janelas/multijanela'
import { useSuperficie, useSuperficiesDestacadas } from '../../shared/janelas/superficie-contexto'
import { SuperficieDestacavel } from '../../shared/janelas/SuperficieDestacavel'
import { auxIdDaSuperficie } from '../../shared/janelas/superficies'
import { atalhoDeApagar, atalhoDeMoverParaTela } from '../services/canvas-screens-shortcut'
import { MAIN_VIEW_ID, readScreenView, registerViewCenter, saveScreenView, screenNumberOf, screenSurfaceId, takePlacement } from '../services/canvas-screens'
import {
  continuousActive,
  fitContinuous,
  isContinuousEnabled,
  registerContinuousWindow,
  setScreenLayout,
  subscribeContinuous,
  syncContinuousFrom,
  type ScreenLayout,
} from '../services/canvas-continuous'
import { textosDoReactFlow } from '../services/react-flow-textos'
import { ExitPresence } from '../../shared/components/ExitPresence'

/** O que as telas herdam da principal: blocos, ligações e os mesmos tratadores de mudança. */
export type ScreenFlowProps = Pick<
  ReactFlowProps,
  | 'nodes'
  | 'edges'
  | 'nodeTypes'
  | 'onNodesChange'
  | 'onEdgesChange'
  | 'onNodeDragStop'
  | 'onConnect'
  | 'onBeforeDelete'
  | 'nodesDraggable'
  | 'nodesConnectable'
  | 'elementsSelectable'
  | 'selectionOnDrag'
  | 'panOnDrag'
  | 'autoPanOnNodeDrag'
  | 'autoPanOnConnect'
  | 'autoPanOnSelection'
>

/** Onde o clique direito caiu num bloco, nas coordenadas da janela dele. */
export type NodeMenuAt = { nodeId: string; x: number; y: number }

type Props = {
  flowProps: ScreenFlowProps
  /** O menu do bloco, o mesmo da principal, desenhado na janela onde o clique aconteceu (`from`). */
  renderNodeMenu: (menu: NodeMenuAt, from: string, close: () => void) => ReactNode
  /** Leva os blocos `ids`, selecionados na janela `from`, para o centro da vista da janela seguinte. */
  onMoveSelection: (from: string, ids: ReadonlySet<string>) => void
  /** Modo Performance: sem a grade de pontos. */
  performanceMode: boolean
  /** Modo Performance ou reduced-motion do sistema: a vista muda sem animação. */
  reduceMotion: boolean
}

const TIPO_ESPELHO = 'webpage-espelho'

/**
 * A página web é uma parte viva (<webview>) e só pode estar numa janela por vez:
 * nas telas extras ela aparece como uma moldura, e a página continua na principal.
 */
function EspelhoDePagina({ data, width, height }: NodeProps) {
  const { t } = useI18n()
  const rotulo = typeof (data as { label?: unknown } | undefined)?.label === 'string' ? (data as { label: string }).label : t('blocos.toolbar.paginaWeb')
  return (
    <div
      className="flex items-center justify-center rounded-lg border border-dashed border-white/20 bg-white/4 p-3 text-center text-xs text-zinc-400"
      style={{ width: width ?? 320, height: height ?? 220 }}
    >
      {rotulo} · {t('blocos.telas.naPrincipal')}
    </div>
  )
}

// O mesmo item devolve sempre a mesma cópia com `selected` invertido: identidade estável, sem redesenhar o bloco a cada quadro.
const invertidos = new WeakMap<object, object>()

/**
 * A seleção desta tela, fora do bloco: o `selected` que vem do canvas é o da
 * principal. As mudanças de seleção param aqui; as outras seguem para o canvas.
 */
function useSelecaoDaTela<Item extends Node | Edge, Mudanca extends NodeChange | EdgeChange>(itens: Item[] | undefined, aoMudar: ((changes: Mudanca[]) => void) | undefined) {
  const [selecao, setSelecao] = useState<ReadonlySet<string>>(() => new Set())
  const daTela = useMemo(
    () =>
      itens?.map((item) => {
        const selected = selecao.has(item.id)
        if (Boolean(item.selected) === selected) return item
        let invertido = invertidos.get(item) as Item | undefined
        if (!invertido) invertidos.set(item, (invertido = { ...item, selected }))
        return invertido
      }),
    [itens, selecao],
  )
  const mudar = useCallback(
    (changes: Mudanca[]) => {
      const resto = changes.filter((change) => change.type !== 'select')
      if (resto.length < changes.length) {
        setSelecao((atual) => {
          const nova = new Set(atual)
          for (const change of changes as (NodeChange | EdgeChange)[]) {
            if (change.type !== 'select') continue
            if (change.selected) nova.add(change.id)
            else nova.delete(change.id)
          }
          return nova
        })
      }
      if (resto.length) aoMudar?.(resto)
    },
    [aoMudar],
  )
  return { itens: daTela, mudar, selecao }
}

const BARRA = 'felixo-btn-icon flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-(--f-core-white-soft) hover:bg-white/10'

/** No Windows é a janela maximizada, sem tela cheia exclusiva: o nome do botão diz o que acontece. */
function BotaoTelaCheia({ auxId, janela }: { auxId: string; janela: Window | null }) {
  const { t } = useI18n()
  const [cheia, setCheia] = useState(false)
  // A janela também muda pela barra de título do sistema: o botão relê o estado a cada mudança de tamanho.
  useEffect(() => {
    const ler = () => void window.felixo?.auxWindows?.fullScreen(auxId).then(setCheia)
    ler()
    janela?.addEventListener('resize', ler)
    return () => janela?.removeEventListener('resize', ler)
  }, [auxId, janela])
  const [entrar, sair] = window.felixo?.platform === 'win32' ? [t('blocos.telas.maximizar'), t('blocos.telas.restaurar')] : [t('blocos.telas.telaCheia'), t('blocos.telas.sairTelaCheia')]
  const Icone = cheia ? Shrink : Expand
  return (
    <button type="button" className={BARRA} onClick={() => void window.felixo?.auxWindows?.fullScreen(auxId, !cheia).then(setCheia)} title={t('blocos.telas.soEsta')}>
      <Icone size={14} aria-hidden /> {cheia ? sair : entrar}
    </button>
  )
}

function BarraDaTela({ auxId, janela, onMoveSelection, reduceMotion }: { auxId: string; janela: Window | null; onMoveSelection: () => void; reduceMotion: boolean }) {
  const { t } = useI18n()
  const { zoomIn, zoomOut, fitView, getNodes, getNodesBounds } = useReactFlow()
  const { zoom } = useViewport()
  const enquadrar = () => {
    // No modo contínuo o enquadramento é de todas as telas juntas.
    if (!fitContinuous(getNodesBounds(getNodes()))) void fitView({ duration: reduceMotion ? 0 : 200, padding: 0.1 })
  }
  return (
    <Panel position="top-left">
      <div role="toolbar" aria-label={t('blocos.telas.vista')} className="flex items-center gap-1 rounded-lg bg-zinc-800/90 p-1 ring-1 ring-white/10">
        <button type="button" className={BARRA} onClick={() => void zoomOut({ duration: reduceMotion ? 0 : 120 })} aria-label={t('blocos.telas.diminuirDesta')} title={t('blocos.telas.diminuir')}>
          <Minus size={14} aria-hidden />
        </button>
        <span className="min-w-10 text-center text-xs tabular-nums text-zinc-300" aria-live="off">
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" className={BARRA} onClick={() => void zoomIn({ duration: reduceMotion ? 0 : 120 })} aria-label={t('blocos.telas.aumentarDesta')} title={t('blocos.telas.aumentar')}>
          <Plus size={14} aria-hidden />
        </button>
        <button type="button" className={BARRA} onClick={enquadrar} title={t('blocos.telas.enquadrarTodos')}>
          <Maximize size={14} aria-hidden /> {t('blocos.toolbar.enquadrar')}
        </button>
        <button type="button" className={BARRA} onClick={onMoveSelection} title={t('blocos.telas.levar')}>
          <MoveRight size={14} aria-hidden /> {t('blocos.telas.moverSelecao')}
        </button>
        <BotaoTelaCheia auxId={auxId} janela={janela} />
      </div>
    </Panel>
  )
}

function VistaDaTela({ number, flowProps, onMoveSelection, renderNodeMenu, performanceMode, reduceMotion, documento }: Props & { number: number; documento: Document }) {
  const surfaceId = screenSurfaceId(number)
  const { screenToFlowPosition, deleteElements, getNodes, getEdges, getViewport, setViewport } = useReactFlow()
  const janela = documento.defaultView
  const caixa = useRef<HTMLDivElement>(null)
  // Lida uma vez: o React Flow só usa a vista inicial na montagem; depois ela é dele.
  const lembrada = useMemo(() => readScreenView(number), [number])

  // Quem arrasta na outra tela não espera esta desenhar: ela segue uns quadros atrás. Com o foco aqui, vale o valor na hora.
  const adiados = useDeferredValue(flowProps.nodes)
  const blocos = documento.hasFocus() ? flowProps.nodes : adiados
  const comEspelhos = useMemo(() => blocos?.map((node) => (node.type === 'webpage' ? { ...node, type: TIPO_ESPELHO } : node)), [blocos])
  const { itens: nodes, mudar: aoMudarNos, selecao: blocosDaTela } = useSelecaoDaTela(comEspelhos, flowProps.onNodesChange)
  const { itens: edges, mudar: aoMudarLigacoes } = useSelecaoDaTela(flowProps.edges, flowProps.onEdgesChange)
  const moverSelecao = useCallback(() => onMoveSelection(surfaceId, blocosDaTela), [blocosDaTela, onMoveSelection, surfaceId])
  const [menu, setMenu] = useState<NodeMenuAt | null>(null)
  const fecharMenu = useCallback(() => setMenu(null), [])
  const nodeTypes = useMemo<NodeTypes>(() => ({ ...flowProps.nodeTypes, [TIPO_ESPELHO]: EspelhoDePagina }), [flowProps.nodeTypes])

  useEffect(
    () => registerViewCenter(surfaceId, () => (janela ? screenToFlowPosition({ x: janela.innerWidth / 2, y: janela.innerHeight / 2 }) : null)),
    [janela, screenToFlowPosition, surfaceId],
  )

  useEffect(
    () =>
      registerContinuousWindow(surfaceId, {
        layoutKey: auxIdDaSuperficie(surfaceId),
        container: () => caixa.current,
        view: getViewport,
        setView: (view) => void setViewport(view),
      }),
    [getViewport, setViewport, surfaceId],
  )

  // Os atalhos do canvas valem na janela focada: estes são os desta tela.
  useEffect(() => {
    const aoTeclar = (event: KeyboardEvent) => {
      if (!atalhoDeMoverParaTela(event)) return
      event.preventDefault()
      moverSelecao()
    }
    documento.addEventListener('keydown', aoTeclar, true)
    return () => documento.removeEventListener('keydown', aoTeclar, true)
  }, [documento, moverSelecao])

  // Fora da captura: um bloco ou menu que trata a tecla e para a propagação continua valendo.
  useEffect(() => {
    const aoApagar = (event: KeyboardEvent) => {
      if (!atalhoDeApagar(event)) return
      event.preventDefault()
      void deleteElements({ nodes: getNodes().filter((node) => node.selected), edges: getEdges().filter((edge) => edge.selected) })
    }
    documento.addEventListener('keydown', aoApagar)
    return () => documento.removeEventListener('keydown', aoApagar)
  }, [deleteElements, documento, getEdges, getNodes])

  return (
    <div ref={caixa} style={{ position: 'relative', flex: '1 1 0', minHeight: 0 }} data-felixo-canvas-screen={number}>
      <ReactFlow
        {...flowProps}
        ariaLabelConfig={textosDoReactFlow()}
        nodes={nodes}
        edges={edges}
        onNodesChange={aoMudarNos}
        onEdgesChange={aoMudarLigacoes}
        nodeTypes={nodeTypes}
        onNodeContextMenu={(event, node) => {
          event.preventDefault()
          setMenu({ nodeId: node.id, x: event.clientX, y: event.clientY })
        }}
        defaultViewport={lembrada}
        // No modo contínuo a tela nasce com o plano da principal: enquadrar aqui a puxaria junto.
        fitView={lembrada === undefined && !isContinuousEnabled()}
        fitViewOptions={{ padding: 0.1 }}
        onInit={() => syncContinuousFrom(MAIN_VIEW_ID)}
        onMove={() => syncContinuousFrom(surfaceId)}
        // A vista derivada do modo contínuo não apaga a que a tela tinha sozinha.
        onMoveEnd={(_, viewport) => {
          if (!continuousActive()) saveScreenView(number, viewport)
        }}
        minZoom={0.05}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
        // O React Flow ouve a tecla no `document` da principal: aqui ela apagaria a seleção desta tela com o foco na outra.
        deleteKeyCode={null}
        panActivationKeyCode={null}
      >
        {!performanceMode && <Background gap={32} size={1} color="var(--f-canvas-dot)" />}
        <BarraDaTela auxId={auxIdDaSuperficie(surfaceId)} janela={janela} onMoveSelection={moverSelecao} reduceMotion={reduceMotion} />
      </ReactFlow>
      <ExitPresence>{menu && renderNodeMenu(menu, surfaceId, fecharMenu)}</ExitPresence>
    </div>
  )
}

/** Só monta o canvas depois que a janela existe: antes disso o conteúdo estaria na principal, à vista. */
function ConteudoDaTela(props: Props & { number: number }) {
  const documento = useSuperficie()?.documento
  if (!documento) return null
  return (
    <ReactFlowProvider>
      <VistaDaTela {...props} documento={documento} />
    </ReactFlowProvider>
  )
}

const TelaDoCanvas = memo(function TelaDoCanvas({ number, ...props }: Props & { number: number }) {
  const { t } = useI18n()
  const abrir = useCallback(
    (auxId: string) => {
      const janela = abrirJanelaAuxiliar(auxId)
      // Aberta pelo botão "Telas": vai para o monitor escolhido. Reaberta pela lembrança, a janela volta onde estava.
      const displayId = takePlacement(number)
      if (janela && displayId !== null) void window.felixo?.auxWindows?.place(auxId, displayId)
      return janela
    },
    [number],
  )
  return (
    <SuperficieDestacavel id={screenSurfaceId(number)} titulo={t('blocos.telas.titulo', { n: number })} abrir={abrir}>
      <ConteudoDaTela number={number} {...props} />
    </SuperficieDestacavel>
  )
})

/** Uma janela por tela lembrada ou aberta; a lista é a das superfícies destacadas. */
export function CanvasScreens(props: Props) {
  const numeros = useSuperficiesDestacadas().flatMap((item) => {
    const number = screenNumberOf(item.id)
    return number === null ? [] : [number]
  })
  const continuo = useSyncExternalStore(subscribeContinuous, isContinuousEnabled)
  const ativo = continuo && numeros.length > 0
  const telas = numeros.join()
  // Modo contínuo: a posição de cada janela e dos monitores vem do processo principal, a cada mudança.
  useEffect(() => {
    if (!ativo) return undefined
    let vivo = true
    const aplicar = (layout: ScreenLayout) => {
      if (!vivo) return
      setScreenLayout(layout)
      syncContinuousFrom(MAIN_VIEW_ID)
    }
    const cancelar = window.felixo?.auxWindows?.onScreenLayout?.(aplicar)
    void window.felixo?.auxWindows?.screenLayout?.().then(aplicar)
    return () => {
      vivo = false
      cancelar?.()
    }
  }, [ativo, telas])

  return (
    <>
      {numeros.map((number) => (
        <TelaDoCanvas key={number} number={number} {...props} />
      ))}
    </>
  )
}
