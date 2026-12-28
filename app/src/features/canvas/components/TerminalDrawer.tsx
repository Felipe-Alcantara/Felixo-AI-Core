import { lazy, Suspense, useCallback, useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import {
  ArrowRightLeft,
  ChevronLeft,
  Columns2,
  AppWindow,
  Copy,
  CornerDownLeft,
  Ellipsis,
  Fullscreen,
  PanelRightClose,
  PictureInPicture2,
  Eye,
  Grid2x2,
  History,
  Maximize2,
  Minimize2,
  Pin,
  RotateCcw,
  Rows2,
  Search,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react'
import {
  useSessionSnapshot,
  useTerminalSessions,
} from '../terminal/terminal-session-context'
import { HeaderMenu, HeaderMenuGroup, HeaderMenuItem } from './TerminalHeaderMenu'
import { TerminalReadingPanel } from './TerminalReadingPanel'
import { TerminalSearchBar } from './TerminalSearchBar'
import { isTerminalSearchShortcut, subscribeTerminalSearchRequest, type TerminalSearchRequest } from '../terminal/terminal-search'
import { ptySessionIdForNode } from '../terminal/pty-session-id'
import { waitingLabel } from '../terminal/session-metadata'
import type { SessionActivity } from '../terminal/terminal-session-api'
import { AgentUsageBadge } from './AgentUsageBadge'
import type { ReadingProfile } from '../terminal/reading/reading-profiles'
import { resolveOpenEditorFile } from './terminal-open-file'
import { useExitAnimation } from '../hooks/useExitAnimation'
import { DRAWER_EXIT_MS } from '../services/animation-timing'
import type { AgentSessionReference } from '../services/agent-session'
import {
  TERMINAL_RESUME_PENDING_LABEL,
  terminalResumeActionRelaunches,
  visibleTerminalResumeBanner,
  type TerminalResumeActionId,
  type TerminalResumeBanner,
} from '../services/terminal-resume-banner'
import { terminalScrollbackNotice } from '../terminal/terminal-scrollback'
import { ResumeSessionPicker } from './ResumeSessionPicker'
import type { ListedAgentSession } from '../services/agent-session-list'
import { useCanvasSurfaces } from '../hooks/canvas-surfaces-context'
import { DRAWER_MIN_WIDTH } from '../services/canvas-surfaces'
import { attachTerminalFitLifecycle } from './terminal-fit-lifecycle'
import { detachTerminal, janelaDoTerminal, type CasaDoTerminal, type DetachedTerminal, type DetachMode } from './terminal-detach'
import {
  assinarPedidosDeJanela,
  concluirReabertura,
  reaberturaPendente,
  versaoDosPedidosDeJanela,
} from './detached-windows-memory'
import { reportActionFailure } from '../services/canvas-persistence-status'
import { focusWasLost } from '../services/keyboard-focus'
import { restoreFocusIfLost } from '../services/restore-focus'
import { mensagemDeFalha } from '../../shared/ipc/ipc-result'
import { drawerPaneShortcut, MAX_DRAWER_PANES, type DrawerLayoutChoice } from './terminal-drawer-panes'
import { aoPedirTelaCheia } from './janelas-encaixadas'
import { AddBesideMenu, MesaPane, type AddablePane, type SoloHeading } from './MesaPane'
import { useAgentShortcuts } from '../hooks/useAgentShortcuts'
import { agentShortcutKeys, formatShortcutKeys } from '../services/canvas-shortcuts'
import {
  clampMosaicRatio,
  insertMosaicPane,
  layoutMosaic,
  MOSAIC_MIN_PANE,
  mosaicPaneIds,
  moveMosaicPane,
  neighborMosaicPane,
  presetMosaic,
  setMosaicRatio,
  type MosaicDivider,
  type MosaicNode,
  type MosaicRect,
  type MosaicSide,
} from './terminal-mosaic'
import {
  clampDrawerWidth,
  COLLAPSED_WIDTH,
  getDefaultDrawerWidth,
  getDrawerMaxWidth,
  readCollapsedPreference,
  readPinnedPreference,
  readWidthPreference,
  shouldCloseOnOutsideClick,
  writeCollapsedPreference,
  writePinnedPreference,
  writeWidthPreference,
} from './terminal-drawer-pin'
import { ATALHO_DE_DESTACAR, eAtalhoDeDestacar } from '../../shared/janelas/atalhos-de-janela'
import { DRAG_SOURCE_ATTRIBUTE, droppedOutside, outerDropSide, PANE_DRAG_TYPE, paneDropZone, type PaneDropZone } from './pane-drag'
import { useI18n } from '../../i18n/useI18n'
import type { MessageKey } from '../../i18n/messages.pt-BR'

/** O que cada painel da gaveta precisa saber sobre o seu agente (ou bloco). */
export type TerminalDrawerPane = {
  sessionId: string
  title: string
  /** Ausente nos agentes. `bloco`: outro bloco do canvas; `vazio`: painel sem conteúdo. */
  tipo?: 'bloco' | 'vazio'
  /** Tipo do bloco, em palavras ("Nota"). */
  kind?: string
  webPage?: boolean
  /**
   * Launch options to relaunch with when the session has exited (see restart
   * button). With `onRestart` the canvas decides the relaunch and these only
   * feed the rendered-file preview (command/args/cwd).
   */
  restartOptions?: {
    command?: string
    args?: string[]
    cwd?: string
    initialText?: string
    /** O `initialText` é uma passagem: um relançamento automático não o reenvia. */
    initialTextIsHandoff?: boolean
    sourceLabel?: string
    /** Conta cujo ambiente deve continuar valendo quando o drawer reiniciar. */
    accountId?: string
    /** Provedor da conta; acompanha o restart até a validação do PTY. */
    providerId?: string
    /** Modo da conta do bloco; o restart nunca leva ticket da cadeia. */
    accountMode?: 'pinned' | 'chain'
    agentSession?: AgentSessionReference
    resumeAgentSession?: boolean
    /** Render-time total used only when this drawer creates a fresh xterm. */
    terminalCount?: number
    /** Render-time Modo Performance flag used only when this drawer creates a fresh xterm. */
    performanceMode?: boolean
  }
  /**
   * Reinicia pelo plano de retomada do canvas — o mesmo caminho do Reiniciar
   * do cartão. Sem ele, a gaveta relança com `restartOptions`.
   */
  onRestart?: () => void
  /** Por que o Reiniciar não vale agora: a opção aparece desligada, com o motivo. */
  restartUnavailable?: string
  /**
   * Faixa da retomada pendente do bloco, espelho da do cartão: quem abre a
   * gaveta de um bloco segurado vê o alvo, o motivo e as saídas aqui também.
   */
  resumeBanner?: TerminalResumeBanner | null
  /** Botão da faixa: o canvas grava a escolha e (re)sobe o bloco. */
  onResumeAction?: (action: TerminalResumeActionId) => void
  /** A pessoa escolheu uma conversa da lista da faixa: o canvas a associa e relança. */
  onChooseResumeSession?: (session: ListedAgentSession) => void
  /**
   * Abre a escolha do agente que vai assumir o trabalho, levando o histórico
   * completo da sessão. Sempre disponível: passar responsabilidade é uma
   * decisão do usuário, não a consequência de um estado detectado.
   */
  onPassResponsibility?: (transcript: string, screenOnly: boolean) => void
  /**
   * Cria (ou reaproveita) o bloco "arquivo" apontando para o caminho dado, já
   * em modo visualização — o mesmo bloco que o painel Projetos cria ao abrir
   * um arquivo existente. Terminal continua sendo pty puro; quem renderiza
   * markdown/código/imagem é sempre o bloco arquivo.
   */
  onOpenFilePreview?: (filePath: string, fileName: string) => void
  /**
   * A aba Leitura está ligada neste bloco. A escolha fica no bloco
   * (persistida); o padrão é o Terminal. Sem `onReadingModeChange`, a gaveta
   * não mostra as abas.
   */
  readingMode?: boolean
  onReadingModeChange?: (on: boolean) => void
  /** Como ler a tela deste bloco: o perfil da CLI que roda nele. */
  readingProfile?: ReadingProfile
}

type TerminalDrawerProps = {
  /** De 1 a 8 agentes vivos; um só é a gaveta de sempre. */
  panes: TerminalDrawerPane[]
  /** O mosaico: a árvore de divisões cujas folhas são os `panes`. Sem ela, os painéis ficam em colunas. */
  tree?: MosaicNode
  /** O painel que recebe o teclado e o destino de Prompts, Skills e ditado. */
  focusedId: string
  layout: DrawerLayoutChoice
  /** Arrastar (ou ajustar pelo teclado) a divisória `path` do mosaico. */
  onResizeSplit?: (path: string, ratio: number) => void
  /** Blocos do canvas que ainda não estão na gaveta: o "+" de cada painel os oferece. */
  addablePanes?: AddablePane[]
  /** Põe o bloco `id` no mosaico, dividindo o painel `beside`. `area` é o tamanho real da gaveta. */
  onAddPane?: (id: string, beside: string, area: MosaicRect) => void
  /** Divide o painel `beside` com um painel vazio. */
  onAddEmptyPane?: (beside: string, area: MosaicRect) => void
  /** Põe o bloco `id` no lugar do painel vazio `emptyId`. */
  onFillPane?: (emptyId: string, id: string) => void
  /** O painel em foco ocupa a gaveta inteira; os outros seguem vivos, só não desenham. */
  zoomed: boolean
  onFocusPane: (sessionId: string) => void
  /** Um painel arrastado para o meio de outro: os dois trocam de lugar. */
  onSwapPanes: (a: string, b: string) => void
  /** Um painel arrastado para a borda de outro divide aquele painel; sem `target`, para a borda da gaveta inteira. */
  onMovePane?: (id: string, target: string | null, side: MosaicSide, area: MosaicRect) => void
  /** Bloco sendo arrastado pelo nome na lista Elementos: a gaveta o aceita mesmo sem ele estar nela. */
  draggedNode?: string | null
  /** Soltar na gaveta um bloco da lista: no meio ocupa o painel `target`; numa borda, divide (`outer`: a gaveta toda). */
  onDropNode?: (id: string, target: string, zone: PaneDropZone, outer: boolean, area: MosaicRect) => void
  /** Fecha só o painel: o PTY do agente segue e o cartão continua com a prévia. */
  onClosePane: (sessionId: string) => void
  onLayoutChange: (layout: DrawerLayoutChoice, area?: MosaicRect) => void
  onToggleZoom: () => void
  /**
   * Muda a cada pedido de abrir um terminal, inclusive o que já está aberto.
   * O clique que pede a abertura costuma ser também um mousedown fora da
   * gaveta, que já começou a fechá-la: o pedido cancela esse fechamento.
   */
  openRequest?: number
  onClose: () => void
  /** Avisa que a gaveta começou a fechar por um clique fora dela (não fixada). */
  onOutsideClickClose?: () => void
}

const MIN_WIDTH = DRAWER_MIN_WIDTH

/** O mosaico é calculado num quadrado de 100 000 unidades e desenhado em porcentagem. */
const MOSAIC_SIZE = 100_000
const MOSAIC_UNIT: MosaicRect = { x: 0, y: 0, width: MOSAIC_SIZE, height: MOSAIC_SIZE }
const pct = (value: number) => `${(value / MOSAIC_SIZE) * 100}%`
const sameMembers = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

/** O estado do agente no cabeçalho: o nome por extenso e o tom do ponto. */
const ESTADO_DO_AGENTE: Record<SessionActivity, { nome: MessageKey; tom: 'trabalhando' | 'ativo' | 'parado' | 'aviso' | 'erro' }> = {
  starting: { nome: 'agentes.estado.iniciando', tom: 'aviso' },
  working: { nome: 'agentes.estado.trabalhando', tom: 'trabalhando' },
  idle: { nome: 'agentes.estado.aguardando', tom: 'ativo' },
  waiting_approval: { nome: 'agentes.estado.aguardandoAprovacao', tom: 'aviso' },
  exited: { nome: 'agentes.estado.encerrado', tom: 'parado' },
  error: { nome: 'agentes.estado.erro', tom: 'erro' },
}

/** Passo do teclado na divisória: 5% da área (Shift: 15%). */
const DIVIDER_STEP = 0.05
const DIVIDER_STEP_LARGE = 0.15

/**
 * A faixa entre dois painéis do mosaico. Arrastar mostra o novo tamanho na hora
 * (rascunho local, sem gravar no canvas a cada pixel) e grava ao soltar; setas
 * ajustam 5% (Shift: 15%), Home e dois cliques dividem ao meio. O piso de cada
 * lado (`MOSAIC_MIN_PANE`) vale em todos os caminhos.
 */
function MosaicDividerHandle({
  divider,
  label,
  bodyRef,
  onDraft,
  onCommit,
}: {
  divider: MosaicDivider
  label: string
  bodyRef: React.RefObject<HTMLDivElement | null>
  onDraft: (ratio: number) => void
  onCommit: (ratio: number) => void
}) {
  const { t } = useI18n()
  const row = divider.direction === 'row'
  const draggingRef = useRef(false)
  const lastRatioRef = useRef(divider.ratio)
  const [dragging, setDragging] = useState(false)

  // A área que esta divisão reparte, em pixels de tela (o mosaico está em porcentagem).
  const pixelArea = (): MosaicRect | null => {
    const box = bodyRef.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return null
    const k = (value: number) => value / MOSAIC_SIZE
    return {
      x: box.left + k(divider.area.x) * box.width,
      y: box.top + k(divider.area.y) * box.height,
      width: k(divider.area.width) * box.width,
      height: k(divider.area.height) * box.height,
    }
  }
  const clamp = (ratio: number) => {
    const area = pixelArea()
    return area ? clampMosaicRatio({ ...divider, area }, ratio, 0) : Math.min(0.9, Math.max(0.1, ratio))
  }
  const ratioAt = (event: React.PointerEvent) => {
    const area = pixelArea()
    if (!area) return divider.ratio
    const raw = row ? (event.clientX - area.x) / area.width : (event.clientY - area.y) / area.height
    return clamp(raw)
  }
  const stopDragging = () => {
    draggingRef.current = false
    setDragging(false)
    document.body.style.cursor = ''
    document.body.style.userSelect = ''
  }

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={row ? 'vertical' : 'horizontal'}
      aria-valuemin={10}
      aria-valuemax={90}
      aria-valuenow={Math.round(divider.ratio * 100)}
      aria-description={
        row
          ? t('agentes.gaveta.setasLados')
          : t('agentes.gaveta.setasAltura')
      }
      title={t('agentes.gaveta.arrasteDivisoria')}
      data-felixo-mosaic-divider={divider.path || 'raiz'}
      className={`felixo-mosaic-divider ${row ? 'is-row' : 'is-column'} ${dragging ? 'is-dragging' : ''}`}
      style={
        row
          ? { left: pct(divider.rect.x), top: pct(divider.rect.y), height: pct(divider.rect.height) }
          : { top: pct(divider.rect.y), left: pct(divider.rect.x), width: pct(divider.rect.width) }
      }
      onPointerDown={(event) => {
        if (event.button !== 0) return
        event.preventDefault()
        try {
          // Sem captura (ponteiro que o navegador já soltou), o arrasto segue pelos eventos da própria faixa.
          event.currentTarget.setPointerCapture?.(event.pointerId)
        } catch {
          /* segue sem captura */
        }
        draggingRef.current = true
        lastRatioRef.current = divider.ratio
        setDragging(true)
        document.body.style.cursor = row ? 'col-resize' : 'row-resize'
        document.body.style.userSelect = 'none'
      }}
      onPointerMove={(event) => {
        if (!draggingRef.current) return
        lastRatioRef.current = ratioAt(event)
        onDraft(lastRatioRef.current)
      }}
      onPointerUp={() => {
        if (!draggingRef.current) return
        stopDragging()
        onCommit(lastRatioRef.current)
      }}
      onPointerCancel={() => {
        if (!draggingRef.current) return
        stopDragging()
        onCommit(lastRatioRef.current)
      }}
      onDoubleClick={() => onCommit(clamp(0.5))}
      onKeyDown={(event) => {
        const step = event.shiftKey ? DIVIDER_STEP_LARGE : DIVIDER_STEP
        const less = row ? 'ArrowLeft' : 'ArrowUp'
        const more = row ? 'ArrowRight' : 'ArrowDown'
        let next: number | null = null
        if (event.key === less) next = divider.ratio - step
        else if (event.key === more) next = divider.ratio + step
        else if (event.key === 'Home') next = 0.5
        if (next === null) return
        event.preventDefault()
        event.stopPropagation()
        onCommit(clamp(next))
      }}
    />
  )
}

/**
 * Right-side drawer that hosts the live, interactive terminals. Each pane
 * attaches its session's already-running xterm element (the PTY never
 * stopped), so expanding just reveals ongoing work.
 */
// Sob demanda: o painel traz o próprio xterm, que fica fora do carregamento inicial.
const TerminalArchivePanel = lazy(() =>
  import('./TerminalArchivePanel').then((module) => ({ default: module.TerminalArchivePanel })),
)

/** Onde o painel arrastado vai ficar, desenhado sobre o painel de destino. */
const ZONA_DA_PREVIA: Record<PaneDropZone, React.CSSProperties> = {
  left: { left: 0, top: 0, width: '50%', height: '100%' },
  right: { right: 0, top: 0, width: '50%', height: '100%' },
  top: { left: 0, top: 0, width: '100%', height: '50%' },
  bottom: { left: 0, bottom: 0, width: '100%', height: '50%' },
  center: { inset: 0 },
}
const ROTULO_DO_LADO: Record<MosaicSide, MessageKey> = { left: 'agentes.gaveta.aEsquerda', right: 'agentes.gaveta.aDireita', top: 'agentes.gaveta.emCima', bottom: 'agentes.gaveta.embaixo' }

const LAYOUT_OPTIONS: { choice: DrawerLayoutChoice; label: MessageKey; icon: ReactNode }[] = [
  { choice: 'colunas', label: 'agentes.gaveta.colunas', icon: <Columns2 size={16} /> },
  { choice: 'linhas', label: 'agentes.gaveta.linhas', icon: <Rows2 size={16} /> },
  { choice: 'grade', label: 'agentes.gaveta.grade', icon: <Grid2x2 size={16} /> },
]

export function TerminalDrawer({
  panes,
  tree,
  focusedId,
  layout,
  zoomed,
  onFocusPane,
  onSwapPanes,
  onMovePane,
  onClosePane,
  onLayoutChange,
  onToggleZoom,
  onResizeSplit,
  addablePanes = [],
  onAddPane,
  onAddEmptyPane,
  onFillPane,
  draggedNode,
  onDropNode,
  openRequest = 0,
  onClose,
  onOutsideClickClose,
}: TerminalDrawerProps) {
  const { t } = useI18n()
  const containerRef = useRef<HTMLDivElement>(null)
  const collapsedTriggerRef = useRef<HTMLButtonElement>(null)
  const titleId = useId()
  const focusedPane = panes.find((pane) => pane.sessionId === focusedId) ?? panes[0]
  const solo = panes.length === 1
  const { shortcuts } = useAgentShortcuts()
  const platform = window.felixo?.platform ?? 'linux'
  const [width, setWidth] = useState(() => {
    const maxWidth = getDrawerMaxWidth(window.innerWidth)
    return readWidthPreference(
      localStorage,
      getDefaultDrawerWidth(window.innerWidth, MIN_WIDTH),
      Math.min(MIN_WIDTH, maxWidth),
      maxWidth,
    )
  })
  const draggingRef = useRef(false)
  const latestResizeClientXRef = useRef<number | null>(null)
  const resizeFrameRef = useRef<number | null>(null)
  const [resizing, setResizing] = useState(false)
  const { closing, close, cancelClose } = useExitAnimation(DRAWER_EXIT_MS, onClose, 'terminal-drawer')
  useEffect(() => {
    cancelClose()
  }, [openRequest, cancelClose])
  const [pinned, setPinned] = useState(() => readPinnedPreference(localStorage))
  // Collapsed keeps the session running and the terminal mounted — the drawer
  // just shrinks to a rail, so reopening is instant and nothing is lost.
  const [collapsed, setCollapsed] = useState(() => readCollapsedPreference(localStorage))
  const { occupancy, reportDrawerWidth, reportSurfaceDrag, viewport } = useCanvasSurfaces()
  const [maximized, setMaximized] = useState(false)
  // Tela cheia: o mosaico cobre a janela inteira do app (Esc volta). Os agentes não mudam.
  const [fullscreen, setFullscreen] = useState(false)

  useEffect(
    () =>
      aoPedirTelaCheia(() => {
        setCollapsed(false)
        writeCollapsedPreference(localStorage, false)
        setFullscreen(true)
      }),
    [],
  )

  const togglePinned = useCallback(() => {
    setPinned((prev) => {
      const next = !prev
      writePinnedPreference(localStorage, next)
      return next
    })
  }, [])

  const toggleCollapsed = useCallback(() => {
    // Recolher sai do menu "⋯", que some junto com o cabeçalho: sem isto o foco cairia no canvas.
    restoreFocusIfLost(collapsedTriggerRef)
    setCollapsed((prev) => {
      const next = !prev
      writeCollapsedPreference(localStorage, next)
      return next
    })
    setMaximized(false)
    // Recolhida em tela cheia, a gaveta deixava a janela inteira vazia.
    setFullscreen(false)
  }, [])

  const toggleMaximized = useCallback(() => {
    setMaximized((prev) => !prev)
    setCollapsed(false)
    writeCollapsedPreference(localStorage, false)
  }, [])

  // O que a gaveta QUER — inclusive recolhida (44px, uma escolha explícita,
  // não uma superfície espremida) e maximizada. `CanvasSurfacesProvider`
  // decide a largura final junto com o painel da esquerda numa passada só
  // (`splitHorizontalSpace`); ler de volta o valor já decidido em vez de
  // recalcular o próprio teto aqui é o que evita o looping de espremer
  // mutuamente (bug real, reproduzido em 12/09/2026).
  const desiredWidth = collapsed
    ? COLLAPSED_WIDTH
    : maximized
      ? Math.max(COLLAPSED_WIDTH, window.innerWidth - 120)
      : width

  useEffect(() => {
    reportDrawerWidth(desiredWidth)
    return () => reportDrawerWidth(0)
  }, [desiredWidth, reportDrawerWidth])

  useEffect(() => {
    if (!resizing) return undefined
    reportSurfaceDrag(true)
    return () => reportSurfaceDrag(false)
  }, [reportSurfaceDrag, resizing])

  // A largura final: o que o provider decidiu depois de conferir o painel
  // da esquerda — nunca `desiredWidth` direto.
  const effectiveWidth = occupancy.drawer

  // Click outside the drawer closes it, unless pinned. Com vários agentes
  // vivos a gaveta não fecha no clique fora: eles são um arranjo montado de
  // propósito, e o clique no canvas costuma ser para escolher o próximo.
  // Cobrindo o canvas, o que sobra para clicar (topo, barra de baixo, painel aberto por cima) não é "sair dela".
  const keepOpenOnOutsideClick = pinned || !solo || maximized || fullscreen
  useEffect(() => {
    const fecharPorFora = (target: Node) => {
      if (shouldCloseOnOutsideClick(keepOpenOnOutsideClick, containerRef.current, target)) {
        onOutsideClickClose?.()
        close()
      }
    }
    // O nome que se arrasta para a gaveta só a fecha ao soltar o botão: num arraste o `mouseup` não chega.
    let pego: Element | null = null
    const onPointerDown = (event: MouseEvent) => {
      pego = (event.target as Partial<Element>).closest?.(`[${DRAG_SOURCE_ATTRIBUTE}]`) ?? null
      if (!pego) fecharPorFora(event.target as Node)
    }
    const onPointerUp = (event: MouseEvent) => {
      if (pego?.contains(event.target as Node)) fecharPorFora(event.target as Node)
      pego = null
    }
    document.addEventListener('mousedown', onPointerDown)
    // Na captura, antes do clique que abre o agente: a ordem de sempre (fecha, depois abre).
    document.addEventListener('mouseup', onPointerUp, true)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('mouseup', onPointerUp, true)
    }
  }, [keepOpenOnOutsideClick, close, onOutsideClickClose])

  useEffect(() => {
    const active = document.activeElement
    if (
      collapsed &&
      active instanceof HTMLElement &&
      active.closest('[data-felixo-terminal-mount]') &&
      containerRef.current?.contains(active)
    ) {
      collapsedTriggerRef.current?.focus()
    }
  }, [collapsed])

  const onMouseDown = useCallback(() => {
    draggingRef.current = true
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
  }, [])

  useEffect(() => {
    const cancelResizeFrame = () => {
      if (resizeFrameRef.current === null) {
        return
      }
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(resizeFrameRef.current)
      } else {
        window.clearTimeout(resizeFrameRef.current)
      }
      resizeFrameRef.current = null
    }

    const applyResize = (clientX: number) => {
      const next = window.innerWidth - clientX
      // O provider negocia painel e gaveta numa passada só; aqui aplicamos
      // apenas o piso/teto absoluto da própria gaveta para manter o arrasto
      // responsivo e deixar a largura efetiva para o contexto compartilhado.
      setWidth(clampDrawerWidth(next, window.innerWidth, MIN_WIDTH))
    }

    const flushResize = () => {
      resizeFrameRef.current = null
      if (!draggingRef.current || latestResizeClientXRef.current === null) {
        return
      }
      applyResize(latestResizeClientXRef.current)
    }

    const scheduleResize = () => {
      if (resizeFrameRef.current !== null) {
        return
      }
      if (typeof window.requestAnimationFrame === 'function') {
        resizeFrameRef.current = window.requestAnimationFrame(flushResize)
      } else {
        resizeFrameRef.current = window.setTimeout(flushResize, 0)
      }
    }

    const onMouseMove = (event: MouseEvent) => {
      if (!draggingRef.current) {
        return
      }
      latestResizeClientXRef.current = event.clientX
      scheduleResize()
    }
    const onMouseUp = () => {
      if (draggingRef.current) {
        cancelResizeFrame()
        flushResize()
        // Persist on release only: writing on every mousemove would hit
        // localStorage once per frame.
        setWidth((current) => {
          writeWidthPreference(localStorage, current)
          return current
        })
      }
      draggingRef.current = false
      latestResizeClientXRef.current = null
      setResizing(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
    }

    window.addEventListener('mousemove', onMouseMove)
    window.addEventListener('mouseup', onMouseUp)
    return () => {
      cancelResizeFrame()
      latestResizeClientXRef.current = null
      window.removeEventListener('mousemove', onMouseMove)
      window.removeEventListener('mouseup', onMouseUp)
      if (draggingRef.current) {
        draggingRef.current = false
        setResizing(false)
        document.body.style.cursor = ''
        document.body.style.userSelect = ''
      }
    }
  }, [])

  const updateDrawerWidth = useCallback((requestedWidth: number) => {
    const maxWidth = getDrawerMaxWidth(window.innerWidth)
    const next = clampDrawerWidth(requestedWidth, window.innerWidth, MIN_WIDTH)
    setWidth(Math.min(maxWidth, next))
    writeWidthPreference(localStorage, Math.min(maxWidth, next))
  }, [])

  const resetDrawerWidth = useCallback(() => {
    updateDrawerWidth(getDefaultDrawerWidth(window.innerWidth, MIN_WIDTH))
  }, [updateDrawerWidth])

  const onResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Home') {
      event.preventDefault()
      resetDrawerWidth()
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const direction = event.key === 'ArrowLeft' ? 1 : -1
    updateDrawerWidth(effectiveWidth + direction * (event.shiftKey ? 80 : 24))
  }

  // O mosaico é desenhado em porcentagem da área: a mesma árvore serve para
  // qualquer largura de gaveta, sem medir nada antes do primeiro quadro.
  const bodyRef = useRef<HTMLDivElement>(null)
  // A largura real do mosaico. Maximizada, quem estica a gaveta é o CSS: a largura negociada com o painel
  // da esquerda (`effectiveWidth`) continua a de antes, e decidir o empilhamento por ela ignorava o maximizar.
  const [larguraMedida, setLarguraMedida] = useState(0)
  useEffect(() => {
    const corpo = bodyRef.current
    if (!corpo) return undefined
    const medir = () => setLarguraMedida(corpo.clientWidth)
    medir()
    const observador = new ResizeObserver(medir)
    observador.observe(corpo)
    return () => observador.disconnect()
  }, [])
  const [draftSplit, setDraftSplit] = useState<{ path: string; ratio: number } | null>(null)
  // Arrastar um cabeçalho: quem está sendo arrastado e onde cairia (borda divide, meio troca).
  const arrastandoRef = useRef<string | null>(null)
  // `deFora`: o painel arrastado, quando o ponteiro está na borda da gaveta inteira; `area`, o tamanho da gaveta ali.
  type Destino = { id: string; zone: PaneDropZone; deFora?: string; area?: { width: number; height: number }; daLista?: boolean }
  const [dropPreview, setDropPreview] = useState<Destino | null>(null)
  const [dragging, setDragging] = useState(false)
  const zonaDoArrasto = (event: React.DragEvent<HTMLDivElement>, alvo: string): Destino | null => {
    const origem = arrastandoRef.current ?? draggedNode ?? null
    if (!origem || !event.dataTransfer.types.includes(PANE_DRAG_TYPE)) return null
    // Da lista Elementos vem um bloco que ainda não está na gaveta: entra mesmo com um painel só ou com zoom.
    if (!panes.some((pane) => pane.sessionId === origem)) {
      if (!onDropNode) return null
      // Sem lugar para dividir (no teto, empilhados ou com zoom), o bloco ocupa o painel.
      if (zoomed || stacked || panes.length >= MAX_DRAWER_PANES) return { id: alvo, zone: 'center', daLista: true }
      const destino = zonaNoMosaico(event, alvo, origem)
      if (destino.zone === 'left' || destino.zone === 'right') {
        // Gaveta estreita empilha: a prévia tem de dizer onde o bloco vai aparecer de fato.
        const resultado = moveMosaicPane(insertMosaicPane(shownTree, origem, { target: alvo }), origem, destino.deFora ? null : alvo, destino.zone, destino.area)
        const colunaMaisEstreita = Math.min(...layoutMosaic(resultado, MOSAIC_UNIT, 0).panes.map((rect) => rect.width))
        if ((colunaMaisEstreita / MOSAIC_SIZE) * mosaicWidth < MOSAIC_MIN_PANE.width - 1) {
          return { ...destino, zone: destino.zone === 'left' ? 'top' : 'bottom', daLista: true }
        }
      }
      return { ...destino, daLista: true }
    }
    if (solo || zoomed) return null
    // Empilhados (gaveta estreita), o desenho não é a árvore guardada: só a troca faz sentido.
    if (stacked) return origem === alvo ? null : { id: alvo, zone: 'center' }
    // A borda da gaveta vale também sobre o próprio painel (descer o de baixo reto até ela). No cabeçalho dele não:
    // é onde o arrasto começa, e um tremor ali rearranjaria a gaveta.
    const noProprioCabecalho = origem === alvo && (event.target as Element).closest('[data-felixo-pane-drag]') !== null
    if (origem === alvo && (noProprioCabecalho || !naBordaDaGaveta(event))) return null
    return zonaNoMosaico(event, alvo, origem)
  }
  const naBordaDaGaveta = (event: React.DragEvent<HTMLDivElement>) => {
    const corpo = bodyRef.current?.getBoundingClientRect()
    const borda = corpo ? outerDropSide(corpo, event) : null
    return corpo && borda ? { borda, area: { width: corpo.width, height: corpo.height } } : null
  }
  /** Na borda da gaveta inteira o bloco atravessa de fora a fora; senão, vale a zona do painel sob o ponteiro. */
  const zonaNoMosaico = (event: React.DragEvent<HTMLDivElement>, alvo: string, origem: string): Destino => {
    const fora = naBordaDaGaveta(event)
    if (fora) return { id: alvo, zone: fora.borda, deFora: origem, area: fora.area }
    return { id: alvo, zone: paneDropZone(event.currentTarget.getBoundingClientRect(), event) }
  }
  const ids = panes.map((pane) => pane.sessionId)
  const baseTree = tree && sameMembers(mosaicPaneIds(tree), ids) ? tree : presetMosaic(ids, 'colunas')!
  const shownTree = draftSplit ? setMosaicRatio(baseTree, draftSplit.path, draftSplit.ratio) : baseTree
  // Estreita demais para o arranjo (algum painel abaixo do piso de largura): empilha,
  // como a gaveta sempre fez. A árvore guardada não muda; maximizar a devolve.
  const narrowest = Math.min(...layoutMosaic(shownTree, MOSAIC_UNIT, 0).panes.map((rect) => rect.width))
  const mosaicWidth = larguraMedida > 0 ? larguraMedida : fullscreen ? window.innerWidth : effectiveWidth
  // O 1 de folga: o piso exato, arredondado no desenho, sai como 239,99 px e empilharia no meio do arrasto.
  const stacked = !solo && !zoomed && (narrowest / MOSAIC_SIZE) * mosaicWidth < MOSAIC_MIN_PANE.width - 1
  const displayTree: MosaicNode =
    zoomed && !solo
      ? { kind: 'pane', id: focusedPane.sessionId }
      : stacked
        ? presetMosaic(ids, 'linhas')!
        : shownTree
  const mosaic = layoutMosaic(displayTree, MOSAIC_UNIT, 0)
  // Na borda da gaveta inteira a prévia é o retângulo que o painel vai ocupar, não a metade de um painel.
  // Um arrasto da lista cancelado (Esc) não passa pelos painéis: a prévia só vale enquanto algo está sendo arrastado.
  const previa = dragging || draggedNode ? dropPreview : null
  const destinoDeFora =
    previa?.deFora && previa.zone !== 'center'
      ? layoutMosaic(
          moveMosaicPane(
            ids.includes(previa.deFora) ? shownTree : insertMosaicPane(shownTree, previa.deFora, { target: focusedPane.sessionId }),
            previa.deFora,
            null,
            previa.zone,
            previa.area,
          ),
          MOSAIC_UNIT,
          0,
        ).panes.find((item) => item.id === previa.deFora)
      : undefined
  const showDividers = !solo && !zoomed && !stacked && !collapsed
  const visiblePanes = zoomed && !solo ? panes.filter((pane) => pane.sessionId === focusedPane.sessionId) : panes
  const titleOf = (id: string) => panes.find((pane) => pane.sessionId === id)?.title ?? 'agente'
  const onlyAgents = panes.every((pane) => !pane.tipo)
  // O tamanho real da gaveta (o lado mais comprido decide se o agente novo entra ao lado ou embaixo).
  const realArea = (): MosaicRect => ({
    x: 0,
    y: 0,
    width: bodyRef.current?.clientWidth || effectiveWidth,
    height: bodyRef.current?.clientHeight || window.innerHeight,
  })

  const onShortcut = (event: Parameters<typeof drawerPaneShortcut>[0] & { preventDefault: () => void; stopPropagation: () => void }) => {
    if (solo || collapsed) return
    const shortcut = drawerPaneShortcut(event, shortcuts, platform)
    if (!shortcut) return
    event.preventDefault()
    // Antes do xterm: ele trataria Alt+Shift+seta como entrada da CLI.
    event.stopPropagation()
    if (shortcut.type === 'zoom') {
      onToggleZoom()
      return
    }
    // O vizinho sai da geometria do mosaico, como o focus left/right/up/down do i3.
    const navTree = stacked ? displayTree : baseTree
    onFocusPane(neighborMosaicPane(navTree, MOSAIC_UNIT, focusedPane.sessionId, shortcut.direction))
  }

  // Em tela cheia, o Esc só volta ao tamanho de antes; fechar é o segundo Esc.
  const handleEscape = () => {
    if (fullscreen) setFullscreen(false)
    else close()
  }

  // Controles da gaveta em si. Com um painel só, moram no cabeçalho dele (a
  // gaveta de sempre); com vários, numa barra própria acima dos painéis. À vista
  // fica o que se usa o tempo todo; o resto está no menu "⋯" (drawerMenuItems).
  const expandButton = collapsed ? (
    <button
      ref={collapsedTriggerRef}
      type="button"
      onClick={toggleCollapsed}
      aria-label={t('agentes.gaveta.expandir')}
      aria-expanded={false}
      aria-controls="canvas-terminal-output"
      title={t('agentes.gaveta.expandir')}
      className="felixo-btn-icon felixo-header-btn"
    >
      <ChevronLeft size={16} />
    </button>
  ) : null
  // Em tela cheia não há largura para maximizar: no lugar fica a saída, à vista.
  const sizeButton = collapsed ? null : fullscreen ? (
    <button
      type="button"
      onClick={() => setFullscreen(false)}
      className="felixo-btn-icon felixo-header-btn"
      aria-label={t('agentes.gaveta.sairTelaCheia')}
      title={t('agentes.gaveta.sairTelaCheiaDica')}
    >
      <Minimize2 size={16} />
    </button>
  ) : (
    <button
      type="button"
      onClick={toggleMaximized}
      className="felixo-btn-icon felixo-header-btn"
      aria-label={maximized ? t('agentes.gaveta.restaurarLargura') : t('agentes.gaveta.maximizar')}
      aria-pressed={maximized}
      title={maximized ? t('agentes.gaveta.restaurarLargura') : t('agentes.gaveta.maximizar')}
    >
      {maximized ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
    </button>
  )
  const fullscreenItem = (
    <HeaderMenuItem
      icon={<Fullscreen size={16} />}
      label={t('agentes.gaveta.telaCheia')}
      title={t('agentes.gaveta.telaCheiaDica')}
      checked={fullscreen}
      onSelect={() => setFullscreen((current) => !current)}
    />
  )
  const drawerWindowItems = (
    <>
      <HeaderMenuItem
        icon={<Pin size={16} />}
        label={t('agentes.gaveta.fixar')}
        title={t('agentes.gaveta.fixarDica')}
        checked={pinned}
        onSelect={togglePinned}
      />
      <HeaderMenuItem
        icon={<PanelRightClose size={16} />}
        label={t('agentes.gaveta.recolher')}
        title={t('agentes.gaveta.recolherDica')}
        onSelect={toggleCollapsed}
      />
    </>
  )
  const closeButton = (
    <button
      type="button"
      onClick={close}
      className="felixo-btn-icon felixo-header-btn"
      aria-label={t('agentes.gaveta.fechar')}
      title={solo ? t('agentes.gaveta.fecharSolo') : t('agentes.gaveta.fecharGaveta')}
    >
      <X size={16} />
    </button>
  )

  const soloHeading: SoloHeading = {
    id: titleId,
    expand: expandButton,
    size: sizeButton,
    windowItems: drawerWindowItems,
    viewItems: fullscreenItem,
    close: closeButton,
  }
  const dragPane = (id: string, arrastando: boolean) => {
    arrastandoRef.current = arrastando ? id : null
    setDragging(arrastando)
    if (!arrastando) setDropPreview(null)
  }

  return (
    <div
      ref={containerRef}
      role="region"
      aria-labelledby={titleId}
      data-canvas-terminal-drawer
      data-felixo-terminal-drawer-collapsed={collapsed ? 'true' : 'false'}
      data-felixo-terminal-drawer-maximized={maximized ? 'true' : 'false'}
      data-felixo-drawer-panes={panes.length}
      // A Página Web da mesa fica na camada do topo: some ao arrastar um painel e não rouba o ponteiro das bordas.
      data-felixo-mesa-arrastando={dragging || draggedNode ? 'painel' : draftSplit || resizing ? 'borda' : undefined}
      onKeyDownCapture={onShortcut}
      onKeyDown={(event) => {
        if (
          event.key === 'Escape' &&
          !(event.target as HTMLElement).closest?.('[data-felixo-terminal-mount]')
        ) {
          event.preventDefault()
          handleEscape()
        }
      }}
      className={`felixo-terminal-drawer nokey relative z-20 flex h-full flex-col border-l border-white/10 bg-(--f-core-black-surface) focus-within:z-30 ${
        closing ? 'felixo-anim-drawer-out' : 'felixo-anim-drawer-in'
      } ${fullscreen ? 'felixo-terminal-drawer--fullscreen' : ''}`}
      style={{
        // `effectiveWidth` já vem limitado pelo que o painel da esquerda
        // ocupa; usar a largura crua aqui era o que deixava a gaveta passar
        // por cima dele mesmo depois de o limite ter sido calculado. Em tela
        // cheia quem manda é o CSS (fixa, cobrindo a janela).
        width: fullscreen
          ? undefined
          : viewport.width <= 980
            ? `min(${effectiveWidth}px, calc(100vw - var(--felixo-sidebar-width)))`
            : `${effectiveWidth}px`,
        // Animate the collapse/maximize toggles, but never the resize drag —
        // the edge must track the pointer 1:1.
        transition: resizing ? undefined : 'width 180ms cubic-bezier(0.16,1,0.3,1)',
      }}
    >
      {/* Borda de arrasto. O duplo clique devolve a largura com que a gaveta
          abre — o mesmo que Home, agora também ao alcance do mouse. */}
      {!collapsed && !maximized && !fullscreen && (
        <div
          onMouseDown={onMouseDown}
          onDoubleClick={resetDrawerWidth}
          onKeyDown={onResizeKeyDown}
          role="separator"
          aria-label={t('agentes.gaveta.redimensionarTerminal', { titulo: focusedPane.title })}
          aria-orientation="vertical"
          aria-valuenow={effectiveWidth}
          aria-valuemin={Math.min(MIN_WIDTH, getDrawerMaxWidth(window.innerWidth))}
          aria-valuemax={getDrawerMaxWidth(window.innerWidth)}
          aria-description={t('agentes.gaveta.setasLargura')}
          tabIndex={0}
          title={t('agentes.gaveta.arrasteLargura')}
          data-felixo-terminal-drawer-resize-handle
          className={`felixo-resize-handle felixo-resize-handle--left ${resizing ? 'is-resizing' : ''}`}
        />
      )}
      {!solo && (
        <div
          data-felixo-drawer-toolbar
          className={`felixo-terminal-drawer-header flex items-center border-b border-white/10 py-2 text-sm text-zinc-200 ${
            collapsed ? 'flex-col gap-2 px-1' : 'felixo-terminal-pane-header'
          }`}
        >
          {expandButton}
          {collapsed ? (
            <h2
              id={titleId}
              className="min-h-0 flex-1 select-none truncate text-xs text-zinc-500"
              style={{ writingMode: 'vertical-rl' }}
              title={focusedPane.title}
            >
              {panes.length} {t(onlyAgents ? 'agentes.gaveta.agentes' : 'agentes.gaveta.paineis')} · {focusedPane.title}
            </h2>
          ) : (
            <div className="felixo-header-title">
              <h2 id={titleId} className="shrink-0 font-medium">
                {panes.length} {t(onlyAgents ? 'agentes.gaveta.agentes' : 'agentes.gaveta.paineis')}
              </h2>
              {stacked && (
                <span
                  className="felixo-header-note"
                  title={t('agentes.gaveta.larguraInsuficiente', { largura: MOSAIC_MIN_PANE.width })}
                >
                  {t('agentes.gaveta.empilhados')}
                </span>
              )}
            </div>
          )}
          <div className={`felixo-header-actions ${collapsed ? 'flex-col' : ''}`}>
            {sizeButton}
            {!collapsed && (
              <HeaderMenu
                id="gaveta"
                label={t('agentes.gaveta.maisOpcoes')}
                menuLabel={t('agentes.gaveta.opcoes')}
                title={t('agentes.gaveta.opcoesDica')}
                icon={<Ellipsis size={16} />}
              >
                <HeaderMenuGroup label={t('agentes.gaveta.divisao')}>
                  {LAYOUT_OPTIONS.map((item) => (
                    <HeaderMenuItem
                      key={item.choice}
                      data-felixo-drawer-layout={item.choice}
                      icon={item.icon}
                      label={t(item.label)}
                      radio
                      checked={layout === item.choice}
                      onSelect={() => onLayoutChange(item.choice, realArea())}
                    />
                  ))}
                </HeaderMenuGroup>
                <HeaderMenuGroup label={t('agentes.gaveta.janela')}>
                  {fullscreenItem}
                  {drawerWindowItems}
                </HeaderMenuGroup>
                <p className="felixo-header-menu-tip">
                  {t('agentes.gaveta.dicaArrastar', { teclas: formatShortcutKeys(agentShortcutKeys('drawer-focus', shortcuts), platform) })}
                </p>
              </HeaderMenu>
            )}
            {closeButton}
          </div>
        </div>
      )}
      {/* Os xterms ficam montados mesmo recolhida (o PTY e o scrollback têm de
          sobreviver); só a caixa some. Com zoom, só o painel em foco desenha:
          os outros desmontam a tela, mas o agente segue vivo. Cada painel é um
          retângulo do mosaico, em porcentagem: juntos cobrem a área inteira. */}
      <div
        ref={bodyRef}
        data-felixo-mosaic
        className={`relative min-h-0 flex-1 ${collapsed && !solo ? 'invisible w-0' : ''}`}
      >
        {visiblePanes.map((pane) => {
          const rect = mosaic.panes.find((item) => item.id === pane.sessionId)
          if (!rect) return null
          return (
            <div
              key={pane.sessionId}
              data-felixo-mosaic-pane={pane.sessionId}
              className={`felixo-anim-pane-in absolute flex ${rect.x > 0 ? 'border-l border-white/10' : ''} ${rect.y > 0 ? 'border-t border-white/10' : ''}`}
              style={{ left: pct(rect.x), top: pct(rect.y), width: pct(rect.width), height: pct(rect.height) }}
              onDragOver={(event) => {
                const destino = zonaDoArrasto(event, pane.sessionId)
                if (!destino) return
                event.preventDefault()
                event.dataTransfer.dropEffect = 'move'
                setDropPreview((atual) =>
                  atual?.id === destino.id && atual.zone === destino.zone && atual.deFora === destino.deFora && atual.daLista === destino.daLista ? atual : destino,
                )
              }}
              onDragLeave={(event) => {
                if (event.currentTarget.contains(event.relatedTarget as Node | null)) return
                setDropPreview((atual) => (atual?.id === pane.sessionId ? null : atual))
              }}
              onDrop={(event) => {
                const destino = zonaDoArrasto(event, pane.sessionId)
                const origem = arrastandoRef.current ?? draggedNode
                setDropPreview(null)
                if (!destino || !origem) return
                event.preventDefault()
                if (destino.daLista) onDropNode?.(origem, pane.sessionId, destino.zone, Boolean(destino.deFora), realArea())
                else if (destino.zone === 'center' || !onMovePane) onSwapPanes(origem, pane.sessionId)
                else onMovePane(origem, destino.deFora ? null : pane.sessionId, destino.zone, realArea())
              }}
            >
              {pane.tipo ? (
                <MesaPane
                  id={pane.sessionId}
                  title={pane.title}
                  empty={pane.tipo === 'vazio'}
                  kind={pane.kind}
                  webPage={pane.webPage}
                  telaCheia={fullscreen}
                  solo={solo}
                  focused={pane.sessionId === focusedPane.sessionId}
                  collapsed={collapsed}
                  zoomed={zoomed}
                  dragging={dragging || Boolean(draggedNode)}
                  soloHeading={soloHeading}
                  onFocus={() => onFocusPane(pane.sessionId)}
                  onDragPane={(arrastando) => dragPane(pane.sessionId, arrastando)}
                  onClosePane={() => onClosePane(pane.sessionId)}
                  onToggleZoom={onToggleZoom}
                  onShortcut={onShortcut}
                  onEscape={handleEscape}
                  addablePanes={addablePanes}
                  full={panes.length >= MAX_DRAWER_PANES}
                  onAddBeside={onAddPane ? (id) => onAddPane(id, pane.sessionId, realArea()) : undefined}
                  onAddEmpty={onAddEmptyPane ? () => onAddEmptyPane(pane.sessionId, realArea()) : undefined}
                  onFill={onFillPane ? (id) => onFillPane(pane.sessionId, id) : undefined}
                />
              ) : (
                <TerminalPane
                  pane={pane}
                  solo={solo}
                  focused={pane.sessionId === focusedPane.sessionId}
                  collapsed={collapsed}
                  effectiveWidth={effectiveWidth}
                  zoomed={zoomed}
                  soloHeading={soloHeading}
                  onFocus={() => onFocusPane(pane.sessionId)}
                  onDragPane={(arrastando) => dragPane(pane.sessionId, arrastando)}
                  onClosePane={() => onClosePane(pane.sessionId)}
                  onToggleZoom={onToggleZoom}
                  onExpandDrawer={() => {
                    if (collapsed) toggleCollapsed()
                  }}
                  addablePanes={onAddPane ? addablePanes : undefined}
                  full={panes.length >= MAX_DRAWER_PANES}
                  onAddBeside={onAddPane ? (id) => onAddPane(id, pane.sessionId, realArea()) : undefined}
                  onAddEmpty={onAddEmptyPane ? () => onAddEmptyPane(pane.sessionId, realArea()) : undefined}
                />
              )}
              {previa?.id === pane.sessionId && !previa.deFora && (
                <div className="felixo-pane-drop-preview" data-felixo-pane-drop={previa.zone} style={ZONA_DA_PREVIA[previa.zone]} aria-hidden>
                  <span>{previa.zone === 'center' ? t(previa.daLista ? 'agentes.gaveta.abrirAqui' : 'agentes.gaveta.trocarLugar') : t('agentes.gaveta.dividir', { lado: t(ROTULO_DO_LADO[previa.zone]) })}</span>
                </div>
              )}
            </div>
          )
        })}
        {destinoDeFora && previa && previa.zone !== 'center' && (
          <div
            className="felixo-pane-drop-preview"
            data-felixo-pane-drop={previa.zone}
            style={{ left: pct(destinoDeFora.x), top: pct(destinoDeFora.y), width: pct(destinoDeFora.width), height: pct(destinoDeFora.height) }}
            aria-hidden
          >
            <span>{t('agentes.gaveta.inteira', { lado: t(ROTULO_DO_LADO[previa.zone]) })}</span>
          </div>
        )}
        {showDividers &&
          mosaic.dividers.map((divider) => (
            <MosaicDividerHandle
              key={divider.path || 'raiz'}
              divider={divider}
              label={t('agentes.gaveta.redimensionarEntre', { antes: titleOf(divider.before), depois: titleOf(divider.after) })}
              bodyRef={bodyRef}
              onDraft={(ratio) => setDraftSplit({ path: divider.path, ratio })}
              onCommit={(ratio) => {
                setDraftSplit(null)
                onResizeSplit?.(divider.path, ratio)
              }}
            />
          ))}
      </div>
    </div>
  )
}

type TerminalPaneProps = {
  pane: TerminalDrawerPane
  solo: boolean
  focused: boolean
  collapsed: boolean
  effectiveWidth: number
  zoomed: boolean
  /** Os controles da gaveta, que o único painel leva no próprio cabeçalho. */
  soloHeading: SoloHeading
  onFocus: () => void
  onClosePane: () => void
  onToggleZoom: () => void
  /** Desfaz a gaveta recolhida: o resultado da Busca precisa do terminal à vista. */
  onExpandDrawer: () => void
  /** O cabeçalho começou (true) ou terminou (false) de ser arrastado. */
  onDragPane: (arrastando: boolean) => void
  /** Blocos do canvas fora da gaveta. Sem `onAddBeside`, o "+" não aparece. */
  addablePanes?: AddablePane[]
  full: boolean
  /** Põe o escolhido no mosaico, dividindo este painel (como o split do i3). */
  onAddBeside?: (id: string) => void
  onAddEmpty?: () => void
}

/**
 * Um agente vivo na gaveta: cabeçalho, faixas de aviso, abas Terminal/Leitura e
 * o xterm. Cada painel tem o próprio encaixe de tamanho (um ResizeObserver por
 * contêiner), então dois painéis não brigam pelo `fit()`.
 */
/** O picture-in-picture não tem barra: no Wayland, quem diz que ele não fica por cima (e o que fazer) é o painel. */
function MotivoSemPorCima() {
  const [motivo, setMotivo] = useState('')
  useEffect(() => {
    void window.felixo?.auxWindows?.capabilities().then((suporte) => setMotivo(suporte.motivo))
  }, [])
  return motivo ? <span className="max-w-sm px-4 text-center text-zinc-300">{motivo}</span> : null
}

function TerminalPane({
  pane,
  solo,
  focused,
  collapsed,
  effectiveWidth,
  zoomed,
  soloHeading,
  onFocus,
  onClosePane,
  onToggleZoom,
  onDragPane,
  onExpandDrawer,
  addablePanes,
  full,
  onAddBeside,
  onAddEmpty,
}: TerminalPaneProps) {
  const { t } = useI18n()
  const {
    sessionId,
    title,
    restartOptions,
    onRestart,
    restartUnavailable,
    resumeBanner: pendingResumeBanner = null,
    onResumeAction,
    onChooseResumeSession,
    onPassResponsibility,
    onOpenFilePreview,
    readingMode = false,
    onReadingModeChange,
    readingProfile,
  } = pane
  const store = useTerminalSessions()
  const snapshot = useSessionSnapshot(sessionId)
  const { shortcuts } = useAgentShortcuts()
  const zoomKeys = formatShortcutKeys(shortcuts['drawer-zoom'], window.felixo?.platform ?? 'linux')
  const scrollbackNotice = terminalScrollbackNotice(snapshot?.scrollback)
  const isLive = snapshot?.activity !== 'exited' && snapshot?.activity !== 'error'
  // Sem snapshot não há processo: nada a confirmar antes de (re)subir.
  const hasLiveProcess = snapshot !== undefined && isLive
  const resumeBannerRef = useRef<HTMLDivElement>(null)
  // Geração do processo em que a pessoa pediu Reiniciar com a retomada
  // pendente: a faixa guardada aparece para ESTE processo (como no cartão).
  const [resumeRevealedGeneration, setResumeRevealedGeneration] = useState<number | null>(null)
  const [resumePickerOpen, setResumePickerOpen] = useState(false)
  // Mesma faixa do cartão, com as mesmas ações ("Dispensar aviso" na falha
  // com o agente de pé).
  const resumeBanner = visibleTerminalResumeBanner({
    banner: pendingResumeBanner,
    hasProcess: snapshot !== undefined,
    processLive: isLive,
    revealed: snapshot !== undefined && resumeRevealedGeneration === (snapshot.generation ?? 0),
  })
  const awaitingResumeChoice = resumeBanner !== null && snapshot === undefined
  const confirmRestartOfLiveProcess = () =>
    !hasLiveProcess ||
    window.confirm(t('agentes.gaveta.reiniciarVivo'))
  const restart = () => {
    if (pendingResumeBanner) {
      // Retomada pendente: nada sobe sem a escolha, e o processo atual não é
      // derrubado. A faixa aparece e recebe o foco, como no cartão.
      if (snapshot) setResumeRevealedGeneration(snapshot.generation ?? 0)
      requestAnimationFrame(() => resumeBannerRef.current?.querySelector('button')?.focus())
      return
    }
    if (!confirmRestartOfLiveProcess()) return
    if (onRestart) {
      onRestart()
      return
    }
    store.restart(sessionId, restartOptions ?? {})
  }
  const runResumeAction = (action: TerminalResumeActionId) => {
    if (action === 'choose') {
      setResumePickerOpen(true)
      return
    }
    // Com processo de pé, a escolha reinicia o terminal: mesma confirmação.
    // Dispensar o aviso não reinicia nada, então não pergunta.
    if (terminalResumeActionRelaunches(action) && !confirmRestartOfLiveProcess()) return
    onResumeAction?.(action)
  }
  // A confirmação aparece no lugar do estado, que já é uma região anunciada (aria-live).
  const copiar = async () => {
    try {
      if (!(await store.copy(sessionId))) return
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 1500)
    } catch (error) {
      reportActionFailure('terminal-copy', mensagemDeFalha(error, t('agentes.gaveta.falhaCopiar')))
    }
  }
  const estado = awaitingResumeChoice
    ? ({ nome: TERMINAL_RESUME_PENDING_LABEL(), tom: 'aviso' } as const)
    : snapshot?.activity === 'waiting_approval'
      ? ({ nome: waitingLabel(snapshot.blockKind), tom: 'aviso' } as const)
      : { ...ESTADO_DO_AGENTE[snapshot?.activity ?? 'starting'], nome: t(ESTADO_DO_AGENTE[snapshot?.activity ?? 'starting'].nome) }
  const mountRef = useRef<HTMLDivElement>(null)
  // Já na primeira pintura: a janela deste agente pode ter sobrevivido à gaveta, e o encaixe do painel não a esvazia.
  const [detachedTerminal, setDetachedTerminal] = useState<DetachedTerminal | null>(() => janelaDoTerminal(sessionId))
  const detachedRef = useRef<DetachedTerminal | null>(detachedTerminal)
  const [copiado, setCopiado] = useState(false)
  const paneRef = useRef<HTMLDivElement>(null)
  const ownTitleId = useId()
  const titleId = solo ? soloHeading.id : ownTitleId
  const terminalTabId = useId()
  const readingTabId = useId()
  const readingPanelId = useId()
  const ownMountId = useId()
  // Só o painel em foco leva o id estável (os testes e o `aria-controls` da
  // gaveta apontam para "o terminal"); ids repetidos seriam inválidos.
  const mountId = focused ? 'canvas-terminal-output' : ownMountId
  const readingPanelRef = useRef<HTMLDivElement | null>(null)
  const hasReading = Boolean(onReadingModeChange && readingProfile)
  const readingActive = hasReading && readingMode
  // Aberto para ESTE bloco: trocar de terminal na gaveta fecha sem efeito extra.
  const [archiveFor, setArchiveFor] = useState<string | null>(null)
  const archiveOpen = archiveFor === sessionId
  const [handoffError, setHandoffError] = useState<string | undefined>()
  const [previewError, setPreviewError] = useState<string | undefined>()
  const focusTerminalOnExpandRef = useRef(true)
  /** Onde o foco estava quando a gaveta o pediu e o terminal ainda não existia; `undefined` sem pedido pendente. */
  const focusAskedFromRef = useRef<Element | null | undefined>(undefined)
  // Busca no terminal. A referência é para o efeito de foco, que roda antes de o estado chegar.
  const [searchBar, setSearchBar] = useState<{ focus: number; initial?: TerminalSearchRequest } | null>(null)
  const searchOpenRef = useRef(false)
  const terminalSearch = searchBar && !detachedTerminal ? store.getSearch(sessionId) : undefined
  // A barra cobre o Terminal: sai a Leitura e o histórico, se estavam na frente.
  const openSearch = (initial?: TerminalSearchRequest) => {
    if (detachedRef.current || !store.getSearch(sessionId)) return
    searchOpenRef.current = true
    setArchiveFor(null)
    if (readingActive) onReadingModeChange?.(false)
    setSearchBar((current) => ({ focus: (current?.focus ?? 0) + 1, initial: initial ?? current?.initial }))
  }
  const openRequestedSearch = useEffectEvent((request: TerminalSearchRequest) => {
    onExpandDrawer()
    openSearch(request)
  })
  const closeSearch = () => {
    searchOpenRef.current = false
    setSearchBar(null)
    store.focus(sessionId)
  }
  // Antes do efeito de foco: o painel que abre já com um pedido não dá o foco ao xterm.
  useEffect(() => subscribeTerminalSearchRequest(sessionId, (request) => openRequestedSearch(request)), [sessionId])

  // Lê o histórico e entrega a escolha do agente para quem sabe criar nós no
  // canvas. O único motivo para o botão falhar aqui é não haver histórico —
  // uma sessão que acabou de subir e ainda não escreveu nada.
  const startResponsibilityHandoff = useCallback(() => {
    if (!onPassResponsibility) {
      return
    }

    const { text: transcript, screenOnly } = store.getTranscript(sessionId)
    if (!transcript.trim()) {
      setHandoffError(t('agentes.gaveta.semHistorico'))
      return
    }

    setHandoffError(undefined)
    onPassResponsibility(transcript, screenOnly === true)
  }, [onPassResponsibility, sessionId, store, t])

  // Abre o arquivo que está sendo editado aqui como um bloco "arquivo" (que
  // já sabe renderizar markdown, código e imagem), sem pedir o caminho de
  // novo. A opção de lançamento do bloco responde quando foi o app que abriu
  // o editor; o histórico do shell cobre quem digitou `nano` à mão.
  const openRenderedPreview = useCallback(() => {
    if (!onOpenFilePreview) return

    const found = resolveOpenEditorFile({
      command: restartOptions?.command,
      args: restartOptions?.args,
      cwd: restartOptions?.cwd,
      shellHistory: store.getShellHistory(sessionId).text,
    })
    if (!found) {
      setPreviewError(t('agentes.gaveta.semArquivoEditor'))
      return
    }

    setPreviewError(undefined)
    onOpenFilePreview(found.path, found.name)
  }, [
    t,
    onOpenFilePreview,
    restartOptions?.args,
    restartOptions?.command,
    restartOptions?.cwd,
    sessionId,
    store,
  ])

  // Attach the live terminal element into the pane. Focus is handled below
  // only while the drawer is expanded, so a collapsed rail never leaves focus
  // inside an invisible xterm.
  //
  // `restart()` swaps in a brand-new xterm.Terminal under the same sessionId,
  // so `snapshot.generation` is in the deps too — without it this effect
  // wouldn't re-run after a restart, and the drawer would keep showing the
  // disposed terminal's (now-empty) container until it was closed and
  // reopened.
  useEffect(() => {
    const container = mountRef.current
    // Destacado: o xterm mora na janela própria; este encaixe só volta quando ele retorna.
    if (!container || detachedTerminal) {
      return
    }

    return attachTerminalFitLifecycle(container, store, sessionId)
  }, [store, sessionId, snapshot?.generation, detachedTerminal])

  // Este painel é a casa do terminal enquanto existir. Ao sair (gaveta fechada, zoom em outro
  // painel, outro agente no lugar), a janela continua aberta, sem casa (o Reiniciar ela acompanha sozinha).
  const [casa] = useState<CasaDoTerminal>(() => ({
    getHome: () => mountRef.current,
    onClosed: () => {
      detachedRef.current = null
      setDetachedTerminal(null)
    },
  }))
  useEffect(() => {
    detachedRef.current?.adotar(casa)
    return () => detachedRef.current?.soltar()
  }, [casa])

  const openInWindow = (modo: DetachMode) => {
    const handle = detachTerminal({ sessionId, title, modo, store, cwd: restartOptions?.cwd, ...casa })
    if (!handle) {
      reportActionFailure(
        'terminal-window',
        modo === 'pip' ? t('agentes.gaveta.falhaPip') : t('agentes.gaveta.falhaJanela'),
      )
      return
    }
    detachedRef.current = handle
    setDetachedTerminal(handle)
  }
  const jaDestacado = !detachedTerminal
    ? undefined
    : detachedTerminal.modo === 'pip'
      ? t('agentes.gaveta.jaPip')
      : t('agentes.gaveta.jaJanela')
  const bringBackFromWindow = () => detachedRef.current?.bringBack()

  // Reabre a janela que este terminal tinha na execução anterior, quando ele já
  // existe (um agente esperando a escolha de retomada ainda não tem xterm). O
  // adiamento deixa o StrictMode montar e desmontar sem abrir uma janela que o
  // descarte fecharia.
  const reabrirLembrada = useEffectEvent(() => {
    const modo = reaberturaPendente(sessionId)
    if (!modo || detachedRef.current) return
    concluirReabertura(sessionId)
    openInWindow(modo)
  })
  const temTerminal = Boolean(snapshot)
  // O cartão do canvas também pede janela, com o painel já aberto.
  const pedidosDeJanela = useSyncExternalStore(assinarPedidosDeJanela, versaoDosPedidosDeJanela)
  useEffect(() => {
    if (!temTerminal) return
    const timer = window.setTimeout(() => reabrirLembrada(), 0)
    return () => window.clearTimeout(timer)
  }, [sessionId, temTerminal, pedidosDeJanela])

  // Keep the terminal fitted as the drawer width changes. Só encaixa: largura que
  // muda não é pedido de foco (abrir um painel estreita a gaveta e o tiraria dele).
  useEffect(() => {
    if (!collapsed) store.fit(sessionId)
  }, [store, sessionId, effectiveWidth, collapsed])

  // Expanding also returns focus to the terminal so the user can type right away — or to the
  // Leitura, when it is the tab showing (the terminal is inert behind it).
  // Só o painel em foco puxa o foco: os outros só refazem o encaixe.
  useEffect(() => {
    if (collapsed) {
      focusTerminalOnExpandRef.current = true
      return
    }
    store.fit(sessionId)
    if (!focused) return
    const activeElement = document.activeElement
    // A sessão nasce depois da gaveta quando o agente espera algo para subir: o pedido de foco continua
    // valendo, a menos que a pessoa já tenha levado o foco para outro lugar.
    const askedFrom = focusAskedFromRef.current
    focusAskedFromRef.current = undefined
    if (temTerminal && askedFrom !== undefined && activeElement !== askedFrom && !focusWasLost(activeElement, document.body)) return
    // Com a busca aberta, o foco do painel é o campo dela.
    if (searchOpenRef.current && !readingActive) {
      if (!paneRef.current?.contains(activeElement)) {
        paneRef.current?.querySelector<HTMLInputElement>('[data-felixo-terminal-search] input')?.focus()
      }
      return
    }
    if (
      focusTerminalOnExpandRef.current ||
      !paneRef.current?.contains(activeElement) ||
      mountRef.current?.contains(activeElement)
    ) {
      if (readingActive) readingPanelRef.current?.focus()
      else if (temTerminal) store.focus(sessionId)
      else focusAskedFromRef.current = activeElement
      focusTerminalOnExpandRef.current = false
    }
  }, [store, sessionId, temTerminal, collapsed, readingActive, focused])

  // Trocar de aba leva o foco junto: no Terminal, para digitar; na Leitura,
  // para rolar com o teclado.
  const selectReadingTab = useCallback(
    (on: boolean) => {
      onReadingModeChange?.(on)
      requestAnimationFrame(() => {
        if (on) readingPanelRef.current?.focus()
        else store.focus(sessionId)
      })
    },
    [onReadingModeChange, sessionId, store],
  )

  return (
    <div
      ref={paneRef}
      role={solo ? undefined : 'group'}
      aria-label={solo ? undefined : t('agentes.gaveta.agenteNome', { titulo: title })}
      data-felixo-terminal-pane={sessionId}
      data-felixo-pane-focused={focused ? 'true' : 'false'}
      onKeyDownCapture={(event) => {
        // Antes do xterm: os atalhos da gaveta não são digitação.
        if (detachedTerminal) return
        if (!collapsed && isTerminalSearchShortcut(event, window.felixo?.platform ?? 'linux')) {
          event.preventDefault()
          event.stopPropagation()
          openSearch()
          return
        }
        if (!eAtalhoDeDestacar(event)) return
        event.preventDefault()
        event.stopPropagation()
        openInWindow('janela')
      }}
      // Clicar ou tabular para dentro do painel o põe em foco.
      onMouseDownCapture={solo ? undefined : onFocus}
      onFocusCapture={solo ? undefined : onFocus}
      className={`flex min-h-0 min-w-0 flex-1 flex-col ${!solo && focused ? 'ring-1 ring-inset ring-(--f-core-active)' : ''}`}
    >
      <div
        // Arrastar o cabeçalho: para a borda de outro painel divide aquele painel; para o meio troca os
        // dois (a gaveta desenha onde ele vai cair); para fora do app abre em janela.
        draggable={!collapsed}
        onDragStart={(event) => {
          event.dataTransfer.setData(PANE_DRAG_TYPE, sessionId)
          event.dataTransfer.effectAllowed = 'move'
          onDragPane(true)
        }}
        onDragEnd={(event) => {
          onDragPane(false)
          if (!detachedTerminal && event.dataTransfer.dropEffect === 'none' && droppedOutside(event, window)) openInWindow('janela')
        }}
        data-felixo-pane-drag={sessionId}
        className={`felixo-terminal-drawer-header flex items-center border-b border-white/10 py-2 text-sm text-zinc-200 ${
          solo && collapsed ? 'flex-col gap-2 px-1' : 'felixo-terminal-pane-header'
        }`}
      >
        {solo && soloHeading.expand}
        {solo && collapsed ? (
          // Vertical title strip, so the rail still says which agent it is.
          <h2
            id={titleId}
            className="felixo-anim-sequential-panel min-h-0 flex-1 select-none truncate text-xs text-zinc-500"
            style={{ writingMode: 'vertical-rl' }}
            title={title}
          >
            {title}
          </h2>
        ) : (
          <div className="felixo-header-title">
            <h2 id={titleId} className="felixo-anim-sequential-panel truncate font-medium" title={title}>
              {title}
            </h2>
            {/* Estreito, sobra o ponto: o nome do estado fica na dica e no leitor de tela (index.css). */}
            <span
              className="felixo-pane-status"
              data-tom={copiado ? 'ativo' : estado.tom}
              title={copiado ? t('agentes.estado.copiado') : estado.nome}
              aria-live="polite"
            >
              <span className="felixo-pane-status-text">{copiado ? t('agentes.estado.copiado') : estado.nome}</span>
            </span>
            {/* Só ocupa a sobra: o assunto trunca antes de o nome do agente encolher. */}
            {snapshot?.subject && (
              <span data-terminal-subject className="min-w-0 flex-1 truncate text-xs text-zinc-400" title={snapshot.subject}>
                {snapshot.subject}
              </span>
            )}
          </div>
        )}
        <div className={`felixo-header-actions ${solo && collapsed ? 'flex-col' : ''}`}>
          {collapsed && (
            // The rail keeps a status dot so a collapsed agent still shows life.
            <span className="felixo-pane-status" data-tom={estado.tom} title={estado.nome} />
          )}
          {!collapsed && onAddBeside && (
            <AddBesideMenu items={addablePanes ?? []} onPick={onAddBeside} onPickEmpty={onAddEmpty} full={full} />
          )}
          {!collapsed && detachedTerminal && (
            <button
              type="button"
              onClick={bringBackFromWindow}
              className="felixo-btn-icon felixo-header-btn"
              data-destaque="true"
              aria-label={t('agentes.gaveta.trazerDeVoltaTerminal')}
              title={t('agentes.gaveta.trazerDeVoltaPainel')}
            >
              <CornerDownLeft size={16} />
            </button>
          )}
          {solo && soloHeading.size}
          {/* Com zoom os outros painéis somem da tela: a volta fica à vista. */}
          {!solo && zoomed && (
            <button
              type="button"
              onClick={onToggleZoom}
              className="felixo-btn-icon felixo-header-btn"
              data-destaque="true"
              aria-label={t('agentes.gaveta.voltarZoom')}
              title={t('agentes.gaveta.voltarArranjo', { teclas: zoomKeys })}
            >
              <ZoomOut size={16} />
            </button>
          )}
          {!collapsed && (
            <HeaderMenu
              id="painel"
              label={t('agentes.gaveta.maisOpcoesTerminal')}
              menuLabel={t('agentes.gaveta.opcoesDe', { titulo: title })}
              title={t('agentes.gaveta.opcoesTerminalDica')}
              icon={<Ellipsis size={16} />}
            >
              <HeaderMenuGroup label={t('agentes.gaveta.janela')}>
                <HeaderMenuItem
                  icon={<AppWindow size={16} />}
                  label={t('agentes.gaveta.outraJanela')}
                  title={t('agentes.gaveta.outraJanelaDica')}
                  shortcut={ATALHO_DE_DESTACAR}
                  unavailable={jaDestacado}
                  onSelect={() => openInWindow('janela')}
                />
                <HeaderMenuItem
                  icon={<PictureInPicture2 size={16} />}
                  label="Picture-in-picture"
                  title={t('agentes.gaveta.pipDica')}
                  unavailable={jaDestacado}
                  onSelect={() => openInWindow('pip')}
                />
                {solo && soloHeading.windowItems}
              </HeaderMenuGroup>
              <HeaderMenuGroup label={t('agentes.gaveta.sessao')}>
                <HeaderMenuItem
                  icon={<Search size={16} />}
                  label={t('agentes.gaveta.buscar')}
                  title={t('agentes.gaveta.buscarDica')}
                  shortcut={formatShortcutKeys(window.felixo?.platform === 'darwin' ? 'Mod+F' : 'Mod+Shift+F', window.felixo?.platform ?? 'linux')}
                  unavailable={jaDestacado}
                  onSelect={() => openSearch()}
                />
                <HeaderMenuItem
                  icon={<Copy size={16} />}
                  label={t('agentes.gaveta.copiarTela')}
                  title={t('agentes.gaveta.copiarTelaDica')}
                  onSelect={() => void copiar()}
                />
                <HeaderMenuItem
                  icon={<History size={16} />}
                  label={t('agentes.gaveta.historico')}
                  title={t('agentes.gaveta.historicoDica')}
                  checked={archiveOpen}
                  onSelect={() => setArchiveFor(archiveOpen ? null : sessionId)}
                />
                {/* Sempre disponível: uma versão anterior dependia de adivinhar o limite de uso e piscava. */}
                {onPassResponsibility && (
                  <HeaderMenuItem
                    data-canvas-handoff-trigger
                    icon={<ArrowRightLeft size={16} />}
                    label={t('agentes.gaveta.passar')}
                    title={t('agentes.gaveta.passarDica')}
                    onSelect={startResponsibilityHandoff}
                  />
                )}
                <HeaderMenuItem
                  icon={<RotateCcw size={16} />}
                  label={t('agentes.gaveta.reiniciarTerminal')}
                  unavailable={restartUnavailable}
                  onSelect={restart}
                />
              </HeaderMenuGroup>
              {(solo || onOpenFilePreview || !zoomed) && (
                <HeaderMenuGroup label={t('agentes.gaveta.visualizacao')}>
                  {solo && soloHeading.viewItems}
                  {!solo && !zoomed && (
                    <HeaderMenuItem
                      icon={<ZoomIn size={16} />}
                      label={t('agentes.gaveta.zoom')}
                      title={t('agentes.gaveta.zoomDica')}
                      shortcut={zoomKeys}
                      onSelect={onToggleZoom}
                    />
                  )}
                  {/* O terminal é só um pty de texto: quem renderiza markdown, código e imagem é o bloco
                      "arquivo". Esta opção acha o arquivo aberto com nano/vim e abre esse bloco ao lado. */}
                  {onOpenFilePreview && (
                    <HeaderMenuItem
                      icon={<Eye size={16} />}
                      label={t('agentes.gaveta.verRenderizado')}
                      title={t('agentes.gaveta.verRenderizadoDica')}
                      onSelect={openRenderedPreview}
                    />
                  )}
                </HeaderMenuGroup>
              )}
              <p className="felixo-header-menu-tip">
                <span
                  className="block"
                  title={t('agentes.gaveta.linksDica')}
                >
                  {t('agentes.gaveta.dicaLinks')}
                </span>
                <span className="block">{t('agentes.gaveta.dicaSelecionar')}</span>
                <span className="block">{t('agentes.gaveta.dicaQuebra')}</span>
                <span className="block">{t('agentes.gaveta.dicaCopiar')}</span>
                <span className="block">{t('agentes.gaveta.dicaColar')}</span>
              </p>
            </HeaderMenu>
          )}
          {!solo && (
            <button
              type="button"
              onClick={onClosePane}
              className="felixo-btn-icon felixo-header-btn"
              aria-label={t('agentes.gaveta.fecharPainel')}
              title={t('agentes.gaveta.fecharPainelDica')}
            >
              <X size={16} />
            </button>
          )}
          {solo && soloHeading.close}
        </div>
      </div>
      {/* Linha própria: no cabeçalho, o selo empurrava o nome do agente para fora. */}
      {!collapsed && (
        <div className="felixo-node-context felixo-drawer-usage">
          <AgentUsageBadge nodeId={sessionId} command={restartOptions?.command} accountId={restartOptions?.accountId} />
        </div>
      )}
      {!collapsed && snapshot?.message && (
        <div className="border-b border-[color-mix(in_srgb,var(--color-error)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-3 py-2 text-xs text-theme-error">
          {snapshot.message}
        </div>
      )}
      {/* Sem `role="status"`: o estado no cabeçalho já é região viva e anuncia "encerrado". */}
      {!collapsed && !isLive && !resumeBanner && (
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-white/4 px-3 py-2 text-xs text-zinc-300">
          <span>{t('agentes.gaveta.encerrou')}</span>
          <button
            type="button"
            onClick={() => {
              if (restartUnavailable) return
              restart()
              // O botão some com o reinício: o foco segue para o terminal novo.
              requestAnimationFrame(() => (readingActive ? readingPanelRef.current?.focus() : store.focus(sessionId)))
            }}
            aria-disabled={restartUnavailable ? true : undefined}
            aria-description={restartUnavailable}
            title={restartUnavailable}
            className="felixo-btn shrink-0 rounded-sm bg-white/10 px-2 py-1 text-[11px] text-zinc-100 hover:bg-white/15 aria-disabled:cursor-not-allowed aria-disabled:opacity-40"
          >
            {t('agentes.gaveta.reiniciar')}
          </button>
        </div>
      )}
      {/* Espelho da faixa do cartão: alvo e motivo antes do spawn. Quem a anuncia
          é a região viva do cartão; aqui ela seria lida duas vezes. Nenhum
          botão apaga a conversa gravada; fechar a gaveta sem escolher deixa o
          bloco parado, sem processo. */}
      {!collapsed && resumeBanner && (
        <div
          ref={resumeBannerRef}
          data-terminal-resume-banner
          className="border-b border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 py-2 text-xs text-(--color-warning)"
        >
          <p className="font-medium">{resumeBanner.title}</p>
          <p className="mt-1 leading-relaxed text-zinc-300">{resumeBanner.detail}</p>
          {resumeBanner.target && (
            <p className="mt-1 wrap-break-word text-zinc-400">{resumeBanner.target}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {resumeBanner.actions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => runResumeAction(action.id)}
                className="felixo-btn rounded-sm bg-black/25 px-2 py-1 text-[11px] text-zinc-100 hover:bg-black/40"
              >
                {action.label}
              </button>
            ))}
          </div>
          {resumePickerOpen && resumeBanner.chooser && (
            <ResumeSessionPicker
              lookup={resumeBanner.chooser}
              onClose={() => setResumePickerOpen(false)}
              onChoose={(session) => {
                if (!confirmRestartOfLiveProcess()) return
                setResumePickerOpen(false)
                onChooseResumeSession?.(session)
              }}
            />
          )}
        </div>
      )}
      {!collapsed && snapshot?.contextWarning && (
        <div className="border-b border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 py-2 text-xs text-(--color-warning)">
          {snapshot.contextWarning}
        </div>
      )}
      {!collapsed && scrollbackNotice && (
        <div role="status" className="border-b border-[color-mix(in_srgb,var(--color-warning)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-warning)_16%,transparent)] px-3 py-2 text-xs text-(--color-warning)">
          {scrollbackNotice}
        </div>
      )}
      {!collapsed && handoffError && (
        <div className="border-b border-[color-mix(in_srgb,var(--color-error)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-3 py-2 text-xs text-theme-error">
          {handoffError}
        </div>
      )}
      {!collapsed && previewError && (
        <div className="border-b border-[color-mix(in_srgb,var(--color-error)_38%,transparent)] bg-[color-mix(in_srgb,var(--color-error)_14%,transparent)] px-3 py-2 text-xs text-theme-error">
          {previewError}
        </div>
      )}
      {!collapsed && hasReading && (
        <div
          role="tablist"
          aria-label={t('agentes.gaveta.comoMostrar')}
          className="felixo-segmented mx-3 mb-2 self-start text-[13px] classico:m-0 classico:flex classico:gap-1 classico:self-stretch classico:border-b classico:border-white/10 classico:px-2 classico:py-1"
          onKeyDown={(event) => {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
            event.preventDefault()
            selectReadingTab(!readingActive)
          }}
        >
          {[
            { id: terminalTabId, on: false, label: 'Terminal', controls: mountId },
            { id: readingTabId, on: true, label: t('agentes.gaveta.leitura'), controls: readingPanelId },
          ].map((tab) => {
            const selected = readingActive === tab.on
            return (
              <button
                key={tab.label}
                id={tab.id}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={tab.controls}
                tabIndex={selected ? 0 : -1}
                onClick={() => selectReadingTab(tab.on)}
                data-felixo-terminal-tab={tab.on ? 'leitura' : 'terminal'}
                title={
                  tab.on
                    ? t('agentes.gaveta.leituraDica')
                    : t('agentes.gaveta.interativo')
                }
                className={`felixo-btn rounded-sm px-2 py-0.5 classico:text-xs ${
                  selected ? 'bg-white/10 text-zinc-100' : 'text-zinc-400 hover:bg-white/6 hover:text-zinc-200'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>
      )}
      {/* The terminal element stays mounted while collapsed (the PTY and its
          scrollback must survive); only its box is hidden. A Leitura fica por
          cima dele, do mesmo tamanho: o xterm não muda de largura (o que faria
          a CLI redesenhar) e segue recebendo tudo; só sai do foco e do leitor
          de tela, para o conteúdo não ser lido duas vezes. */}
      {/* A tela do terminal fica escura em qualquer tema (as CLIs desenham para
          fundo escuro); só a moldura da gaveta acompanha o tema. */}
      <div className={`felixo-terminal-tela felixo-paleta-escura relative flex min-h-0 flex-1 bg-(--f-terminal-screen) classico:bg-(--f-core-black-surface) ${collapsed ? 'invisible w-0' : ''}`}>
        {/* `box-content` e sem `h-full`: o encaixe do xterm lê a largura e a altura calculadas; com a margem
            dentro delas, a última coluna ficava sob a barra de rolagem. A altura vem do esticar do flex. */}
        <div
          ref={mountRef}
          id={mountId}
          data-felixo-terminal-mount
          role={hasReading ? 'tabpanel' : undefined}
          aria-labelledby={hasReading ? terminalTabId : undefined}
          aria-hidden={collapsed || readingActive || archiveOpen}
          inert={readingActive || archiveOpen}
          className="box-content min-w-0 flex-1 overflow-hidden px-1 pb-2 pt-1"
        />
        {terminalSearch && (
          <TerminalSearchBar
            key={`${sessionId}:${snapshot?.generation ?? 0}`}
            hidden={collapsed || readingActive || archiveOpen}
            search={terminalSearch}
            initial={searchBar?.initial}
            focusRequest={searchBar?.focus ?? 0}
            onClose={closeSearch}
          />
        )}
        {detachedTerminal && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-(--f-core-black-surface) text-xs text-zinc-400">
            <span>
              {detachedTerminal.modo === 'pip'
                ? t('agentes.gaveta.estaPip')
                : t('agentes.gaveta.estaJanela')}
            </span>
            {detachedTerminal.modo === 'pip' && <MotivoSemPorCima />}
            <button
              type="button"
              onClick={bringBackFromWindow}
              className="rounded-sm border border-white/15 px-2 py-1 text-zinc-200 hover:bg-white/10"
            >
              {t('agentes.gaveta.trazerDeVolta')}
            </button>
          </div>
        )}
        {hasReading && readingProfile && (
          <TerminalReadingPanel
            sessionId={sessionId}
            profile={readingProfile}
            visible={readingActive && !collapsed}
            panelId={readingPanelId}
            labelledBy={readingTabId}
            panelRef={readingPanelRef}
          />
        )}
        {archiveOpen && !collapsed && (
          <Suspense fallback={null}>
            <TerminalArchivePanel
              ptySessionId={ptySessionIdForNode(sessionId)}
              onClose={() => {
                setArchiveFor(null)
                store.focus(sessionId)
              }}
            />
          </Suspense>
        )}
      </div>
    </div>
  )
}
