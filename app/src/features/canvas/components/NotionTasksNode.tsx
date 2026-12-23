import { useI18n } from '../../i18n/useI18n'
import { Suspense, useCallback, useState } from 'react'
import { NODE_MIN_SIZE } from '../services/node-geometry'
import {
  Handle,
  NodeResizer,
  Position,
  useReactFlow,
  type NodeProps,
} from '@xyflow/react'
import { ListTodo } from 'lucide-react'
import { NodeHeader } from './NodeHeader'
import { BlockErrorBoundary } from './BlockErrorBoundary'
import { lazyRecarregavel } from './lazy-recarregavel'
import { readNotionAutoSync, readNotionTasksSelection, type NotionTasksSelection, type NotionTasksSelectionPatch } from '../services/notion-tasks-selection'
import { panelMemory } from '../services/panel-memory'
import type { NewTerminalOptions } from '../services/new-terminal-options'
import type { CanvasAgentLaunchTask, NotionTasksNodeData } from '../types'

/** `onDataChange` vem do CanvasView, como no bloco de página web. */
type NotionTasksNodeDataWithHandler = NotionTasksNodeData & {
  onDataChange?: (nodeId: string, patch: Partial<NotionTasksNodeData>) => void
  /** Abre um agente já com a task (ponte do CanvasView); ausente = sem o botão. */
  onSendToAgent?: (options: NewTerminalOptions) => void
  onWriteTasks?: (selection: NotionTasksSelection) => void
  onOpenBatch?: (tasks: CanvasAgentLaunchTask[]) => Promise<{ ok: boolean; message: string }>
  canvasProjects?: readonly unknown[]
}

const notionTasksPanel = lazyRecarregavel(() =>
  import('./tools/NotionTasksPanel').then(({ NotionTasksPanel }) => ({
    default: NotionTasksPanel,
  })),
)

/**
 * Bloco persistente do Canvas para a lista de tarefas do Notion.
 *
 * A lista não é uma janela flutuante: ela vive no grafo, pode ser arrastada,
 * redimensionada e reencontrada depois de reabrir o app. A configuração e as
 * ações continuam no mesmo conteúdo, mas o cabeçalho do bloco é o único
 * elemento responsável por movê-lo. A conexão, a database e a sincronização
 * automática ficam no `data` do bloco, para cada bloco reabrir como estava.
 */
export function NotionTasksNode({ id, data, selected }: NodeProps) {
  const { t } = useI18n()
  const { deleteElements } = useReactFlow()
  const nodeData = data as NotionTasksNodeDataWithHandler
  const savedSelection = readNotionTasksSelection(nodeData)
  const [memory] = useState(() => panelMemory(id, `${savedSelection?.connectionId ?? ''}::${savedSelection?.dataSourceId ?? ''}`))
  const restoreScroll = useCallback((body: HTMLDivElement | null) => {
    if (body) body.scrollTop = Number(memory.get('scrollTop') ?? 0)
  }, [memory])
  const saveSelection = (patch: NotionTasksSelectionPatch) => nodeData.onDataChange?.(id, patch)

  return (
    <div className="felixo-canvas-card felixo-canvas-card-notion flex h-full w-full min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-zinc-900 text-zinc-200 shadow-2xl">
      <NodeResizer
        isVisible={selected}
        minWidth={NODE_MIN_SIZE.notionTasks.width}
        minHeight={NODE_MIN_SIZE.notionTasks.height}
      />
      <Handle type="target" position={Position.Left} />
      <NodeHeader
        title={t('blocos.notion.tarefas')}
        icon={<ListTodo size={13} />}
        className="bg-white/4 text-(--f-core-white)"
        onRemove={() => void deleteElements({ nodes: [{ id }] })}
      />
      <div
        ref={restoreScroll}
        onScroll={(event) => memory.set('scrollTop', event.currentTarget.scrollTop)}
        className="nodrag nowheel nopan min-h-0 flex-1 overflow-auto bg-zinc-900 p-3"
      >
        <BlockErrorBoundary rotulo={t('blocos.erroBloco.tarefasNotion')} aoTentarDeNovo={notionTasksPanel.renovar}>
          {() => {
            const Panel = notionTasksPanel.atual()
            return (
              <Suspense
                fallback={
                  <div className="flex min-h-40 items-center justify-center text-xs text-zinc-500">
                    {t('blocos.notion.carregandoTarefas')}
                  </div>
                }
              >
                <Panel savedSelection={savedSelection} onSelectionChange={saveSelection} savedAutoSync={readNotionAutoSync(nodeData)} onAutoSyncChange={(enabled) => nodeData.onDataChange?.(id, { notionAutoSync: enabled })} onSendToAgent={nodeData.onSendToAgent} onWriteTasks={nodeData.onWriteTasks} onOpenBatch={nodeData.onOpenBatch} canvasProjects={nodeData.canvasProjects} memory={memory} />
              </Suspense>
            )
          }}
        </BlockErrorBoundary>
      </div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}
