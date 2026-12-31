import {
  Fragment,
  memo,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { reportActionFailure } from '../../services/canvas-persistence-status'
import type { Node } from '@xyflow/react'
import {
  AppWindow,
  ChevronDown,
  ChevronUp,
  Cloud,
  FileText,
  Globe,
  GripVertical,
  Group,
  KeyRound,
  Loader2,
  ListTodo,
  Locate,
  LocateFixed,
  MessagesSquare,
  Network,
  Pencil,
  PenTool,
  Send,
  Smartphone,
  StickyNote,
  Terminal as TerminalIcon,
  Workflow,
} from 'lucide-react'
import {
  useSessionActivity,
  useSessionField,
  useTerminalSessions,
} from '../../terminal/terminal-session-context'
import { waitingLabel } from '../../terminal/session-metadata'
import { toSubmittedTerminalText } from '../../terminal/terminal-input'
import type { SessionActivity } from '../../terminal/terminal-session-store'
import type { CanvasNodeData, CanvasNodeType } from '../../types'
import { readFrameColor } from '../frame-colors'
import { useCanvasSurfaces } from '../../hooks/canvas-surfaces-context'
import { dicaDeDestacar } from '../../../shared/janelas/atalhos-de-janela'
import { useSuperficie } from '../../../shared/janelas/superficie-contexto'
import { freeCanvasArea, INSPECTOR_WIDTH, PUCK_RESERVE, ZOOM_PILL_RESERVE } from '../../services/canvas-surfaces'
import { KEEPS_DRAWER_ATTRIBUTE } from '../terminal-drawer-pin'
import { loadCenterOnClick, saveCenterOnClick } from '../../services/center-on-click-preference'
import { NARROW_VIEWPORT_WIDTH } from '../../services/sidebar-narrow'
import { nextActiveIndex, shouldHandleGlobalShiftArrow } from './terminals-panel-navigation'
import { pendingDraftNodeIds, type TerminalDrafts } from './terminals-panel-drafts'
import {
  broadcastSequentially,
  bulkSelectableIds,
  isWaitingApproval,
  needsBroadcastConfirmation,
  toggleGroup,
  toggleSelected,
  type BroadcastResults,
} from './terminals-panel-broadcast'
import { dragWithin, rowShift } from './terminals-panel-reorder'
import {
  canMoveDockRow,
  dockGroupRange,
  dockOrderAfterDrop,
  groupDockElements,
  movableFolderCount,
  type DockDrop,
} from './terminals-panel-groups'
import { DRAG_SOURCE_ATTRIBUTE, PANE_DRAG_TYPE } from '../pane-drag'
import {
  browserStorage,
  readDockCollapsed,
  writeDockCollapsed,
} from './terminals-panel-collapse'
import { ProviderMark } from '../../../shared/brand/ProviderMark'
import { providerIdentity } from '../../../shared/brand/provider-identity'
import { AgentUsageBadge } from '../AgentUsageBadge'
import { useI18n } from '../../../i18n/useI18n'
import { translate } from '../../../i18n/i18n-store'
import { ExitPresence } from '../../../shared/components/ExitPresence'

type TerminalsPanelProps = {
  /** Só id, tipo e `data`: o canvas passa a lista estrutural, sem posição nem seleção. */
  nodes: readonly Node<CanvasNodeData>[]
  /** The terminal currently open in the side drawer (`CanvasView`'s
   * `expandedTerminalId`), however it got opened — including a direct click
   * on the terminal's card on the canvas, which bypasses this list entirely.
   * Keeps the highlighted row in sync with that case. */
  activeTerminalId: string | null
  /** Seleciona o bloco. Só com `center` ("Centralizar ao clicar" ligado) a vista do canvas vai até ele. */
  onSelectNode: (nodeId: string, options: { center: boolean }) => void
  /** Opens the terminal's side drawer, ready to type. No-op for other block types. */
  onExpandNode: (nodeId: string, options?: { sideBySide?: boolean }) => void
  /** Moves `nodeId` so it lands immediately before/after `targetId` in the
   * canvas node order. Ids, not indices: the dock renders a filtered view of
   * `nodes`, so its row indices are not guaranteed to be node array indices. */
  /** The dock blocks in their new order. */
  onReorder: (nodeIds: string[]) => void
  /** Quem está sendo arrastado pelo nome para a gaveta (ou para o canvas), ou `null` ao soltar. */
  onDragNode?: (id: string | null) => void
}

const ACTIVITY_DOT_CLASS: Record<SessionActivity, string> = {
  starting: 'bg-(--f-core-secondary)',
  working: 'bg-(--f-core-active)',
  waiting_approval: 'bg-(--color-warning)',
  idle: 'bg-(--f-core-structural)',
  exited: 'bg-(--f-core-structural)',
  error: 'bg-theme-error',
}

const TYPE_ICON: Record<CanvasNodeType, typeof TerminalIcon> = {
  terminal: TerminalIcon,
  note: StickyNote,
  drawing: Pencil,
  excalidrawDrawing: PenTool,
  diagram: Network,
  file: FileText,
  group: Group,
  webpage: Globe,
  notionTasks: ListTodo,
  n8nExecutions: Workflow,
  'cloud-session': Cloud,
  'claude-api': KeyRound,
  'phone-session': Smartphone,
}

function elementTitle(node: Node<CanvasNodeData>) {
  const data = node.data ?? {}
  return (
    data.label ||
    data.command ||
    data.fileName ||
    data.url ||
    `${node.type ?? translate('terminais.bloco')} ${node.id.slice(0, 6)}`
  )
}

/**
 * Fixed, always-on dock (not a toggleable tool panel) listing every block
 * currently on the canvas — terminais, notas, arquivos e grupos —, grouped
 * visually by working folder and numbered in the user's own flat order —
 * matches the "#N" badge shown on each terminal's header. When the canvas is
 * empty it stays visible as a calm inspector state, keeping the workspace
 * frame stable instead of making the canvas jump sideways.
 *
 * Clicking a row selects the block (and, with "Centralizar ao clicar" on,
 * centers it on the canvas) and, for terminals, opens the side drawer ready to
 * type (other block types already show their content inline on the canvas
 * card, so selecting is enough). Shift+Arrow Up/Down navigate
 * the list from anywhere on screen, regardless of which window/element has
 * focus, and immediately focus + expand the newly selected block.
 *
 * Rows can be dragged (by the grip, or by Alt+Arrow from the keyboard) to
 * pick which block is 1st, 2nd, … inside its folder; past the edge of the
 * folder, the drag carries the whole folder. The order is still the canvas
 * node order, so the terminals' "#N" badges renumber to match and the choice
 * is persisted. A folder header never takes a number of its own.
 */
/** Um pouco além da dobra da dock (220 ms), para as linhas sumirem só depois dela. */
const DOCK_FOLD_MS = 260

function TerminalsPanelComponent({
  nodes,
  activeTerminalId,
  onSelectNode,
  onExpandNode,
  onReorder,
  onDragNode,
}: TerminalsPanelProps) {
  const { t } = useI18n()
  const elements = useMemo(() => nodes.filter((node) => node.type != null), [nodes])
  const dockGroups = useMemo(() => groupDockElements(elements), [elements])
  const showRepositoryHeaders = dockGroups.length > 1
  const dockRows = useMemo(
    () =>
      dockGroups.flatMap((group) =>
        group.nodes.map((entry) => ({ ...entry, groupKey: group.key })),
      ),
    [dockGroups],
  )
  const dockRowIndexById = useMemo(
    () => new Map(dockRows.map((row, rowIndex) => [row.node.id, rowIndex])),
    [dockRows],
  )
  const [rawActiveIndex, setActiveIndex] = useState(0)
  // "Enviar em massa": shows a text field + send button under every terminal
  // row, so each one can get its own message fired off independently instead
  // of opening each terminal's drawer to type into it one at a time. Drafts
  // live here (not inside each row) so the header's "Enviar todas" button can
  // flush every non-empty draft in one click.
  const [composeMode, setComposeMode] = useState(false)
  const [centerOnClick, setCenterOnClick] = useState(loadCenterOnClick)
  // Collapsed the dock is just its title bar, so the canvas' bottom-right
  // corner stays usable. The choice is remembered across sessions.
  const [collapsed, setCollapsed] = useState(() => readDockCollapsed(browserStorage()))
  const { inspectorAutoCollapsed, keepSurfaceOpen, occupancy, reportInspectorWidth, viewport } = useCanvasSurfaces()
  const narrowViewport = viewport.width < NARROW_VIEWPORT_WIDTH
  // Numa faixa estreita a pílula de zoom e o puck não cabem lado a lado, e o puck tapava o Enquadrar e o Travar.
  const puckAbovePill = freeCanvasArea(viewport, occupancy).width < ZOOM_PILL_RESERVE + PUCK_RESERVE
  const [narrowExpanded, setNarrowExpanded] = useState(false)
  // Numa janela própria a lista é a janela: sempre aberta e sem reservar espaço no canvas.
  const superficie = useSuperficie()
  const destacado = superficie?.destacada ?? false
  // O que a pessoa escolheu; o recolhimento por falta de espaço vale por cima, sem gravar nada.
  const chosenCollapsed = destacado ? false : narrowViewport ? !narrowExpanded : collapsed
  const effectiveCollapsed = chosenCollapsed || (!destacado && inspectorAutoCollapsed)
  // Recolhida, a lista sai do DOM depois da dobra (`felixo-anim-corner-dock`,
  // 220 ms em index.css): cada linha assina a atividade de uma sessão e
  // seguia re-renderizando escondida. Ao abrir, as linhas voltam na hora.
  const [rowsMounted, setRowsMounted] = useState(() => !collapsed && !narrowViewport)
  if (!effectiveCollapsed && !rowsMounted) setRowsMounted(true)
  const [drafts, setDrafts] = useState<TerminalDrafts>({})
  // Reorder-by-drag, driven by pointer events rather than HTML5 drag-and-drop:
  // the row must travel INSIDE the dock, pushing its neighbours aside, instead
  // of the browser's floating "ghost" image that detaches from the panel and
  // can be dropped anywhere on screen.
  //
  // `drag` holds the visual row being moved, the measured row boxes (taken once,
  // at drag start — rows only *translate* during the drag, so re-measuring would
  // feed the moved positions back into the math), how far the pointer has
  // travelled vertically, and where the row currently belongs. Visual row
  // indices are separate from the flat canvas indices because headers and
  // grouped folders are presentation only.
  const [drag, setDrag] = useState<{
    fromRowIndex: number
    toRowIndex: number
    offsetY: number
    rects: { top: number; height: number }[]
    /** The folder of the row, where it currently belongs, and how far it was carried. */
    groupIndex: number
    toGroupIndex: number
    folderOffsetY: number
    bands: { top: number; height: number }[]
  } | null>(null)
  /** The whole folder carried by the drag follows the pointer; the ones it passes make room. */
  const folderShift = (groupIndex: number) => {
    if (!drag) return 0
    if (groupIndex === drag.groupIndex) return drag.folderOffsetY
    return rowShift(groupIndex, drag.groupIndex, drag.toGroupIndex, drag.bands)
  }
  const store = useTerminalSessions()
  const listRef = useRef<HTMLUListElement>(null)
  /** Pointer Y where the current drag began, so moves are a pure delta. */
  const dragStartYRef = useRef(0)

  useEffect(() => {
    const resetNarrowExpansion = () => {
      if (window.innerWidth >= NARROW_VIEWPORT_WIDTH) {
        setNarrowExpanded((current) => current ? false : current)
      }
    }
    window.addEventListener('resize', resetNarrowExpansion)
    return () => window.removeEventListener('resize', resetNarrowExpansion)
  }, [])

  useEffect(() => {
    if (!effectiveCollapsed) return
    const timer = window.setTimeout(() => setRowsMounted(false), DOCK_FOLD_MS)
    return () => window.clearTimeout(timer)
  }, [effectiveCollapsed])

  const toggleCollapsed = () => {
    const expand = effectiveCollapsed
    keepSurfaceOpen('inspector', expand)
    if (narrowViewport) {
      setNarrowExpanded(expand)
      return
    }
    setCollapsed(!expand)
    writeDockCollapsed(!expand, browserStorage())
  }

  const toggleCenterOnClick = () => {
    setCenterOnClick(!centerOnClick)
    saveCenterOnClick(!centerOnClick)
  }

  const setDraft = (nodeId: string, text: string) => {
    setDrafts((current) => ({ ...current, [nodeId]: text }))
  }

  const sendDraft = async (nodeId: string) => {
    const trimmed = drafts[nodeId]?.trim()
    if (!trimmed) {
      return
    }
    const delivered = await store
      .sendText(nodeId, toSubmittedTerminalText(trimmed), { kind: 'manual-prompt' })
      .then((result) => result.delivered, () => false)
    if (!delivered) {
      // A mensagem não chegou ao PTY: o rascunho fica (apagá-lo perderia o texto sem aviso) e a barra de status diz.
      reportActionFailure(`enviar-rascunho:${nodeId}`, translate('terminais.naoChegouRascunho'))
      return
    }
    // Só limpa se a pessoa não digitou mais nada enquanto a entrega esperava.
    setDrafts((current) => (current[nodeId]?.trim() === trimmed ? { ...current, [nodeId]: '' } : current))
  }

  // "Mesma mensagem": um texto só para os terminais marcados, em sequência.
  const [broadcastText, setBroadcastText] = useState('')
  const [selected, setSelected] = useState<string[]>([])
  const [broadcastResults, setBroadcastResults] = useState<BroadcastResults>({})
  const [confirming, setConfirming] = useState(false)
  const [broadcasting, setBroadcasting] = useState(false)
  const terminalTargets = () =>
    elements
      .filter((node) => node.type === 'terminal')
      .map((node) => ({ id: node.id, activity: store.getSnapshot(node.id)?.activity ?? 'starting' }))
  // Só terminais que ainda existem: um agente fechado depois de marcado sai da lista.
  const liveSelected = selected.filter((id) => elements.some((node) => node.id === id))
  const runBroadcast = async () => {
    const text = broadcastText.trim()
    const ids = liveSelected
    if (!text || ids.length === 0 || broadcasting) return
    setConfirming(false)
    setBroadcasting(true)
    const results = await broadcastSequentially(
      ids,
      async (id) => {
        const ok = await store
          .sendText(id, toSubmittedTerminalText(text), { kind: 'manual-prompt' })
          .then((result) => result.delivered, () => false)
        if (!ok) reportActionFailure(`enviar-mesma-mensagem:${id}`, translate('terminais.naoChegouTexto'))
        return ok
      },
      setBroadcastResults,
    )
    setBroadcasting(false)
    const failed = ids.filter((id) => results[id] === 'failed')
    // Falhou: o texto fica e a seleção encolhe para quem não recebeu, pronta para reenviar.
    setSelected(failed)
    if (failed.length === 0) setBroadcastText((current) => (current.trim() === text ? '' : current))
  }
  const requestBroadcast = () =>
    needsBroadcastConfirmation(liveSelected.length) ? setConfirming(true) : void runBroadcast()
  const selectGroupIds = (groupNodes: { node: Node<CanvasNodeData> }[]) =>
    bulkSelectableIds(terminalTargets().filter((t) => groupNodes.some((entry) => entry.node.id === t.id)))
  const confirmationLines = liveSelected.map((id) => {
    const node = elements.find((element) => element.id === id)
    return {
      id,
      title: node ? elementTitle(node) : id,
      provider: providerIdentity((node?.data as { command?: string } | undefined)?.command).label,
    }
  })
  const providerCounts = confirmationLines.reduce<Record<string, number>>(
    (acc, line) => ({ ...acc, [line.provider]: (acc[line.provider] ?? 0) + 1 }),
    {},
  )

  const pendingIds = pendingDraftNodeIds(drafts)
  const sendAllDrafts = () => {
    pendingIds.forEach((nodeId) => void sendDraft(nodeId))
  }

  // Clamped at read-time (not synced via effect) so a block closing never
  // leaves the highlight pointing past the end of the list.
  const activeIndex = Math.min(rawActiveIndex, elements.length - 1)

  // Bug fix: clicking a terminal's card directly on the canvas opens its
  // drawer (`CanvasView` sets `expandedTerminalId`) without going through
  // this list at all, so the list's own `rawActiveIndex` — only ever written
  // by this component's own click/keyboard handlers — went stale and kept
  // highlighting whatever was last active *through the list*. Adjusted here
  // during render, comparing against a STATE snapshot of the previous prop
  // (not a ref — mutating a ref during render is unsafe for the React
  // Compiler) whenever the externally-driven `activeTerminalId` changes, so
  // both navigation paths — clicking the canvas vs. clicking/arrowing the
  // list — agree on which row is active. This is React's documented pattern
  // for adjusting state from a prop change without an effect (which would
  // set state one render late and flash the wrong row first).
  const [previousActiveTerminalId, setPreviousActiveTerminalId] = useState(activeTerminalId)
  if (activeTerminalId !== previousActiveTerminalId) {
    setPreviousActiveTerminalId(activeTerminalId)
    if (activeTerminalId) {
      const index = elements.findIndex((node) => node.id === activeTerminalId)
      if (index !== -1) {
        setActiveIndex(index)
      }
    }
  }

  // Ctrl/Cmd+clique abre o agente ao lado dos que já estão na gaveta.
  const activateNode = (node: Node<CanvasNodeData>, sideBySide = false) => {
    onSelectNode(node.id, { center: centerOnClick })
    if (node.type === 'terminal') {
      onExpandNode(node.id, { sideBySide })
    }
  }

  /**
   * `refocusList` keeps continuous Up/Down presses landing on the dock
   * (fighting the drawer's own auto-focus-for-typing) when the user is
   * already browsing the dock with the keyboard. It must stay false for the
   * global shortcut: stealing focus back into this (visually tiny) list
   * after switching away from a terminal the user was typing in would trap
   * their next keystrokes here instead of in the newly focused element.
   */
  const moveActive = (delta: number, refocusList: boolean) => {
    const currentRowIndex = dockRows.findIndex((row) => row.index === activeIndex)
    if (currentRowIndex === -1) {
      return
    }
    const nextRowIndex = nextActiveIndex(currentRowIndex, delta, dockRows.length)
    const nextRow = dockRows[nextRowIndex]
    if (!nextRow) {
      return
    }
    setActiveIndex(nextRow.index)
    activateNode(nextRow.node)
    if (refocusList) {
      window.requestAnimationFrame(() => listRef.current?.focus())
    }
  }

  /** Applies a drop: hands the canvas the new order and keeps the cursor on the block that moved. */
  const dropRow = (nodeId: string, drop: DockDrop) => {
    if (drop.from === drop.to && drop.groupIndex === drop.toGroupIndex) {
      return
    }
    const order = dockOrderAfterDrop(elements, dockGroups, drop)
    onReorder(order)
    setActiveIndex(order.indexOf(nodeId))
  }

  /**
   * Grabs a row. Measures every row once here (see `drag` above) so the move
   * math and the neighbours' shifts both work off the pre-drag layout.
   */
  const startDrag = (rowIndex: number, event: ReactPointerEvent<HTMLElement>) => {
    const list = listRef.current
    if (!list || event.button !== 0 || !dockRows[rowIndex]) {
      return
    }
    const boxesOf = (selector: string) =>
      Array.from(list.querySelectorAll(selector)).map((element) => {
        const box = element.getBoundingClientRect()
        return { top: box.top, height: box.height }
      })
    const rects = boxesOf('[data-element-row]')
    if (rects.length !== dockRows.length) {
      return
    }
    // The band of a folder runs from its heading (or first row) to its last row.
    const headings = boxesOf('[data-repository-heading]')
    let firstRow = 0
    const bands = dockGroups.map((group, index) => {
      const last = rects[firstRow + group.nodes.length - 1]
      const top = headings[index]?.top ?? rects[firstRow].top
      firstRow += group.nodes.length
      return { top, height: last.top + last.height - top }
    })
    // Keeps receiving move/up events even when the pointer outruns the row
    // (fast drags) or leaves the dock entirely.
    event.currentTarget.setPointerCapture(event.pointerId)
    event.preventDefault()
    const groupIndex = dockGroups.findIndex((group) => group.key === dockRows[rowIndex].groupKey)
    setDrag({ fromRowIndex: rowIndex, toRowIndex: rowIndex, groupIndex, toGroupIndex: groupIndex, offsetY: 0, folderOffsetY: 0, rects, bands })
    dragStartYRef.current = event.clientY
  }

  const updateDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const delta = event.clientY - dragStartYRef.current
    setDrag((current) => {
      const range = current && dockGroupRange(dockRows, current.fromRowIndex)
      if (!current || !range) {
        return current
      }
      // First the row travels inside its folder; what the pointer goes beyond
      // it carries the whole folder, because a block never leaves its `cwd`.
      const row = dragWithin(delta, current.fromRowIndex, current.rects, range.start, range.end)
      const folders = movableFolderCount(dockGroups)
      const folder = current.groupIndex < folders
        ? dragWithin(delta - row.offset, current.groupIndex, current.bands, 0, folders - 1)
        : { offset: 0, to: current.groupIndex }
      return { ...current, offsetY: row.offset, toRowIndex: row.to, folderOffsetY: folder.offset, toGroupIndex: folder.to }
    })
  }

  /** The drop of the row `fromRowIndex` as positions inside its folder. */
  const dropOf = (fromRowIndex: number, toRowIndex: number, groupIndex: number, toGroupIndex: number): DockDrop => {
    const start = dockGroupRange(dockRows, fromRowIndex)?.start ?? 0
    return { groupIndex, toGroupIndex, from: fromRowIndex - start, to: toRowIndex - start }
  }

  /** Drops the row where it currently sits, keeping the highlight (and the
   * keyboard cursor) on the block that moved. */
  const endDrag = () => {
    const moved = drag && dockRows[drag.fromRowIndex]
    if (moved) {
      dropRow(moved.node.id, dropOf(drag.fromRowIndex, drag.toRowIndex, drag.groupIndex, drag.toGroupIndex))
    }
    setDrag(null)
  }

  /** Keyboard equivalent of dragging: Alt+Arrow moves the ACTIVE row itself
   * (Shift+Arrow moves the cursor between rows). Past the edge of its folder,
   * it moves the folder, like the drag. */
  const moveActiveRow = (delta: number) => {
    const fromRowIndex = dockRows.findIndex((row) => row.index === activeIndex)
    const range = dockGroupRange(dockRows, fromRowIndex)
    if (!range) {
      return
    }
    const { node, groupKey } = dockRows[fromRowIndex]
    const groupIndex = dockGroups.findIndex((group) => group.key === groupKey)
    const toRowIndex = fromRowIndex + delta
    if (toRowIndex >= range.start && toRowIndex <= range.end) {
      dropRow(node.id, dropOf(fromRowIndex, toRowIndex, groupIndex, groupIndex))
      return
    }
    const folders = movableFolderCount(dockGroups)
    const toGroupIndex = groupIndex + delta
    if (groupIndex < folders && toGroupIndex >= 0 && toGroupIndex < folders) {
      dropRow(node.id, dropOf(fromRowIndex, fromRowIndex, groupIndex, toGroupIndex))
    }
  }

  // Always holds the latest moveActive so the window-level listener (mounted
  // once, below) never closes over stale elements/activeIndex values.
  const moveActiveRef = useRef(moveActive)
  useEffect(() => {
    moveActiveRef.current = moveActive
  })

  // O inspector é permanente e de largura fixa (nunca medido por
  // ResizeObserver como o dock antigo era): só reporta 0 (puck, não reserva
  // nada) ou INSPECTOR_WIDTH (expandido) pra quem precisa saber quanto o
  // canvas livre, o Mini Map e o painel de ferramenta encolhem por causa
  // dele — mesmo canal que a gaveta do terminal já usa (`reportDrawerWidth`).
  useEffect(() => {
    reportInspectorWidth(chosenCollapsed || destacado ? 0 : INSPECTOR_WIDTH)
    return () => reportInspectorWidth(0)
  }, [chosenCollapsed, destacado, reportInspectorWidth])

  useEffect(() => {
    const onWindowKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey) return
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
      if (!shouldHandleGlobalShiftArrow(event.target)) return
      event.preventDefault()
      // Also stop it from reaching the terminal: xterm's own keydown handler
      // (registered directly on its textarea) unconditionally cancels arrow
      // keys AND still forwards them to the shell (e.g. command-history
      // recall) unless propagation is stopped before the event gets there.
      event.stopPropagation()
      moveActiveRef.current(event.key === 'ArrowDown' ? 1 : -1, false)
    }
    // Capture phase, not bubble: xterm.js attaches its own keydown handler
    // directly on the terminal's hidden textarea and calls stopPropagation
    // for most keys (including Shift+Arrow) as part of its own key handling.
    // A bubble-phase listener on `window` never sees that event once a
    // terminal has focus. A capture-phase listener on `window` runs before
    // the event reaches the textarea, so it always sees it first.
    window.addEventListener('keydown', onWindowKeyDown, true)
    return () => window.removeEventListener('keydown', onWindowKeyDown, true)
  }, [])

  // The dock is grouped visually, but the badge still represents the flat
  // persisted canvas order. During a drag, preview that same order by id so a
  // folder with interleaved source indices does not show misleading numbers.
  const dragPreviewIndexes = drag
    ? new Map(
        dockOrderAfterDrop(elements, dockGroups, dropOf(drag.fromRowIndex, drag.toRowIndex, drag.groupIndex, drag.toGroupIndex)).map(
          (id, index) => [id, index],
        ),
      )
    : null

  const commitActive = () => {
    const active = elements[activeIndex]
    if (active) {
      activateNode(active)
    }
  }

  return (
    // The wrapper is only an anchor: it never eats canvas clicks, and each of
    // the two states re-enables pointer events for itself while visible.
    // It stops at the status bar's top edge: the bar now runs under the dock
    // (`right: 0`) instead of stopping at its left edge (`right: 18rem`), which
    // shrank it to 160 px with the terminal drawer open. The puck keeps its old
    // spot on screen: bottom-2.5 + the bar's 1.875rem = the former bottom-10.
    <div
      data-terminals-dock
      className={destacado ? 'nokey flex min-h-0 flex-1 flex-col' : 'pointer-events-none absolute bottom-[calc(var(--felixo-statusbar-height)+0.375rem)] right-0 top-(--felixo-topbar-height) z-20 classico:bottom-(--felixo-statusbar-height)'}
    >
      {/* Collapsed, the dock shrinks away into this puck in the corner. Both
          states share the same bottom-right anchor, so the scale animation
          reads as the panel folding down and to the side into the button. */}
      {!destacado && <button
        type="button"
        onClick={toggleCollapsed}
        {...{ [KEEPS_DRAWER_ATTRIBUTE]: true }}
        title={t('terminais.abrirElementos')}
        aria-label={t('terminais.abrirElementos')}
        aria-expanded={false}
        aria-hidden={!effectiveCollapsed}
        tabIndex={effectiveCollapsed ? 0 : -1}
        data-felixo-tour-anchor="inspector-puck"
        className={`felixo-btn felixo-anim-corner-puck absolute ${puckAbovePill ? 'bottom-16' : 'bottom-2.5'} right-3 flex items-center gap-2 rounded-full border border-white/12 bg-(--f-surface-floating) px-3 py-2 text-sm text-zinc-100 shadow-xl hover:bg-zinc-800 classico:border-white/10 classico:bg-zinc-900 classico:font-medium classico:shadow-2xl classico:hover:bg-zinc-800 ${
          effectiveCollapsed ? 'felixo-anim-corner-puck-shown' : 'felixo-anim-corner-puck-hidden'
        }`}
      >
        <TerminalIcon size={15} className="shrink-0" />
        <span className="text-xs tabular-nums text-zinc-400">{elements.length}</span>
        <ChevronUp size={14} className="shrink-0 text-zinc-400" />
      </button>}

      <div
        inert={effectiveCollapsed}
        className={destacado
          ? 'flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-zinc-900 text-zinc-100'
          : `felixo-elements-inspector felixo-anim-corner-dock flex max-w-[calc(100vw-3.25rem)] flex-col overflow-hidden classico:h-full classico:w-72 classico:border classico:border-white/10 classico:bg-zinc-900 classico:shadow-2xl ${
              effectiveCollapsed ? 'felixo-anim-corner-dock-collapsed' : 'felixo-anim-corner-dock-expanded'
            }`}
        aria-hidden={effectiveCollapsed}
      >
      {/* Âncora do tutorial: a linha do cabeçalho "Elementos" (o tour só destaca). */}
      <div
        className="flex items-center gap-2 border-b border-white/10 px-3 py-2 text-sm font-medium text-zinc-100"
        data-felixo-tour-anchor="inspector-elementos"
      >
        <button
          type="button"
          onClick={toggleCollapsed}
          {...{ [KEEPS_DRAWER_ATTRIBUTE]: true }}
          title={t('terminais.recolherDica')}
          aria-label={t('terminais.recolher')}
          aria-expanded={!effectiveCollapsed}
          tabIndex={effectiveCollapsed ? -1 : 0}
          className="felixo-btn flex min-w-0 flex-1 items-center gap-2 rounded-sm text-left hover:text-white"
        >
          <TerminalIcon size={15} className="shrink-0" />
          <span className="truncate">{t('terminais.elementos')}</span>
          <span className="ml-auto text-xs font-normal text-zinc-500">
            {elements.length}
          </span>
          <ChevronDown size={14} className="shrink-0 text-zinc-400" />
        </button>
        <button
          type="button"
          onClick={toggleCenterOnClick}
          title={
            centerOnClick
              ? t('terminais.centralizarLigado')
              : t('terminais.centralizarDesligado')
          }
          aria-label={t('terminais.centralizar')}
          aria-pressed={centerOnClick}
          className={`felixo-btn-icon rounded-sm p-1 hover:bg-white/10 ${
            centerOnClick ? 'bg-white/10 text-(--f-core-active)' : 'text-zinc-400'
          }`}
        >
          {centerOnClick ? <LocateFixed size={14} /> : <Locate size={14} />}
        </button>
        <button
          type="button"
          onClick={() => {
            // Turning compose mode on from a collapsed dock must reveal the rows.
            setComposeMode((current) => !current)
            if (effectiveCollapsed) toggleCollapsed()
          }}
          title={t('terminais.massaDica')}
          aria-label={t('terminais.massaAlternar')}
          aria-pressed={composeMode}
          className={`felixo-btn-icon rounded-sm p-1 hover:bg-white/10 ${
            composeMode ? 'text-(--f-core-active)' : 'text-zinc-400'
          }`}
        >
          <MessagesSquare size={14} />
        </button>
        {superficie && !destacado && (
          <button
            type="button"
            onClick={superficie.destacar}
            className="felixo-btn-icon rounded-sm p-1 text-zinc-400 hover:bg-white/10"
            aria-label={t('terminais.abrirJanela')}
            title={dicaDeDestacar()}
            data-felixo-abrir-em-janela
          >
            <AppWindow size={14} />
          </button>
        )}
      </div>
      {composeMode && (
        <div className="felixo-anim-sequential-panel flex flex-col gap-1.5 border-b border-white/10 px-3 py-2">
          <textarea
            value={broadcastText}
            onChange={(event) => setBroadcastText(event.target.value)}
            rows={2}
            placeholder={t('terminais.mesmaMensagemDica')}
            aria-label={t('terminais.mesmaMensagem')}
            className="w-full resize-none rounded-sm bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-hidden ring-1 ring-white/10 placeholder:text-zinc-600 focus:ring-white/40"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelected((current) => toggleGroup(current, bulkSelectableIds(terminalTargets())))}
              className="felixo-btn rounded-sm px-1.5 py-1 text-[11px] text-zinc-300 hover:bg-white/10"
            >
              {t('terminais.selecionarTodos')}
            </button>
            <button
              type="button"
              onClick={requestBroadcast}
              disabled={broadcasting || liveSelected.length === 0 || !broadcastText.trim()}
              className="felixo-btn ml-auto flex items-center gap-1.5 rounded-sm felixo-primary-action px-2 py-1 text-xs font-medium text-white disabled:cursor-not-allowed disabled:bg-zinc-700! disabled:opacity-50"
            >
              <Send size={12} />
              {t('terminais.enviarPara')}{liveSelected.length}{t('terminais.selecionado')}{liveSelected.length === 1 ? '' : 's'}
            </button>
          </div>
          <ExitPresence>
            {confirming && (
              <div role="alertdialog" aria-label={t('terminais.confirmarMassa')} className="felixo-anim-menu-in rounded-sm bg-black/30 p-2 text-[11px] text-zinc-300">
                <p className="mb-1 font-medium text-zinc-100">
                  {t('terminais.enviarMesmaPara')}{confirmationLines.length}{t('terminais.agentesPergunta')}
                </p>
                <p className="mb-1 text-zinc-400">
                  {Object.entries(providerCounts).map(([label, count]) => `${label}: ${count}`).join(' · ')}
                  {' '}{t('terminais.avisoComandoBarra')}
                </p>
                <ul className="mb-1.5 max-h-24 overflow-auto">
                  {confirmationLines.map((line) => (
                    <li key={line.id} className="truncate">{line.provider} · {line.title}</li>
                  ))}
                </ul>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => void runBroadcast()} className="felixo-btn rounded-sm felixo-primary-action px-2 py-1 text-white">
                    {t('terminais.confirmarEnviar')}
                  </button>
                  <button type="button" onClick={() => setConfirming(false)} className="felixo-btn rounded-sm px-2 py-1 hover:bg-white/10">
                    {t('terminais.cancelar')}
                  </button>
                </div>
              </div>
            )}
          </ExitPresence>
          <button
            type="button"
            onClick={sendAllDrafts}
            disabled={pendingIds.length === 0}
            className="felixo-btn flex w-full items-center justify-center gap-1.5 rounded-sm felixo-primary-action px-2 py-1.5 text-xs font-medium text-white  disabled:cursor-not-allowed disabled:bg-zinc-700! disabled:opacity-50"
          >
            <Send size={12} />
            {t('terminais.enviarTodos')}{pendingIds.length > 0 ? `(${pendingIds.length})` : ''}
          </button>
        </div>
      )}
      <ul
        ref={listRef}
        tabIndex={effectiveCollapsed ? -1 : 0}
        onKeyDown={(event) => {
          if (event.altKey && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
            event.preventDefault()
            moveActiveRow(event.key === 'ArrowDown' ? 1 : -1)
            return
          }
          if (!event.shiftKey) return
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            moveActive(1, true)
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            moveActive(-1, true)
          } else if (event.key === 'Enter') {
            event.preventDefault()
            commitActive()
          }
        }}
        className={`flex min-h-0 flex-1 flex-col gap-0.5 overflow-auto p-1.5 outline-hidden focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-white/40 ${
          // The stagger plays as the dock unfolds; while a row is being dragged
          // it must not re-run and fight the drag's own transform.
          effectiveCollapsed || drag ? '' : 'felixo-anim-stagger-list'
        }`}
      >
        {dockGroups.length === 0 ? (
          <li className="felixo-inspector-empty">
            <span>{t('terminais.canvasLivre')}</span>
            <p>{t('terminais.comece')}</p>
          </li>
        ) : !rowsMounted ? null : dockGroups.map((group, groupIndex) => (
          <Fragment key={`repository-${group.key || 'none'}`}>
            {showRepositoryHeaders && (
              <RepositoryHeading
                label={group.label || t('terminais.semPasta')}
                path={group.key}
                count={group.nodes.length}
                translateY={folderShift(groupIndex)}
                carried={drag?.groupIndex === groupIndex}
                onSelectGroup={
                  composeMode
                    ? () => setSelected((current) => toggleGroup(current, selectGroupIds(group.nodes)))
                    : undefined
                }
              />
            )}
            {group.nodes.map(({ node, index }) => {
              const rowIndex = dockRowIndexById.get(node.id)
              if (rowIndex === undefined) {
                return null
              }
              return (
                <ElementRow
                  key={node.id}
                  node={node}
                  // While a row is in flight the badges preview the order it
                  // would land in, so "#1" is already on the row that will be
                  // first in the persisted canvas order.
                  index={(dragPreviewIndexes?.get(node.id) ?? index) + 1}
                  active={index === activeIndex}
                  dragging={drag?.fromRowIndex === rowIndex}
                  // The dragged row follows the pointer; the ones it passes
                  // slide out of the way by exactly one row height.
                  translateY={
                    drag
                      ? folderShift(groupIndex) +
                        (drag.fromRowIndex === rowIndex
                          ? drag.offsetY
                          : rowShift(
                              rowIndex,
                              drag.fromRowIndex,
                              drag.toRowIndex,
                              drag.rects,
                            ))
                      : 0
                  }
                  carried={drag?.groupIndex === groupIndex && drag.folderOffsetY !== 0}
                  movable={canMoveDockRow(dockGroups, groupIndex)}
                  composeMode={composeMode}
                  checked={liveSelected.includes(node.id)}
                  onToggleChecked={() => setSelected((current) => toggleSelected(current, node.id))}
                  broadcastStatus={broadcastResults[node.id]}
                  draft={drafts[node.id] ?? ''}
                  onDraftChange={(text) => setDraft(node.id, text)}
                  onSend={() => sendDraft(node.id)}
                  onSelect={(sideBySide) => {
                    setActiveIndex(index)
                    activateNode(node, sideBySide)
                  }}
                  onDragNode={onDragNode}
                  onGrabPointerDown={(event) => startDrag(rowIndex, event)}
                  onGrabPointerMove={updateDrag}
                  onGrabPointerUp={endDrag}
                />
              )
            })}
          </Fragment>
        ))}
      </ul>
      </div>
    </div>
  )
}

/** Memoizado: arrastar um bloco re-renderiza o canvas a cada quadro, e a lista tem uma linha por bloco. */
export const TerminalsPanel = memo(TerminalsPanelComponent)

function RepositoryHeading({
  label,
  path,
  count,
  translateY,
  carried,
  onSelectGroup,
}: {
  label: string
  path: string
  count: number
  /** Displacement while a folder is dragged; `carried` tracks the pointer, without the animation. */
  translateY: number
  carried: boolean
  /** Só no modo de envio em massa: marca (ou desmarca) os terminais da pasta. */
  onSelectGroup?: () => void
}) {
  const { t } = useI18n()
  return (
    <li
      data-repository-heading
      role="presentation"
      style={{ transform: translateY ? `translateY(${translateY}px)` : undefined }}
      className={`px-1 pb-0.5 pt-2 first:pt-0 ${carried ? 'relative z-10' : 'transition-transform duration-180 ease-[cubic-bezier(0.16,1,0.3,1)]'}`}
    >
      <div
        title={path || t('terminais.blocosSemPasta')}
        className="flex items-center gap-2 text-[11px] font-medium text-zinc-500 classico:text-[10px] classico:font-semibold classico:tracking-[0.08em] classico:uppercase"
      >
        <span className="h-px min-w-2 flex-1 bg-white/10" aria-hidden />
        <span role="heading" aria-level={3} className="max-w-60 truncate">
          {label}
        </span>
        <span className="tabular-nums text-zinc-600">{count}</span>
        {onSelectGroup && (
          <button
            type="button"
            onClick={onSelectGroup}
            aria-label={t('terminais.selecionarPastaDe', { label })}
            className="felixo-btn rounded-sm px-1 normal-case tracking-normal text-zinc-300 hover:bg-white/10"
          >
            {t('terminais.selecionarPasta')}
          </button>
        )}
        <span className="h-px min-w-2 flex-1 bg-white/10" aria-hidden />
      </div>
    </li>
  )
}

function ElementRow({
  node,
  index,
  active,
  dragging,
  translateY,
  carried,
  movable,
  composeMode,
  checked,
  onToggleChecked,
  broadcastStatus,
  draft,
  onDraftChange,
  onSend,
  onSelect,
  onGrabPointerDown,
  onGrabPointerMove,
  onGrabPointerUp,
  onDragNode,
}: {
  node: Node<CanvasNodeData>
  index: number
  active: boolean
  /** This row is the one being dragged — lifted above the others. */
  dragging: boolean
  /** How far this row is currently displaced, in px: the pointer delta for
   * the dragged row, one row height for the ones making room for it. */
  translateY: number
  /** Its folder is being carried by the drag of a sibling row. */
  carried: boolean
  /** There is somewhere to take this row; without it the grip would promise what it cannot do. */
  movable: boolean
  composeMode: boolean
  checked: boolean
  onToggleChecked: () => void
  broadcastStatus?: 'sending' | 'delivered' | 'failed'
  draft: string
  onDraftChange: (text: string) => void
  onSend: () => void
  onSelect: (sideBySide: boolean) => void
  onGrabPointerDown: (event: ReactPointerEvent<HTMLElement>) => void
  onGrabPointerMove: (event: ReactPointerEvent<HTMLElement>) => void
  onGrabPointerUp: () => void
  onDragNode?: (id: string | null) => void
}) {
  const { t } = useI18n()
  const isTerminal = node.type === 'terminal'
  const terminalData = node.data as CanvasNodeData & { command?: string; accountId?: string | null }
  // Só a atividade: a linha não re-renderiza a cada prévia nova da sessão.
  const activity = useSessionActivity(node.id)
  const subject = useSessionField(node.id, 'subject')
  const blockKind = useSessionField(node.id, 'blockKind')
  const waiting = isWaitingApproval(activity) ? waitingLabel(blockKind) : undefined
  const Icon = TYPE_ICON[(node.type as CanvasNodeType) ?? 'note']

  return (
    <li
      data-element-row
      // Imagem divide a cor com desenho, como no menu Criar.
      data-tipo={(node.data as CanvasNodeData).fileKind === 'image' || (node.data as CanvasNodeData).image ? 'drawing' : node.type}
      data-moldura={readFrameColor((node.data as CanvasNodeData).frameColor)}
      style={{ transform: translateY ? `translateY(${translateY}px)` : undefined }}
      className={`rounded-sm ${
        dragging
          ? // No transition on the dragged row: it must track the pointer
            // 1:1, while the rows making room animate into place.
            'relative z-10 bg-zinc-800 shadow-lg ring-1 ring-white/25'
          : carried
            ? 'relative z-10'
            : 'transition-transform duration-180 ease-[cubic-bezier(0.16,1,0.3,1)]'
      }`}
    >
      <div className="flex items-start">
        {composeMode && isTerminal && (
          <input
            type="checkbox"
            checked={checked}
            onChange={onToggleChecked}
            aria-label={t('terminais.incluir', { v1: elementTitle(node) })}
            className="ml-1 mt-2 shrink-0"
          />
        )}
        <span
          // Drag starts on the grip only, so clicking anywhere else in the row
          // still just focuses the block.
          data-element-grip
          onPointerDown={movable ? onGrabPointerDown : undefined}
          onPointerMove={onGrabPointerMove}
          onPointerUp={onGrabPointerUp}
          onPointerCancel={onGrabPointerUp}
          title={movable ? t('terminais.reordenar') : undefined}
          aria-hidden
          className={`mt-4 shrink-0 cursor-grab touch-none classico:mt-1.5 classico:pl-1 text-zinc-600 hover:text-zinc-300 active:cursor-grabbing ${movable ? '' : 'invisible'}`}
        >
          <GripVertical size={12} />
        </span>
        <button
          type="button"
          onClick={(event) => onSelect(event.ctrlKey || event.metaKey)}
          title={elementTitle(node)}
          // Segurar no nome e arrastar leva o bloco para a gaveta, para ver vários lado a lado.
          draggable={Boolean(onDragNode) && node.type !== 'group'}
          {...(onDragNode && node.type !== 'group' ? { [DRAG_SOURCE_ATTRIBUTE]: true } : {})}
          onDragStart={(event) => {
            event.dataTransfer.setData(PANE_DRAG_TYPE, node.id)
            event.dataTransfer.effectAllowed = 'move'
            onDragNode?.(node.id)
          }}
          onDragEnd={() => onDragNode?.(null)}
          className={`felixo-btn flex w-full min-w-0 items-start gap-2 rounded-sm px-2 py-1.5 text-left hover:bg-white/5 ${
            active ? 'felixo-inspector-row-active classico:bg-white/10' : ''
          }`}
        >
          <span className="flex h-8 shrink-0 items-center justify-center text-[11px] tabular-nums classico:h-5 classico:w-5 classico:rounded-sm classico:bg-black/30 classico:text-[10px] classico:font-semibold classico:text-(--f-core-white-soft)">
            {index}
          </span>
          <span className="felixo-selo">
            {isTerminal ? <ProviderMark command={terminalData.command} size={17} /> : <Icon size={17} />}
          </span>
          <span className="min-w-0 flex-1 whitespace-normal wrap-break-word py-1.5 text-sm leading-5 font-semibold text-zinc-100 classico:py-0 classico:leading-[calc(1.25/0.875)] classico:[font-weight:inherit]">
            {elementTitle(node)}
            {isTerminal && (
              <AgentUsageBadge nodeId={node.id} command={terminalData.command} accountId={terminalData.accountId} />
            )}
            {isTerminal && (waiting || subject) && (
              <span data-terminal-subject className="block truncate text-[11px] text-zinc-400" title={subject}>
                {waiting && <span className="text-(--color-warning)">{waiting}</span>}
                {waiting && subject && ' · '}
                {subject}
              </span>
            )}
          </span>
          {isTerminal &&
            (activity === 'working' ? (
              <Loader2 size={17} className="mt-2 shrink-0 animate-spin text-(--marca) classico:mt-0.5 classico:size-[11px] classico:text-(--f-core-white-soft)" />
            ) : (
              <span
                className={`mt-3 h-2 w-2 shrink-0 rounded-full classico:mt-1.5 classico:h-1.5 classico:w-1.5 ${ACTIVITY_DOT_CLASS[activity]}`}
                title={activity}
              />
            ))}
        </button>
      </div>
      {composeMode && isTerminal && (isWaitingApproval(activity) || broadcastStatus) && (
        <p
          data-broadcast-status={broadcastStatus}
          className={`px-2 pl-12 text-[10px] ${broadcastStatus === 'failed' ? 'text-theme-error' : 'text-zinc-400'}`}
        >
          {broadcastStatus === 'sending' && t('terminais.enviando')}
          {broadcastStatus === 'delivered' && t('terminais.entregue')}
          {broadcastStatus === 'failed' && t('terminais.falhou')}
          {!broadcastStatus && t('terminais.esperandoResposta', { waiting: String(waiting) })}
        </p>
      )}
      {composeMode && isTerminal && (
        <RowComposer
          terminalTitle={elementTitle(node)}
          draft={draft}
          onDraftChange={onDraftChange}
          onSend={onSend}
        />
      )}
    </li>
  )
}

/**
 * One message field per terminal, sent independently: types the text and an
 * Enter into that terminal's own PTY session, so a different message can go
 * to each agent without opening its drawer. The draft itself lives in the
 * panel (not here) so the header's "Enviar para todos" button can flush it.
 */
function RowComposer({
  terminalTitle,
  draft,
  onDraftChange,
  onSend,
}: {
  terminalTitle: string
  draft: string
  onDraftChange: (text: string) => void
  onSend: () => void
}) {
  const { t } = useI18n()
  return (
    <div className="mb-1 flex items-center gap-1 px-2 pl-12">
      <input
        value={draft}
        onChange={(event) => onDraftChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            onSend()
          }
        }}
        onClick={(event) => event.stopPropagation()}
        placeholder={t('terminais.mensagemDica')}
        aria-label={t('terminais.mensagemPara', { terminalTitle })}
        className="min-w-0 flex-1 rounded-sm bg-zinc-900 px-2 py-1 text-xs text-zinc-100 outline-hidden ring-1 ring-white/10 placeholder:text-zinc-600 focus:ring-white/40"
      />
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onSend()
        }}
        disabled={!draft.trim()}
        title={t('terminais.enviar')}
        aria-label={t('terminais.enviarMensagemPara', { terminalTitle })}
        className="felixo-btn-icon shrink-0 rounded-sm felixo-primary-action p-1 text-white  disabled:opacity-40"
      >
        <Send size={12} />
      </button>
    </div>
  )
}
