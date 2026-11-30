import { TOOL_LABELS } from '../components/tools/canvas-tool-labels'
import type { CanvasTool } from '../components/tools/CanvasToolsMenu'

/** Pedido de abrir uma ferramenta vindo de dentro de outro painel; o `CanvasView` atende. */
const EVENT = 'felixo:abrir-ferramenta'

export function isCanvasTool(value: unknown): value is CanvasTool {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(TOOL_LABELS, value)
}

export function requestCanvasTool(tool: CanvasTool): void {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: tool }))
}

/** Escuta os pedidos; devolve a função que para de escutar. */
export function onCanvasToolRequest(open: (tool: CanvasTool) => void): () => void {
  const listener = (event: Event) => {
    const { detail } = event as CustomEvent<unknown>
    if (isCanvasTool(detail)) open(detail)
  }
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}
