import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { medidasDoEstilo, useEstiloVisual } from '../../shared/theme/estilo-visual'
import { CanvasSurfacesContext } from '../hooks/canvas-surfaces-context'
import {
  DRAWER_MIN_WIDTH,
  DRAWER_SHRINK_FLOOR_WIDTH,
  PANEL_MIN_WIDTH,
  dockReservedBottom,
  freeCanvasArea,
  miniMapSize,
  splitHorizontalSpace,
} from '../services/canvas-surfaces'
import { detectLiveLayoutClamp } from '../services/layout-invariants'
import { createLayoutLoopDetector } from '../services/layout-loop-detector'
import {
  DRAWER_CANVAS_STRIP,
  DRAWER_LAYOUT_BREAKPOINT,
  isDrawerOpen,
  resolveAutoCollapse,
  type SurfaceKeptOpen,
} from '../services/sidebar-narrow'

/**
 * Mantém quem está ocupando qual pedaço da tela do canvas.
 *
 * As superfícies fixas eram dimensionadas isoladamente, cada uma com o
 * viewport inteiro como referência — por isso se cobriam. Aqui elas publicam
 * a largura que estão usando e leem a dos outros, de modo que crescer uma
 * encolhe a outra em vez de passar por cima.
 */
export function CanvasSurfacesProvider({
  toolbarWidth,
  children,
}: {
  /** Coluna da sidebar, que nunca é coberta — expandida ou recolhida. */
  toolbarWidth: number
  children: ReactNode
}) {
  // O QUE painel e gaveta QUEREM — sem corte nenhum. A largura final de
  // cada um (`occupancy.panel`/`occupancy.drawer`, abaixo) é calculada
  // NUMA PASSADA SÓ a partir destes dois números, nunca um lendo o valor
  // já cortado do outro — é essa referência circular que causava o painel
  // e a gaveta entrarem em looping se espremendo mutuamente (bug real,
  // reportado e reproduzido em 12/09/2026; ver `splitHorizontalSpace`).
  const [desiredPanel, setDesiredPanel] = useState(0)
  const [desiredDrawer, setDesiredDrawer] = useState(0)
  const [dockTop, setDockTop] = useState(Number.POSITIVE_INFINITY)
  const [desiredInspector, setDesiredInspector] = useState(0)
  // Só há um ponteiro, então um arrasto por vez: um booleano basta.
  const [surfaceDragging, reportSurfaceDrag] = useState(false)
  const [viewport, setViewport] = useState(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }))

  useEffect(() => {
    function onResize() {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
    }

    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  const reportPanelWidth = useCallback(
    (width: number) => setDesiredPanel((current) => (current === width ? current : width)),
    [],
  )
  const reportDrawerWidth = useCallback(
    (width: number) => setDesiredDrawer((current) => (current === width ? current : width)),
    [],
  )
  const reportInspectorWidth = useCallback(
    (width: number) => setDesiredInspector((current) => (current === width ? current : width)),
    [],
  )
  const reportDockTop = useCallback(
    (top: number) => setDockTop((current) => (current === top ? current : top)),
    [],
  )

  const responsiveDrawerLayout = viewport.width < DRAWER_LAYOUT_BREAKPOINT && isDrawerOpen(desiredDrawer)
  // Abrir à mão vence o recolhimento automático, só enquanto o aperto durar.
  const [keptOpen, setKeptOpen] = useState<SurfaceKeptOpen>(null)
  const autoCollapse = resolveAutoCollapse({
    width: viewport.width,
    sidebar: toolbarWidth,
    panel: desiredPanel,
    drawer: desiredDrawer,
    inspector: desiredInspector,
    keptOpen,
  })
  if (!autoCollapse.tight && keptOpen) setKeptOpen(null)
  const { sidebar: sidebarAutoCollapsed, inspector: inspectorAutoCollapsed } = autoCollapse
  const inspector = inspectorAutoCollapsed ? 0 : desiredInspector
  const keepSurfaceOpen = useCallback(
    (surface: 'sidebar' | 'inspector', open: boolean) =>
      setKeptOpen((current) => (open ? surface : current === surface ? null : current)),
    [],
  )
  const { trilho } = medidasDoEstilo(useEstiloVisual())
  const effectiveToolbarWidth = sidebarAutoCollapsed ? trilho : toolbarWidth
  // Preserve room for the zoom pill and the full Elements inspector while a
  // normal drawer is open. At very small widths the drawer can shrink to its
  // existing terminal floor; maximized mode becomes an overlay instead.
  const minimumCanvasWidth = responsiveDrawerLayout ? DRAWER_CANVAS_STRIP : undefined
  const effectiveMinimumDrawerWidth = responsiveDrawerLayout
    ? Math.max(
      DRAWER_SHRINK_FLOOR_WIDTH,
      Math.min(DRAWER_MIN_WIDTH, viewport.width - effectiveToolbarWidth - inspector - DRAWER_CANVAS_STRIP),
    )
    : DRAWER_MIN_WIDTH

  const { panel, drawer } = useMemo(
    () =>
      splitHorizontalSpace(
        viewport.width,
        effectiveToolbarWidth,
        desiredPanel,
        PANEL_MIN_WIDTH,
        desiredDrawer,
        effectiveMinimumDrawerWidth,
        minimumCanvasWidth,
        inspector,
      ),
    [desiredDrawer, desiredPanel, effectiveMinimumDrawerWidth, effectiveToolbarWidth, inspector, minimumCanvasWidth, viewport.width],
  )

  // Olha o estado já consolidado, não a chamada de `report*`: a limpeza de cada efeito relata 0
  // antes da largura nova, e contar as chamadas acusaria laço em todo arrasto.
  const [loopDetector] = useState(createLayoutLoopDetector)

  useEffect(() => {
    const reported = {
      painel: desiredPanel,
      gaveta: desiredDrawer,
      inspector: desiredInspector,
      dock: dockTop,
      janela: viewport.width,
    }
    for (const [source, value] of Object.entries(reported)) {
      const entry = loopDetector.record(source, value)
      if (entry) void window.felixo?.qaLogger?.log(entry).catch(() => {})
    }
  }, [desiredDrawer, desiredInspector, desiredPanel, dockTop, loopDetector, viewport.width])

  // Diagnóstico do clamp: só a transição pra um estado clampado vira log —
  // nunca a cada render (o comentário na task de origem foi explícito sobre
  // isso). `lastLoggedRule` guarda a regra do último clamp já registrado;
  // sair do clamp zera, então reentrar mais tarde na MESMA regra loga de
  // novo (é uma ocorrência nova, não a mesma).
  const lastLoggedRuleRef = useRef<string | null>(null)

  useEffect(() => {
    const occupancy = { toolbar: effectiveToolbarWidth, panel, drawer, inspector }
    const clamp = detectLiveLayoutClamp({ viewport, occupancy, dockTop })

    if (!clamp) {
      lastLoggedRuleRef.current = null
      return
    }

    if (lastLoggedRuleRef.current === clamp.rule) {
      return
    }

    lastLoggedRuleRef.current = clamp.rule
    void window.felixo?.qaLogger
      ?.log({
        level: 'warn',
        scope: 'canvas:layout-clamp',
        message: clamp.detail,
        details: { rule: clamp.rule, viewport, occupancy, dockTop },
      })
      .catch(() => {
        // Falha ao gravar o log não pode derrubar o layout em si — na pior
        // das hipóteses, esta ocorrência específica fica sem registro.
      })
  }, [dockTop, drawer, effectiveToolbarWidth, inspector, panel, viewport])

  const value = useMemo(() => {
    const occupancy = { toolbar: effectiveToolbarWidth, panel, drawer, inspector }
    const dockHeight = dockReservedBottom(viewport.height, dockTop)

    return {
      occupancy,
      viewport,
      reportPanelWidth,
      reportDrawerWidth,
      reportInspectorWidth,
      surfaceDragging,
      reportSurfaceDrag,
      dockTop,
      reportDockTop,
      dockHeight,
      sidebarAutoCollapsed,
      inspectorAutoCollapsed,
      keepSurfaceOpen,
      minimap: miniMapSize(freeCanvasArea(viewport, occupancy).width),
    }
  }, [
    dockTop,
    drawer,
    inspector,
    inspectorAutoCollapsed,
    keepSurfaceOpen,
    panel,
    reportDrawerWidth,
    reportDockTop,
    reportInspectorWidth,
    reportPanelWidth,
    effectiveToolbarWidth,
    sidebarAutoCollapsed,
    surfaceDragging,
    viewport,
  ])

  return (
    <CanvasSurfacesContext.Provider value={value}>
      {children}
    </CanvasSurfacesContext.Provider>
  )
}
