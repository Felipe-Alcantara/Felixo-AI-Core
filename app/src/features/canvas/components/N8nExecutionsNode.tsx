import { useI18n } from '../../i18n/useI18n'
import { Suspense, useCallback, useState } from 'react'
import { Handle, NodeResizer, Position, useReactFlow, type NodeProps } from '@xyflow/react'
import { Workflow } from 'lucide-react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import { NodeHeader } from './NodeHeader'
import { BlockErrorBoundary } from './BlockErrorBoundary'
import { lazyRecarregavel } from './lazy-recarregavel'
import type { N8nExecutionsNodeData } from '../types'

type DataWithHandler = N8nExecutionsNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<N8nExecutionsNodeData>) => void
}

const painel = lazyRecarregavel(() =>
  import('./tools/N8nExecutionsPanel').then(({ N8nExecutionsPanel }) => ({ default: N8nExecutionsPanel })),
)

/**
 * Bloco "Execuções do n8n": o que os workflows fizeram, sem abrir o editor. Guarda no `data` só o
 * filtro e até onde as falhas já foram vistas; a chave e as execuções ficam no processo principal.
 */
export function N8nExecutionsNode({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const { deleteElements } = useReactFlow()
  const nodeData = data as DataWithHandler
  const [falhasNovas, setFalhasNovas] = useState(0)
  const { onDataChange } = nodeData
  const salvar = useCallback((patch: Partial<N8nExecutionsNodeData>) => onDataChange?.(id, patch), [id, onDataChange])

  return (
    <div
      data-n8n-falhas-novas={falhasNovas}
      className="felixo-canvas-card felixo-canvas-card-notion flex h-full w-full min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-zinc-200 shadow-2xl"
    >
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE.n8nExecutions.width}
        minHeight={NODE_MIN_SIZE.n8nExecutions.height}
      />
      <Handle type="target" position={Position.Left} />
      <NodeHeader
        title={falhasNovas > 0 ? t(falhasNovas === 1 ? 'blocos.n8n.falhaNova' : 'blocos.n8n.falhasNovas', { n: falhasNovas }) : t('blocos.n8n.execucoes')}
        icon={<Workflow size={13} />}
        className="bg-white/4 text-(--f-core-white)"
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      />
      <div className="nodrag nowheel nopan min-h-0 flex-1 overflow-auto bg-zinc-900 p-3">
        <BlockErrorBoundary rotulo={t('blocos.erroBloco.n8n')} aoTentarDeNovo={painel.renovar}>
          {() => {
            const Panel = painel.atual()
            return (
              <Suspense fallback={<p className="text-xs text-zinc-500">{t('blocos.carregando')}</p>}>
                <Panel
                  workflowId={nodeData.workflowId}
                  falhasVistasAte={nodeData.falhasVistasAte}
                  onChange={salvar}
                  onFalhasNovas={setFalhasNovas}
                />
              </Suspense>
            )
          }}
        </BlockErrorBoundary>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
