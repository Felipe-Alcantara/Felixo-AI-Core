// Renderiza o painel lateral da ferramenta ativa (busca, projetos, notas,
// modelos, prompts, skills, git, fetch all, limites e uso, orquestrador, QA
// logger e configurações).
// Mantém o CanvasView focado na orquestração do fluxo, não no switch de painéis.
// Os módulos das ferramentas ficam fora do chunk do canvas: abrir uma
// ferramenta é a única ação que justifica baixar e executar seu código.
import { Component, Suspense, useMemo, type ReactNode } from 'react'
import type { AgentPreset } from '../services/agent-preset'
import type { Node } from '@xyflow/react'
import type { CanvasTool } from './tools/CanvasToolsMenu'
import { CanvasPanel } from './tools/CanvasPanel'
import { PanelOpenRequestContext } from '../hooks/panel-open-request-context'
import {
  LazyAgentCanvasWriteRequestsPanel,
  LazyAgentPresetsPanel,
  LazyCliPluginsPanel,
  LazyShortcutsPanel,
  LazyAgentUsagePanel,
  LazyFetchAllPanel,
  LazyGitPanel,
  LazyModelsPanel,
  LazyNotesPanel,
  LazyOrchestratorPanel,
  LazyProjectsPanel,
  LazyPromptsPanel,
  LazyQaLoggerPanel,
  LazySearchPanel,
  LazySettingsPanel,
  LazySkillsPanel,
} from './canvas-tool-loaders'
import type { SkillActivationResult } from './tools/SkillsPanel'
import type { CanvasSkill, OrchestrationTask } from '../types'
import type { PromptInsertion } from '../../shared/types/prompt-insertion'
import type { NewTerminalOptions } from '../services/new-terminal-options'
import type { RunFileOptions } from '../services/run-file-command'
import { TOOL_LABELS } from './tools/canvas-tool-labels'

type CanvasToolPanelsProps = {
  activeTool: CanvasTool | null
  /** Muda a cada pedido de abrir uma ferramenta, inclusive a já aberta; ver `PanelOpenRequestContext`. */
  openRequest: number
  /** Widens the toolbar column, so every panel slides further right to clear it. */
  toolsMenuOpen: boolean
  onClose: () => void
  nodes: Node[]
  onFocusNode: (nodeId: string) => void
  /** Creates a new note block on the canvas (same flow as the toolbar button). */
  onAddNote: () => void
  /** Creates a new lightweight freehand drawing block on the canvas. */
  onAddDrawing: () => void
  /** Creates a new full Excalidraw drawing block on the canvas (lazy-loaded). */
  onAddExcalidrawDrawing: () => void
  /** Abre um terminal no canvas (o "Abrir terminal da conta" do painel de Limites). */
  onAddTerminal: (options: NewTerminalOptions) => void
  onOpenPreset: (preset: AgentPreset) => void
  onProjectsChanged: () => void
  /** Unregisters a folder from the shared projects list — nothing leaves disk. */
  onRemoveFolder: (projectId: string) => Promise<boolean>
  /** Spawns a terminal whose process IS the file picked in the projects panel. */
  onRunFile: (options: RunFileOptions) => void
  /** Abre um arquivo do projeto num bloco do canvas, em vez de rodá-lo. */
  onOpenFileInCanvas: (filePath: string, fileName: string) => void
  onActivateSkill: (skill: CanvasSkill) => Promise<SkillActivationResult>
  /** A lista de skills que todo agente novo recebe mudou no painel de Skills. */
  onSkillsCatalogChange: (skills: CanvasSkill[]) => void
  onInsertPrompt: (prompt: PromptInsertion | string) => Promise<SkillActivationResult>
  onPromptSaved: (prompt: string) => void
  onBootstrapSaved: (prompt: string) => void
  onQualityStandardSaved: (value: { prompt: string; enabled: boolean; workflowEnabled?: boolean }) => void
  /** Abre um grupo com um terminal por task do lote escrito no painel Orquestrador, dentro dos tetos. */
  onStartOrchestrationBatch: (text: string, cwd: string) => Promise<{ ok: boolean; message: string }>
  /** Grava o progresso de uma task do lote no grupo que a orquestra. */
  onPatchOrchestrationTask: (groupId: string, taskId: string, patch: Partial<Omit<OrchestrationTask, 'id'>>) => void
}

type ToolPanelFallbackProps = {
  activeTool: CanvasTool
  toolsMenuOpen: boolean
  onClose: () => void
}

function ToolPanelLoading({
  activeTool,
  toolsMenuOpen,
  onClose,
}: ToolPanelFallbackProps) {
  return (
    <CanvasPanel
      title={TOOL_LABELS[activeTool]}
      panelId={`loading-${activeTool}`}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      <div
        className="flex min-h-24 items-center justify-center text-sm text-zinc-400"
        role="status"
        aria-live="polite"
      >
        Carregando {TOOL_LABELS[activeTool]}…
      </div>
    </CanvasPanel>
  )
}

function ToolPanelError({
  activeTool,
  toolsMenuOpen,
  onClose,
}: ToolPanelFallbackProps) {
  return (
    <CanvasPanel
      title={TOOL_LABELS[activeTool]}
      panelId={`error-${activeTool}`}
      onClose={onClose}
      toolsMenuOpen={toolsMenuOpen}
    >
      <div className="space-y-3 text-sm text-zinc-300" role="alert">
        <p>Não foi possível carregar este painel.</p>
        <p className="text-xs text-zinc-500">
          O recurso faz parte do app empacotado. Verifique a instalação e tente
          abrir o app novamente.
        </p>
        <button
          type="button"
          className="felixo-btn rounded-sm bg-zinc-700 px-3 py-2 text-xs text-zinc-100 hover:bg-zinc-600"
          onClick={() => window.location.reload()}
        >
          Recarregar app
        </button>
      </div>
    </CanvasPanel>
  )
}

type ToolPanelErrorBoundaryProps = ToolPanelFallbackProps & { children: ReactNode }
type ToolPanelErrorBoundaryState = { hasError: boolean }

class ToolPanelErrorBoundary extends Component<
  ToolPanelErrorBoundaryProps,
  ToolPanelErrorBoundaryState
> {
  state: ToolPanelErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ToolPanelErrorBoundaryState {
    return { hasError: true }
  }

  componentDidUpdate(previousProps: ToolPanelErrorBoundaryProps) {
    if (
      previousProps.activeTool !== this.props.activeTool &&
      this.state.hasError
    ) {
      this.setState({ hasError: false })
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <ToolPanelError
          activeTool={this.props.activeTool}
          toolsMenuOpen={this.props.toolsMenuOpen}
          onClose={this.props.onClose}
        />
      )
    }

    return this.props.children
  }
}

export function CanvasToolPanels({
  activeTool,
  openRequest,
  toolsMenuOpen,
  onClose,
  nodes,
  onFocusNode,
  onAddNote,
  onAddDrawing,
  onAddExcalidrawDrawing,
  onAddTerminal,
  onOpenPreset,
  onProjectsChanged,
  onRemoveFolder,
  onRunFile,
  onOpenFileInCanvas,
  onActivateSkill,
  onSkillsCatalogChange,
  onInsertPrompt,
  onPromptSaved,
  onBootstrapSaved,
  onQualityStandardSaved,
  onStartOrchestrationBatch,
  onPatchOrchestrationTask,
}: CanvasToolPanelsProps) {
  // Pastas dos terminais: a seção do System Design mostra os guias de cada projeto.
  const terminalDirectories = useMemo(
    () =>
      [
        ...new Set(
          nodes
            .filter((node) => node.type === 'terminal' && typeof node.data?.cwd === 'string' && node.data.cwd)
            .map((node) => node.data.cwd as string),
        ),
      ],
    [nodes],
  )

  if (!activeTool) return null

  const closeActiveTool = () => {
    const tool = activeTool
    onClose()
    window.requestAnimationFrame(() => {
      const selectors =
        tool === 'search'
          ? ['[data-canvas-tool-trigger="search"]']
          : [
              '[data-canvas-tool-menu-trigger]',
              '[data-felixo-region="sidebar"] .felixo-activity-rail-button',
            ]
      const target = selectors
        .map((selector) => document.querySelector<HTMLElement>(selector))
        .find(
          (element) =>
            element &&
            element.isConnected &&
            !element.closest('[aria-hidden="true"], [inert]'),
        )
      target?.focus()
    })
  }

  const panel = (() => {
    switch (activeTool) {
      case 'projects':
        return (
          <LazyProjectsPanel
            onClose={closeActiveTool}
            onProjectsChanged={onProjectsChanged}
            onRemoveFolder={onRemoveFolder}
            onRunFile={onRunFile}
            onOpenFileInCanvas={onOpenFileInCanvas}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'search':
        return (
          <LazySearchPanel
            nodes={nodes}
            onFocusNode={onFocusNode}
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'notes':
        return (
          <LazyNotesPanel
            nodes={nodes}
            onFocusNode={onFocusNode}
            onAddNote={onAddNote}
            onAddDrawing={onAddDrawing}
            onAddExcalidrawDrawing={onAddExcalidrawDrawing}
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'models':
        return <LazyModelsPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'prompts':
        return (
          <LazyPromptsPanel
            onClose={closeActiveTool}
            onInsertPrompt={onInsertPrompt}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'skills':
        return (
          <LazySkillsPanel
            onActivateSkill={onActivateSkill}
            onCatalogChange={onSkillsCatalogChange}
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'git':
        return <LazyGitPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'fetchAll':
        return <LazyFetchAllPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'agentUsage':
        return (
          <LazyAgentUsagePanel
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
            onFocusNode={onFocusNode}
            existingNodeIds={new Set(nodes.map((node) => node.id))}
            nodeLabels={new Map(nodes.map((node) => [node.id, (node.data as { label?: string }).label]))}
            onAddTerminal={onAddTerminal}
          />
        )
      case 'orchestrator':
        return (
          <LazyOrchestratorPanel
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
            nodes={nodes}
            onFocusNode={onFocusNode}
            onStartBatch={onStartOrchestrationBatch}
            onPatchTask={onPatchOrchestrationTask}
          />
        )
      case 'qaLogger':
        return <LazyQaLoggerPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'agentPresets':
        return <LazyAgentPresetsPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} onOpenPreset={onOpenPreset} />
      case 'shortcuts':
        return <LazyShortcutsPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'cliPlugins':
        return <LazyCliPluginsPanel onClose={closeActiveTool} toolsMenuOpen={toolsMenuOpen} />
      case 'agentCanvasWrite':
        return (
          <LazyAgentCanvasWriteRequestsPanel
            nodes={nodes}
            onClose={closeActiveTool}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
      case 'settings':
        return (
          <LazySettingsPanel
            onClose={closeActiveTool}
            projectDirectories={terminalDirectories}
            onPromptSaved={onPromptSaved}
            onBootstrapSaved={onBootstrapSaved}
            onQualityStandardSaved={onQualityStandardSaved}
            toolsMenuOpen={toolsMenuOpen}
          />
        )
    }
  })()

  return (
    <PanelOpenRequestContext.Provider value={openRequest}>
      <ToolPanelErrorBoundary
        activeTool={activeTool}
        toolsMenuOpen={toolsMenuOpen}
        onClose={closeActiveTool}
      >
        <Suspense
          fallback={
            <ToolPanelLoading
              activeTool={activeTool}
              toolsMenuOpen={toolsMenuOpen}
              onClose={closeActiveTool}
            />
          }
        >
          {panel}
        </Suspense>
      </ToolPanelErrorBoundary>
    </PanelOpenRequestContext.Provider>
  )
}
