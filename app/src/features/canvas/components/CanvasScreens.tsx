// As telas extras do canvas: cada uma é uma janela própria, num monitor, com um
// segundo <ReactFlow> sobre os MESMOS blocos e a SUA vista (x, y e zoom). O
// estado dos blocos é um só (o da principal); só a vista é da tela.
import { memo, useCallback, useEffect, useMemo } from 'react'
import { Background, Panel, ReactFlow, ReactFlowProvider, useReactFlow, useViewport, type NodeProps, type NodeTypes, type ReactFlowProps } from '@xyflow/react'
import { Maximize, Minus, MoveRight, Plus } from 'lucide-react'
import { abrirJanelaAuxiliar } from '../../shared/janelas/multijanela'
import { useSuperficie, useSuperficiesDestacadas } from '../../shared/janelas/superficie-contexto'
import { SuperficieDestacavel } from '../../shared/janelas/SuperficieDestacavel'
import { atalhoDeMoverParaTela } from '../services/canvas-screens-shortcut'
import { readScreenView, registerViewCenter, saveScreenView, screenNumberOf, screenSurfaceId, takePlacement } from '../services/canvas-screens'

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
>

type Props = {
  flowProps: ScreenFlowProps
  /** Leva a seleção da janela `from` para o centro da vista da janela seguinte. */
  onMoveSelection: (from: string) => void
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
  const rotulo = typeof (data as { label?: unknown } | undefined)?.label === 'string' ? (data as { label: string }).label : 'Página Web'
  return (
    <div
      className="flex items-center justify-center rounded-lg border border-dashed border-white/20 bg-white/4 p-3 text-center text-xs text-zinc-400"
      style={{ width: width ?? 320, height: height ?? 220 }}
    >
      {rotulo} · aberta na janela principal
    </div>
  )
}

const BARRA = 'felixo-btn-icon flex items-center gap-1 rounded-sm px-2 py-1 text-xs text-(--f-core-white-soft) hover:bg-white/10'

function BarraDaTela({ surfaceId, onMoveSelection, reduceMotion }: { surfaceId: string; onMoveSelection: (from: string) => void; reduceMotion: boolean }) {
  const { zoomIn, zoomOut, fitView } = useReactFlow()
  const { zoom } = useViewport()
  return (
    <Panel position="top-left">
      <div role="toolbar" aria-label="Vista desta tela" className="flex items-center gap-1 rounded-lg bg-zinc-800/90 p-1 ring-1 ring-white/10">
        <button type="button" className={BARRA} onClick={() => void zoomOut({ duration: reduceMotion ? 0 : 120 })} aria-label="Diminuir o zoom desta tela" title="Diminuir o zoom">
          <Minus size={14} aria-hidden />
        </button>
        <span className="min-w-10 text-center text-xs tabular-nums text-zinc-300" aria-live="off">
          {Math.round(zoom * 100)}%
        </span>
        <button type="button" className={BARRA} onClick={() => void zoomIn({ duration: reduceMotion ? 0 : 120 })} aria-label="Aumentar o zoom desta tela" title="Aumentar o zoom">
          <Plus size={14} aria-hidden />
        </button>
        <button type="button" className={BARRA} onClick={() => void fitView({ duration: reduceMotion ? 0 : 200, padding: 0.1 })} title="Enquadrar todos os blocos nesta tela">
          <Maximize size={14} aria-hidden /> Enquadrar
        </button>
        <button type="button" className={BARRA} onClick={() => onMoveSelection(surfaceId)} title="Levar a seleção para a próxima tela (Ctrl+Alt+M)">
          <MoveRight size={14} aria-hidden /> Mover seleção
        </button>
      </div>
    </Panel>
  )
}

function VistaDaTela({ number, flowProps, onMoveSelection, performanceMode, reduceMotion, documento }: Props & { number: number; documento: Document }) {
  const surfaceId = screenSurfaceId(number)
  const { screenToFlowPosition } = useReactFlow()
  const janela = documento.defaultView
  // Lida uma vez: o React Flow só usa a vista inicial na montagem; depois ela é dele.
  const lembrada = useMemo(() => readScreenView(number), [number])

  const nodes = useMemo(() => flowProps.nodes?.map((node) => (node.type === 'webpage' ? { ...node, type: TIPO_ESPELHO } : node)), [flowProps.nodes])
  const nodeTypes = useMemo<NodeTypes>(() => ({ ...flowProps.nodeTypes, [TIPO_ESPELHO]: EspelhoDePagina }), [flowProps.nodeTypes])

  useEffect(
    () => registerViewCenter(surfaceId, () => (janela ? screenToFlowPosition({ x: janela.innerWidth / 2, y: janela.innerHeight / 2 }) : null)),
    [janela, screenToFlowPosition, surfaceId],
  )

  // Os atalhos do canvas valem na janela focada: este é o desta tela.
  useEffect(() => {
    const aoTeclar = (event: KeyboardEvent) => {
      if (!atalhoDeMoverParaTela(event)) return
      event.preventDefault()
      onMoveSelection(surfaceId)
    }
    documento.addEventListener('keydown', aoTeclar, true)
    return () => documento.removeEventListener('keydown', aoTeclar, true)
  }, [documento, onMoveSelection, surfaceId])

  return (
    <div style={{ position: 'relative', flex: '1 1 0', minHeight: 0 }} data-felixo-canvas-screen={number}>
      <ReactFlow
        {...flowProps}
        nodes={nodes}
        nodeTypes={nodeTypes}
        defaultViewport={lembrada}
        fitView={lembrada === undefined}
        fitViewOptions={{ padding: 0.1 }}
        onMoveEnd={(_, viewport) => saveScreenView(number, viewport)}
        minZoom={0.05}
        onlyRenderVisibleElements
        proOptions={{ hideAttribution: true }}
        deleteKeyCode={['Delete', 'Backspace']}
        panActivationKeyCode={null}
      >
        {!performanceMode && <Background gap={32} size={1} color="var(--f-canvas-dot)" />}
        <BarraDaTela surfaceId={surfaceId} onMoveSelection={onMoveSelection} reduceMotion={reduceMotion} />
      </ReactFlow>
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
    <SuperficieDestacavel id={screenSurfaceId(number)} titulo={`Canvas · tela ${number} — Felixo AI Core`} abrir={abrir}>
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
  return (
    <>
      {numeros.map((number) => (
        <TelaDoCanvas key={number} number={number} {...props} />
      ))}
    </>
  )
}
