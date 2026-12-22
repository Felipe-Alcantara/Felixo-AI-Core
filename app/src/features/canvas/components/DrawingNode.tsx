import { useI18n } from '../../i18n/useI18n'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import {
  Handle,
  Position,
  NodeResizer,
  useReactFlow,
  type NodeProps,
} from '@xyflow/react'
import { Eraser, Pencil, Undo2 } from 'lucide-react'
import { useEstiloVisual } from '../../shared/theme/estilo-visual'
import { NodeHeader } from './NodeHeader'
import type { DrawingNodeData, DrawingStroke } from '../types'

/**
 * Data carried by a drawing node. `onDataChange` is injected by CanvasView so
 * edits (new/undone strokes) flow back into canvas state and storage.
 */
type DrawingNodeDataWithHandler = DrawingNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<DrawingNodeData>) => void
}

const PEN_COLORS = ['#f4f4f5', '#f59e0b', '#10b981', '#38bdf8', '#f43f5e'] as const
const PEN_WIDTHS = [2, 4, 8] as const

function parseStrokes(raw: string | undefined): DrawingStroke[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? (parsed as DrawingStroke[]) : []
  } catch {
    return []
  }
}

/**
 * Traço livre e leve pra quem não precisa do Excalidraw completo — sem
 * dependência nova, só `<svg>` + pointer events. Cada traço vira um `<path>`
 * com o `d` montado a mão a partir dos pontos capturados; nada de libs de
 * curva suavizada, que custaria bundle e CPU num notebook modesto.
 */
function DrawingNodeComponent({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const nodeData = (data ?? {}) as DrawingNodeDataWithHandler
  const [strokes, setStrokes] = useState<DrawingStroke[]>(() => parseStrokes(nodeData.strokes))
  const [color, setColor] = useState<string>(PEN_COLORS[0])
  const [penWidth, setPenWidth] = useState<number>(PEN_WIDTHS[0])
  const drawingRef = useRef<{ points: string[] } | null>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const { deleteElements } = useReactFlow()

  // Reimportar um .fxcanvas que reaproveita o mesmo id de um desenho já
  // montado atualiza `nodeData.strokes` sem remontar o componente — sem
  // resincronizar, os traços antigos ficavam na tela. Mesmo padrão do
  // NoteNode/GroupNode: guarda a última string que este componente mesmo
  // produziu para distinguir "mudou por fora" de "fui eu que escrevi".
  const lastSyncedStrokesRef = useRef(nodeData.strokes ?? '')
  useEffect(() => {
    const incoming = nodeData.strokes ?? ''
    if (incoming === lastSyncedStrokesRef.current) return
    lastSyncedStrokesRef.current = incoming
    setStrokes(parseStrokes(incoming))
  }, [nodeData.strokes])

  const onDataChange = nodeData.onDataChange
  const commitStrokes = useCallback(
    (next: DrawingStroke[]) => {
      const serialized = next.length ? JSON.stringify(next) : ''
      lastSyncedStrokesRef.current = serialized
      setStrokes(next)
      onDataChange?.(id, { strokes: serialized })
    },
    [id, onDataChange],
  )

  const toLocalPoint = useCallback((event: React.PointerEvent<SVGSVGElement>) => {
    const svg = svgRef.current
    const bounds = svg?.getBoundingClientRect()
    if (!svg || !bounds) return { x: 0, y: 0 }
    // Na tela o desenho vem encolhido pelo zoom do canvas; o traço é guardado nas medidas do bloco.
    const escala = svg.clientWidth ? bounds.width / svg.clientWidth : 1
    return { x: (event.clientX - bounds.left) / escala, y: (event.clientY - bounds.top) / escala }
  }, [])

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (event.button !== 0) return
      event.currentTarget.setPointerCapture(event.pointerId)
      const { x, y } = toLocalPoint(event)
      drawingRef.current = { points: [`M ${x} ${y}`] }
    },
    [toLocalPoint],
  )

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<SVGSVGElement>) => {
      if (!drawingRef.current) return
      const { x, y } = toLocalPoint(event)
      drawingRef.current.points.push(`L ${x} ${y}`)
      // Redesenha em tempo real via um path temporário no próprio SVG.
      const preview = svgRef.current?.querySelector('[data-preview]')
      if (preview) {
        preview.setAttribute('d', drawingRef.current.points.join(' '))
      }
    },
    [toLocalPoint],
  )

  const finishStroke = useCallback(() => {
    const current = drawingRef.current
    drawingRef.current = null
    // A prévia é escrita direto no DOM; sem limpar, o traço já gravado (ou
    // desfeito/limpo depois) continuaria desenhado por cima.
    svgRef.current?.querySelector('[data-preview]')?.setAttribute('d', '')
    if (!current || current.points.length < 2) return
    commitStrokes([...strokes, { d: current.points.join(' '), color, width: penWidth }])
  }, [color, penWidth, strokes, commitStrokes])

  const estilo = useEstiloVisual()
  const undoLastStroke = useCallback(() => {
    if (!strokes.length) return
    commitStrokes(strokes.slice(0, -1))
  }, [strokes, commitStrokes])

  const clearAllStrokes = useCallback(() => {
    if (!strokes.length) return
    commitStrokes([])
  }, [strokes, commitStrokes])

  return (
    <div className={`felixo-canvas-card felixo-canvas-card-drawing flex h-full w-full flex-col overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl ${
      // No Clássico o cabeçalho também fica escuro no tema claro.
      estilo === 'classico' ? 'felixo-paleta-escura' : ''
    }`}>
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE.drawing.width}
        minHeight={NODE_MIN_SIZE.drawing.height}
      />
      <Handle type="target" position={Position.Left} />
      <NodeHeader
        icon={<Pencil size={15} aria-hidden />}
        editableValue={nodeData.label ?? ''}
        placeholder={t('blocos.desenho.titulo')}
        onTitleChange={(label) => nodeData.onDataChange?.(id, { label })}
        className="bg-zinc-800 text-zinc-100"
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      >
        <div className="nodrag flex items-center gap-1">
          {PEN_COLORS.map((swatch) => (
            <button
              key={swatch}
              type="button"
              onClick={() => setColor(swatch)}
              aria-label={t('blocos.desenho.cor', { cor: swatch })}
              style={{ backgroundColor: swatch }}
              className={`felixo-btn-icon h-3.5 w-3.5 rounded-full ring-1 ring-white/20 ${
                color === swatch ? 'ring-2 ring-white/70' : ''
              }`}
            />
          ))}
          {PEN_WIDTHS.map((width) => (
            <button
              key={width}
              type="button"
              onClick={() => setPenWidth(width)}
              aria-label={t('blocos.desenho.espessura', { n: width })}
              title={t('blocos.desenho.espessura', { n: width })}
              className={`felixo-btn-icon flex h-4 w-4 items-center justify-center rounded-sm p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100 ${
                penWidth === width ? 'bg-white/20 opacity-100' : ''
              }`}
            >
              <span
                className="rounded-full bg-current"
                style={{ width: Math.min(width, 8), height: Math.min(width, 8) }}
              />
            </button>
          ))}
          <button
            type="button"
            onClick={undoLastStroke}
            disabled={!strokes.length}
            className="felixo-btn-icon ml-1 rounded-sm p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100 disabled:opacity-30"
            aria-label={t('blocos.desenho.desfazerTraco')}
            title={t('blocos.desenho.desfazer')}
          >
            <Undo2 size={13} />
          </button>
          <button
            type="button"
            onClick={clearAllStrokes}
            disabled={!strokes.length}
            className="felixo-btn-icon rounded-sm p-0.5 opacity-70 hover:bg-white/10 hover:opacity-100 disabled:opacity-30"
            aria-label={t('blocos.desenho.limpar')}
            title={t('blocos.desenho.limparTudo')}
          >
            <Eraser size={13} />
          </button>
        </div>
      </NodeHeader>

      <svg
        ref={svgRef}
        className="felixo-bloco-tela felixo-paleta-escura nodrag nowheel nopan min-h-0 flex-1 touch-none bg-(--f-surface-panel) classico:w-full classico:bg-zinc-900"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishStroke}
        onPointerLeave={finishStroke}
      >
        {strokes.map((stroke, index) => (
          <path
            key={index}
            d={stroke.d}
            stroke={stroke.color}
            strokeWidth={stroke.width}
            strokeLinecap="round"
            strokeLinejoin="round"
            fill="none"
          />
        ))}
        <path data-preview="" stroke={color} strokeWidth={penWidth} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </svg>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

export const DrawingNode = memo(DrawingNodeComponent)
