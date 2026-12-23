// Tela principal do canvas: orquestra os blocos (terminais, notas, arquivos,
// grupos), suas conexões e a persistência. Geometria pura vive em
// services/node-geometry.ts, as regras de ligação arquivo↔terminal em
// services/file-terminal-links.ts, e a UI de toolbar/painéis em
// CanvasToolbar.tsx e CanvasToolPanels.tsx.
import { useI18n } from '../../i18n/useI18n'
import { translate } from '../../i18n/i18n-store'
import { useCallback, useEffect, useEffectEvent, useMemo, useReducer, useRef, useState, useSyncExternalStore, type CSSProperties } from 'react'
import {
  ReactFlow,
  Background,
  addEdge,
  applyEdgeChanges,
  applyNodeChanges,
  useEdgesState,
  SelectionMode,
  type Connection,
  type Edge,
  type EdgeChange,
  type Node,
  type NodeChange,
  type NodeMouseHandler,
  type NodeTypes,
  type MiniMapNodeProps,
  type Viewport,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import { Bell } from 'lucide-react'
import { TerminalNode } from './TerminalNode'
import { NoteNode } from './NoteNode'
import { AgentReviewsPanel } from './AgentReviewsPanel'
import { AgentScheduleNotice } from './AgentScheduleNotice'
import { ApprovalPanel } from './ApprovalPanel'
import { removeAgentSchedule } from '../services/agent-schedule'
import { DictationButton } from './DictationButton'
import { QuickQuestionButton } from './QuickQuestionButton'
import { CanvasScreensButton } from './CanvasScreensButton'
import { CanvasScreens, type NodeMenuAt } from './CanvasScreens'
import { atalhoDeMoverParaTela } from '../services/canvas-screens-shortcut'
import { MAIN_VIEW_ID, nextWindowWithView, positionsCenteredOn, registerViewCenter, viewCenter, windowsWithView } from '../services/canvas-screens'
import { syncContinuousFrom } from '../services/canvas-continuous'
import { useContinuousCanvas } from '../hooks/useContinuousCanvas'
import { useQuickQuestionSettings } from '../hooks/useQuickQuestionSettings'
import { useAgentPresets } from '../hooks/useAgentPresets'
import { useDictation } from '../hooks/useDictation'
import { useDictationShortcut } from '../hooks/useDictationShortcut'
import { useBeforeDelete } from '../hooks/useBeforeDelete'
import { textosDoReactFlow } from '../services/react-flow-textos'
import { useTerminalShortcuts } from '../hooks/useTerminalShortcuts'
import { formatShortcut, matchesShortcut } from '../services/dictation'
import { isCapturingShortcut } from '../services/canvas-shortcuts'
import { NodeColorMenu } from './NodeColorMenu'
import { copiarTexto } from '../../shared/ipc/copy-text'
import { resultadoDeIpc } from '../../shared/ipc/ipc-result'
import { frameClassName } from './frame-colors'
import { notificationClassName, unreadCategoryByNode } from '../terminal/notification-category'
import { agentUsageLiveStore } from '../../shared/agent-usage/agent-usage-live-store'
import { initialAutoFitState, markAutoFitExecuted, planAutoFit, registerViewportMove } from '../services/viewport-auto-fit'
import { DrawingNode } from './DrawingNode'
import { ExcalidrawDrawingNode } from './ExcalidrawDrawingNode'
import { DiagramNode } from './DiagramNode'
import { GroupNode } from './GroupNode'
import { FileNode } from './FileNode'
import { WebpageNode } from './WebpageNode'
import { NotionTasksNode } from './NotionTasksNode'
import { N8nExecutionsNode } from './N8nExecutionsNode'
import { CloudSessionNode } from './CloudSessionNode'
import { ClaudeApiNode } from './ClaudeApiNode'
import { claudeApiConversations } from '../services/claude-api-conversation-store'
import { createDraft as createCloudSessionDraft } from '../services/cloud-session-state'
import { TerminalDrawer, type TerminalDrawerPane } from './TerminalDrawer'
import { desistirDaReabertura, pedirJanela, prepararReabertura } from './detached-windows-memory'
import { auxIdDoTerminal, fecharJanelaDoTerminal, terminaisEmJanela } from './terminal-detach'
import {
  MAX_DRAWER_PANES,
  reduceDrawerPanes,
  type DrawerPanes,
  type DrawerPanesAction,
} from './terminal-drawer-panes'
import { PANE_DRAG_TYPE, type PaneDropZone } from './pane-drag'
import { isEmptyPane, newEmptyPaneId, type MosaicRect } from './terminal-mosaic'
import { readingProfileFor } from '../terminal/reading/reading-profiles'
import { TerminalDetailsPanel } from './TerminalDetailsPanel'
import { NODE_DRAG_HANDLE_CLASS } from './NodeHeader'
import {
  countTerminalOrder,
  createNodeDataReuse,
  createNodeStructureTracker,
  createReusePass,
  type NodeDataCacheEntry,
  type ReuseCacheEntry,
} from '../services/node-data-cache'
import {
  drawerNeedsEveryNode,
  INITIAL_NODE_MOUNT_LATCH,
  reduceNodeMountLatch,
  rectsIntersect,
  shouldKeepCanvasNodesMounted,
} from '../services/node-mount-latch'
import { CanvasToolbar } from './CanvasToolbar'
import { CanvasTopbar } from './CanvasTopbar'
import { CanvasStatusBar } from './CanvasStatusBar'
import { CanvasZoomPill } from './CanvasZoomPill'
import { CanvasAmbientLayer } from './CanvasAmbientLayer'
import { CanvasSurfacesProvider } from './CanvasSurfacesProvider'
import { useCanvasSurfaces } from '../hooks/canvas-surfaces-context'
import {
  useResizableSidebarWidth,
  type ResizableSidebarWidth,
} from '../hooks/useResizableSidebarWidth'
import { canvasSurfaceLayoutWarning, freeCanvasArea } from '../services/canvas-surfaces'
import { effectiveSidebarCollapsed, isNarrowViewport } from '../services/sidebar-narrow'
import { usePerformanceMode } from '../../shared/performance/performance-mode-context'
import { medidasDoEstilo, useEstiloVisual } from '../../shared/theme/estilo-visual'
import { useReducedMotionPreference, shouldReduceMotion } from '../../shared/accessibility/reduced-motion-preference'
import { CanvasPerformanceSuggestion } from './CanvasPerformanceSuggestion'
import { DrawerPinHint } from './DrawerPinHint'
import { shouldShowPinHint } from './terminal-drawer-pin'
import { WorkflowRecoveryNotice } from './WorkflowRecoveryNotice'
import { toolbarColumnOffset } from './toolbar-flyout'
import { CliSetupToast } from '../../setup/CliSetupNotice'
import { useUpdateStatus } from '../../updates/useUpdateStatus'
import { CanvasToolPanels } from './CanvasToolPanels'
import { TerminalsPanel } from './tools/TerminalsPanel'
import { applyOrder } from './tools/terminals-panel-reorder'
import { CanvasPanel } from './tools/CanvasPanel'
import { NotificationsPanel } from './NotificationsPanel'
import { TerminalSessionProvider } from '../terminal/TerminalSessionProvider'
import { useSessionSnapshotsSelector, useTerminalSessions } from '../terminal/terminal-session-context'
import type { TerminalTranscript } from '../terminal/terminal-session-api'
import {
  countUnreadCanvasNotifications,
  markCanvasNotificationsReadForNode,
  pruneCanvasNotifications,
} from '../terminal/canvas-notifications'
import { toSubmittedTerminalText } from '../terminal/terminal-input'
import { isKnownAgentCommand } from '../services/agent-launch-options'
import {
  isAgentSessionReference,
  type AgentResumeFailure,
  type AgentSessionReference,
} from '../services/agent-session'
import { loadAgentCliVersions, type AgentCliVersions } from '../services/agent-cli-versions'
import type { ListedAgentSession } from '../services/agent-session-list'
import {
  agentSessionPatch,
  chosenSessionPatch,
  resolveTerminalRelaunch,
  resumeFailurePatch,
  TERMINAL_RESTART_WAITING_CLI_VERSION,
  terminalResumeActionPatch,
  terminalResumeActionRelaunches,
  type TerminalResumeActionId,
} from '../services/terminal-resume-banner'
import { createTerminalRunRegistry } from '../services/terminal-run-registry'
import { captureRestoredTerminals } from '../services/surviving-terminals'
import type { RunFileOptions } from '../services/run-file-command'
import type { CanvasTool } from './tools/CanvasToolsMenu'
import { useCanvasPersistence } from '../hooks/useCanvasPersistence'
import { usePersistenceFailures, reportActionFailure } from '../services/canvas-persistence-status'
import { useCanvasProjects } from '../hooks/useCanvasProjects'
import { useCanvasTransfer } from '../hooks/useCanvasTransfer'
import {
  deleteCanvasEdge,
  loadCanvasEdges,
  saveCanvasEdge,
} from '../services/canvas-storage'
import {
  getDefaultNodeSize,
  findFreeNodePosition,
  findFreeNodePositions,
  detachFromGroup,
  getAbsoluteNodePosition,
  getNodeSize,
  isInside,
  type CanvasBounds,
} from '../services/node-geometry'
import { edgeHandlesBetween } from '../services/edge-handle-routing'
import { summarizeCanvasSelection } from '../services/canvas-selection'
import { onCanvasToolRequest } from '../services/open-tool-request'
import {
  agentLabelOf,
  announceFileNodeToTerminalNode,
  ANNOUNCE_FAILURE_MESSAGE,
  announceFileToTerminal,
  getLinkedFileNodeIds,
  requestRepoDiagnosis,
} from '../services/file-terminal-links'
import { createCanvasConnectionIndex } from '../services/canvas-connection-index'
import { releaseRemovedCanvasNodes } from '../services/canvas-node-removal'
import { isTemporaryFile } from '../services/canvas-removal-guard'
import { generatedMediaNode, imageNodeData } from '../services/generated-media-node'
import { CanvasProfilerBoundary } from '../services/canvas-performance-profiler.tsx'
import { announceAgentCollaboration } from '../services/agent-collaboration-links'
import { openAgentTeam } from '../services/agent-team-open'
import { buildModuleTeamLaunch, teamPlanLabel, type TeamLaunch } from '../services/agent-team-template'
import type { AgentModule } from '../services/agent-module'
import { writeCanvasFile } from '../services/canvas-file-create'
import { readAgentLaunchPreferences } from '../services/agent-launch-preferences'
import { guidesFolder, inheritWorktree, isolateLaunch, isolateLaunches } from '../services/worktree'
import { useOrchestrationQueue } from '../hooks/useOrchestrationQueue'
import { useInsercaoNoTerminal } from '../hooks/useInsercaoNoTerminal'
import { usePedidoAoAgente } from '../hooks/usePedidoAoAgente'
import { buildOrchestratedAgentOptions } from '../services/orchestrated-agents'
import {
  MAX_BATCH_TASKS,
  countOccupiedSlots,
  createOrchestration,
  layoutOrchestrationGroup,
  parseBatchText,
  patchOrchestrationTask as patchTask,
  startQueuedTasks,
} from '../services/orchestration-batch'
import { buildRedactedHandoffText } from '../services/account-continuation'
import { getAccountChainBridge } from '../services/account-chain-client'
import type {
  NewClaudeApiOptions,
  NewTerminalOptions,
  NewCloudSessionOptions,
} from '../services/new-terminal-options'
import { takePendingTerminal } from '../services/pending-terminal'
import {
  resolveTerminalSpawnPlan,
  terminalSpawnCacheDeps,
  terminalSpawnData,
  type RestoredAgentTerminals,
} from '../services/terminal-spawn-plan'
import {
  buildTerminalNodeData as buildTerminalNodeDataFrom,
  type TerminalNodeDataOptions,
} from '../services/terminal-node-data'
import { HandoffDialog } from './HandoffDialog'
import { PresetLaunchDialog } from './PresetLaunchDialog'
import { ClearCanvasDialog } from './ClearCanvasDialog'
import { MiniMapaDestacavel } from './MiniMapaDestacavel'
import { restoreDrawerPanes, saveDrawerPanes } from './drawer-panes-memory'
import { comMesaNosBlocos } from './BlocoNaMesa'
import { blocosForaDaMesa, painelDeBloco, useFluxoDaMesa, useMesaDeTrabalho } from './useMesaDeTrabalho'
import { BLOCOS_COM_JANELA, openBlockInWindow } from '../services/open-block-in-window'
import { SuperficieDestacavel } from '../../shared/janelas/SuperficieDestacavel'
import { useSuperficiesDestacadas } from '../../shared/janelas/superficie-contexto'
import { auxIdDaSuperficie, devolverSuperficie, esquecerSuperficiesSem, superficiesDestacadas } from '../../shared/janelas/superficies'
import { useToolLabels } from './tools/canvas-tool-labels'
import { checkAgentRequirements, usePresetLaunch } from '../hooks/usePresetLaunch'
import { missingRequirementsMessage, unsupportedProfileMessage } from '../services/preset-launch'
import type { AgentPreset } from '../services/agent-preset'
import { buildTaskWriterPreset } from '../services/notion-task-agent'
import type { NotionTasksSelection } from '../services/notion-tasks-selection'
import { TerminalShortcutsLayer } from './TerminalShortcutsLayer'
import { AccountSwitchDialog } from './AccountSwitchDialog'
import { AccountChainActionsContext } from '../hooks/account-chain-actions-context'
import { ProjectRootsContext } from '../hooks/project-roots-context'
import { CanvasLockContext } from '../hooks/canvas-lock-context'
import { useAccountContinuation } from '../hooks/useAccountContinuation'
import type { ContinuationReason } from '../services/account-switch-dialog'
import { formatClockTime, ptySessionIdForNode } from '../services/account-chain-view'
import { openSettings } from '../../settings/settings-events'
import { OnboardingMount } from '../../onboarding/OnboardingMount'
import { WATCHES_CANVAS_NODE_TYPES, nodeTypesKeyOf } from '../../onboarding/onboarding-canvas-triggers'
import { countArrangeableNodes } from '../services/canvas-matrix-layout'
import { useCanvasNotifications } from '../hooks/useCanvasNotifications'
import { useN8nFailureNotices } from '../hooks/useN8nFailureNotices'
import { useDomainNotices } from '../hooks/useDomainNotices'
import { useCanvasPrompts } from '../hooks/useCanvasPrompts'
import { useImageNodeActions } from '../hooks/useImageNodeActions'
import { useMatrixArrange } from '../hooks/useMatrixArrange'
import { useSidebarShortcuts } from '../hooks/useSidebarShortcuts'
import { SIDEBAR_ARRANGE_MODES, sidebarActionFromEvent } from '../services/sidebar-shortcuts'
import { useRouteHighlight } from '../hooks/useRouteHighlight'
import { useFocusAfterLayout } from '../hooks/useFocusAfterLayout'
import { useSafeViewport, type FlowPositionMapper } from '../hooks/useSafeViewport'
import { useWebpageOpeners } from '../hooks/useWebpageOpeners'
import type {
  CanvasAgentLaunchTask,
  CanvasImageArtifact,
  GroupNodeData,
  OrchestrationTask,
  CanvasNodeData,
  CanvasNodeType,
  DiagnosisRequestStatus,
  TerminalNodeData,
} from '../types'

/**
 * O que precisa durar a execução do app, não a montagem do canvas: blocos cujo
 * processo já subiu, agentes restaurados do disco, a escolha da faixa de
 * retomada e as conversas esquecidas (ver `terminal-run-registry.ts`). O PTY
 * continua vivo no processo principal quando o canvas desmonta (ida ao chat e
 * volta) E quando só a interface recarrega (Ctrl+R, "Recarregar interface",
 * "Recarregar app"): o `ensure()` da volta só reanexa (`reuseExisting`). Um
 * `Set` de módulo zerava no `location.reload` com o agente de pé, e o bloco
 * voltava a "aguardando escolha / Nada foi iniciado" — daí o `sessionStorage`
 * da janela, que sobrevive ao reload e zera quando a janela fecha, como os
 * PTYs. Se ele falhar, o registro segue em memória.
 */
const terminalRunRegistry = createTerminalRunRegistry(() => window.sessionStorage)

function markTerminalStarted(nodeId: string): void {
  terminalRunRegistry.markStarted(nodeId)
}


/** True only when the keyboard event originates from the bare canvas (not a
 *  field, terminal or panel) — so 'Q' toggles the mode only there. */
function isCanvasFocused(target: HTMLElement | null): boolean {
  if (!target) {
    return true
  }

  // The React Flow pane (and document body) count as "the canvas"; anything
  // inside an input/terminal/panel does not.
  return (
    target === document.body ||
    target.dataset.felixoRegion === 'canvas' ||
    target.classList.contains('react-flow__pane') ||
    target.closest('.react-flow__pane') !== null
  )
}

/** Human name → safe .md filename fragment (no accents/spaces/specials). */
function slugifyFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

type CanvasViewProps = {
  /** Switches the app to the chat screen. Rendered as a toolbar button so it
   * lives with the other auxiliary controls instead of floating over canvas
   * content (terminal windows can be panned/dragged under any screen corner). */
  onOpenChat: () => void
}

// A vista que a pessoa ajustou sobrevive à ida ao Chat, que desmonta o canvas. Só na memória: reabrir o app enquadra.
let vistaDaPessoa: Viewport | undefined

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'felixo:canvas-sidebar-collapsed'

/** Lida com storage indisponível (modo privado, testes) como "nunca recolhida". */
function readSidebarCollapsed(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === '1'
  } catch {
    return false
  }
}

function writeSidebarCollapsed(collapsed: boolean): void {
  try {
    window.localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, collapsed ? '1' : '0')
  } catch {
    // Sem armazenamento a sidebar só perde a memória do estado entre sessões.
  }
}

function subscribeToWindowResize(onChange: () => void): () => void {
  window.addEventListener('resize', onChange)
  return () => window.removeEventListener('resize', onChange)
}

function readNarrowViewport(): boolean {
  return isNarrowViewport(window.innerWidth)
}

/** Ferramenta que já está em janela própria: o pedido traz a janela para a frente. */
function focusDetachedTool(tool: CanvasTool): boolean {
  if (!superficiesDestacadas().some((item) => item.id === `tool:${tool}`)) return false
  void window.felixo?.auxWindows?.focus(auxIdDaSuperficie(`tool:${tool}`))
  return true
}

export function CanvasView({ onOpenChat }: CanvasViewProps) {
  // Fonte da verdade: o provider de superfícies embrulha `CanvasInner` por
  // fora, então o estado não pode morar dentro dele — ficaria inacessível
  // pra quem calcula `toolbarWidth` aqui. Lembrada entre sessões como as
  // outras preferências de layout (`panel-sizing.ts`, `terminal-drawer-pin.ts`).
  const [storedSidebarCollapsed, setStoredSidebarCollapsed] = useState(readSidebarCollapsed)
  const sidebarResize = useResizableSidebarWidth()
  // Janela estreita: a sidebar abre recolhida (ver `sidebar-narrow.ts`); expandir ali vale só enquanto ela seguir estreita.
  const narrowViewport = useSyncExternalStore(subscribeToWindowResize, readNarrowViewport, () => false)
  const [narrowExpanded, setNarrowExpanded] = useState(false)
  if (!narrowViewport && narrowExpanded) setNarrowExpanded(false)
  const sidebarCollapsed = effectiveSidebarCollapsed({ narrow: narrowViewport, stored: storedSidebarCollapsed, narrowExpanded })

  const changeSidebarCollapsed = useCallback(
    (collapsed: boolean) => {
      if (narrowViewport) {
        setNarrowExpanded(!collapsed)
        return
      }
      setStoredSidebarCollapsed(collapsed)
      writeSidebarCollapsed(collapsed)
    },
    [narrowViewport],
  )

  return (
    <TerminalSessionProvider>
      <CanvasSurfacesProvider
        toolbarWidth={toolbarColumnOffset(sidebarCollapsed, sidebarResize.width)}
      >
        <CanvasProfilerBoundary>
          <CanvasInner
            onOpenChat={onOpenChat}
            sidebarCollapsed={sidebarCollapsed}
            onSidebarCollapsedChange={changeSidebarCollapsed}
            sidebarResize={sidebarResize}
          />
        </CanvasProfilerBoundary>
      </CanvasSurfacesProvider>
    </TerminalSessionProvider>
  )
}

type CanvasInnerProps = CanvasViewProps & {
  sidebarCollapsed: boolean
  onSidebarCollapsedChange: (collapsed: boolean) => void
  sidebarResize: ResizableSidebarWidth
}

function CanvasInner({
  onOpenChat,
  sidebarCollapsed: parentSidebarCollapsed,
  onSidebarCollapsedChange: onParentSidebarCollapsedChange,
  sidebarResize,
}: CanvasInnerProps) {
  const { t, locale } = useI18n()
  const store = useTerminalSessions()
  // minimap já vem pronto do provider — computado uma vez a partir de
  // occupancy/viewport internamente, não recalculado aqui.
  const { occupancy, minimap: miniMap, viewport, sidebarAutoCollapsed, keepSurfaceOpen, surfaceDragging } = useCanvasSurfaces()
  // A sidebar fica fora do provider de superfícies: o arrasto dela entra aqui.
  const draggingSurface = surfaceDragging || sidebarResize.resizing
  const sidebarCollapsed = parentSidebarCollapsed || sidebarAutoCollapsed
  const onSidebarCollapsedChange = useCallback(
    (collapsed: boolean) => {
      keepSurfaceOpen('sidebar', !collapsed)
      onParentSidebarCollapsedChange(collapsed)
    },
    [keepSurfaceOpen, onParentSidebarCollapsedChange],
  )
  const layoutWarning = canvasSurfaceLayoutWarning(viewport, occupancy)
  // A largura da gaveta vai para a raiz do documento: a pilha de avisos vive no `body` e fica à esquerda dela.
  useEffect(() => {
    const raiz = document.documentElement.style
    raiz.setProperty('--felixo-drawer-width', `${occupancy.drawer}px`)
    return () => { raiz.removeProperty('--felixo-drawer-width') }
  }, [occupancy.drawer])
  const freeArea = freeCanvasArea(viewport, occupancy)
  const { performanceMode } = usePerformanceMode()
  const { grade } = medidasDoEstilo(useEstiloVisual())
  // No Modo Performance o selo de consumo dos blocos muda no máximo a cada 10 s.
  useEffect(() => agentUsageLiveStore.setPerformanceMode(performanceMode), [performanceMode])
  const prefersReducedMotion = useReducedMotionPreference()
  const reduceMotion = shouldReduceMotion(performanceMode, prefersReducedMotion)
  const {
    nodes,
    setNodes,
    hydrated,
    loadFailed,
    persistNode,
    persistNodeDataOnLeave,
    removeNode,
    cancelPendingSaves,
  } = useCanvasPersistence()
  const updates = useUpdateStatus()
  const persistenceFailures = usePersistenceFailures()
  // Declarado (e sincronizado) aqui, antes de qualquer efeito que o consuma:
  // o compilador do React proíbe modificar um ref que um efeito anterior já
  // leu, e a poda horária de notificações lá embaixo lê justamente este.
  // Mantido em ref para os callbacks que o usam continuarem estáveis — assim
  // arrastar um bloco não invalida os dados injetados de todos os outros.
  const nodesRef = useRef(nodes)
  useEffect(() => {
    nodesRef.current = nodes
  }, [nodes])
  // A mesma lista enquanto só posição, tamanho ou seleção mudam: o que é
  // estrutural (índice de conexões, dados injetados, rótulos do minimapa) parte
  // dela e não é recalculado a cada quadro de arrasto. Não ler posição dela.
  const [trackNodeStructure] = useState(() => createNodeStructureTracker<(typeof nodes)[number]>())
  const structuralNodes = useMemo(() => trackNodeStructure(nodes), [nodes, trackNodeStructure])
  const addImageNodeRef = useRef<
    (artifact: CanvasImageArtifact, position?: { x: number; y: number }) => string
  >(() => '')
  const [edges, setEdges] = useEdgesState<Edge>([])
  const [edgesHydrated, setEdgesHydrated] = useState(false)
  const { activeRouteKeys, markRouteDelivered, routeKey } = useRouteHighlight()
  const connectionIndex = useMemo(
    () => createCanvasConnectionIndex(structuralNodes, edges),
    [structuralNodes, edges],
  )
  const [terminalCanvasFilePaths, setTerminalCanvasFilePaths] = useState<
    Record<string, string[]>
  >({})
  const { projects, reloadProjects, addProjectFolder, removeProjectFolder } = useCanvasProjects()
  // Raiz autorizada das imagens relativas do Markdown nos blocos de arquivo.
  const projectRoots = useMemo(() => projects.map((project) => project.path), [projects])
  // A gaveta mostra de 1 a 4 agentes vivos. O painel em foco é o "terminal
  // aberto" do resto do canvas (Prompts, Skills, ditado, dock, notificações).
  const [drawerPanes, setDrawerPanes] = useState<DrawerPanes | null>(null)
  const drawerPanesRef = useRef<DrawerPanes | null>(null)
  // Um bloco ou um vazio em foco não é terminal: Prompts, Skills e ditado não têm destino.
  const focusedPaneId = drawerPanes?.focused
  const expandedTerminalId = useMemo(
    () => (focusedPaneId && nodes.some((node) => node.id === focusedPaneId && node.type === 'terminal') ? focusedPaneId : null),
    [focusedPaneId, nodes],
  )
  const expandedTerminalIdRef = useRef<string | null>(null)
  const commitDrawerPanes = useCallback((action: DrawerPanesAction | 'clear') => {
    // Painel fechado antes de a janela lembrada reabrir: a pessoa desistiu dela.
    if (action === 'clear') desistirDaReabertura(drawerPanesRef.current?.panes ?? [])
    else if (action.type === 'close-pane') desistirDaReabertura([action.id])
    const next = action === 'clear' ? null : reduceDrawerPanes(drawerPanesRef.current, action)
    if (next === drawerPanesRef.current) return
    drawerPanesRef.current = next
    expandedTerminalIdRef.current = next?.focused ?? null
    setDrawerPanes(next)
    saveDrawerPanes(next)
  }, [])
  const [terminalOpenRequest, setTerminalOpenRequest] = useState(0)
  const terminalFocusReturnRef = useRef<HTMLElement | null>(null)
  // Virtualization stays on while the drawer is open. Every node is mounted only
  // when something depends on it: a pane without a session, a webpage block, or
  // focus going back to a card outside the window; see `node-mount-latch.ts`.
  const [nodeMountLatch, dispatchNodeMountLatch] = useReducer(
    reduceNodeMountLatch,
    INITIAL_NODE_MOUNT_LATCH,
  )
  const drawerPaneIds = drawerPanes?.panes
  const drawerNeedsAllNodes = useSessionSnapshotsSelector(
    useCallback(
      (sessions: Record<string, unknown>) =>
        drawerNeedsEveryNode((drawerPaneIds ?? []).filter((id) => !isEmptyPane(id)), sessions, nodes),
      [drawerPaneIds, nodes],
    ),
    Object.is,
  )
  const keepCanvasNodesMounted = drawerNeedsAllNodes || shouldKeepCanvasNodesMounted(nodeMountLatch)
  const { fixados, caixaDeSelecao, semSelecaoDaMesa } = useMesaDeTrabalho(drawerPaneIds, structuralNodes, commitDrawerPanes)
  const drawerCloseGenerationRef = useRef(0)
  const [detailsTerminalId, setDetailsTerminalId] = useState<string | null>(null)
  // Passagem de responsabilidade em andamento: o histórico é capturado no
  // momento do clique, e não quando o usuário confirma — do contrário o agente
  // de origem continuaria escrevendo enquanto o diálogo está aberto e o
  // destino receberia um histórico diferente do que estava na tela.
  // `reason` só existe quando a passagem veio de uma detecção da cadeia (faixa
  // "Passar responsabilidade…" de um bloco fixo ou do Login do sistema).
  const [handoff, setHandoff] = useState<{
    sourceId: string
    transcript: string
    /** O terminal estava na tela alternativa: o transcript é só a tela. */
    screenOnly?: boolean
    /** Lendo a conversa do arquivo da sessão; a confirmação espera. */
    reading?: boolean
    fromSessionFile?: boolean
    truncated?: boolean
    reason?: ContinuationReason
  } | null>(null)
  // Abre a passagem com a tela capturada no clique; em tela cheia, troca pela
  // conversa do arquivo da sessão quando ela chega (sem arquivo, fica a tela).
  const openHandoffDialog = useCallback(
    (sourceId: string, screen: TerminalTranscript, reason?: ContinuationReason) => {
      const { text: transcript, screenOnly } = screen
      setHandoff({ sourceId, transcript, reason, reading: screenOnly === true })
      if (!screenOnly) return
      void store.getHandoffTranscript(sourceId).then((source) =>
        setHandoff((current) =>
          current?.sourceId === sourceId && current.reading
            ? {
                sourceId,
                reason,
                transcript: source.fromSessionFile ? source.text : transcript,
                screenOnly: !source.fromSessionFile,
                fromSessionFile: source.fromSessionFile,
                truncated: source.truncated,
              }
            : current,
        ),
      )
    },
    [store],
  )
  // 'select' = drag draws a selection box; 'pan' = drag grabs and moves the canvas.
  const [canvasMode, setCanvasMode] = useState<'select' | 'pan'>('select')
  // Lido pela topbar e pela status bar — sem isto os dois mostravam "100%"
  // fixo, independente do zoom real (`onMove` do React Flow é a única fonte
  // confiável: cobre scroll, pinça, os botões +/- e o "Ver tudo" programático).
  // A atmosfera do canvas recua conforme o trabalho aparece: com o canvas
  // vazio ela é o assunto; com muitos blocos ela vira só profundidade de fundo.
  const atmosfera = useMemo(() => {
    const total = nodes.length
    if (total <= 2) return 1
    if (total <= 6) return 0.75
    if (total <= 12) return 0.5
    return 0.3
  }, [nodes.length])

  const [vistaAoMontar] = useState(() => vistaDaPessoa)
  const [zoomPercent, setZoomPercent] = useState(() => Math.round((vistaAoMontar?.zoom ?? 1) * 100))
  const zoomPercentRef = useRef(zoomPercent)
  // Estado do enquadramento automático (ver `viewport-auto-fit.ts`): depois que a
  // pessoa mexe na visão, mudança de layout não pode mais reenquadrar.
  const autoFitStateRef = useRef(initialAutoFitState(vistaAoMontar !== undefined))
  const handleCanvasMove = useCallback((
    event: unknown,
    viewport: Viewport,
  ) => {
    syncContinuousFrom(MAIN_VIEW_ID)
    // `event` é null para movimento programático (nosso ajuste, botões de zoom, foco).
    autoFitStateRef.current = registerViewportMove(
      autoFitStateRef.current,
      performance.now(),
      event !== null && event !== undefined,
    )
    // O enquadramento de um canvas importado ou limpo esquece a vista do anterior.
    vistaDaPessoa = autoFitStateRef.current.userMoved ? viewport : undefined
    const nextZoomPercent = Math.round(viewport.zoom * 100)
    if (nextZoomPercent === zoomPercentRef.current) return
    zoomPercentRef.current = nextZoomPercent
    setZoomPercent(nextZoomPercent)
  }, [])
  // Trava de interação: mesmo comportamento do antigo botão do React Flow,
  // agora dentro da pílula de zoom.
  const [canvasLocked, setCanvasLocked] = useState(false)
  const canvasLockedRef = useRef(canvasLocked)
  useEffect(() => {
    canvasLockedRef.current = canvasLocked
  }, [canvasLocked])
  const [activeTool, setActiveTool] = useState<CanvasTool | null>(null)
  // Prompts e Skills digitam no terminal da gaveta, mas o clique na barra lateral
  // fecha a gaveta não fixada: guarda quando isso aconteceu para ensinar o Fixar.
  const drawerOutsideCloseAtRef = useRef<number | null>(null)
  const [pinHint, setPinHint] = useState(false)
  const [toolOpenRequest, setToolOpenRequest] = useState(0)
  // Ferramentas em janela própria seguem abertas ao lado da que está no canvas.
  const detachedSurfaces = useSuperficiesDestacadas()
  const detachedTools = detachedSurfaces.filter((item) => item.id.startsWith('tool:')).map((item) => item.id.slice(5) as CanvasTool)
  // Ordem fixa: destacar não pode mudar a posição (e remontar) as demais.
  const hasDetachedNodes = detachedSurfaces.some((item) => item.id.startsWith('node:'))
  const miniMapDetached = detachedSurfaces.some((item) => item.id === 'minimap')
  const mountedTools = [...new Set([...detachedTools, ...(activeTool ? [activeTool] : [])])].sort()
  const toolLabels = useToolLabels()
  const closeTool = useCallback((tool: CanvasTool) => {
    devolverSuperficie(`tool:${tool}`)
    setActiveTool((current) => (current === tool ? null : current))
  }, [])
  // Todo pedido de ABRIR uma ferramenta passa por aqui (o alternar da barra
  // não: ele troca o painel ou fecha). O contador faz o painel que já está
  // aberto, mas na animação de saída, desistir de fechar; só `setActiveTool`
  // com o mesmo valor não renderiza e o painel fecharia contra o pedido.
  const openTool = useCallback((tool: CanvasTool) => {
    if (focusDetachedTool(tool)) return
    // Os detalhes do terminal ocupam o mesmo lugar: saem para a ferramenta aparecer.
    setDetailsTerminalId(null)
    setActiveTool(tool)
    setToolOpenRequest((current) => current + 1)
  }, [])
  // Atalho de editor para a busca global do canvas. Captura antes do xterm:
  // o terminal pode parar eventos no próprio textarea, mas Ctrl/Cmd+K deve
  // abrir a busca independentemente de onde o foco esteja no workspace.
  // Durante limpar/importar o overlay só bloqueia o ponteiro: os atalhos (este, Q e Delete) também esperam (ref, porque `isBusy` vem depois).
  const isBusyRef = useRef(false)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'k') {
        return
      }
      if (isBusyRef.current || isCapturingShortcut(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      openTool('search')
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [openTool])
  // Um painel pede outro (ex.: item nativo do catálogo de MCPs abre a função).
  useEffect(() => onCanvasToolRequest(openTool), [openTool])
  const {
    acknowledgeNodeNotifications,
    clearReadNotifications,
    markAllNotificationsRead,
    markNotificationRead,
    notificationHistory,
    notificationVolume,
    removeNotification,
    setNotificationHistory,
    systemNotifications,
    toggleNotificationMuted,
  } = useCanvasNotifications({ hydrated, loadFailed, nodes, store })
  // Abrir o terminal É ler a notificação dele. Todo caminho de abertura
  // (clique no bloco do canvas, dock de terminais, item do painel) passa por
  // aqui, então visitar o agente limpa a marca na hora em vez de deixar uma
  // notificação fantasma que só o painel sabia apagar.
  const openTerminal = useCallback(
    (nodeId: string, options?: { sideBySide?: boolean; beside?: string; area?: MosaicRect; replace?: string }) => {
      const active = document.activeElement
      const trigger = Array.from(
        document.querySelectorAll<HTMLElement>('[data-terminal-expand-trigger]'),
      ).find((element) => element.dataset.terminalExpandTrigger === nodeId)
      if (trigger) {
        // A programmatic activation (dock row, keyboard command, or an E2E
        // click) may not leave the button as document.activeElement. Capture
        // the actual trigger up front so closing the drawer has a stable
        // focus target even when React Flow rerenders the node.
        terminalFocusReturnRef.current = trigger
      } else if (
        active instanceof HTMLElement &&
        // O item do "+" some junto com o menu: não serve para devolver o foco depois.
        !active.closest('[data-canvas-terminal-drawer], .felixo-header-menu') &&
        active !== document.body
      ) {
        terminalFocusReturnRef.current = active
      }
      dispatchNodeMountLatch({ type: 'drawer-opened' })
      commitDrawerPanes({
        type: 'open',
        id: nodeId,
        sideBySide: options?.sideBySide,
        beside: options?.beside,
        area: options?.area,
        replace: options?.replace,
      })
      setTerminalOpenRequest((current) => current + 1)
      acknowledgeNodeNotifications(nodeId)
      setNotificationHistory((current) =>
        markCanvasNotificationsReadForNode(current, nodeId),
      )
    },
    [acknowledgeNodeNotifications, commitDrawerPanes, setNotificationHistory],
  )
  // Bloco arrastado pelo nome na lista Elementos: a gaveta (ou o canvas, com ela fechada) recebe o que for solto.
  const [listDrag, setListDrag] = useState<string | null>(null)
  const dropNodeOnDrawer = useCallback(
    (nodeId: string, target: string, zone: PaneDropZone, outer: boolean, area: MosaicRect) => {
      const full = (drawerPanesRef.current?.panes.length ?? 0) >= MAX_DRAWER_PANES
      // No meio do painel (ou sem lugar para mais um), o bloco ocupa o lugar dele.
      if (zone === 'center' || full) return openTerminal(nodeId, { replace: target })
      openTerminal(nodeId, { sideBySide: true, beside: target, area })
      commitDrawerPanes({ type: 'move', id: nodeId, target: outer ? null : target, side: zone, area })
    },
    [commitDrawerPanes, openTerminal],
  )

  // "Abrir em janela" pelo cartão: o painel da gaveta é quem destaca o xterm vivo.
  const openTerminalInWindow = useCallback(
    (nodeId: string) => {
      const modo = terminaisEmJanela().get(nodeId)
      if (modo) {
        void window.felixo?.auxWindows?.focus(auxIdDoTerminal(nodeId, modo))
        return
      }
      pedirJanela(nodeId)
      openTerminal(nodeId, { sideBySide: true })
    },
    [openTerminal],
  )

  const closeExpandedTerminal = useCallback(() => {
    const closingId = expandedTerminalIdRef.current ?? expandedTerminalId
    const active = document.activeElement
    const focusWasInside =
      active instanceof HTMLElement &&
      Boolean(active.closest('[data-canvas-terminal-drawer]'))
    // Só monta tudo se o foco precisa voltar a um cartão que a virtualização
    // desmontou, ou se já estava tudo montado (ver o comentário abaixo).
    const cardUnmounted =
      focusWasInside &&
      !Array.from(document.querySelectorAll<HTMLElement>('[data-terminal-expand-trigger]')).some(
        (element) => element.dataset.terminalExpandTrigger === closingId,
      )
    commitDrawerPanes('clear')
    drawerCloseGenerationRef.current += 1
    const generation = drawerCloseGenerationRef.current
    dispatchNodeMountLatch({ type: 'drawer-closed', generation, settle: keepCanvasNodesMounted || cardUnmounted })
    // Only turn virtualization back on once the drawer-less layout has
    // settled: in the same batch React Flow would still compute the visible
    // nodes with the old container width, unmounting and remounting the cards
    // under the drawer's strip (a webview there would reload).
    const settleAfterLayout = () =>
      window.requestAnimationFrame(() =>
        window.requestAnimationFrame(() =>
          dispatchNodeMountLatch({ type: 'settled', generation }),
        ),
      )
    if (!focusWasInside) {
      settleAfterLayout()
      return
    }

    const isOutsideVisibleArea = (element: Element) => {
      const container = flowContainerRef.current
      return Boolean(
        container &&
          !rectsIntersect(element.getBoundingClientRect(), container.getBoundingClientRect()),
      )
    }
    // Focus parked in a node outside the visible area keeps every node mounted
    // until it leaves that node; releasing earlier would unmount the card with
    // the focus inside (it would drop to <body>). Tab to another control of an
    // off-screen card hands the hold over to the new element.
    const holdWhileFocusInHiddenNode = (element: HTMLElement) => {
      element.addEventListener(
        'focusout',
        (event) => {
          const next = event.relatedTarget
          const nextNode = next instanceof HTMLElement ? next.closest('.react-flow__node') : null
          if (next instanceof HTMLElement && nextNode && isOutsideVisibleArea(nextNode)) {
            holdWhileFocusInHiddenNode(next)
            return
          }
          dispatchNodeMountLatch({ type: 'restored-focus-left', generation })
        },
        { once: true },
      )
    }

    const restoreFocus = (attempt: number) => {
      const remembered = terminalFocusReturnRef.current
      const trigger = closingId
        ? Array.from(
            document.querySelectorAll<HTMLElement>('[data-terminal-expand-trigger]'),
          ).find((element) => element.dataset.terminalExpandTrigger === closingId)
        : null
      const target = remembered?.isConnected ? remembered : trigger
      if (target) {
        target.focus({ preventScroll: true })
        terminalFocusReturnRef.current = target
        const node = target.closest('.react-flow__node')
        if (node && document.activeElement === target && isOutsideVisibleArea(node)) {
          dispatchNodeMountLatch({ type: 'focus-restored-to-node', generation })
          holdWhileFocusInHiddenNode(target)
        } else {
          settleAfterLayout()
        }
        return
      }
      // onlyRenderVisibleElements can temporarily unmount the terminal while
      // the drawer's occupancy is being removed. Retry after React Flow has
      // restored the node before falling back to the canvas region.
      if (attempt < 12) {
        window.requestAnimationFrame(() => restoreFocus(attempt + 1))
        return
      }
      flowContainerRef.current?.focus({ preventScroll: true })
      settleAfterLayout()
    }
    window.requestAnimationFrame(() => restoreFocus(0))
  }, [commitDrawerPanes, expandedTerminalId, keepCanvasNodesMounted])

  const closeHandoff = useCallback(() => {
    setHandoff(null)
    window.requestAnimationFrame(() => {
      // A opção mora no menu "⋯", que já fechou: o foco volta ao botão do menu daquele painel.
      document
        .querySelector<HTMLElement>('[data-felixo-pane-focused="true"] [data-felixo-header-menu="painel"]')
        ?.focus()
    })
  }, [])

  // Read items older than the retention window drop out of the history, and so
  // do notifications whose terminal no longer exists — an unread one never
  // expires on age alone, so a closed agent's history would linger forever.
  // Checked hourly so a long-lived window expires them without a reload.
  //
  // `nodesRef` em vez de `nodes` nas dependências: recriar o intervalo a cada
  // mudança de node reiniciaria a hora de espera sem parar.
  useEffect(() => {
    // Sem leitura do canvas não há como saber quais terminais existem.
    if (!hydrated || loadFailed) return

    const prune = () =>
      setNotificationHistory((current) => {
        const pruned = pruneCanvasNotifications(
          current,
          Date.now(),
          undefined,
          nodesRef.current
            .filter((node) => node.type === 'terminal')
            .map((node) => node.id),
        )
        return pruned.length === current.length ? current : pruned
      })

    prune()
    const timer = setInterval(prune, 60 * 60 * 1000)
    return () => clearInterval(timer)
  }, [hydrated, loadFailed, setNotificationHistory])

  // Só os terminais existentes contam — a mesma regra que o painel usa para
  // montar a lista. Sem isso o badge somava notificações de blocos já
  // fechados e ficava marcando um número que o painel não reconhecia.
  // Atualização pendente mostrada como item fixo no painel de notificações,
  // no lugar do antigo aviso flutuante no canto da tela — `showToast` só é
  // true para 'available'/'downloading'/'downloaded' (nunca 'error'), então
  // isso nunca vira ruído sobre uma falha passageira de rede.
  const updateNotificationItem = useMemo(() => {
    if (!updates.presentation.showToast || updates.dismissed) return null
    return {
      presentation: updates.presentation,
      onInstall: updates.install,
      onDismiss: updates.dismiss,
    }
  }, [updates.presentation, updates.dismissed, updates.install, updates.dismiss])
  const notificationCount = useMemo(
    () =>
      countUnreadCanvasNotifications(
        notificationHistory,
        structuralNodes.filter((node) => node.type === 'terminal').map((node) => node.id),
      ) + (updateNotificationItem ? 1 : 0),
    [notificationHistory, structuralNodes, updateNotificationItem],
  )
  // Dock do macOS: número de agentes não lidos (some ao desligar o aviso do sistema).
  const systemAttentionEnabled = systemNotifications.enabled
  const unreadAgentCount = notificationCount - (updateNotificationItem ? 1 : 0)
  useEffect(() => {
    void window.felixo?.desktopAttention?.setUnread(systemAttentionEnabled ? unreadAgentCount : 0)
  }, [systemAttentionEnabled, unreadAgentCount])
  // Rótulo de cada agente no minimapa, por id: antes era um `nodes.find` por
  // bloco desenhado (O(N²), 2 ms por quadro com 1.000 blocos).
  const miniMapLabels = useMemo(
    () =>
      new Map(
        structuralNodes
          .filter((node) => node.type === 'terminal')
          .map((node) => [node.id, String(node.data.label || node.data.command || 'Agente')]),
      ),
    [structuralNodes],
  )
  const miniMapNode = useCallback(
    (props: MiniMapNodeProps) => {
      const label = miniMapLabels.get(props.id) ?? ''
      const labelFontSize = Math.max(10, Math.min(props.height * 0.22, props.width * 0.08))

      return (
        <g>
          <rect
            x={props.x}
            y={props.y}
            width={props.width}
            height={props.height}
            rx={props.borderRadius}
            // Por `style`, não por atributo: as cores são `var(--f-minimap-*)`,
            // e atributo de apresentação do SVG não resolve variável CSS.
            style={{
              fill: props.color || '#3f3f46',
              stroke: props.strokeColor || '#52525b',
            }}
            strokeWidth={props.strokeWidth}
          />
          {label && (
            <text
              x={props.x + 5}
              y={props.y + props.height / 2}
              style={{ fill: 'var(--f-minimap-label)' }}
              fontSize={labelFontSize}
              fontWeight="600"
              fontFamily="sans-serif"
              dominantBaseline="middle"
              textLength={Math.max(1, props.width - 10)}
              lengthAdjust="spacingAndGlyphs"
              pointerEvents="none"
            >
              {label}
            </text>
          )}
        </g>
      )
    },
    [miniMapLabels],
  )
  const {
    isClearing,
    isBusy,
    canvasRevision,
    isConfirmingClear,
    requestClear,
    cancelClear,
    clearAll,
    exportAll,
    importFile,
  } = useCanvasTransfer({
    nodes,
    edges,
    store,
    cancelPendingSaves,
    persistNode,
    setNodes,
    setEdges,
    locked: canvasLocked,
    ready: hydrated && edgesHydrated,
    onReset: () => {
      commitDrawerPanes('clear')
      // Limpar/importar descarta os blocos: não há gatilho para devolver foco
      // nem cartão na faixa da gaveta para preservar — solta na hora.
      drawerCloseGenerationRef.current += 1
      const generation = drawerCloseGenerationRef.current
      dispatchNodeMountLatch({ type: 'drawer-closed', generation, settle: false })
      setActiveTool(null)
    },
  })
  useEffect(() => {
    isBusyRef.current = isBusy
  }, [isBusy])
  const {
    availableSkillsRef,
    reloadAvailableSkills,
    everyAgentMcpIdsRef,
    bootstrapPromptRef,
    fileLinkPromptRef,
    projectGuides,
    qualityInputs,
    qualityPromptFor,
    qualityStandard,
    qualityStandardRef,
  } = useCanvasPrompts(nodes)
  // Agent terminals that already existed on disk the moment the app booted —
  // i.e. left open from a previous run, so whatever they were doing may not
  // have finished. Captured once, right when hydration lands, from the raw
  // persisted list (before any node created *this* session can join it).
  // Used to type "/resume" instead of the usual standing instruction on
  // their first spawn this session; never touches persisted data (read by
  // the render-only nodes memo below, not by anything that gets saved). The
  // capture and its readiness live in one state update: TerminalNode must not
  // call ensure() before this snapshot is available, otherwise its idempotent
  // first spawn would receive the normal prompt and could never be replaced.
  //
  // A captura passa pelo registro da execução (`terminalRunRegistry`), porque
  // o canvas remonta na volta do chat e a interface pode recarregar sozinha,
  // com os PTYs de pé no processo principal. Quem já era restaurado continua
  // sendo — o Reiniciar segue o mesmo plano de antes da ida ao chat —, mas só
  // os restaurados ainda sem processo (`holdable`) podem ser segurados por uma
  // retomada pendente. Na mesma atualização volta a escolha feita na faixa
  // nesta execução: a reidratação do disco a perde (é transitória), e sem ela
  // a faixa de falha reapareceria sobre a conversa já escolhida.
  const [restoredAgentTerminals, setRestoredAgentTerminals] = useState<RestoredAgentTerminals>(
    () => ({ captured: false, ids: new Set(), holdable: new Set() }),
  )
  const restoredAgentTerminalIdsCapturedRef = useRef(false)
  // Versão instalada de cada CLI de agente, para o plano de retomada decidir
  // pelo que está instalado agora (`explainAgentResume`). `null` enquanto o
  // processo principal responde: só o bloco restaurado cujo método depende da
  // versão (Gemini) espera por ela; o processo principal limita a espera com
  // o tempo-limite do `--version`. Relida a cada montagem do canvas — o
  // processo principal guarda a leitura por alguns minutos.
  const [agentCliVersions, setAgentCliVersions] = useState<AgentCliVersions | null>(null)
  useEffect(() => {
    let active = true
    void loadAgentCliVersions().then((versions) => {
      if (active) setAgentCliVersions(versions)
    })
    return () => {
      active = false
    }
  }, [])
  useEffect(() => {
    if (!hydrated || restoredAgentTerminalIdsCapturedRef.current) {
      return
    }
    restoredAgentTerminalIdsCapturedRef.current = true
    const agentIds = nodes.filter((node) => node.type === 'terminal' && isKnownAgentCommand(node.data.command)).map((node) => node.id)
    captureRestoredTerminals(terminalRunRegistry, agentIds, (capture) =>
      setRestoredAgentTerminals({ captured: true, ids: capture.restored, holdable: capture.holdable }))
    // Sem `persistNode`: `resumeChoice` é transitória e nunca vai para o disco.
    setNodes((current) => terminalRunRegistry.applyChoices(current))
  }, [hydrated, nodes, setNodes])
  // Reabre a gaveta nos terminais que estavam em janela própria na execução
  // anterior; cada painel destaca o seu quando o terminal existir.
  useEffect(() => {
    if (!hydrated || !restoredAgentTerminals.captured) return
    const terminais = new Set(nodesRef.current.filter((node) => node.type === 'terminal').map((node) => node.id))
    // O mosaico volta uma vez por execução; as janelas lembradas destacam por cima dele.
    if (!drawerRestoredRef.current) {
      drawerRestoredRef.current = true
      const saved = restoreDrawerPanes(new Set(nodesRef.current.filter((node) => node.type !== 'group').map((node) => node.id)))
      if (saved) {
        dispatchNodeMountLatch({ type: 'drawer-opened' })
        commitDrawerPanes({ type: 'restore', state: saved })
      }
    }
    const abertos = drawerPanesRef.current?.panes ?? []
    prepararReabertura(terminais).forEach((id, indice) => openTerminal(id, { sideBySide: indice > 0 || abertos.length > 0 }))
  }, [hydrated, restoredAgentTerminals.captured, openTerminal, commitDrawerPanes])
  const drawerRestoredRef = useRef(false)
  // Bloco apagado (ou de outra execução) não segura nem reabre janela.
  useEffect(() => {
    if (hydrated && !loadFailed) esquecerSuperficiesSem(new Set(nodes.map((node) => node.id)))
  }, [hydrated, loadFailed, nodes])
  const flowContainerRef = useRef<HTMLDivElement>(null)
  const flowInstanceRef = useRef<FlowPositionMapper | null>(null)
  const [flowReady, setFlowReady] = useState(false)
  // Espelho de edges para os callbacks injetados nos dados dos nodes (o de
  // nodes fica lá em cima, junto da origem). Ler por ref mantém esses
  // callbacks referencialmente estáveis, então arrastar um bloco não invalida
  // os dados injetados de todos os outros (ver o cache de nodes abaixo).
  const edgesRef = useRef(edges)
  // Per-node cache of injected data objects: while a node's inputs don't
  // change, the same data object is reused, letting React.memo skip re-renders
  // of untouched blocks during drags/pans — important on low-end hardware.
  // Held in useState (not a ref) so it can be read inside useMemo during
  // render; the Map instance is stable across renders.
  const [nodeDataCache] = useState(
    () => new Map<string, NodeDataCacheEntry>(),
  )
  // Os objetos entregues ao React Flow (nó, nó com moldura, aresta) também
  // são reaproveitados: ele só pula o NodeWrapper quando recebe o MESMO objeto.
  const [renderedNodeCache] = useState(() => new Map<string, ReuseCacheEntry<Node>>())
  const [framedNodeCache] = useState(() => new Map<string, ReuseCacheEntry<Node>>())
  const [routedEdgeCache] = useState(() => new Map<string, ReuseCacheEntry<Edge>>())

  const {
    centerNodeInSafeArea,
    fitBoundsSafely,
    fitCanvasViewSafely,
    getSafeCanvasScreenRect,
  } = useSafeViewport({ flowContainerRef, flowInstanceRef, occupancy, reduceMotion })

  useEffect(() => {
    if (!hydrated || !flowReady) {
      return undefined
    }

    // `fitCanvasViewSafely` muda a cada mudança de layout; sem este plano cada
    // abrir/fechar de gaveta ou painel jogava fora o pan e o zoom da pessoa.
    const plan = planAutoFit(autoFitStateRef.current, canvasRevision, draggingSurface)
    autoFitStateRef.current = plan.state
    if (!plan.fit) {
      return undefined
    }

    const frame = window.requestAnimationFrame(() => {
      // A janela de "movimento nosso" abre agora, na execução (não no plano).
      autoFitStateRef.current = markAutoFitExecuted(autoFitStateRef.current, performance.now())
      fitCanvasViewSafely(0)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [canvasRevision, draggingSurface, fitCanvasViewSafely, flowReady, hydrated])

  useEffect(() => {
    edgesRef.current = edges
  }, [edges])

  // 'Q' toggles select/pan, but only when the canvas itself is focused — never
  // while typing in a field, terminal or tool panel.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'q' || event.metaKey || event.ctrlKey || event.altKey) {
        return
      }

      if (isBusyRef.current || !isCanvasFocused(event.target as HTMLElement | null)) {
        return
      }

      setCanvasMode((mode) => (mode === 'select' ? 'pan' : 'select'))
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])

  // Hydrate persisted connections once.
  useEffect(() => {
    let cancelled = false
    void loadCanvasEdges()
      .then((loaded) => {
        if (!cancelled) {
          setEdges(loaded)
        }
      })
      .finally(() => {
        if (!cancelled) {
          setEdgesHydrated(true)
        }
      })
    return () => {
      cancelled = true
    }
  }, [setEdges])

  useEffect(() => {
    if (!edgesHydrated) {
      return
    }

    let cancelled = false

    async function resolveConnectedCanvasFiles() {
      const nextPaths: Record<string, string[]> = {}
      const terminalNodes = connectionIndex.terminalNodes

      await Promise.all(
        terminalNodes.map(async (terminalNode) => {
          const fileNames = connectionIndex.getConnectedCanvasFileNames(terminalNode.id)
          if (fileNames.length === 0) {
            return
          }

          const resolved = await Promise.all(
            fileNames.map((name) => window.felixo?.canvasFiles?.resolve({ name })),
          )
          const paths = resolved.flatMap((result) =>
            result?.ok && result.path ? [result.path] : [],
          )
          if (paths.length > 0) {
            nextPaths[terminalNode.id] = paths
          }
        }),
      )

      if (!cancelled) {
        setTerminalCanvasFilePaths(nextPaths)
      }
    }

    void resolveConnectedCanvasFiles()

    return () => {
      cancelled = true
    }
  }, [connectionIndex, edgesHydrated])

  const updateNodeData = useCallback(
    (nodeId: string, patch: Record<string, unknown>) => {
      // A escolha da faixa de retomada não vai para o disco, mas precisa
      // sobreviver à ida ao chat: todo patch que mexe nela passa pelo registro
      // da execução (ver a captura dos restaurados).
      terminalRunRegistry.recordNodePatch(nodeId, patch)
      setNodes((current) => {
        const next = current.map((item) =>
          item.id === nodeId ? { ...item, data: { ...item.data, ...patch } } : item,
        )
        const changed = next.find((item) => item.id === nodeId)
        if (changed) {
          persistNode(changed)
        }
        return next
      })
    },
    [setNodes, persistNode],
  )

  // Como `updateNodeData`, mas o patch sai do `data` ATUAL do bloco (dentro do
  // `setNodes`), não de uma leitura que pode estar um render atrás. As regras
  // de retomada comparam com o que está gravado (a conversa anterior, por
  // exemplo); ler de `nodesRef` aqui arriscaria comparar com a versão velha.
  // `null` = nada a gravar.
  const updateNodeDataFrom = useCallback(
    (nodeId: string, derive: (data: CanvasNodeData) => Partial<CanvasNodeData> | null) => {
      setNodes((current) => {
        let changed: (typeof current)[number] | undefined
        const next = current.map((item) => {
          if (item.id !== nodeId) return item
          const patch = derive(item.data)
          if (!patch) return item
          // Mesmo espelho de `updateNodeData` (a escolha da faixa). Dentro do
          // atualizador porque o patch só existe aqui; gravar o mesmo valor
          // de novo, se o React repetir o atualizador, não muda nada.
          terminalRunRegistry.recordNodePatch(nodeId, patch)
          changed = { ...item, data: { ...item.data, ...patch } }
          return changed
        })
        if (!changed) return current
        persistNode(changed)
        return next
      })
    },
    [setNodes, persistNode],
  )

  // Conversa descoberta pelo processo principal: grava a referência (e a
  // pasta real do PTY) e, se o ID mudou, guarda a anterior em vez de
  // descartá-la — ver `agentSessionPatch`. A conversa que a pessoa mandou
  // esquecer não volta: o processo principal reemite a do PTY vivo a cada
  // reanexo (volta do chat, reload da interface), e regravá-la desfaria o
  // "Esquecer associação". Outra conversa (processo novo) volta a valer.
  const handleAgentSession = useCallback(
    (nodeId: string, reference: AgentSessionReference) => {
      if (!terminalRunRegistry.acceptAgentSession(nodeId, reference.sessionId)) return
      updateNodeDataFrom(nodeId, (data) => agentSessionPatch(data, reference, Date.now()))
    },
    [updateNodeDataFrom],
  )

  // "Esquecer associação" (cartão e painel de detalhes) é o único apagamento
  // explícito: leva a conversa atual e a falha registrada para ela; a anterior
  // (`previousAgentSession`) fica como histórico. O registro da execução
  // guarda o ID esquecido — o do bloco e o que o store ainda tem ao vivo —
  // para o reanexo não o regravar (ver `handleAgentSession`). O do bloco sai
  // do `data` atual, dentro do atualizador; registrar o mesmo ID duas vezes,
  // se o React repetir o atualizador, não muda nada.
  const forgetAgentSession = useCallback(
    (nodeId: string) => {
      terminalRunRegistry.forgetAgentSessions(nodeId, [
        store.getSessionMetadata(nodeId)?.agentSession?.sessionId,
      ])
      updateNodeDataFrom(nodeId, (data) => {
        const saved = (data as { agentSession?: unknown }).agentSession
        if (isAgentSessionReference(saved)) {
          terminalRunRegistry.forgetAgentSessions(nodeId, [saved.sessionId])
        }
        return { agentSession: undefined, resumeFailure: undefined }
      })
    },
    [store, updateNodeDataFrom],
  )

  // A CLI recusou a retomada (conversa inexistente, login). Registrar em vez
  // de repetir: o próximo spawn deste bloco espera a escolha da pessoa, e a
  // faixa diz por quê. A conversa associada continua gravada.
  const handleResumeFailure = useCallback(
    (nodeId: string, reason: AgentResumeFailure['reason'], attempted?: AgentSessionReference) =>
      updateNodeDataFrom(nodeId, (data) => resumeFailurePatch(data, reason, Date.now(), attempted)),
    [updateNodeDataFrom],
  )

  // Os relançamentos disparados de dentro dos blocos (Reiniciar do cartão e da
  // gaveta, botões da faixa de retomada) leem o `data` já renderizado — é nele
  // que está o texto de largada resolvido (padrão de qualidade, passagem) e o
  // plano de retomada. Refs, sincronizados depois do render, mantêm esses
  // callbacks estáveis: recriá-los invalidaria o cache de `data` de todos os
  // blocos a cada render.
  const renderedNodesRef = useRef<ReadonlyArray<{ id: string; type?: string; data: object }>>([])
  // O cartão "Agente na nuvem" abre terminais (teleport, confiar na pasta), mas
  // `addTerminalNode` só existe depois deste ponto: a ponte estável é um ref.
  // "Abrir agente" na tela de presets: o configurador aplica o preset e abre.
  // Com `launch: false` (Escrever tarefas) ele só abre o formulário, para a pessoa escolher modelo e esforço.
  const [presetOpenRequest, setPresetOpenRequest] = useState<{ preset: AgentPreset; nonce: number; launch?: false }>()
  // Só mostra o formulário: com a barra lateral recolhida (janela estreita) ele abriria escondido.
  const openPresetForm = useCallback((preset: AgentPreset) => {
    if (sidebarCollapsed) onSidebarCollapsedChange(false)
    setPresetOpenRequest((current) => ({ preset, nonce: (current?.nonce ?? 0) + 1, launch: false }))
  }, [sidebarCollapsed, onSidebarCollapsedChange])
  const writeTasksFromNotion = useCallback((selection: NotionTasksSelection) => {
    const preset = buildTaskWriterPreset(selection)
    if (preset) openPresetForm(preset)
  }, [openPresetForm])
  // Mesma ponte para o lote do bloco Tarefas Notion: `startTaskBatch` também vem depois.
  const startTaskBatchRef = useRef<(tasks: CanvasAgentLaunchTask[], cwd: string) => Promise<{ ok: boolean; message: string }>>(
    async () => ({ ok: false, message: translate('blocos.view.carregando') }),
  )
  const openNotionBatch = useCallback((tasks: CanvasAgentLaunchTask[]) => startTaskBatchRef.current(tasks, ''), [])
  const openCloudTerminalRef = useRef<(options: NewTerminalOptions) => void>(() => {})
  const openCloudTerminal = useCallback(
    (options: NewTerminalOptions) => openCloudTerminalRef.current(options),
    [],
  )
  // E para o selo do Storybook no bloco do agente: `runFileInTerminal` também vem depois.
  const runInTerminalRef = useRef<(options: RunFileOptions) => void>(() => {})
  const runInTerminal = useCallback((options: RunFileOptions) => runInTerminalRef.current(options), [])
  const performanceModeRef = useRef(performanceMode)
  useEffect(() => {
    performanceModeRef.current = performanceMode
  }, [performanceMode])

  // O ÚNICO caminho de relançamento de um bloco de terminal: o Reiniciar do
  // cartão, o da gaveta e os botões da faixa passam por aqui e pelo mesmo
  // plano (`resolveTerminalRelaunch`). Retomada pendente não sobe nada — nem
  // derruba o processo atual —, e a função diz isso a quem chamou.
  const relaunchTerminal = useCallback(
    (nodeId: string, patch: Partial<TerminalNodeData> = {}): 'restarted' | 'held' | 'missing' => {
      const rendered = renderedNodesRef.current.find((node) => node.id === nodeId)
      if (!rendered || rendered.type !== 'terminal') return 'missing'
      const data = { ...(rendered.data as TerminalNodeData), ...patch }
      const launch = resolveTerminalRelaunch({
        followsResumePlan: data.resumePlan !== undefined,
        command: data.command,
        cwd: data.cwd,
        reference: data.agentSession,
        accountId: data.accountId,
        failure: data.resumeFailure,
        choice: data.resumeChoice,
        cliVersion: data.resumeCliVersion,
        worktreeRemoved: data.worktreeRemoved,
        initialText: data.initialText,
        initialTextIsHandoff: data.initialTextIsHandoff,
        contextWithoutRequest: data.contextWithoutRequest,
      })
      if (launch.kind === 'hold') return 'held'

      store.restart(nodeId, {
        command: data.command,
        args: data.args,
        cwd: data.cwd,
        initialText: launch.initialText,
        initialTextIsHandoff: launch.initialTextIsHandoff,
        contextWithoutRequest: launch.contextWithoutRequest,
        sourceLabel: data.label,
        fallbackCommand: data.fallbackCommand,
        keepShellOpen: data.keepShellOpen,
        accountId: data.accountId,
        responsible: data.responsible,
        notionConnectionId: data.notionConnectionId,
        mcpIds: data.mcpIds,
        confirmRisky: data.confirmRisky,
        systemRecipesOnly: data.systemRecipesOnly,
        githubSessionChoice: data.githubSessionChoice,
        providerId: data.providerId,
        // Reiniciar é spawn comum na mesma conta: nunca leva ticket da cadeia.
        accountMode: data.accountMode,
        agentSession: data.agentSession,
        resumeAgentSession: launch.resumeAgentSession,
        cliVersion: data.resumeCliVersion,
        // O store também confere a falha: nenhum relançamento automático dele
        // repete uma retomada que a CLI já recusou.
        resumeFailure: data.resumeFailure,
        resumeChoice: data.resumeChoice,
        terminalCount: data.terminalCount,
        performanceMode: performanceModeRef.current,
        onAgentSession: (reference) => handleAgentSession(nodeId, reference),
        onResumeFailure: (reason, attempted) => handleResumeFailure(nodeId, reason, attempted),
      })
      markTerminalStarted(nodeId)
      updateNodeData(nodeId, { sessionStartedAt: Date.now() })
      return 'restarted'
    },
    [store, updateNodeData, handleAgentSession, handleResumeFailure],
  )

  // Botão da faixa de retomada. Grava a escolha (ou limpa a falha, no "tentar
  // de novo") e relança na hora com o mesmo `patch`: o `data` renderizado
  // ainda não o tem, e um bloco que já tem processo (a CLI pedindo login, por
  // exemplo) não subiria de novo só pelo `ensure()` do cartão, que é
  // idempotente. "Dispensar aviso" só limpa a falha: o agente de pé continua.
  // Nenhuma ação apaga a conversa associada.
  const handleResumeAction = useCallback(
    (nodeId: string, action: TerminalResumeActionId) => {
      const patch = terminalResumeActionPatch(action, renderedNodesRef.current.find((node) => node.id === nodeId)?.data as TerminalNodeData | undefined)
      updateNodeData(nodeId, patch)
      if (terminalResumeActionRelaunches(action)) relaunchTerminal(nodeId, patch)
    },
    [updateNodeData, relaunchTerminal],
  )

  // Conversa escolhida na lista da faixa ("Escolher outra conversa…"): vira a
  // associada ao bloco (a anterior fica em `previousAgentSession`), o bloco
  // passa para a pasta dela e sobe retomando pelo ID. A pasta e a conta já
  // foram conferidas pela lista; o plano de retomada confere de novo.
  const handleChooseResumeSession = useCallback(
    (nodeId: string, session: ListedAgentSession) => {
      const rendered = renderedNodesRef.current.find((node) => node.id === nodeId)
      if (!rendered || rendered.type !== 'terminal') return
      const data = rendered.data as TerminalNodeData
      const chooser = data.resumeBanner?.chooser
      if (!chooser) return
      const patch = chosenSessionPatch(
        data,
        {
          provider: chooser.command as AgentSessionReference['provider'],
          session,
          accountId: data.accountId,
          cliVersion: data.resumeCliVersion ?? undefined,
        },
        Date.now(),
      )
      updateNodeData(nodeId, patch)
      relaunchTerminal(nodeId, patch)
    },
    [updateNodeData, relaunchTerminal],
  )

  // Renaming a terminal in the canvas only relabels the block on our side —
  // the agent inside keeps calling itself by its old name unless told
  // otherwise. Fired once the rename is committed (blur/Enter), not per
  // keystroke like `updateNodeData`, so the agent isn't spammed while the
  // user is still typing the new name.
  const notifyTerminalRenamed = useCallback(
    (nodeId: string, label: string) => {
      const trimmed = label.trim()
      if (!trimmed) {
        return
      }
      store.sendText(
        nodeId,
        toSubmittedTerminalText(`A partir de agora, seu nome neste canvas é "${trimmed}".`),
        { kind: 'rename' },
      )
    },
    [store],
  )

  // Manual repo-diagnosis: the file block (in "plan" mode) asks its connected
  // terminal's agent to survey the repo and write the diagnosis into the file.
  const generateDiagnosis = useCallback(
    async (fileNodeId: string): Promise<DiagnosisRequestStatus> =>
      requestRepoDiagnosis(
        fileNodeId,
        nodesRef.current,
        edgesRef.current,
        store,
        bootstrapPromptRef.current,
      ),
    [bootstrapPromptRef, store],
  )

  const { duplicateImageNode, removeTemporaryImageNode, repairImageNode } = useImageNodeActions({
    addImageNodeRef,
    edgesRef,
    nodesRef,
    lockedRef: canvasLockedRef,
    removeNode,
    setEdges,
    setNodes,
    updateNodeData,
  })

  // "+ Ligar agente" on a file block: create the edge (if missing) and tell the
  // agent about the file — the same outcome as dragging a wire between them.
  const linkAgentToFile = useCallback(
    (fileNodeId: string, agentId: string) => {
      const already = edgesRef.current.some(
        (edge) =>
          (edge.source === fileNodeId && edge.target === agentId) ||
          (edge.source === agentId && edge.target === fileNodeId),
      )
      if (!already) {
        const edge: Edge = {
          id: `edge-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`,
          source: fileNodeId,
          target: agentId,
        }
        setEdges((current) => [...current, edge])
        void saveCanvasEdge(edge)
      }

      const fileNode = nodesRef.current.find((node) => node.id === fileNodeId)
      const terminalNode = nodesRef.current.find((node) => node.id === agentId)
      if (fileNode && terminalNode?.type === 'terminal') {
        void announceFileNodeToTerminalNode(
          fileNode,
          terminalNode,
          store,
          fileLinkPromptRef.current,
        ).then((status) => {
          if (status !== 'sent') reportActionFailure(`ligar-arquivo:${fileNodeId}:${agentId}`, ANNOUNCE_FAILURE_MESSAGE[status])
        })
      }
    },
    [fileLinkPromptRef, setEdges, store],
  )

  // Remove every edge between a file block and an agent (the "desligar" action).
  const unlinkAgentFromFile = useCallback(
    (fileNodeId: string, agentId: string) => {
      const removed = edgesRef.current.filter(
        (edge) =>
          (edge.source === fileNodeId && edge.target === agentId) ||
          (edge.source === agentId && edge.target === fileNodeId),
      )
      if (removed.length === 0) {
        return
      }
      setEdges((current) =>
        current.filter((edge) => !removed.some((gone) => gone.id === edge.id)),
      )
      removed.forEach((edge) => void deleteCanvasEdge(edge.id))
    },
    [setEdges],
  )

  // Search → navigate: center+zoom the canvas on a block and select only it.
  const focusNode = useCallback(
    (nodeId: string) => {
      const node = nodes.find((item) => item.id === nodeId)
      if (!node) {
        return
      }
      const size = getNodeSize(node)
      centerNodeInSafeArea(getAbsoluteNodePosition(node, nodes), size, 1.2, 240)
      setNodes((current) =>
        current.map((item) => ({ ...item, selected: item.id === nodeId })),
      )
    },
    [centerNodeInSafeArea, nodes, setNodes],
  )

  // Falhas do n8n com o bloco fora da tela: item no sino e aviso do sistema.
  const blocoN8n = structuralNodes.find((node) => node.type === 'n8nExecutions')
  const falhasDoN8n = useN8nFailureNotices(blocoN8n, updateNodeData, systemNotifications)
  const dominiosNoSino = useDomainNotices() // "Meus domínios" perto de vencer
  // Clique na notificação do sistema: o main traz a janela; o agente abre aqui, o n8n leva ao bloco.
  const abrirDaNotificacao = useEffectEvent((nodeId: string) => {
    if (nodeId === blocoN8n?.id) focusNode(nodeId)
    else openTerminal(nodeId)
  })
  useEffect(() => window.felixo?.desktopAttention?.onOpen(({ nodeId }) => abrirDaNotificacao(nodeId)), [])

  // Elementos → seleciona. A vista só vai até o bloco com "Centralizar ao
  // clicar" ligado; sem ele, o clique não desfaz a vista que a pessoa organizou.
  const focusNodeAfterLayout = useFocusAfterLayout(flowContainerRef, focusNode, drawerPanes !== null && occupancy.drawer === 0)
  const selectNode = useCallback(
    (nodeId: string, { center }: { center: boolean }) => {
      setNodes((current) =>
        current.map((item) => ({ ...item, selected: item.id === nodeId })),
      )
      if (center) focusNodeAfterLayout(nodeId)
    },
    [focusNodeAfterLayout, setNodes],
  )

  // Painel de aprovações → leva ao terminal que pede permissão e devolve o
  // teclado a ele: a gaveta que já estava nele não refoca sozinha, e o botão
  // clicado some junto com a lista (o Delete cairia no bloco selecionado).
  const showBlockedTerminal = useCallback(
    (nodeId: string) => {
      openTerminal(nodeId)
      focusNodeAfterLayout(nodeId)
      window.requestAnimationFrame(() => store.focus(nodeId))
    },
    [focusNodeAfterLayout, openTerminal, store],
  )

  // Dock reorder: the node array's order IS the dock's list order and the
  // source of each terminal's "#N" badge, so moving a row moves the node. The
  // resulting position is stamped into every node's `data.orderIndex` and
  // persisted, because the storage layer lists nodes by `updated_at` — without
  // an explicit index the order would reshuffle on the next save/restart.
  const reorderNodes = useCallback(
    (nodeIds: string[]) => {
      setNodes((current) => {
        const moved = applyOrder(current, nodeIds)
        if (moved === current) {
          return current
        }

        return moved.map((node, index) => {
          if (node.data.orderIndex === index) {
            return node
          }
          const renumbered = { ...node, data: { ...node.data, orderIndex: index } }
          persistNode(renumbered)
          return renumbered
        })
      })
    },
    [setNodes, persistNode],
  )

  const pedidoAoAgente = usePedidoAoAgente(store)

  const { activateSkill, insertPrompt } = useInsercaoNoTerminal(store, expandedTerminalId)

  // Ditado por voz: o texto vai para a linha de entrada do terminal aberto
  // (expandido), SEM Enter. Sem terminal aberto, copia — mesmo recurso que os
  // prompts do catálogo já usam.
  const dictation = useDictation({
    deliver: async (text) => {
      if (expandedTerminalId) {
        const result = await store.typeText(expandedTerminalId, text)
        if (result.delivered) return null
        // O aviso só promete a cópia se ela aconteceu: o texto ditado não pode se perder calado.
        return translate((await copiarTexto(text)).ok ? 'blocos.view.ditadoCopiado' : 'blocos.view.ditadoFalhou', { texto: text })
      }
      return translate((await copiarTexto(text)).ok ? 'blocos.view.semTerminalCopiado' : 'blocos.view.semTerminalFalhou', { texto: text })
    },
  })
  const { shortcut: dictationShortcut } = useDictationShortcut()
  // #N na ordem em que o cartão e o dock numeram os terminais.
  const terminalIds = useMemo(() => [...countTerminalOrder(structuralNodes).keys()], [structuralNodes])
  const terminalShortcuts = useTerminalShortcuts({
    terminalIds,
    notifications: notificationHistory,
    openTerminal,
    enabled: !isBusy,
  })
  const dictationToggle = dictation.toggle
  useEffect(() => {
    const platform = window.felixo?.platform ?? 'linux'
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCapturingShortcut(event.target) || !matchesShortcut(event, dictationShortcut, platform)) return
      event.preventDefault()
      event.stopPropagation()
      dictationToggle()
    }
    // Captura: vale mesmo com o foco dentro do terminal (o xterm consome teclas).
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [dictationShortcut, dictationToggle])

  // Pergunta rápida: atalho dentro do app e `--pergunta` vindo do sistema (instância única).
  const [quickQuestionOpen, setQuickQuestionOpen] = useState(false)
  const { settings: quickQuestionSettings } = useQuickQuestionSettings()
  const { presets: allPresets } = useAgentPresets()
  useEffect(() => {
    const platform = window.felixo?.platform ?? 'linux'
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCapturingShortcut(event.target) || !matchesShortcut(event, quickQuestionSettings.shortcut, platform)) return
      event.preventDefault()
      event.stopPropagation()
      setQuickQuestionOpen((current) => !current)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [quickQuestionSettings.shortcut])
  useEffect(() => {
    const bridge = window.felixo?.quickQuestion
    if (!bridge) return undefined
    void bridge.getPending().then((pending) => pending && setQuickQuestionOpen(true))
    return bridge.onOpen(() => {
      // Consome o pendente: voltar do chat depois não reabre a caixa sozinha.
      void bridge.getPending()
      setQuickQuestionOpen(true)
    })
  }, [])

  // Inject render-time concerns: the header drag handle (so only the header
  // moves the node) and, for notes/groups, the edit handler. Keeping these out
  // of stored state means persisted data stays plain JSON.
  //
  // The injected data objects are cached per node and only rebuilt when their
  // actual inputs change. Position changes (drag/resize) recreate the outer
  // node objects but reuse the same data reference, so React.memo keeps every
  // untouched block from re-rendering — the main render cost on weak GPUs.
  //
  // Dois passos: o `data` injetado sai da lista ESTRUTURAL (não muda num
  // arrasto), e o objeto do nó de cada quadro só é recriado para quem mudou.
  const nodeDataById = useMemo(() => {
    const { reuseData, commit } = createNodeDataReuse(nodeDataCache)
    const terminalOrder = countTerminalOrder(structuralNodes)
    const terminalCount = terminalOrder.size
    const terminals = connectionIndex.terminalNodes
    // Uma vez por passagem, não uma por arquivo: era O(arquivos × terminais),
    // 7 ms com 333 × 333.
    const terminalsSignature = terminals
      .map((terminal) => `${terminal.id}:${agentLabelOf(terminal)}`)
      .join('|')
    const dataById = new Map<string, Node['data']>()

    const injected = structuralNodes.map((node): Node['data'] | undefined => {
      if (node.type === 'file') {
        const linkedIds = connectionIndex.getLinkedAgentIds(node.id)
        const linkedSignature = [...linkedIds].join('|')

        return reuseData(node.id, [node.data, terminalsSignature, linkedSignature], () => {
          const connectedAgents = terminals
            .filter((terminal) => linkedIds.has(terminal.id))
            .map((terminal) => ({ id: terminal.id, label: agentLabelOf(terminal) }))
          const availableAgents = terminals
            .filter((terminal) => !linkedIds.has(terminal.id))
            .map((terminal) => ({ id: terminal.id, label: agentLabelOf(terminal) }))

          return {
            ...node.data,
            onDataChange: updateNodeData,
            onGenerateDiagnosis: generateDiagnosis,
            onDuplicateImage: duplicateImageNode,
            onRepairImage: repairImageNode,
            onRemoveTemporaryImage: removeTemporaryImageNode,
            connectedAgents,
            availableAgents,
            onLinkAgent: linkAgentToFile,
            onUnlinkAgent: unlinkAgentFromFile,
          }
        })
      }

      // `cloudProjects` é dado transitório (ver TRANSIENT_DATA_KEYS); as funções
      // são descartadas ao salvar.
      if (node.type === 'cloud-session') {
        return reuseData(node.id, [node.data, projects], () => ({
          ...node.data,
          cloudProjects: projects,
          onDataChange: updateNodeData,
          onOpenTerminal: openCloudTerminal,
        }))
      }

      // "Enviar para agente": abre o terminal pela mesma ponte estável do cartão da nuvem.
      if (node.type === 'notionTasks') {
        return reuseData(node.id, [node.data, projects], () => ({
          ...node.data,
          canvasProjects: projects,
          onDataChange: updateNodeData,
          onSendToAgent: openCloudTerminal,
          onWriteTasks: writeTasksFromNotion,
          onOpenBatch: openNotionBatch,
        }))
      }

      if (node.type === 'diagram') {
        return reuseData(node.id, [node.data, terminalsSignature], () => ({ ...node.data, onDataChange: updateNodeData, ...pedidoAoAgente(terminals) }))
      }

      if (
        node.type === 'note' ||
        node.type === 'group' ||
        node.type === 'webpage' ||
        node.type === 'n8nExecutions' ||
        node.type === 'drawing' ||
        node.type === 'excalidrawDrawing' ||
        node.type === 'claude-api'
      ) {
        return reuseData(node.id, [node.data], () => ({
          ...node.data,
          onDataChange: updateNodeData,
          // Só o Excalidraw segura a última edição num debounce próprio.
          ...(node.type === 'excalidrawDrawing' ? { onLeaveDataChange: persistNodeDataOnLeave } : {}),
        }))
      }

      if (node.type === 'terminal') {
        const spawn = resolveTerminalSpawnPlan(node.data, {
          nodeId: node.id,
          qualityStandard,
          qualityInputs,
          projectGuides: { projects: projectGuides.projects, settled: projectGuides.settled },
          connectedFileNames: connectionIndex.getConnectedCanvasFileNames(node.id),
          canvasFilePaths: terminalCanvasFilePaths[node.id] ?? [],
          restoredAgentTerminals,
          edgesHydrated,
          agentCliVersions,
        })
        const terminalIndex = terminalOrder.get(node.id)
        return reuseData(
          node.id,
          [node.data, ...terminalSpawnCacheDeps(spawn), terminalIndex, terminalCount],
          () => ({
            ...node.data,
            ...terminalSpawnData(node.data, spawn),
            terminalIndex,
            terminalCount,
            onExpand: openTerminal,
            onOpenWindow: openTerminalInWindow,
            onDetails: setDetailsTerminalId,
            onRunInTerminal: runInTerminal,
            onSessionStarted: (nodeId: string, startedAt: number) =>
              updateNodeData(nodeId, { sessionStartedAt: startedAt }),
            onAgentSession: handleAgentSession,
            onResumeFailure: handleResumeFailure,
            onResumeAction: handleResumeAction,
            onChooseResumeSession: handleChooseResumeSession,
            onRestart: relaunchTerminal,
            onSessionEnsured: markTerminalStarted,
            onClearAgentSession: forgetAgentSession,
            onDataChange: updateNodeData,
            onRenameCommit: notifyTerminalRenamed,
          }),
        )
      }

      return undefined
    })
    structuralNodes.forEach((node, index) => {
      const data = injected[index]
      if (data) dataById.set(node.id, data)
    })

    // Fecha a passagem: o cache fica só com os blocos ainda no canvas.
    commit()

    return dataById
  }, [
    nodeDataCache,
    agentCliVersions,
    connectionIndex,
    duplicateImageNode,
    edgesHydrated,
    forgetAgentSession,
    generateDiagnosis,
    handleAgentSession,
    handleResumeAction,
    handleChooseResumeSession,
    handleResumeFailure,
    linkAgentToFile,
    notifyTerminalRenamed,
    structuralNodes,
    openCloudTerminal,
    runInTerminal,
    writeTasksFromNotion,
    openNotionBatch,
    pedidoAoAgente,
    openTerminal,
    openTerminalInWindow,
    projects,
    qualityStandard,
    qualityInputs,
    projectGuides.settled,
    projectGuides.projects,
    relaunchTerminal,
    removeTemporaryImageNode,
    repairImageNode,
    restoredAgentTerminals,
    terminalCanvasFilePaths,
    unlinkAgentFromFile,
    updateNodeData,
    persistNodeDataOnLeave,
  ])

  const renderedNodes = useMemo(() => {
    const { reuse, commit } = createReusePass(renderedNodeCache)
    const rendered = nodes.map((node) => {
      const data = nodeDataById.get(node.id) ?? node.data
      return reuse(node.id, [node, data], () => ({
        ...node,
        dragHandle: `.${NODE_DRAG_HANDLE_CLASS}`,
        data,
      }))
    })
    commit()
    return rendered
  }, [nodeDataById, nodes, renderedNodeCache])
  useEffect(() => {
    renderedNodesRef.current = renderedNodes
  }, [renderedNodes])

  // Groups must render before their children so they sit behind them.
  const orderedNodes = useMemo(() => {
    // A moldura escolhida vira classe no wrapper do nó; o realce mora no CSS.
    // Notificação não lida vira um segundo realce, na cor da categoria (a mesma
    // do painel); o CSS a declara depois da moldura, então ela vence enquanto existir.
    const notifyByNode = unreadCategoryByNode(notificationHistory)
    const { reuse, commit } = createReusePass(framedNodeCache)
    const framed = renderedNodes.map((node) => {
      const frame = frameClassName(node.data?.frameColor)
      const category = notifyByNode.get(node.id)
      const extra = [frame, category ? notificationClassName(category) : undefined].filter(Boolean)
      if (!extra.length) return node
      const className = [node.className, ...extra].filter(Boolean).join(' ')
      return reuse(node.id, [node, className], () => ({ ...node, className }))
    })
    commit()
    const groups = framed.filter((node) => node.type === 'group')
    const rest = framed.filter((node) => node.type !== 'group')
    return [...groups, ...rest]
  }, [framedNodeCache, notificationHistory, renderedNodes])
  const fluxoDaMesa = useFluxoDaMesa(orderedNodes, fixados, caixaDeSelecao)

  const [colorMenu, setColorMenu] = useState<{ nodeId: string; x: number; y: number } | null>(null)
  const closeColorMenu = useCallback(() => setColorMenu(null), [setColorMenu])
  // Estável: o React Flow repassa o handler a todo NodeWrapper, e um novo a cada render anula o memo deles no arrasto.
  const openColorMenu = useCallback<NodeMouseHandler>((event, node) => {
    event.preventDefault()
    setColorMenu({ nodeId: node.id, x: event.clientX, y: event.clientY })
  }, [])

  // Canvas em várias telas: os blocos vão para o centro da vista da janela seguinte
  // (principal → tela 2 → … → principal). O estado é um só; muda a posição, e o
  // terminal segue sendo o mesmo processo.
  const moveNodesToNextScreen = useCallback(
    (from: string, ids: ReadonlySet<string>) => {
      const next = nextWindowWithView(from)
      const target = next ? viewCenter(next) : null
      if (!target) {
        reportActionFailure('mover-tela', translate('blocos.view.abraOutraTela'))
        return
      }
      const positions = positionsCenteredOn(nodesRef.current, ids, target)
      if (positions.size === 0) {
        reportActionFailure('mover-tela', translate('blocos.view.selecioneBloco'))
        return
      }
      setNodes((current) => {
        const moved = current.map((node) => (positions.has(node.id) ? { ...node, position: positions.get(node.id) ?? node.position } : node))
        moved.filter((node) => positions.has(node.id)).forEach(persistNode)
        return moved
      })
    },
    [persistNode, setNodes],
  )
  const moveSelectionToNextScreen = useCallback(
    (from: string) => moveNodesToNextScreen(from, new Set(nodesRef.current.filter((node) => node.selected).map((node) => node.id))),
    [moveNodesToNextScreen],
  )

  // A principal é a tela 1: o centro da vista dela é o que as outras telas usam para trazer blocos de volta.
  useEffect(
    () =>
      registerViewCenter(MAIN_VIEW_ID, () => {
        const rect = flowContainerRef.current?.getBoundingClientRect()
        const flow = flowInstanceRef.current
        return rect && flow ? flow.screenToFlowPosition({ x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }) : null
      }),
    [],
  )
  const continuousAutoPan = useContinuousCanvas(flowContainerRef, flowInstanceRef, getSafeCanvasScreenRect, detachedSurfaces)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isCapturingShortcut(event.target) || !atalhoDeMoverParaTela(event)) return
      event.preventDefault()
      moveSelectionToNextScreen(MAIN_VIEW_ID)
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [moveSelectionToNextScreen])

  // Route each edge through the handles on the facing sides of its two nodes,
  // computed from their current positions. Handles aren't persisted, so without
  // this every edge (button- or drag-created) falls back to the top handle.
  // Recomputing here also re-routes wires as nodes are dragged around. Blocks
  // without side handles (note, Notion tasks...) keep their single handle —
  // asking them for `t-top` made React Flow drop the edge from the screen.
  // A aresta que não mudou de alça nem de classe continua o mesmo objeto.
  const edgesWithHandles = useMemo(() => {
    const byId = new Map(nodes.map((node) => [node.id, node]))
    const { reuse, commit } = createReusePass(routedEdgeCache)
    const routed = edges.map((edge) => {
      const source = byId.get(edge.source)
      const target = byId.get(edge.target)
      if (!source || !target) {
        return edge
      }
      const { sourceHandle, targetHandle } = edgeHandlesBetween(source, target)
      const className = [
        edge.className,
        activeRouteKeys.has(routeKey(edge)) ? 'felixo-edge-route-active' : undefined,
      ]
        .filter(Boolean)
        .join(' ') || undefined
      return reuse(edge.id, [edge, sourceHandle, targetHandle, className], () => ({
        ...edge,
        sourceHandle,
        targetHandle,
        className,
      }))
    })
    commit()
    return routed
  }, [activeRouteKeys, edges, nodes, routeKey, routedEdgeCache])

  const onNodesChange = useCallback(
    (changes: NodeChange[]) => {
      setNodes((current) => {
        const next = applyNodeChanges(semSelecaoDaMesa(changes), current)

        for (const change of changes) {
          if (
            (change.type === 'position' && change.dragging === false) ||
            (change.type === 'dimensions' && change.resizing === false)
          ) {
            const node = next.find((item) => item.id === change.id)
            if (node) {
              persistNode(node)
            }
          }
        }

        return next
      })

      const sessionNodeIds = new Set(
        nodesRef.current.filter((node) => node.type === 'terminal').map((node) => node.id),
      )
      const removedNodeIds = releaseRemovedCanvasNodes(
        changes,
        sessionNodeIds,
        (nodeId) => {
          // A janela própria do agente fecha antes, com o xterm ainda vivo saindo dela (ver `release`).
          fecharJanelaDoTerminal(nodeId)
          store.remove(nodeId)
          // Bloco apagado não pode seguir avisando no horário.
          void removeAgentSchedule(nodeId)
        },
        removeNode,
      )
      // Bloco de conversa removido: encerra o processo do Claude dele.
      for (const change of changes) {
        if (change.type !== 'remove') continue
        const removed = nodesRef.current.find((node) => node.id === change.id)
        if (removed?.type === 'claude-api') claudeApiConversations.dispose(change.id)
      }
      const removeGeneratedImage = window.felixo?.files?.removeGeneratedImage
      if (removeGeneratedImage) {
        for (const change of changes) {
          if (change.type !== 'remove') continue
          const removed = nodesRef.current.find((node) => node.id === change.id)
          const data = removed?.data as { filePath?: string } | undefined
          if (data?.filePath && isTemporaryFile(data)) {
            void removeGeneratedImage({ path: data.filePath })
          }
        }
      }
      if (removedNodeIds.length > 0) {
        const removedIds = new Set(removedNodeIds)
        setNotificationHistory((current) =>
          current.filter((notification) => !removedIds.has(notification.nodeId)),
        )
      }
    },
    [semSelecaoDaMesa, setNodes, persistNode, removeNode, setNotificationHistory, store],
  )

  const onEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      for (const change of changes) {
        if (change.type === 'remove') {
          void deleteCanvasEdge(change.id)
        }
      }
      setEdges((current) => applyEdgeChanges(changes, current))
    },
    [setEdges],
  )

  // Seleção lida do próprio estado (campo `selected`), para a barra de status.
  const selection = useMemo(() => (void locale, summarizeCanvasSelection(nodes, edges)), [nodes, edges, locale])

  // "Remover" da barra de status: o mesmo deleteElements que a tecla
  // Delete/Backspace chama, então passa por onEdgesChange → deleteCanvasEdge
  // e onNodesChange → removeNode, e os blocos levam junto as suas conexões.
  const removeSelection = useCallback(() => {
    const { nodeIds, edgeIds } = summarizeCanvasSelection(nodesRef.current, edgesRef.current)
    if (nodeIds.length === 0 && edgeIds.length === 0) return
    void flowInstanceRef.current?.deleteElements?.({
      nodes: nodeIds.map((id) => ({ id })),
      edges: edgeIds.map((id) => ({ id })),
    })
  }, [])

  const handleBeforeDelete = useBeforeDelete({ busyRef: isBusyRef, locked: canvasLocked, store })

  const onConnect = useCallback(
    (connection: Connection) => {
      setEdges((current) => {
        const next = addEdge(connection, current)
        const created = next.find(
          (edge) =>
            edge.source === connection.source && edge.target === connection.target,
        )
        if (created) {
          void saveCanvasEdge(created)
        }
        return next
      })

      // A file-to-terminal link grants its agent shared scratchpad context;
      // an agent-to-agent link declares reciprocal collaboration. Other
      // connection shapes remain visual-only for now.
      const routeSink = {
        sendText: (
          nodeId: string,
          text: string,
          options?: Parameters<typeof store.sendText>[2],
        ) => {
          const delivery = store.sendText(nodeId, text, options)
          void delivery.then((result) => {
            if (result.delivered) {
              markRouteDelivered(connection)
            }
          })
          return delivery
        },
      }
      void announceFileToTerminal(connection, nodes, routeSink, fileLinkPromptRef.current).then((status) => {
        if (status && status !== 'sent') reportActionFailure(`ligar-arquivo:${connection.source}:${connection.target}`, ANNOUNCE_FAILURE_MESSAGE[status])
      })
      announceAgentCollaboration(connection, nodes, routeSink)
    },
    [fileLinkPromptRef, markRouteDelivered, setEdges, nodes, store],
  )

  // Flow-space bounds of what's currently visible, used to prefer placing new
  // nodes in view. `undefined` before the flow instance/container are ready
  // (e.g. very first render) — callers fall back to a fixed origin then.
  const visibleCanvasBounds = useCallback((): CanvasBounds | undefined => {
    const container = flowContainerRef.current
    const flowInstance = flowInstanceRef.current
    if (!container || !flowInstance) {
      return undefined
    }

    const safeArea = getSafeCanvasScreenRect()
    if (!safeArea) {
      return undefined
    }

    // A área útil já desconta topbar/statusbar/sidebar/painel e a coluna do
    // inspector. A gaveta não entra novamente: ela é irmã flex do container.
    const topLeft = flowInstance.screenToFlowPosition({ x: safeArea.left, y: safeArea.top })
    const bottomRight = flowInstance.screenToFlowPosition({
      x: safeArea.right,
      y: safeArea.bottom,
    })
    return {
      x: topLeft.x,
      y: topLeft.y,
      width: Math.max(0, bottomRight.x - topLeft.x),
      height: Math.max(0, bottomRight.y - topLeft.y),
    }
  }, [getSafeCanvasScreenRect])

  const addNode = useCallback(
    (type: CanvasNodeType, data?: Record<string, unknown>, position?: { x: number; y: number }) => {
      const id = `${type}-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`
      const size = getDefaultNodeSize(type, window.innerWidth)

      const node: Node = {
        id,
        type,
        position: position ?? findFreeNodePosition(nodes, size, visibleCanvasBounds()),
        width: size.width,
        height: size.height,
        data: {
          ...(data ?? (type === 'terminal' ? { label: 'Terminal' } : { text: '' })),
          // O bloco novo entra no fim do dock, e o índice é gravado já na
          // criação: assim o "#N" e a célula do Organizar não dependem de a
          // pessoa reordenar o dock alguma vez.
          orderIndex: nodes.length,
        },
      }

      setNodes((current) => [...current, node])
      persistNode(node)
      return id
    },
    [nodes, setNodes, persistNode, visibleCanvasBounds],
  )

  /** Abre as tarefas como um bloco real do grafo, não como painel flutuante. */
  const openSingletonNode = useCallback((type: 'notionTasks' | 'n8nExecutions', label: string) => {
    const existing = nodes.find((node) => node.type === type)
    if (existing) {
      focusNode(existing.id)
      return
    }

    const size = getDefaultNodeSize(type, window.innerWidth)
    const position = findFreeNodePosition(nodes, size, visibleCanvasBounds())
    const id = addNode(type, { label }, position)
    setNodes((current) =>
      current.map((node) => ({ ...node, selected: node.id === id })),
    )
    centerNodeInSafeArea(position, size, 0.8, 240)
  }, [addNode, centerNodeInSafeArea, focusNode, nodes, setNodes, visibleCanvasBounds])

  /**
   * Cria um cartão "Agente na nuvem" em rascunho. Cada clique cria um cartão
   * novo (podem existir vários); nada é disparado: a sessão só nasce de um
   * clique confirmado dentro do cartão. Vem do menu Agente, que já entrega
   * tarefa, pasta e conta preenchidas.
   */
  const addCloudSessionNode = useCallback(
    (options: NewCloudSessionOptions) => {
      const size = getDefaultNodeSize('cloud-session', window.innerWidth)
      const position = findFreeNodePosition(nodes, size, visibleCanvasBounds())
      // O nome também alimenta o dock de elementos, que sem `label` mostra o tipo cru.
      const id = addNode(
        'cloud-session',
        {
          ...createCloudSessionDraft({
            cwd: options.cwd,
            accountId: options.accountId,
            task: options.task,
          }),
          label: options.label,
        },
        position,
      )
      setNodes((current) => current.map((node) => ({ ...node, selected: node.id === id })))
      centerNodeInSafeArea(position, size, 0.8, 240)
    },
    [addNode, centerNodeInSafeArea, nodes, setNodes, visibleCanvasBounds],
  )

  useWebpageOpeners({ addNode, centerNodeInSafeArea, nodes, setNodes, updateNodeData, visibleCanvasBounds })

  const addFileNode = useCallback(
    async (name?: string) => {
      // The on-disk name stays unique via timestamp; the human name goes in the
      // label (header + search) and prefixes the slug so agents see it in paths.
      const slug = name ? slugifyFileName(name) : ''
      const fileName = `${slug || 'nota'}-${Date.now()}.md`
      if (!(await writeCanvasFile(fileName, ''))) return
      addNode('file', { fileName, label: name?.trim() || fileName })
    },
    [addNode],
  )

  const addImageNodeFromArtifact = useCallback(
    (artifact: CanvasImageArtifact, position?: { x: number; y: number }) => {
      if (!artifact.path || !artifact.name || !artifact.mimeType) {
        return ''
      }

      const imageSize = getDefaultNodeSize('file', window.innerWidth)
      const id = addNode('file', imageNodeData(artifact), position)
      setNodes((current) =>
        current.map((node) => ({ ...node, selected: node.id === id })),
      )
      centerNodeInSafeArea(position ?? findFreeNodePosition(nodes, imageSize, visibleCanvasBounds()), imageSize, 0.9, 220)
      return id
    },
    [addNode, centerNodeInSafeArea, nodes, setNodes, visibleCanvasBounds],
  )

  useEffect(() => {
    addImageNodeRef.current = addImageNodeFromArtifact
  }, [addImageNodeFromArtifact])

  useEffect(() => {
    // Só depois de carregar: o que chegou antes (ou com o canvas fechado) espera no preload.
    if (!hydrated) return
    const unsubscribe = window.felixo?.canvas?.onImageGenerated?.((artifact) => {
      if (!artifact?.path) return
      if (artifact.kind !== 'generated-media' && !artifact.agentNodeId) {
        addImageNodeFromArtifact(artifact)
        return
      }
      // Quem gerou foi um agente, enquanto a pessoa faz outra coisa: não muda a seleção nem a câmera.
      const media = generatedMediaNode(nodesRef.current, artifact, getDefaultNodeSize('file', window.innerWidth))
      const id = addNode('file', media.data, media.position)
      // Vários guardados chegam juntos: o próximo não pode cair em cima deste.
      nodesRef.current = [...nodesRef.current, { id, type: 'file', ...media }]
    })
    return () => unsubscribe?.()
  }, [addImageNodeFromArtifact, addNode, hydrated])

  const pickAndOpenImageFile = useCallback(async () => {
    const picked = await resultadoDeIpc(() => window.felixo?.files?.pickImage?.(), translate('blocos.view.falhaImagem'))
    if (!picked.ok) {
      // Imagem não suportada, maior que 25 MB ou IPC caído: antes a pessoa escolhia o arquivo e nada acontecia.
      reportActionFailure('abrir-imagem', picked.message)
      return
    }
    const result = picked.value
    const mimeType = result?.type ?? result?.mimeType
    if (result?.ok && !result.canceled && result.path && result.name && mimeType) {
      addImageNodeFromArtifact({
        kind: 'local-image',
        path: result.path,
        name: result.name,
        size: result.size ?? 0,
        mimeType,
        temporary: false,
      })
    }
  }, [addImageNodeFromArtifact])

  /**
   * Cria um bloco apontando para um arquivo que já existe no disco.
   *
   * O caminho vem sempre autorizado pelo processo principal — pelo seletor
   * nativo (a pessoa escolheu) ou por estar dentro de um projeto registrado. O
   * renderer nunca inventa um caminho aqui; ele repassa o que recebeu.
   */
  const openTextFileNode = useCallback(
    (filePath: string, fileLabel: string) => {
      addNode('file', { filePath, fileLabel, label: fileLabel })
    },
    [addNode],
  )

  const pickAndOpenTextFile = useCallback(async () => {
    const picked = await resultadoDeIpc(() => window.felixo?.textFiles?.pick(), translate('blocos.view.falhaArquivo'))
    if (!picked.ok) {
      reportActionFailure('abrir-arquivo', picked.message)
      return
    }
    const result = picked.value
    if (result?.ok && !result.canceled && result.path) {
      openTextFileNode(result.path, result.name ?? result.path)
    }
  }, [openTextFileNode])

  const buildTerminalNodeData = useCallback(
    (options: TerminalNodeDataOptions) =>
      buildTerminalNodeDataFrom(options, {
        quality: qualityStandardRef.current,
        // Os guias que valem na pasta do terminal (projeto) ou os da pessoa.
        qualityPrompt: qualityPromptFor(guidesFolder(options)),
        availableSkills: availableSkillsRef.current,
        everyAgentMcpIds: everyAgentMcpIdsRef.current,
      }),
    [availableSkillsRef, everyAgentMcpIdsRef, qualityPromptFor, qualityStandardRef],
  )

  // Criar espera a camada do projeto da pasta (com prazo curto): o lembrete
  // nasce gravado no bloco, então precisa já citar os guias certos. Relê também
  // as skills, para não repetir as que a conta do Claude já tem.
  const { ensure: ensureGuides } = projectGuides
  const ensureProjectGuides = useCallback(
    (cwds: readonly (string | undefined)[]) => Promise.all([ensureGuides(cwds), reloadAvailableSkills()]),
    [ensureGuides, reloadAvailableSkills],
  )
  // Quem cria um agente vai falar com ele: o terminal abre na gaveta, com o foco.
  // Recolhido, o cartão mostrava a CLI esperando (a confiança na pasta, ou o
  // primeiro pedido) sem lugar para responder (feedback de usuário, 13/11/2026).
  // Um quadro depois, porque o menu do Agente devolve o foco ao botão no quadro
  // seguinte ao clique e o tiraria do terminal.
  const { pending: pendingPreset, resolve: resolvePresetLaunch, resolveMany: resolvePresetLaunches } = usePresetLaunch()
  const openPresetAgent = useCallback(
    (preset: AgentPreset) => setPresetOpenRequest((current) => ({ preset, nonce: (current?.nonce ?? 0) + 1 })),
    [],
  )
  const addTerminalNode = useCallback(
    (requested: NewTerminalOptions) => {
      void resolvePresetLaunch(requested).then(isolateLaunch).then(async (options) => {
        if (!options) return
        await ensureProjectGuides([guidesFolder(options)])
        const id = addNode('terminal', buildTerminalNodeData(options))
        window.requestAnimationFrame(() => openTerminal(id))
      })
    },
    [addNode, buildTerminalNodeData, ensureProjectGuides, openTerminal, resolvePresetLaunch],
  )
  useEffect(() => {
    openCloudTerminalRef.current = addTerminalNode
  }, [addTerminalNode])
  // Terminal pedido no Chat ("Entrar" numa conta): só com os blocos salvos já na tela, senão a carga o apagaria.
  useEffect(() => {
    const requested = hydrated ? takePendingTerminal() : null
    if (requested) addTerminalNode(requested)
  }, [addTerminalNode, hydrated])

  // Conta do Claude por chave de API: em vez do terminal, o bloco de
  // conversa. O contexto do canvas é o mesmo que o terminal receberia.
  const addClaudeApiNode = useCallback(
    (options: NewClaudeApiOptions) => {
      void resolvePresetLaunch(options.terminalOptions).then(async (terminalOptions) => {
        if (!terminalOptions) return
        await ensureProjectGuides([options.cwd])
        const terminalData = buildTerminalNodeData(terminalOptions)
        const size = getDefaultNodeSize('claude-api', window.innerWidth)
        const position = findFreeNodePosition(nodesRef.current, size, visibleCanvasBounds())
        const id = addNode(
          'claude-api',
          {
            label: options.label,
            apiAccountId: options.accountId,
            apiAccountLabel: options.accountLabel,
            apiCwd: options.cwd,
            apiModel: options.model,
            apiEffort: options.effort,
            apiYolo: options.yolo,
            apiInitialText: terminalData.initialText,
            // Aqui o pedido não sai sozinho (a chave cobra por token): fica escrito na caixa.
            apiFirstRequest: terminalOptions.preset?.firstRequest,
            apiContextSent: false,
          },
          position,
        )
        setNodes((current) => current.map((node) => ({ ...node, selected: node.id === id })))
        centerNodeInSafeArea(position, size, 0.8, 240)
      })
    },
    [addNode, buildTerminalNodeData, centerNodeInSafeArea, ensureProjectGuides, resolvePresetLaunch, setNodes, visibleCanvasBounds],
  )

  // A conversa vive fora do React (o bloco pode estar desmontado fora da
  // tela); cada mudança que importa volta para o node e é gravada.
  useEffect(
    () =>
      claudeApiConversations.onPersist((nodeId, persisted) => {
        if (!nodesRef.current.some((node) => node.id === nodeId)) return
        updateNodeData(nodeId, { apiConversation: persisted })
      }),
    [updateNodeData],
  )

  /**
   * Cria o agente escolhido no diálogo já sabendo o que o anterior estava
   * fazendo. O destino vem da configuração que o usuário montou — qualquer
   * agente, qualquer modelo, qualquer direção —, e não mais de um rodízio fixo
   * entre as CLIs conhecidas, que na prática só fazia Claude → Codex.
   */
  /**
   * Cria o bloco que continua o trabalho de `sourceId`: herda os links de
   * arquivo do canvas e abre na gaveta. Compartilhado entre a passagem manual
   * e a continuação confirmada da cadeia (`useAccountContinuation`).
   */
  const createContinuationNode = useCallback(
    (
      sourceId: string,
      options: NewTerminalOptions & { handoffText: string; handoffAutoSubmit?: boolean },
    ): string | null => {
      const source = nodesRef.current.find((node) => node.id === sourceId)
      if (!source || source.type !== 'terminal') {
        return null
      }

      const newId = addNode(
        'terminal',
        buildTerminalNodeData({
          ...inheritWorktree(options, source.data),
          // Quem continua o trabalho herda a parada nas ações de risco.
          confirmRisky: options.confirmRisky || source.data.confirmRisky === true,
          systemRecipesOnly: options.systemRecipesOnly || source.data.systemRecipesOnly === true,
        }),
      )

      // Carry file links to the continuation node so it inherits the same
      // shared scratchpads and receives their absolute paths in its bootstrap.
      const newEdges = getLinkedFileNodeIds(sourceId, nodesRef.current, edgesRef.current).map(
        (fileNodeId) => ({
          id: `edge-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`,
          source: fileNodeId,
          target: newId,
        }),
      )
      if (newEdges.length > 0) {
        setEdges((current) => [...current, ...newEdges])
        newEdges.forEach((edge) => void saveCanvasEdge(edge))
      }

      dispatchNodeMountLatch({ type: 'drawer-opened' })
      commitDrawerPanes({ type: 'open', id: newId })
      setTerminalOpenRequest((current) => current + 1)
      return newId
    },
    [addNode, buildTerminalNodeData, commitDrawerPanes, setEdges],
  )

  /**
   * Cria o agente escolhido no diálogo já sabendo o que o anterior estava
   * fazendo. O destino vem da configuração que o usuário montou — qualquer
   * agente, qualquer modelo, qualquer direção —, e não mais de um rodízio fixo
   * entre as CLIs conhecidas, que na prática só fazia Claude → Codex.
   */
  const passResponsibility = useCallback(
    async (
      sourceId: string,
      transcript: string,
      options: NewTerminalOptions,
      reason?: ContinuationReason,
      scope?: Omit<TerminalTranscript, 'text'>,
    ): Promise<{ ok: boolean; message?: string }> => {
      const source = nodesRef.current.find((node) => node.id === sourceId)
      if (!source || source.type !== 'terminal') {
        return { ok: false, message: translate('blocos.view.origemIndisponivel') }
      }

      // A passagem não pergunta entradas, mas um preset que exige algo ausente também não assume o trabalho.
      const preset = options.presetSource
      const blocked = preset
        ? (unsupportedProfileMessage(preset) ?? (await missingRequirementsMessage(preset.requirements ?? [], checkAgentRequirements)))
        : null
      if (blocked) return { ok: false, message: blocked }

      const sourceData = source.data
      // O histórico passa pela mesma redação da continuação da cadeia: segredo nunca sai para o bloco novo.
      const handoff = await buildRedactedHandoffText(getAccountChainBridge(), {
        sourceLabel: sourceData.label,
        sourceCommand: sourceData.command,
        // O diretório do destino é o que o usuário escolheu; só cai no do
        // agente de origem quando ele não escolheu projeto nenhum.
        cwd: inheritWorktree(options, sourceData).cwd,
        targetLabel: options.label,
        transcript,
        screenOnly: scope?.screenOnly,
        fromSessionFile: scope?.fromSessionFile,
        truncated: scope?.truncated,
        // Motivo só quando a passagem nasceu de uma detecção confirmada.
        ...(reason && reason.detectedAt
          ? {
              reason: {
                failureClass: reason.failureClass,
                detectedAtLabel: formatClockTime(reason.detectedAt),
              },
            }
          : {}),
      })
      if (!handoff.ok) return { ok: false, message: handoff.message }
      const newId = createContinuationNode(sourceId, { ...options, handoffText: handoff.text })
      return newId
        ? { ok: true }
        : { ok: false, message: translate('blocos.view.origemIndisponivel') }
    },
    [createContinuationNode],
  )

  // Cadeia de contas: faixas dos blocos, item fixo das notificações e o
  // diálogo "Trocar de conta?". A lógica mora no hook, não aqui.
  const accountContinuation = useAccountContinuation({
    nodesRef,
    sessions: store,
    createContinuationNode,
    updateNodeData,
    focusNode,
    openTerminal,
    openHandoff: (sourceId, reason) => openHandoffDialog(sourceId, store.getTranscript(sourceId), reason),
    openChainSettings: () => openSettings('contas-e-limites', 'cadeia-de-contas'),
  })

  // Starts several terminals at once (e.g. a whole agent setup) instead of
  // one `addNode` call per config: those go through the same `nodes` state
  // closure, so back-to-back calls in the same tick would all place against
  // the pre-batch list and stack on top of each other. `findFreeNodePositions`
  // (pure, tested in node-geometry.test.ts) finds free room for the whole
  // near-square matrix before everything lands in one `setNodes` + one
  // `persistNode` per node.
  const addTerminalNodes = useCallback(
    async (requested: NewTerminalOptions[]): Promise<string[]> => {
      const optionsList = await isolateLaunches(await resolvePresetLaunches(requested))
      if (optionsList.length === 0) {
        return []
      }

      await ensureProjectGuides(optionsList.map(guidesFolder))
      // Depois da espera: outro bloco pode ter entrado nesse meio-tempo.
      const nodes = nodesRef.current
      const size = getDefaultNodeSize('terminal', window.innerWidth)
      const positions = findFreeNodePositions(
        nodes,
        optionsList.length,
        size,
        visibleCanvasBounds(),
      )
      const newNodes = optionsList.map(
        (options, index): Node => ({
          id: `terminal-${crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`,
          type: 'terminal',
          position: positions[index],
          width: size.width,
          height: size.height,
          data: { ...buildTerminalNodeData(options), orderIndex: nodes.length + index },
        }),
      )

      setNodes((current) => [...current, ...newNodes])
      newNodes.forEach((node) => persistNode(node))
      return newNodes.map((node) => node.id)
    },
    [resolvePresetLaunches, setNodes, persistNode, buildTerminalNodeData, visibleCanvasBounds, ensureProjectGuides],
  )

  // Pedido de um coordenador (`felixo canvas abrir-agentes`) aceito na fila de aprovações:
  // um terminal por task, com as escolhas do launcher Agente e na pasta do coordenador.
  // O lote vira um grupo do canvas com um terminal por task DENTRO dele (agrupados de verdade) e o
  // progresso de cada task gravado no `data` do grupo, que sobrevive a fechar o painel e a reiniciar.
  // `openCount` é o que os tetos deixaram abrir; as demais tasks do lote ficam "esperando".
  const addOrchestrationGroup = useCallback(
    async (tasks: CanvasAgentLaunchTask[], openCount: number, cwd: string | undefined, waitingNote?: string) => {
      // Sobre o lote inteiro, para o rótulo dizer "1/5" mesmo abrindo só 3.
      const options = buildOrchestratedAgentOptions(tasks, readAgentLaunchPreferences(), cwd).slice(0, openCount)
      if (options.length === 0) return
      await ensureProjectGuides(options.map((option) => option.cwd))
      // Depois da espera: outro bloco pode ter entrado nesse meio-tempo.
      const current = nodesRef.current
      const terminalSize = getDefaultNodeSize('terminal', window.innerWidth)
      // O grupo já nasce com o lugar das que esperam: a fila não precisa empurrar os blocos vizinhos.
      const layout = layoutOrchestrationGroup(tasks.length, terminalSize)
      const [position] = findFreeNodePositions(current, 1, layout.groupSize, visibleCanvasBounds())
      const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      const groupId = `group-${newId()}`
      const terminals = options.map(
        (option, index): Node => ({
          id: tasks[index].nodeId ?? `terminal-${newId()}`,
          type: 'terminal',
          parentId: groupId,
          extent: 'parent',
          position: layout.childPositions[index],
          width: terminalSize.width,
          height: terminalSize.height,
          data: { ...buildTerminalNodeData(option), orderIndex: current.length + 1 + index },
        }),
      )
      const group: Node = {
        id: groupId,
        type: 'group',
        position,
        width: layout.groupSize.width,
        height: layout.groupSize.height,
        data: {
          label: `Orquestração · ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`,
          orchestration: createOrchestration({
            tasks,
            terminalIds: terminals.map((node) => node.id),
            waitingNote,
            cwd,
            now: new Date(),
            newId,
          }),
          orderIndex: current.length,
        },
      }
      // O grupo vem antes dos filhos: o React Flow só resolve o pai de quem vem depois dele.
      setNodes((existing) => [...existing, group, ...terminals])
      persistNode(group)
      terminals.forEach((node) => persistNode(node))
    },
    [buildTerminalNodeData, ensureProjectGuides, persistNode, setNodes, visibleCanvasBounds],
  )

  // Pedido de um coordenador aceito: o main já cortou a lista pelos tetos, então abre tudo o que veio.
  const openOrchestratedAgents = useCallback(
    async (tasks: CanvasAgentLaunchTask[], cwd: string) => {
      await addOrchestrationGroup(tasks, tasks.length, cwd || undefined)
    },
    [addOrchestrationGroup],
  )

  // Lote que a própria pessoa montou (texto no painel Orquestrador ou seleção no bloco Tarefas
  // Notion): o main aplica os tetos à quantidade.
  const startTaskBatch = useCallback(
    async (tasks: CanvasAgentLaunchTask[], cwd: string): Promise<{ ok: boolean; message: string }> => {
      const plan = await window.felixo?.canvas?.planAgentLaunch?.({ count: tasks.length })
      if (!plan?.ok) return { ok: false, message: plan?.message ?? translate('blocos.view.falhaPlanejar') }
      const open = plan.abrir ?? 0
      if (open === 0) return { ok: false, message: plan.message ?? translate('blocos.view.nenhumAgente') }
      const reserved = tasks.map((task, index) => ({ ...task, nodeId: plan.ids?.[index] }))
      await addOrchestrationGroup(reserved, open, cwd.trim() || undefined, plan.message)
      const waiting = tasks.length - open
      return {
        ok: true,
        message: [
          translate(open === 1 ? 'blocos.view.abertos.um' : 'blocos.view.abertos.varios', { n: open }),
          waiting > 0 ? `${translate(waiting === 1 ? 'blocos.view.esperando.um' : 'blocos.view.esperando.varios', { n: waiting })}: ${plan.message}` : '',
        ]
          .filter(Boolean)
          .join(' '),
      }
    },
    [addOrchestrationGroup],
  )
  useEffect(() => {
    startTaskBatchRef.current = startTaskBatch
  }, [startTaskBatch])

  const startOrchestrationBatch = useCallback(
    async (text: string, cwd: string): Promise<{ ok: boolean; message: string }> => {
      const { tasks, ignored } = parseBatchText(text)
      if (tasks.length === 0) return { ok: false, message: translate('blocos.view.escrevaTask') }
      const result = await startTaskBatch(tasks, cwd)
      if (!result.ok || ignored === 0) return result
      return { ok: true, message: `${result.message} ${translate('blocos.view.ignoradas', { n: ignored, max: MAX_BATCH_TASKS })}` }
    },
    [startTaskBatch],
  )

  // Fila do lote: abre no mesmo grupo o que os tetos deixarem das tasks que esperam, já com o pedido enviado.
  const openWaitingTasks = useCallback(
    async (groupId: string) => {
      const group = nodesRef.current.find((node) => node.id === groupId)
      const before = (group?.data as GroupNodeData | undefined)?.orchestration
      if (!before?.autoOpen) return
      const waiting = before.tasks.flatMap((task, index) => (task.state === 'waiting' ? [index] : []))
      if (waiting.length === 0) return
      const plan = await window.felixo?.canvas?.planAgentLaunch?.({
        count: waiting.length,
        ocupadas: countOccupiedSlots(before.tasks),
      })
      if (!plan?.ok) return
      const indexes = waiting.slice(0, plan.abrir ?? 0)
      if (indexes.length === 0) {
        // Sem vaga por agora, a fila segue ligada; sem chance nesta sessão, ela para e diz por quê.
        if (plan.esgotado) {
          updateNodeDataFrom(groupId, (data) => {
            const orchestration = (data as GroupNodeData).orchestration
            return orchestration ? { orchestration: { ...orchestration, autoOpen: false, queueStopped: plan.message } } : null
          })
        }
        return
      }
      const all = buildOrchestratedAgentOptions(before.tasks, readAgentLaunchPreferences(), before.cwd, true)
      const options = indexes.flatMap((index) => (all[index] ? [all[index]] : []))
      if (options.length !== indexes.length) return
      await ensureProjectGuides(options.map((option) => option.cwd))
      // Depois da espera: o grupo pode ter sido apagado, ou a pessoa desligado a fila.
      const current = nodesRef.current
      const latest = current.find((node) => node.id === groupId)?.data as GroupNodeData | undefined
      if (!latest?.orchestration?.autoOpen) return
      const terminalSize = getDefaultNodeSize('terminal', window.innerWidth)
      const layout = layoutOrchestrationGroup(before.tasks.length, terminalSize)
      const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      const terminals = options.map(
        (option, order): Node => ({
          id: plan.ids?.[order] ?? `terminal-${newId()}`,
          type: 'terminal',
          parentId: groupId,
          extent: 'parent',
          position: layout.childPositions[indexes[order]],
          width: terminalSize.width,
          height: terminalSize.height,
          data: { ...buildTerminalNodeData(option), orderIndex: current.length + order },
        }),
      )
      const terminalByTaskId = new Map(indexes.map((index, order) => [before.tasks[index].id, terminals[order].id]))
      setNodes((existing) => {
        let grown: Node | undefined
        const next = existing.map((node) => {
          const orchestration = node.id === groupId ? (node.data as GroupNodeData).orchestration : undefined
          if (!orchestration) return node
          grown = {
            ...node,
            // Lote gravado antes de o grupo reservar o lugar de todas: cresce para caber.
            width: Math.max(node.width ?? 0, layout.groupSize.width),
            height: Math.max(node.height ?? 0, layout.groupSize.height),
            data: { ...node.data, orchestration: startQueuedTasks(orchestration, terminalByTaskId) },
          }
          return grown
        })
        if (!grown) return existing
        persistNode(grown)
        return [...next, ...terminals]
      })
      terminals.forEach((node) => persistNode(node))
    },
    [buildTerminalNodeData, ensureProjectGuides, persistNode, setNodes, updateNodeDataFrom],
  )

  const setOrchestrationAutoOpen = useCallback(
    (groupId: string, autoOpen: boolean) => {
      updateNodeDataFrom(groupId, (data) => {
        const orchestration = (data as GroupNodeData).orchestration
        return orchestration ? { orchestration: { ...orchestration, autoOpen, queueStopped: undefined } } : null
      })
    },
    [updateNodeDataFrom],
  )

  // Progresso de uma task do lote (estado, "já trabalhou", marcada à mão): sai do `data` ATUAL do grupo.
  const patchOrchestrationTask = useCallback(
    (groupId: string, taskId: string, patch: Partial<Omit<OrchestrationTask, 'id'>>) => {
      updateNodeDataFrom(groupId, (data) => {
        const orchestration = (data as GroupNodeData).orchestration
        const next = orchestration ? patchTask(orchestration, taskId, patch) : null
        return next ? { orchestration: next } : null
      })
    },
    [updateNodeDataFrom],
  )
  useOrchestrationQueue({ nodes, onPatchTask: patchOrchestrationTask, onOpenWaiting: openWaitingTasks })

  // Template de time: os quatro agentes nascem juntos, ligados pelo handoff e a um plano compartilhado.
  const addTeamNodes = useCallback(
    (team: TeamLaunch) =>
      openAgentTeam(team, {
        addTerminals: addTerminalNodes,
        addPlanBlock: (id, fileName) => {
          const size = getDefaultNodeSize('file', window.innerWidth)
          // Posição calculada dentro do `setNodes`: só ali os quatro terminais já estão na lista.
          setNodes((current) => {
            const node: Node = {
              id,
              type: 'file',
              position: findFreeNodePosition(current, size, visibleCanvasBounds()),
              width: size.width,
              height: size.height,
              data: { fileName, label: teamPlanLabel(), orderIndex: current.length },
            }
            persistNode(node)
            return [...current, node]
          })
        },
        addEdges: (edges) => {
          setEdges((current) => [...current, ...edges])
          edges.forEach((edge) => void saveCanvasEdge(edge))
        },
      }),
    [addTerminalNodes, persistNode, setEdges, setNodes, visibleCanvasBounds],
  )
  // "Abrir time" de um módulo instalado: devolve o motivo quando não dá para abrir.
  const openModuleTeam = useCallback(
    (module: AgentModule): string | null => {
      const saved = readAgentLaunchPreferences()
      const built = buildModuleTeamLaunch(module, saved, projects.find((item) => item.id === saved.projectId)?.path)
      if (!built.ok) return built.message
      void addTeamNodes(built.team)
      return null
    },
    [addTeamNodes, projects],
  )

  const organizeCanvasBlocks = useMatrixArrange({
    edges,
    fitBoundsSafely,
    nodes,
    performanceMode,
    persistNode,
    setNodes,
  })

  // Atalhos que a pessoa definiu na seção Atalhos da barra lateral. Fora de
  // campos e do terminal: lá Ctrl+letra é do shell ou da digitação.
  const { shortcuts: sidebarShortcuts } = useSidebarShortcuts()
  useEffect(() => {
    if (Object.keys(sidebarShortcuts).length === 0) return undefined
    const platform = window.felixo?.platform ?? 'linux'
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || isBusyRef.current) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('input, textarea, select, [contenteditable="true"], .xterm')) return
      const action = sidebarActionFromEvent(event, sidebarShortcuts, platform)
      if (!action) return
      event.preventDefault()
      if (action === 'toggle-mode') setCanvasMode((mode) => (mode === 'select' ? 'pan' : 'select'))
      else if (action === 'fit-view') fitCanvasViewSafely(240)
      else if (action === 'open-prompts') openTool('prompts')
      else organizeCanvasBlocks(SIDEBAR_ARRANGE_MODES[action])
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [fitCanvasViewSafely, openTool, organizeCanvasBlocks, sidebarShortcuts])

  // "Run this file" from the Projects panel: the terminal's process IS the
  // file running (command = interpreter, args = [file]) — unlike agent
  // terminals, nothing gets typed into it afterwards, so no initialText.
  //
  // keepShellOpen marks it as a run-a-file session so the PTY leaves an
  // interactive shell behind instead of closing the pane the instant the file
  // finishes (or crashes), which read as "the file doesn't open" on Windows.
  const runFileInTerminal = useCallback(
    (options: RunFileOptions) => {
      addNode('terminal', {
        label: options.label,
        command: options.command,
        ...(options.args.length ? { args: options.args } : {}),
        ...(options.fallbackCommand ? { fallbackCommand: options.fallbackCommand } : {}),
        cwd: options.cwd,
        keepShellOpen: true,
      })
    },
    [addNode],
  )
  useEffect(() => {
    runInTerminalRef.current = runFileInTerminal
  }, [runFileInTerminal])

  // Drop a node onto a group to make it a child. Dragging never detaches:
  // children are locked inside (extent 'parent') and this handler skips them;
  // they leave through "Tirar do grupo" in the block's context menu. Uses absolute
  // positions, so only top-level nodes (already absolute) are reparented —
  // keeping the hit-test simple and predictable.
  const onNodeDragStop = useCallback(
    (_event: unknown, dragged: Node) => {
      if (dragged.type === 'group' || dragged.parentId) {
        return
      }

      setNodes((current) => {
        const groups = current.filter((node) => node.type === 'group')
        const target = groups.find((group) =>
          isInside(dragged, group),
        )

        if (!target) {
          return current
        }

        const next = current.map((node) =>
          node.id === dragged.id
            ? {
                ...node,
                parentId: target.id,
                extent: 'parent' as const,
                position: {
                  x: dragged.position.x - target.position.x,
                  y: dragged.position.y - target.position.y,
                },
              }
            : node,
        )
        const changed = next.find((node) => node.id === dragged.id)
        if (changed) {
          persistNode(changed)
        }
        return next
      })
    },
    [setNodes, persistNode],
  )

  // O bloco sai do grupo e fica onde está: mesmo id, então o terminal segue no mesmo processo.
  const ungroupNode = useCallback(
    (nodeId: string) => {
      setNodes((current) => {
        const next = current.map((node) => (node.id === nodeId ? detachFromGroup(node, current) : node))
        const changed = next.find((node) => node.id === nodeId)
        if (changed) {
          persistNode(changed)
        }
        return next
      })
    },
    [setNodes, persistNode],
  )

  const nodeTypes = useMemo<NodeTypes>(
    () => comMesaNosBlocos({
      terminal: TerminalNode,
      note: NoteNode,
      drawing: DrawingNode,
      excalidrawDrawing: ExcalidrawDrawingNode,
      diagram: DiagramNode,
      group: GroupNode,
      file: FileNode,
      webpage: WebpageNode,
      notionTasks: NotionTasksNode,
      n8nExecutions: N8nExecutionsNode,
      'cloud-session': CloudSessionNode,
      'claude-api': ClaudeApiNode,
    }),
    [],
  )

  // A gaveta lê o `data` já renderizado, o mesmo do cartão: é nele que estão
  // a faixa de retomada e o texto de largada resolvido. Antes ela relançava
  // com o `initialText` cru do bloco, e o cartão não — os dois Reiniciar
  // agora passam por `relaunchTerminal`.
  const drawerPaneProps: TerminalDrawerPane[] = (drawerPanes?.panes ?? []).map((paneId) => {
    const node = renderedNodes.find((item) => item.id === paneId)
    const bloco = painelDeBloco(paneId, node)
    if (bloco) return bloco
    const data = node?.data as TerminalNodeData | undefined
    return {
      sessionId: paneId,
      title: data?.label ?? 'Terminal',
      // Só o que a prévia do arquivo aberto (nano/vim) precisa: o
      // relançamento sai de `onRestart`, pelo mesmo plano do cartão. A conta é do selo de limite: sem
      // ela, ele mostrava a janela do login do sistema num terminal de outra conta.
      restartOptions: { command: data?.command, args: data?.args, cwd: data?.cwd, accountId: data?.accountId },
      onRestart: () => relaunchTerminal(paneId),
      restartUnavailable: data?.resumeVersionPending ? TERMINAL_RESTART_WAITING_CLI_VERSION() : undefined,
      resumeBanner: data?.resumeBanner ?? null,
      onResumeAction: (action) => handleResumeAction(paneId, action),
      onChooseResumeSession: (session) => handleChooseResumeSession(paneId, session),
      onPassResponsibility: (transcript, screenOnly) =>
        openHandoffDialog(paneId, { text: transcript, screenOnly }),
      onOpenFilePreview: openTextFileNode,
      readingMode: data?.readingMode === true,
      onReadingModeChange: (on) => updateNodeData(paneId, { readingMode: on }),
      readingProfile: readingProfileFor(data?.providerId, data?.command),
    }
  })
  const addableDrawerPanes = drawerPanes ? blocosForaDaMesa(renderedNodes, drawerPanes.panes, detachedSurfaces) : []
  const arrangeableCount = countArrangeableNodes(nodes)
  // Tipos de bloco presentes, só quando o catálogo do tutorial tem gatilho de
  // canvas (o v1 não tem): sem isso, arrastar um bloco nem monta a chave.
  const onboardingNodeTypesKey = useMemo(
    () => (WATCHES_CANVAS_NODE_TYPES ? nodeTypesKeyOf(nodes.map((node) => node.type)) : null),
    [nodes],
  )

  // O menu do bloco (clique direito), o mesmo na principal e nas telas extras: `from` é a janela do clique.
  const renderNodeMenu = (menu: NodeMenuAt, from: string, close: () => void) => {
    const node = nodes.find((item) => item.id === menu.nodeId)
    const type = node?.type ?? ''
    const run = (action: () => void) => {
      close()
      action()
    }
    return (
      <NodeColorMenu
        x={menu.x}
        y={menu.y}
        current={node?.data?.frameColor}
        onSelect={(color) => run(() => updateNodeData(menu.nodeId, { frameColor: color }))}
        onClose={close}
        onOpenWindow={
          type === 'terminal' || BLOCOS_COM_JANELA.has(type)
            ? () => run(() => (type === 'terminal' ? openTerminalInWindow(menu.nodeId) : openBlockInWindow(menu.nodeId, type)))
            : undefined
        }
        onMoveToScreen={windowsWithView().length > 1 ? () => run(() => moveNodesToNextScreen(from, new Set([menu.nodeId]))) : undefined}
        onUngroup={!canvasLocked && node?.parentId ? () => run(() => ungroupNode(menu.nodeId)) : undefined}
      />
    )
  }

  return (
    <div
      className={`relative flex h-full w-full ${sidebarResize.resizing ? 'is-sidebar-resizing' : ''}`}
      // A largura da sidebar vira variável CSS aqui, na raiz: a própria
      // sidebar, a barra superior, a de status e o pill de zoom leem dela,
      // então arrastar move todos juntos sem uma segunda fonte de estado.
      style={{
        '--felixo-sidebar-width': `${toolbarColumnOffset(sidebarCollapsed, sidebarResize.width)}px`,
      } as CSSProperties}
      data-felixo-canvas-ready
      // Sinal explícito de prontidão para o smoke (em vez de ler o texto da barra de status).
      data-felixo-hydrated={hydrated ? 'true' : 'false'}
    >
      <div
        ref={flowContainerRef}
        className="relative h-full min-w-0 flex-1"
        style={{ '--felixo-atmosphere': atmosfera } as CSSProperties}
        data-felixo-region="canvas"
        role="region"
        aria-label={t('blocos.view.areaTrabalho')}
        tabIndex={0}
      >
      {isBusy && <div className="absolute inset-0 z-50 cursor-wait" aria-hidden="true" />}
      {pinHint && <DrawerPinHint onDismiss={() => setPinHint(false)} />}
      <CanvasPerformanceSuggestion nodeCount={nodes.length} hydrated={hydrated} />
      <WorkflowRecoveryNotice ready={hydrated && edgesHydrated && restoredAgentTerminals.captured} holdable={restoredAgentTerminals.holdable} nodesRef={nodesRef} edges={edges} updateNodeData={updateNodeData} onFocusNode={focusNode} />
      <AgentScheduleNotice ready={hydrated && !loadFailed} nodes={nodes} onOpenTerminal={openTerminal} />
      <CanvasTopbar
        onOpenSearch={() => openTool('search')}
        trailing={
          <>
            <CanvasScreensButton />
            <QuickQuestionButton
              open={quickQuestionOpen}
              onOpenChange={setQuickQuestionOpen}
              presets={allPresets}
              shortcutLabel={formatShortcut(quickQuestionSettings.shortcut, window.felixo?.platform ?? 'linux')}
              onSaveNote={(text) => addNode('note', { text })}
              onContinueAsAgent={openPresetForm}
            />
            <DictationButton
              dictation={dictation}
              shortcutLabel={formatShortcut(dictationShortcut, window.felixo?.platform ?? 'linux')}
            />
          </>
        }
      />
      {/* z-40: acima do painel de ferramenta (z-20, z-30 com foco), que nasce no
          mesmo canto; abaixo dele o aviso do painel expandido ficava coberto. */}
      {layoutWarning && (
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          data-canvas-layout-warning
          className="pointer-events-none absolute top-[calc(var(--felixo-topbar-height)+1rem)] z-40 rounded-md border border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 py-2 text-xs text-(--color-warning) shadow-lg"
          style={{
            left: occupancy.toolbar + 16,
            maxWidth: Math.max(180, freeArea.width - 32),
          }}
        >
          {layoutWarning}
        </div>
      )}
      <CanvasAmbientLayer dense={nodes.length > 0} />
      <CanvasToolbar
        activeTool={activeTool && !detachedTools.includes(activeTool) ? activeTool : null}
        onSelectTool={(tool) => {
          if (tool === 'notionTasks' || tool === 'n8nExecutions') {
            setActiveTool(null)
            openSingletonNode(tool, tool === 'notionTasks' ? 'Tarefas Notion' : 'Execuções do n8n')
            return
          }
          if (focusDetachedTool(tool)) return
          if (shouldShowPinHint(tool, drawerOutsideCloseAtRef.current, Date.now())) setPinHint(true)
          if (activeTool !== tool) setDetailsTerminalId(null)
          setActiveTool((current) => (current === tool ? null : tool))
        }}
        sidebarCollapsed={sidebarCollapsed}
        onSidebarCollapsedChange={onSidebarCollapsedChange}
        sidebarResize={sidebarResize}
        notificationCount={notificationCount + (falhasDoN8n.novas.length ? 1 : 0) + (dominiosNoSino?.avisos.length ?? 0)}
        updatePresentation={updates.presentation}
        onInstallUpdate={updates.install}
        onCheckUpdate={updates.check}
        projects={projects}
        onAddTerminal={addTerminalNode}
        onAddTerminals={addTerminalNodes}
        presetOpenRequest={presetOpenRequest}
        onAddTeam={addTeamNodes}
        onAddCloudSession={addCloudSessionNode}
        onAddClaudeApi={addClaudeApiNode}
        onOrganizeBlocks={organizeCanvasBlocks}
        arrangeableCount={arrangeableCount}
        onAddFolder={addProjectFolder}
        onAddFile={addFileNode}
        onOpenFile={() => void pickAndOpenTextFile()}
        canvasFileNamesInUse={() => nodesRef.current.map((node) => node.data.fileName)}
        onReopenFile={(fileName, label) => addNode('file', { fileName, label })}
        onOpenImage={() => void pickAndOpenImageFile()}
        onAddGroup={(name) => addNode('group', { label: name || 'Grupo' })}
        onAddWebpage={(url, name, profileId) =>
          addNode('webpage', {
            url,
            ...(name ? { label: name } : {}),
            ...(profileId ? { profileId } : {}),
          })
        }
        canvasMode={canvasMode}
        onToggleMode={() =>
          setCanvasMode((mode) => (mode === 'select' ? 'pan' : 'select'))
        }
        onFitView={() => fitCanvasViewSafely(240)}
        onExport={(options) => void exportAll(options)}
        onImportFile={(event) => void importFile(event)}
        onClear={requestClear}
        isBusy={isBusy}
        isClearing={isClearing}
        locked={canvasLocked}
        onOpenChat={onOpenChat}
        onOpenShortcutsSheet={terminalShortcuts.openSheet}
      />
      {/* Host do tutorial logo depois da sidebar: Tab vai sidebar → tour → canvas. */}
      <OnboardingMount
        hydrated={hydrated && edgesHydrated}
        nodeCount={nodes.length}
        nodeTypesKey={onboardingNodeTypesKey}
      />

      {mountedTools.map((tool) => (
        <SuperficieDestacavel
          key={tool}
          id={`tool:${tool}`}
          titulo={`${toolLabels[tool]} — Felixo AI Core`}
          aoVoltar={() => {
            setDetailsTerminalId(null)
            setActiveTool(tool)
          }}
        >
          {tool === 'notifications' ? (
            <CanvasPanel
              title={t('blocos.toolbar.notificacoes')}
              icon={<Bell size={15} className="text-theme-error" />}
              panelId="notifications"
              id="canvas-notifications-panel"
              onClose={() => {
                closeTool('notifications')
                window.requestAnimationFrame(() =>
                  document.querySelector<HTMLElement>('[data-notifications-trigger]')?.focus(),
                )
              }}
              toolsMenuOpen={sidebarCollapsed}
            >
              <NotificationsPanel
                nodes={nodes}
                notifications={notificationHistory}
                updateItem={updateNotificationItem}
                chainItems={accountContinuation.pendingGroups}
                n8nItem={
                  falhasDoN8n.blocoId && falhasDoN8n.novas.length
                    ? { blocoId: falhasDoN8n.blocoId, falhas: falhasDoN8n.novas, onMarcarVistas: falhasDoN8n.marcarVistas }
                    : null
                }
                dominiosItem={dominiosNoSino}
                onViewChainOptions={accountContinuation.openProposal}
                volume={notificationVolume}
                onToggleMuted={toggleNotificationMuted}
                onClose={() => closeTool('notifications')}
                onFocusNode={focusNode}
                onExpandNode={openTerminal}
                onMarkRead={markNotificationRead}
                onMarkAllRead={markAllNotificationsRead}
                onRemove={removeNotification}
                onClearRead={clearReadNotifications}
              />
            </CanvasPanel>
          ) : (
            <CanvasToolPanels
              onOpenPreset={openPresetAgent}
              onOpenModuleTeam={openModuleTeam}
              activeTool={tool}
              openRequest={toolOpenRequest}
              toolsMenuOpen={sidebarCollapsed}
              onClose={() => closeTool(tool)}
              nodes={nodes}
              onFocusNode={focusNode}
              onOpenTerminal={openTerminal}
              onAddNote={() => addNode('note', { text: '' })}
              onAddDrawing={() => addNode('drawing', { strokes: '' })}
              onAddExcalidrawDrawing={() => addNode('excalidrawDrawing', { scene: '' })}
              onAddDiagram={() => addNode('diagram', { label: 'Diagrama', text: '' })}
              onAddTerminal={addTerminalNode}
              onProjectsChanged={reloadProjects}
              onRemoveFolder={removeProjectFolder}
              onRunFile={runFileInTerminal}
              onOpenFileInCanvas={openTextFileNode}
              onActivateSkill={activateSkill}
              onSkillsCatalogChange={(skills) => {
                // Sem isto a lista só era lida ao montar o canvas: ocultar ou
                // restaurar uma skill, ligar/desligar terceiros ou salvar uma skill
                // própria só chegava aos agentes novos depois de reiniciar o app.
                availableSkillsRef.current = skills
              }}
              onInsertPrompt={insertPrompt}
              onStartOrchestrationBatch={startOrchestrationBatch}
              onPatchOrchestrationTask={patchOrchestrationTask}
              onSetOrchestrationAutoOpen={setOrchestrationAutoOpen}
            />
          )}
        </SuperficieDestacavel>
      ))}

      {detailsTerminalId && (() => {
        const detailsNode = nodes.find((node) => node.id === detailsTerminalId && node.type === 'terminal')
        return detailsNode ? (
          <TerminalDetailsPanel
            nodeId={detailsNode.id}
            data={detailsNode.data}
            cliVersion={agentCliVersions?.[detailsNode.data.command ?? ''] ?? undefined}
            onClose={() => setDetailsTerminalId(null)}
            toolsMenuOpen={sidebarCollapsed}
            onClearAgentSession={() => forgetAgentSession(detailsNode.id)}
            onAccountModeChange={(accountMode) => updateNodeData(detailsNode.id, { accountMode })}
            onResponsibleChange={(text) => updateNodeData(detailsNode.id, { responsible: text.trim() ? text : undefined })}
            onGithubSessionChange={(choice) => updateNodeData(detailsNode.id, { githubSessionChoice: choice === 'default' ? undefined : choice })}
            onFocusNode={focusNode}
          />
        ) : null
      })()}

      <SuperficieDestacavel id="dock:elements" titulo={`${t('blocos.elementos')} — Felixo AI Core`}>
        <TerminalsPanel
          nodes={structuralNodes}
          activeTerminalId={expandedTerminalId}
          onSelectNode={selectNode}
          onExpandNode={openTerminal}
          onReorder={reorderNodes}
          onDragNode={setListDrag}
        />
      </SuperficieDestacavel>

        <AccountChainActionsContext.Provider value={accountContinuation.actions}>
        <ProjectRootsContext.Provider value={projectRoots}>
        <CanvasLockContext.Provider value={canvasLocked}>
        <ReactFlow
          key={canvasRevision}
          {...fluxoDaMesa}
          ariaLabelConfig={textosDoReactFlow()}
          edges={edgesWithHandles}
          nodeTypes={nodeTypes}
          onInit={(instance) => {
            flowInstanceRef.current = instance
            setFlowReady(true)
          }}
          // Com a gaveta fechada, soltar no canvas um bloco da lista o abre nela; o próximo já divide.
          onDragOver={(event) => {
            if (!listDrag || drawerPanes || !event.dataTransfer.types.includes(PANE_DRAG_TYPE)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
          }}
          onDrop={(event) => {
            if (!listDrag || drawerPanes) return
            event.preventDefault()
            openTerminal(listDrag)
            setListDrag(null)
          }}
          onNodesChange={onNodesChange}
          onNodeDragStop={onNodeDragStop}
          onNodeContextMenu={openColorMenu}
          onPaneClick={closeColorMenu}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onMove={handleCanvasMove}
          {...continuousAutoPan}
          // O primeiro enquadramento acontece no efeito abaixo, depois que o
          // flow container e as superfícies publicaram suas medidas. Assim a
          // restauração não começa com um grupo escondido sob a topbar.
          fitView={false}
          defaultViewport={vistaAoMontar}
          // React Flow's default minZoom (0.5) blocks "Ver tudo"/fitView from
          // zooming out enough to frame a spread-out canvas on one screen.
          minZoom={0.05}
          // Skip rendering blocks outside the viewport — with several terminal
          // blocks (xterm) mounted, this is the biggest win on modest hardware.
          /* shortcut: com um bloco em janela própria nada é virtualizado (sair da tela o desmontaria e esvaziaria a janela); trocar por exceção por bloco se pesar. */
          onlyRenderVisibleElements={!keepCanvasNodesMounted && !hasDetachedNodes}
          proOptions={{ hideAttribution: true }}
          deleteKeyCode={['Delete', 'Backspace']}
          // Portão das remoções feitas pelo React Flow (tecla, Remover da barra,
          // X do bloco e do grupo): respeita a trava e confirma o que perde
          // processo ou arquivo. Fora do React Flow, Limpar/importar
          // (useCanvasTransfer) e o Remover temporário da imagem conferem a
          // trava por conta própria.
          onBeforeDelete={handleBeforeDelete}
          // Select mode: drag on empty canvas draws a selection box (middle/right
          // mouse still pans). Pan mode: left-drag grabs and moves the canvas.
          // Shift always adds to the selection.
          // Partial = touching/overlapping a node with the box selects it; the
          // box doesn't need to fully contain the node.
          selectionMode={SelectionMode.Partial}
          nodesDraggable={!canvasLocked}
          nodesConnectable={!canvasLocked}
          elementsSelectable={!canvasLocked}
          selectionOnDrag={canvasMode === 'select' && !canvasLocked}
          panOnDrag={canvasMode === 'select' ? [1, 2] : true}
          selectionKeyCode={null}
          multiSelectionKeyCode={['Shift']}
          // No Space-to-pan: React Flow's panActivationKeyCode fires globally,
          // even while typing in a terminal/field, swallowing the space bar.
          // Pan is reachable via 'Q' (toggle) and middle/right-drag instead.
          panActivationKeyCode={null}
          className={canvasMode === 'pan' ? 'cursor-grab' : ''}
        >
          {/* A grade é decoração; o modo Performance mantém o grafo e suas ações. */}
          {!performanceMode && <Background {...grade} color="var(--f-canvas-dot)" />}
          {/* Pílula `− 100% +` no formato da prancha da marca. O offset da
              esquerda recolhe via `:has()` quando a sidebar vira trilho (ver
              index.css), sem estado extra aqui. */}
          <CanvasZoomPill
            zoomPercent={zoomPercent}
            locked={canvasLocked}
            onLockedChange={setCanvasLocked}
            onFit={() => fitCanvasViewSafely(240)}
            reduceMotion={reduceMotion}
          />
          {/* O mapa é a única superfície que pode encolher até sumir: ele
              ancora na direita da área livre, então é o primeiro a ser
              coberto quando o painel da esquerda cresce, e é também o único
              cuja ausência não impede nenhuma ação. A margem direita recolhe
              perto da borda (via `:has()`, index.css) quando o inspector
              "Elementos" está no puck — mesmo mecanismo do offset da sidebar,
              espelhado do outro lado da tela. */}
          {((miniMap && !reduceMotion) || miniMapDetached) && (
            <SuperficieDestacavel id="minimap" titulo="Mini Map — Felixo AI Core">
              <MiniMapaDestacavel tamanho={miniMap && !reduceMotion ? miniMap : null} nodeComponent={miniMapNode} />
            </SuperficieDestacavel>
          )}
        </ReactFlow>
        <CanvasScreens
          renderNodeMenu={renderNodeMenu}
          performanceMode={performanceMode}
          reduceMotion={reduceMotion}
          onMoveSelection={moveNodesToNextScreen}
          flowProps={{
            nodes: orderedNodes,
            edges: edgesWithHandles,
            nodeTypes,
            onNodesChange,
            onEdgesChange,
            onNodeDragStop,
            onConnect,
            onBeforeDelete: handleBeforeDelete,
            nodesDraggable: !canvasLocked,
            nodesConnectable: !canvasLocked,
            elementsSelectable: !canvasLocked,
            selectionOnDrag: canvasMode === 'select' && !canvasLocked,
            panOnDrag: canvasMode === 'select' ? [1, 2] : true,
            ...continuousAutoPan,
          }}
        />
        </CanvasLockContext.Provider>
        </ProjectRootsContext.Provider>
        </AccountChainActionsContext.Provider>
        <ApprovalPanel onOpenAgents={openOrchestratedAgents} nodes={nodes} onOpenTerminal={showBlockedTerminal}>
          <AgentReviewsPanel />
        </ApprovalPanel>
        {colorMenu && renderNodeMenu(colorMenu, MAIN_VIEW_ID, closeColorMenu)}
        <CanvasStatusBar
          nodeCount={nodes.length}
          edgeCount={edges.length}
          hydrated={hydrated && edgesHydrated}
          selectionLabel={selection.label}
          onRemoveSelection={removeSelection}
          removeDisabled={canvasLocked}
          persistenceFailures={persistenceFailures}
        />
      </div>

      {drawerPanes && (
        <TerminalDrawer
          panes={drawerPaneProps}
          tree={drawerPanes.tree}
          focusedId={drawerPanes.focused}
          layout={drawerPanes.layout}
          zoomed={drawerPanes.zoomed}
          onFocusPane={(id) => commitDrawerPanes({ type: 'focus', id })}
          onSwapPanes={(a, b) => commitDrawerPanes({ type: 'swap', a, b })}
          onMovePane={(id, target, side, area) => commitDrawerPanes({ type: 'move', id, target, side, area })}
          onClosePane={(id) => commitDrawerPanes({ type: 'close-pane', id })}
          onLayoutChange={(layout, area) => commitDrawerPanes({ type: 'set-layout', layout, area })}
          onToggleZoom={() => commitDrawerPanes({ type: 'toggle-zoom' })}
          onResizeSplit={(path, ratio) => commitDrawerPanes({ type: 'resize', path, ratio })}
          addablePanes={addableDrawerPanes}
          draggedNode={listDrag}
          onDropNode={dropNodeOnDrawer}
          onAddPane={(id, beside, area) => openTerminal(id, { sideBySide: true, beside, area })}
          onAddEmptyPane={(beside, area) => openTerminal(newEmptyPaneId(), { sideBySide: true, beside, area })}
          onFillPane={(emptyId, id) => openTerminal(id, { replace: emptyId })}
          openRequest={terminalOpenRequest}
          onClose={closeExpandedTerminal}
          onOutsideClickClose={() => {
            drawerOutsideCloseAtRef.current = Date.now()
          }}
        />
      )}

      {isConfirmingClear && (
        <ClearCanvasDialog onCancel={cancelClear} onConfirm={(deleteHistory) => void clearAll(deleteHistory)} />
      )}

      {pendingPreset && (
        <PresetLaunchDialog
          key={pendingPreset.key}
          launch={pendingPreset}
          blocks={nodes.flatMap((node) =>
            node.type && node.type !== 'group'
              ? [{
                  id: node.id,
                  type: node.type,
                  label: String(node.data.label || node.data.fileLabel || node.data.fileName || node.type),
                  ...(node.type === 'file' ? { fileName: node.data.fileName as string | undefined, filePath: node.data.filePath as string | undefined } : {}),
                }]
              : [],
          )}
        />
      )}
      {handoff && (
        <HandoffDialog
          sourceLabel={
            nodes.find((node) => node.id === handoff.sourceId)?.data.label || t('blocos.view.agenteAnterior')
          }
          projects={projects}
          onAddFolder={addProjectFolder}
          sourceSessionId={ptySessionIdForNode(handoff.sourceId)}
          reason={handoff.reason}
          screenOnly={handoff.screenOnly}
          reading={handoff.reading}
          fromSessionFile={handoff.fromSessionFile}
          truncated={handoff.truncated}
          onConfirm={(options) =>
            passResponsibility(handoff.sourceId, handoff.transcript, options, handoff.reason, handoff)
          }
          onClose={closeHandoff}
        />
      )}
      <TerminalShortcutsLayer
        terminalIds={terminalIds}
        numbersVisible={terminalShortcuts.numbersVisible}
        message={terminalShortcuts.message}
        sheetOpen={terminalShortcuts.sheetOpen}
        onCloseSheet={terminalShortcuts.closeSheet}
        dictationShortcut={dictationShortcut}
      />
      {accountContinuation.dialog && (
        <AccountSwitchDialog binding={accountContinuation.dialog} />
      )}
      {/* Cuida do proprio estado: o avanco da instalacao nao precisa passar
          pelo canvas para chegar na tela. */}
      <CliSetupToast />
    </div>
  )
}
