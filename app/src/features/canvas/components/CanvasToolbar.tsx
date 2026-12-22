// Barra de ações do canvas: criar blocos (com nome opcional), alternar
// seleção/pan e exportar/importar/limpar o canvas. Puramente presentacional —
// as ações chegam por props do CanvasView.
import { clearButtonState } from '../services/canvas-removal-guard'
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from 'react'
import type { ResizableSidebarWidth } from '../hooks/useResizableSidebarWidth'
import { restoreFocusIfLost } from '../services/restore-focus'
import { openSettings } from '../../settings/settings-events'
import type { TeamLaunch } from '../services/agent-team-template'
import {
  Bell,
  ChevronDown,
  CircleHelp,
  FileText,
  FolderOpen,
  Globe,
  Group,
  Hand,
  Keyboard,
  Image as ImageIcon,
  LayoutGrid,
  Maximize,
  MessageSquare,
  MousePointer2,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Trash2,
} from 'lucide-react'
import { CanvasToolsMenu, type CanvasTool } from './tools/CanvasToolsMenu'
import { GenerateImageButton } from './GenerateImageButton'
import { ReopenCanvasFiles } from './ReopenCanvasFiles'
import { FelixoLockup } from '../../shared/brand/FelixoMark'
import { SidebarSection } from '../../shared/components/SidebarSection'
import { TerminalMenu } from './TerminalMenu'
import { KEEPS_DRAWER_ATTRIBUTE } from './terminal-drawer-pin'
import { AppVersionBadge, CheckUpdateButton, UpdateIndicator } from '../../updates/UpdateNotice'
import { CliSetupIndicator } from '../../setup/CliSetupNotice'
import { useAppVersion } from '../../updates/useAppVersion'
import type { UpdatePresentation } from '../../updates/update-presentation'
import { deveMostrarRodapeDeStatus } from './toolbar-status'
import { explainUrlInput } from '../services/url-utils'
import { useWebviewProfiles } from '../hooks/useWebviewProfiles'
import { FelixoSelect } from '../../shared/components/FelixoSelect'
import type { ArrangeMode } from '../services/canvas-matrix-layout'
import type { CanvasProject } from '../hooks/useCanvasProjects'
import type { AgentPreset } from '../services/agent-preset'
import type {
  NewClaudeApiOptions,
  NewCloudSessionOptions,
  NewTerminalOptions,
} from '../services/new-terminal-options'
import type { AnchorId } from '../../onboarding/onboarding-catalog'
import { formatShortcutKeys } from '../services/canvas-shortcuts'
import { useAgentShortcuts } from '../hooks/useAgentShortcuts'
import { helpButtonLabel, helpMenuControls } from '../../onboarding/onboarding-help-label'
import { OnboardingErrorBoundary } from '../../onboarding/OnboardingErrorBoundary'
import { loadOnboardingUi, onboardingStore, useOnboardingNovelties } from '../../onboarding/onboarding-store-proxy'
import type { HelpMenuCloseReason } from '../../onboarding/OnboardingHelpMenu'

/** O menu Ajuda vem do chunk preguiçoso da interface do tutorial, só quando é aberto, com a store já ligada. */
const LazyOnboardingHelpMenu = lazy(() =>
  loadOnboardingUi().then((module) => ({ default: module.OnboardingHelpMenu })),
)

/**
 * A moldura de um controle da barra: largura, canto, sombra e aro — o que
 * desenha a pílula, sem nada do que acontece dentro dela.
 *
 * Existe separada porque o controle dividido ("Organizar") é uma moldura com
 * dois botões dentro: ele precisa do contorno, mas não do fundo, do padding nem
 * do hover, que ali pertencem a cada metade. Aplicar a forma inteira e desfazer
 * o excedente depois não funciona — `p-0` não cancela `px-3 py-2`, porque o
 * Tailwind emite as utilidades de eixo depois da genérica, e o resultado era um
 * botão 16px mais alto que os vizinhos, com o rótulo 12px mais para dentro.
 */
const TOOLBAR_BUTTON_FRAME = 'w-full rounded-md'

/** A superfície clicável: fundo, cor e o realce que segue o ponteiro.
 *  O `!` do hover mantém o realce do Tailwind 3: lá as variantes saíam no fim
 *  da folha e venciam `.felixo-sidebar-action:hover` (index.css); no Tailwind 4
 *  o CSS próprio fica fora de camada e venceria sem ele. */
const TOOLBAR_BUTTON_SURFACE = 'bg-transparent text-zinc-100 hover:bg-(--f-core-structural)!'

/** Shape shared by every toolbar button; the press depth comes from the
 *  felixo-btn / felixo-btn-icon each call site adds. */
const TOOLBAR_BUTTON_SHAPE =
  `felixo-sidebar-action flex w-full items-center gap-2 px-2 py-1.5 text-xs ${TOOLBAR_BUTTON_FRAME} ${TOOLBAR_BUTTON_SURFACE}`

const TOOLBAR_BUTTON_CLASS = `felixo-btn ${TOOLBAR_BUTTON_SHAPE}`

type CanvasToolbarProps = {
  activeTool: CanvasTool | null
  onSelectTool: (tool: CanvasTool) => void
  /** Agentes aguardando ação + atualização pendente, se houver — mostrado no
   *  sino do rail lateral. */
  notificationCount: number
  updatePresentation: UpdatePresentation
  onInstallUpdate: () => void
  /** Verifica atualização agora, oferecido quando a última verificação falhou. */
  onCheckUpdate: () => void
  projects: CanvasProject[]
  onAddTerminal: (options: NewTerminalOptions) => void
  /** Opens the existing agent configuration surface from the canvas empty state. */
  agentMenuRequest?: number
  /** Preset que a tela de presets mandou abrir. */
  presetOpenRequest?: { preset: AgentPreset; nonce: number; launch?: false }
  /** Starts several terminal configs at once — a whole agent setup in one click. */
  onAddTerminals: (optionsList: NewTerminalOptions[]) => void
  onAddTeam: (team: TeamLaunch) => void
  /** Cria o cartão "Agente na nuvem" já configurado no menu Agente; nada é disparado. */
  onAddCloudSession: (options: NewCloudSessionOptions) => void
  onAddClaudeApi: (options: NewClaudeApiOptions) => void
  onOrganizeBlocks: (mode: ArrangeMode) => void
  arrangeableCount: number
  onAddFolder: () => Promise<string[]>
  onAddFile: (name?: string) => void
  /** Abre o seletor nativo e cria um bloco apontando para o arquivo escolhido. */
  onOpenFile: () => void
  canvasFileNamesInUse: () => readonly unknown[]
  onReopenFile: (fileName: string, label: string) => void
  /** Abre o seletor nativo e cria um FileNode de imagem autorizado. */
  onOpenImage: () => void
  onAddGroup: (name?: string) => void
  onAddWebpage: (url: string, name?: string, profileId?: string) => void
  canvasMode: 'select' | 'pan'
  onToggleMode: () => void
  onFitView: () => void
  onExport: (options?: { includeTerminalOutput?: boolean }) => void
  onImportFile: (event: ChangeEvent<HTMLInputElement>) => void
  onClear: () => void
  isBusy: boolean
  isClearing: boolean
  /** Canvas travado: o Limpar fica desabilitado. */
  locked?: boolean
  /** Switches to the chat screen. A toolbar button, not a floating overlay —
   * canvas content (terminals) can be panned under any fixed screen corner. */
  onOpenChat: () => void
  /** Abre a folha de atalhos (a mesma da tecla `?`), pelo menu Ajuda. */
  onOpenShortcutsSheet: () => void
  /**
   * Estado controlado: o CanvasView é quem decide se a sidebar está recolhida,
   * porque outras superfícies (painéis de ferramenta, provider de superfícies,
   * cálculo do node novo) precisam do mesmo valor pra saber quanto espaço a
   * coluna ocupa agora — uma sidebar com estado só seu deixava essas contas
   * sempre um passo atrás do que estava na tela de verdade.
   */
  sidebarCollapsed: boolean
  onSidebarCollapsedChange: (collapsed: boolean) => void
  /** Largura arrastável da coluna expandida — mesma fonte que o provider lê. */
  sidebarResize: ResizableSidebarWidth
}

export function CanvasToolbar({
  activeTool,
  onSelectTool,
  notificationCount,
  updatePresentation,
  onInstallUpdate,
  onCheckUpdate,
  projects,
  onAddTerminal,
  agentMenuRequest = 0,
  presetOpenRequest,
  onAddTerminals,
  onAddTeam,
  onAddCloudSession,
  onAddClaudeApi,
  onOrganizeBlocks,
  arrangeableCount,
  onAddFolder,
  onAddFile,
  onOpenFile,
  canvasFileNamesInUse,
  onReopenFile,
  onOpenImage,
  onAddGroup,
  onAddWebpage,
  canvasMode,
  onToggleMode,
  onFitView,
  onExport,
  onImportFile,
  onClear,
  isBusy,
  isClearing,
  locked = false,
  onOpenChat,
  onOpenShortcutsSheet,
  sidebarCollapsed,
  onSidebarCollapsedChange,
  sidebarResize,
}: CanvasToolbarProps) {
  const importInputRef = useRef<HTMLInputElement>(null)
  const appVersion = useAppVersion()
  const help = useHelpMenu()
  const platform = window.felixo?.platform ?? 'linux'
  const { shortcuts: agentShortcuts } = useAgentShortcuts()

  const toggleSidebar = () => onSidebarCollapsedChange(!sidebarCollapsed)

  const onResizeKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Home') {
      event.preventDefault()
      sidebarResize.reset()
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const direction = event.key === 'ArrowRight' ? 1 : -1
    sidebarResize.resizeBy(direction * (event.shiftKey ? 80 : 24))
  }

  return (
    <aside
      className={`felixo-workbench-sidebar ${sidebarCollapsed ? 'is-collapsed' : ''}`}
      aria-label="Navegação do canvas"
      data-felixo-region="sidebar"
    >
      {!sidebarCollapsed && (
        <div
          onMouseDown={sidebarResize.startResize}
          onDoubleClick={sidebarResize.reset}
          onKeyDown={onResizeKeyDown}
          role="separator"
          aria-label="Redimensionar sidebar"
          aria-orientation="vertical"
          aria-valuenow={sidebarResize.width}
          aria-valuemin={sidebarResize.minWidth}
          aria-valuemax={sidebarResize.maxWidth}
          aria-description="Use as setas para ajustar e Home para restaurar a largura padrão."
          tabIndex={0}
          title="Arraste para redimensionar; dois cliques para a largura padrão. Teclado: setas (Shift: passo maior) e Home"
          data-felixo-sidebar-resize-handle
          className={`felixo-resize-handle ${sidebarResize.resizing ? 'is-resizing' : ''}`}
        />
      )}
      <nav className="felixo-activity-rail" aria-label="Ações principais">
        {/* O icone da secao abre e fecha a propria coluna, como a barra de
            atividades de um editor: clicar de novo recolhe. O enquadramento
            continua no botao "Enquadrar", em ORGANIZAR. */}
        <ActivityRailButton
          label={sidebarCollapsed ? 'Abrir menu do canvas' : 'Fechar menu do canvas'}
          active={!sidebarCollapsed}
          expanded={!sidebarCollapsed}
          onClick={toggleSidebar}
          tourAnchor="rail-menu"
          keepsDrawer
        >
          <LayoutGrid size={18} />
        </ActivityRailButton>
        <ActivityRailButton label="Chat" onClick={onOpenChat}>
          <MessageSquare size={18} />
        </ActivityRailButton>
        <ActivityRailButton
          label="Buscar"
          hint={formatShortcutKeys('Mod+K', platform)}
          onClick={() => onSelectTool('search')}
          dataCanvasToolTrigger="search"
        >
          <Search size={18} />
        </ActivityRailButton>
        <ActivityRailButton
          label="Projetos"
          onClick={() => onSelectTool('projects')}
          tourAnchor="rail-projetos"
        >
          <FolderOpen size={18} />
        </ActivityRailButton>
        <ActivityRailButton
          label={notificationCount > 0 ? `Notificações (${notificationCount})` : 'Notificações'}
          hint={`${formatShortcutKeys(agentShortcuts['next-pending'], platform)} vai ao próximo agente que precisa de você`}
          active={activeTool === 'notifications'}
          onClick={() => onSelectTool('notifications')}
          highlight={notificationCount > 0}
          notificationsTrigger
        >
          <Bell size={18} />
          {notificationCount > 0 && (
            <span
              className="felixo-notifications-badge pointer-events-none absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-theme-error px-1 text-[9px] font-bold text-(--f-core-black-deep) ring-2 ring-(--f-core-black-deep)"
              aria-hidden
            >
              {notificationCount}
            </span>
          )}
        </ActivityRailButton>
        {/* Ajuda fica no grupo de cima: no de baixo seria recortada na altura
            mínima da janela. Um botão novo acima dela exige rever essa conta. */}
        <ActivityRailButton
          label={helpButtonLabel(help.novidades)}
          active={help.open}
          expanded={help.open}
          {...helpMenuControls(help.open, help.menuId)}
          onClick={help.toggle}
          tourAnchor="rail-ajuda"
          helpTrigger
          buttonRef={help.triggerRef}
        >
          <CircleHelp size={18} />
          {help.novidades > 0 && <span className="felixo-onboarding-help-dot" aria-hidden="true" />}
        </ActivityRailButton>
        {help.open && (
          <OnboardingErrorBoundary store={onboardingStore} resetKey={help.session} onFailure={() => help.close('fora')}>
            <Suspense fallback={null}>
              <LazyOnboardingHelpMenu
                id={help.menuId}
                triggerRef={help.triggerRef}
                onClose={help.close}
                onOpenShortcuts={onOpenShortcutsSheet}
              />
            </Suspense>
          </OnboardingErrorBoundary>
        )}
        <div className="mt-auto">
          {/* Atalhos fica no grupo de baixo, junto de Configurações: a Ajuda
              continua onde estava. Com a janela baixa o trilho rola em vez de
              cortar o último botão (overflow-y em .felixo-activity-rail). */}
          <ActivityRailButton
            label="Atalhos"
            active={activeTool === 'shortcuts'}
            onClick={() => onSelectTool('shortcuts')}
            dataCanvasToolTrigger="shortcuts"
          >
            <Keyboard size={18} />
          </ActivityRailButton>
          <ActivityRailButton label="Configurações" onClick={() => openSettings()}>
            <Settings size={18} />
          </ActivityRailButton>
          <ActivityRailButton
            label={sidebarCollapsed ? 'Expandir sidebar' : 'Recolher sidebar'}
            onClick={toggleSidebar}
            keepsDrawer
          >
            {sidebarCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </ActivityRailButton>
        </div>
      </nav>

      <div
        className="felixo-sidebar-content"
        aria-hidden={sidebarCollapsed}
        inert={sidebarCollapsed}
      >
        {/* A marca abre a coluna, como na prancha: o produto se apresenta aqui,
            e a barra superior fica só com contexto e ações do canvas. */}
        <div className="felixo-sidebar-brand">
          <FelixoLockup size={18} />
          <button
            type="button"
            className="felixo-btn-icon felixo-sidebar-collapse-button"
            onClick={toggleSidebar}
            {...{ [KEEPS_DRAWER_ATTRIBUTE]: true }}
            title="Recolher coluna do canvas"
            aria-label="Recolher coluna do canvas"
          >
            <PanelLeftClose size={16} />
          </button>
        </div>
        <header className="felixo-sidebar-header">
          <div>
            <strong>Canvas</strong>
            <span>Meu canvas</span>
          </div>
        </header>

        <div className="felixo-sidebar-scroll">
          <SidebarSection title="Criar" anchorId="secao-criar">
            <TerminalMenu
              projects={projects}
              openRequest={agentMenuRequest}
              presetRequest={presetOpenRequest}
              onAdd={onAddTerminal}
              onAddMany={onAddTerminals}
              onAddTeam={onAddTeam}
              onAddCloud={onAddCloudSession}
              onAddClaudeApi={onAddClaudeApi}
              onAddFolder={onAddFolder}
            />
            <NamedCreateButton
              icon={<FileText size={16} />}
              buttonLabel="Novo bloco"
              tourAnchor="criar-bloco"
              placeholder="Nome do arquivo (opcional)"
              title="Bloco de arquivo .md compartilhado (agentes podem editar)"
              onCreate={onAddFile}
              secondaryLabel="Abrir arquivo existente…"
              secondaryTitle="Abrir um arquivo de texto do disco num bloco do canvas"
              onSecondary={onOpenFile}
              reopen={{ namesInUse: canvasFileNamesInUse, onReopen: onReopenFile }}
            />
            <button
              type="button"
              onClick={onOpenImage}
              className={TOOLBAR_BUTTON_CLASS}
              title="Abrir uma imagem autorizada no bloco do canvas"
            >
              <ImageIcon size={16} />
              Abrir imagem
            </button>
            {/* A imagem gerada chega sozinha ao canvas (evento `canvas:image-generated`,
                escutado pelo CanvasView): o botão não precisa de callback do canvas. */}
            <GenerateImageButton triggerClassName={TOOLBAR_BUTTON_CLASS} tourAnchor="criar-imagem" />
            <NamedCreateButton
              icon={<Group size={16} />}
              buttonLabel="Grupo"
              title="Cria uma moldura; arraste um bloco para dentro dela para agrupar"
              placeholder="Nome do grupo (opcional)"
              onCreate={onAddGroup}
            />
            <UrlCreateButton
              icon={<Globe size={16} />}
              buttonLabel="Página Web"
              tourAnchor="criar-pagina-web"
              onCreate={onAddWebpage}
            />
          </SidebarSection>

          <SidebarSection title="Organizar" anchorId="secao-organizar">
            <OrganizeButton
              onOrganize={onOrganizeBlocks}
              arrangeableCount={arrangeableCount}
            />
            <div className="felixo-sidebar-button-grid">
              <button
                type="button"
                onClick={onToggleMode}
                className={TOOLBAR_BUTTON_CLASS}
                title={
                  canvasMode === 'select'
                    ? 'Modo seleção — Q para mover a tela; Shift+clique seleciona vários'
                    : 'Modo mover tela — Q para selecionar'
                }
              >
                {canvasMode === 'select' ? <MousePointer2 size={15} /> : <Hand size={15} />}
                {canvasMode === 'select' ? 'Selecionar' : 'Mover'}
              </button>
              <button type="button" onClick={onFitView} className={TOOLBAR_BUTTON_CLASS}>
                <Maximize size={15} />
                Enquadrar
              </button>
            </div>
          </SidebarSection>

          <SidebarSection title="Ferramentas" defaultOpen={false} anchorId="secao-ferramentas">
            <CanvasToolsMenu
              activeTool={activeTool}
              onSelect={onSelectTool}
              onExport={onExport}
              onImport={() => importInputRef.current?.click()}
              isBusy={isBusy}
            />
          </SidebarSection>

          <input
            ref={importInputRef}
            type="file"
            accept=".fxcanvas,application/json"
            onChange={onImportFile}
            className="hidden"
          />
        </div>

        <footer className="felixo-sidebar-footer">
          <div className="felixo-sidebar-footer-row">
            <AppVersionBadge version={appVersion} />
            <button
              type="button"
              onClick={onClear}
              disabled={clearButtonState(locked, isBusy).disabled}
              className="felixo-btn felixo-sidebar-danger"
              title={clearButtonState(locked, isBusy).title}
              aria-label={locked ? 'Limpar (canvas travado)' : undefined}
            >
              <Trash2 size={13} />
              {isClearing ? 'Limpando…' : 'Limpar'}
            </button>
          </div>
          {deveMostrarRodapeDeStatus({
            versao: appVersion,
            atualizacaoVisivel: updatePresentation.showIndicator,
          }) && (
            <div className="felixo-sidebar-update-status">
              <UpdateIndicator
                presentation={updatePresentation}
                onInstall={onInstallUpdate}
                onRetry={onCheckUpdate}
              />
              <CheckUpdateButton presentation={updatePresentation} onCheck={onCheckUpdate} />
              <CliSetupIndicator />
            </div>
          )}
        </footer>
      </div>
    </aside>
  )
}

/**
 * Estado do botão Ajuda: aberto/fechado, a contagem de novidades (só ela
 * re-renderiza a barra) e a volta do foco ao botão quando o menu fecha.
 */
function useHelpMenu() {
  const [open, setOpen] = useState(false)
  const [session, setSession] = useState(0)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const novidades = useOnboardingNovelties()

  const toggle = () => {
    if (!open) {
      // Abrir a Ajuda dispensa o aviso de novidade: a novidade fica "Novo" no menu.
      onboardingStore.dismissNotice()
      setSession((current) => current + 1)
    }
    setOpen(!open)
  }

  const close = useCallback((reason: HelpMenuCloseReason) => {
    setOpen(false)
    const trigger = triggerRef.current
    if (reason === 'acao' || reason === 'tab') {
      // Ação: antes de o tour abrir (no quadro seguinte), é para cá que o foco volta
      // depois. Tab para fora do menu (portal no fim do body): o foco fica no gatilho,
      // como no FelixoSelect, em vez de cair no topo do app com o menu aberto.
      trigger?.focus({ preventScroll: true })
      return
    }
    window.requestAnimationFrame(() => {
      // Um clique fora que já levou o foco a outro controle (terminal, campo) não é desfeito.
      const active = document.activeElement
      if (reason === 'escape' || !active || active === document.body) trigger?.focus({ preventScroll: true })
    })
  }, [])

  return { open, session, triggerRef, menuId, novidades, toggle, close }
}

function ActivityRailButton({
  label,
  active = false,
  expanded,
  controls,
  onClick,
  dataCanvasToolTrigger,
  children,
  highlight = false,
  notificationsTrigger = false,
  tourAnchor,
  helpTrigger = false,
  buttonRef,
  hint,
  keepsDrawer = false,
}: {
  label: string
  active?: boolean
  /**
   * Só para os botões que abrem e fecham algo. Sem isto o leitor de tela
   * anuncia um botão comum e a pessoa não sabe que ele alterna — nem em que
   * estado está. Fica opcional porque os outros botões do rail navegam, não
   * alternam, e um `aria-expanded` neles seria mentira.
  */
  expanded?: boolean
  onClick: () => void
  dataCanvasToolTrigger?: string
  children: ReactNode
  /** Pendência importante aguardando: acende um contorno pulsante em volta
   *  do botão, além do badge numérico — reservado para coisas que realmente
   *  precisam de atenção (agente parado, atualização pronta), não qualquer
   *  novidade. Respeita Modo Performance e "reduzir movimento" (ver index.css). */
  highlight?: boolean
  /** Marca este botão como o gatilho do sino de notificações, para o painel
   *  devolver o foco a ele ao fechar (ver `canvas-smoke.cjs`). */
  notificationsTrigger?: boolean
  /** Âncora estável do tutorial do canvas (só marca o botão; o tour nunca o aciona). */
  tourAnchor?: AnchorId
  /** `aria-controls` do que o botão abre (o menu Ajuda). */
  controls?: string
  /** Marca o botão Ajuda: o tutorial devolve o foco a ele quando fecha. */
  helpTrigger?: boolean
  buttonRef?: Ref<HTMLButtonElement>
  /** Atalho ligado ao botão: aparece só na dica, o nome acessível continua o `label`. */
  hint?: string
  /** Só rearranja a moldura: não fecha a gaveta do terminal (ver `KEEPS_DRAWER_ATTRIBUTE`). */
  keepsDrawer?: boolean
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`felixo-btn-icon felixo-activity-rail-button relative ${active ? 'is-active' : ''} ${
        highlight ? 'felixo-activity-rail-button-highlight' : ''
      }`}
      onClick={onClick}
      title={hint ? `${label} (${hint})` : label}
      aria-label={label}
      {...(dataCanvasToolTrigger
        ? { 'data-canvas-tool-trigger': dataCanvasToolTrigger }
        : {})}
      {...(notificationsTrigger ? { 'data-notifications-trigger': true } : {})}
      {...(expanded === undefined ? {} : { 'aria-expanded': expanded })}
      {...(tourAnchor ? { 'data-felixo-tour-anchor': tourAnchor } : {})}
      {...(controls ? { 'aria-controls': controls } : {})}
      {...(helpTrigger ? { 'data-felixo-help-trigger': true } : {})}
      {...(keepsDrawer ? { [KEEPS_DRAWER_ATTRIBUTE]: true } : {})}
    >
      {children}
    </button>
  )
}


type OrganizeButtonProps = {
  onOrganize: (mode: ArrangeMode) => void
  arrangeableCount: number
}

/**
 * "Organizar", com os modos por repositório atrás de uma setinha.
 *
 * O clique no corpo do botão continua fazendo o de sempre (uma matriz só), para
 * que quem já usava não precise aprender nada. A setinha abre as três opções —
 * um botão a mais na coluna da barra custaria largura permanente por uma
 * escolha que se faz de vez em quando.
 */
function OrganizeButton({
  onOrganize,
  arrangeableCount,
}: OrganizeButtonProps) {
  const [open, setOpen] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const toggleRef = useRef<HTMLButtonElement>(null)
  const disabled = arrangeableCount < 2

  useEffect(() => {
    if (!open) return
    panelRef.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus()
    const closeAndReturn = () => {
      setOpen(false)
      window.requestAnimationFrame(() => toggleRef.current?.focus())
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        !event.target ||
        !containerRef.current?.contains(event.target as Node)
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      closeAndReturn()
    }
    // Clique fora: só volta à seta se o foco se perdeu (ver restoreFocusIfLost).
    const onOutsideClick = (event: MouseEvent) => {
      if (containerRef.current?.contains(event.target as Node)) return
      setOpen(false)
      restoreFocusIfLost(toggleRef)
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open])

  const organize = (mode: ArrangeMode) => {
    setOpen(false)
    onOrganize(mode)
    window.requestAnimationFrame(() => toggleRef.current?.focus())
  }

  return (
    <div ref={containerRef} className="relative w-full">
      {/*
        Moldura só: o fundo e o realce moram nas metades, senão passar o ponteiro
        sobre uma delas acende o controle inteiro — inclusive a borda entre as
        duas, que não faz nada. O `felixo-btn` fica aqui, não nas metades, para o
        pressionar afundar a peça toda; nelas, cada metade encolhia sozinha e
        abria fresta no meio da pílula. `overflow-hidden` recorta as metades no
        canto da moldura, dispensando arredondamento em cada uma.
      */}
      <div
        className={`${TOOLBAR_BUTTON_FRAME} flex w-full overflow-hidden ${
          disabled ? 'opacity-60' : 'felixo-btn'
        }`}
      >
        <button
          ref={toggleRef}
          type="button"
          onClick={() => organize('single')}
          disabled={disabled}
          className="felixo-btn-flat flex flex-1 items-center gap-2 bg-(--f-core-structural) px-3 py-2 text-sm text-(--f-core-white-soft) enabled:hover:bg-(--f-structural-hover) disabled:cursor-not-allowed"
          title={
            disabled
              ? 'Adicione pelo menos dois blocos para organizá-los'
              : `Organizar ${arrangeableCount} blocos em uma matriz, na ordem do dock, mantendo os conectados lado a lado`
          }
        >
          <LayoutGrid size={16} />
          Organizar
        </button>
        <button
          type="button"
          onClick={() => setOpen((current) => !current)}
          disabled={disabled}
          aria-label="Modos de organização"
          aria-expanded={open}
          aria-controls="canvas-organize-modes"
          className="felixo-btn-flat flex items-center border-l border-white/10 bg-(--f-core-structural) px-1.5 text-(--f-core-secondary) enabled:hover:bg-(--f-structural-hover) disabled:cursor-not-allowed"
          title="Modos de organização"
        >
          <ChevronDown size={14} />
        </button>
      </div>

      {open && (
        <div
          ref={panelRef}
          id="canvas-organize-modes"
          role="group"
          aria-label="Modos de organização do canvas"
          className="felixo-anim-sequential-panel felixo-sidebar-inline-panel mt-2 w-full rounded-lg bg-zinc-800 p-2 shadow-xl ring-1 ring-white/10"
        >
          <button
            type="button"
            onClick={() => organize('single')}
            className="felixo-btn w-full rounded-sm px-2 py-1.5 text-left text-sm text-(--f-core-white-soft) hover:bg-white/6"
          >
            Matriz única
            <span className="mt-0.5 block text-[11px] text-zinc-400">
              Todos os blocos numa grade só, na ordem do dock.
            </span>
          </button>
          <button
            type="button"
            onClick={() => organize('by-repository')}
            className="felixo-btn mt-1 w-full rounded-sm px-2 py-1.5 text-left text-sm text-(--f-core-white-soft) hover:bg-white/6"
          >
            Uma matriz por repositório
            <span className="mt-0.5 block text-[11px] text-zinc-400">
              Uma faixa por pasta de trabalho; blocos sem pasta ficam por último.
            </span>
          </button>
          <button
            type="button"
            onClick={() => organize('by-repository-row')}
            className="felixo-btn mt-1 w-full rounded-sm px-2 py-1.5 text-left text-sm text-(--f-core-white-soft) hover:bg-white/6"
          >
            Uma linha por pasta
            <span className="mt-0.5 block text-[11px] text-zinc-400">
              Uma linha lado a lado por pasta de trabalho; blocos sem pasta ficam por último.
            </span>
          </button>
        </div>
      )}
    </div>
  )
}

type NamedCreateButtonProps = {
  icon: ReactNode
  buttonLabel: string
  placeholder: string
  title?: string
  /** Creates the block; `name` is undefined when the field is left empty. */
  onCreate: (name?: string) => void
  /**
   * Ação alternativa oferecida no mesmo popover — para "Arquivo", abrir um
   * arquivo que já existe. Fica junto de "Criar" porque as duas respondem à
   * mesma intenção ("quero um bloco de arquivo") e separá-las em dois botões
   * da barra faria a coluna crescer por uma diferença que só importa depois.
   */
  secondaryLabel?: string
  secondaryTitle?: string
  onSecondary?: () => void
  /** Só em "Novo bloco": a lista de arquivos sem bloco, no fim do popover. */
  reopen?: ComponentProps<typeof ReopenCanvasFiles>
  /** Âncora estável do tutorial no botão que abre o popover (o tour nunca o abre). */
  tourAnchor?: AnchorId
}

/**
 * A create button that opens a small popover asking for an optional name, so
 * every block can be named at creation (better search, agents know who they
 * are). Enter (or "Criar") creates — with an empty field the default name is
 * used; Escape or clicking outside cancels.
 */
function NamedCreateButton({
  icon,
  buttonLabel,
  placeholder,
  title,
  onCreate,
  secondaryLabel,
  secondaryTitle,
  onSecondary,
  reopen,
  tourAnchor,
}: NamedCreateButtonProps) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const popoverId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        !event.target ||
        !containerRef.current?.contains(event.target as Node)
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      restoreFocusIfLost(triggerRef)
    }
    const onOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
        restoreFocusIfLost(triggerRef)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open])

  const close = () => {
    setOpen(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  const create = () => {
    onCreate(name.trim() || undefined)
    setName('')
    close()
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`${TOOLBAR_BUTTON_CLASS} w-full`}
        title={title}
        aria-expanded={open}
        aria-controls={popoverId}
        data-felixo-tour-anchor={tourAnchor}
      >
        {icon}
        {buttonLabel}
        <ChevronDown
          size={14}
          className={`ml-auto transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={popoverId}
          role="group"
          aria-label={`Criar bloco ${buttonLabel}`}
          className="felixo-anim-sequential-panel felixo-sidebar-inline-panel mt-2 w-full rounded-lg bg-zinc-800 p-2 shadow-xl ring-1 ring-white/10"
        >
          <input
            autoFocus
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setOpen(false)
                window.requestAnimationFrame(() => triggerRef.current?.focus())
              }
            }}
            placeholder={placeholder}
            aria-label={placeholder}
            className="mb-2 felixo-field w-full px-2 py-1.5 text-sm outline-hidden"
          />
          <button
            type="button"
            onClick={create}
            className="felixo-btn felixo-primary-action w-full px-3 py-1.5 text-sm"
          >
            Criar
          </button>

          {secondaryLabel && onSecondary && (
            <button
              type="button"
              onClick={() => {
                setOpen(false)
                onSecondary()
                window.requestAnimationFrame(() => triggerRef.current?.focus())
              }}
              title={secondaryTitle}
              className="felixo-btn mt-2 w-full rounded-sm border-t border-white/10 px-3 py-1.5 pt-2.5 text-sm text-(--f-core-secondary) hover:bg-white/6 hover:text-(--f-core-white)"
            >
              {secondaryLabel}
            </button>
          )}

          {reopen && (
            <ReopenCanvasFiles
              namesInUse={reopen.namesInUse}
              onReopen={(fileName, label) => {
                close()
                reopen.onReopen(fileName, label)
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}

type UrlCreateButtonProps = {
  icon: ReactNode
  buttonLabel: string
  tourAnchor?: AnchorId
  /**
   * Creates the block; `name` is undefined when the field is left empty and
   * `profileId` when the Padrão profile is chosen.
   */
  onCreate: (url: string, name?: string, profileId?: string) => void
}

/**
 * Like NamedCreateButton, but for a block that needs a URL rather than just a
 * name — the "Página Web" mini-browser block. The URL is required (blocked
 * client-side via explainUrlInput, which says why); the name stays optional.
 */
function UrlCreateButton({ icon, buttonLabel, tourAnchor, onCreate }: UrlCreateButtonProps) {
  const [open, setOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [name, setName] = useState('')
  const [urlError, setUrlError] = useState<string | undefined>()
  // Perfil do navegador interno do bloco novo ('' = Padrão).
  const [profileId, setProfileId] = useState('')
  const { profiles } = useWebviewProfiles()
  const popoverId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const urlInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== 'Escape' ||
        !event.target ||
        !containerRef.current?.contains(event.target as Node)
      ) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
      setOpen(false)
      restoreFocusIfLost(triggerRef)
    }
    const onOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false)
        restoreFocusIfLost(triggerRef)
      }
    }
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onOutsideClick)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onOutsideClick)
    }
  }, [open])

  const create = () => {
    const result = explainUrlInput(url)
    if (!result.ok) {
      // O mesmo motivo que o menu de link e a barra do bloco dão, em vez de
      // um "endereço inválido" que não diz o que corrigir.
      setUrlError(
        url.trim() ? `Endereço não aceito: ${result.reason}.` : 'Informe o endereço do site.',
      )
      window.requestAnimationFrame(() => urlInputRef.current?.focus())
      return
    }
    onCreate(result.url, name.trim() || undefined, profileId || undefined)
    setUrl('')
    setName('')
    setUrlError(undefined)
    setOpen(false)
    window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  return (
    <div ref={containerRef} className="relative w-full">
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((current) => !current)}
        className={`${TOOLBAR_BUTTON_CLASS} w-full`}
        aria-expanded={open}
        aria-controls={popoverId}
        data-felixo-tour-anchor={tourAnchor}
      >
        {icon}
        {buttonLabel}
        <ChevronDown
          size={14}
          className={`ml-auto transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={popoverId}
          role="group"
          aria-label={`Criar bloco ${buttonLabel}`}
          className="felixo-anim-sequential-panel felixo-sidebar-inline-panel mt-2 w-full rounded-lg bg-zinc-800 p-2 shadow-xl ring-1 ring-white/10"
        >
          <input
            ref={urlInputRef}
            autoFocus
            value={url}
            onChange={(event) => {
              setUrl(event.target.value)
              setUrlError(undefined)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setOpen(false)
                window.requestAnimationFrame(() => triggerRef.current?.focus())
              }
            }}
            placeholder="URL (ex: google.com)"
            aria-label="Endereço do site"
            aria-invalid={urlError ? true : undefined}
            aria-describedby={urlError ? `${popoverId}-error` : undefined}
            className="mb-1.5 felixo-field w-full px-2 py-1.5 text-sm outline-hidden"
          />
          {urlError && (
            <p id={`${popoverId}-error`} role="alert" className="mb-2 text-xs text-red-300">
              {urlError}
            </p>
          )}
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault()
                create()
              } else if (event.key === 'Escape') {
                event.preventDefault()
                event.stopPropagation()
                setOpen(false)
                window.requestAnimationFrame(() => triggerRef.current?.focus())
              }
            }}
            placeholder="Nome (opcional)"
            aria-label="Nome do bloco (opcional)"
            className="mb-2 felixo-field w-full px-2 py-1.5 text-sm outline-hidden"
          />
          {profiles.length > 0 && (
            <div className="mb-2">
              <FelixoSelect
                value={profileId}
                onChange={setProfileId}
                options={[
                  { value: '', label: 'Perfil: Padrão' },
                  ...profiles.map((profile) => ({ value: profile.id, label: `Perfil: ${profile.name}` })),
                ]}
                menuLabel="Perfil do navegador"
                aria-label="Perfil do navegador"
              />
            </div>
          )}
          <button
            type="button"
            onClick={create}
            className="felixo-btn felixo-primary-action w-full px-3 py-1.5 text-sm"
          >
            Criar
          </button>
        </div>
      )}
    </div>
  )
}
