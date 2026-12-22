import {
  BrainCircuit,
  Download,
  FolderGit2,
  Gauge,
  Network,
  GitBranch,
  LayoutList,
  ListTodo,
  type LucideIcon,
  Notebook,
  PenLine,
  Puzzle,
  RefreshCw,
  ScrollText,
  Smartphone,
  Sparkles,
  Terminal,
  Upload,
  UserCog,
  Workflow,
} from 'lucide-react'
import { preloadCanvasTool } from '../canvas-tool-preloaders'
import { useI18n } from '../../../i18n/useI18n'
import type { MessageKey } from '../../../i18n/messages.pt-BR'
import { TOOL_LABELS } from './canvas-tool-labels'

// 'terminals' is not here on purpose — the terminals dock is always visible
// (see TerminalsPanel.tsx, rendered directly by CanvasView), not a panel you
// open/close through this menu.
//
// 'search' is not here either: Buscar sits at the top of the toolbar, where the
// most-used action of the canvas shouldn't cost two clicks.
//
// 'notifications' also stays out of this menu: como Buscar, tem seu próprio
// botão fixo no rail (ver CanvasToolbar.tsx), com o sino e o badge de pendências.
export type CanvasTool =
  | 'search'
  | 'notifications'
  | 'projects'
  | 'notes'
  | 'models'
  | 'prompts'
  | 'skills'
  | 'git'
  | 'fetchAll'
  | 'notionTasks'
  | 'n8nExecutions'
  | 'agentUsage'
  | 'orchestrator'
  | 'qaLogger'
  | 'agentCanvasWrite'
  | 'agentPresets'
  | 'cliPlugins'
  | 'androidDevice'
  | 'shortcuts'

type ToolEntry = { tool: CanvasTool; icon: LucideIcon }

const TOOL_GROUPS: Array<{ label: MessageKey; tools: ToolEntry[] }> = [
  {
    label: 'ferramentas.workspace',
    tools: [
      { tool: 'projects', icon: FolderGit2 },
      { tool: 'notes', icon: Notebook },
      { tool: 'models', icon: LayoutList },
      { tool: 'prompts', icon: Sparkles },
      { tool: 'skills', icon: BrainCircuit },
      { tool: 'git', icon: GitBranch },
    ],
  },
  {
    label: 'ferramentas.operacao',
    tools: [
      { tool: 'fetchAll', icon: RefreshCw },
      { tool: 'notionTasks', icon: ListTodo },
      { tool: 'n8nExecutions', icon: Workflow },
      { tool: 'agentUsage', icon: Gauge },
      { tool: 'orchestrator', icon: Network },
      { tool: 'qaLogger', icon: Terminal },
      { tool: 'agentCanvasWrite', icon: PenLine },
      { tool: 'agentPresets', icon: UserCog },
      { tool: 'cliPlugins', icon: Puzzle },
      { tool: 'androidDevice', icon: Smartphone },
    ],
  },
]

type CanvasToolsMenuProps = {
  activeTool: CanvasTool | null
  onSelect: (tool: CanvasTool) => void
  /** Saves the whole canvas to a portable file; a saída dos terminais só com a opção. */
  onExport: (options?: { includeTerminalOutput?: boolean }) => void
  /** Opens the file picker that restores a canvas export. */
  onImport: () => void
  /** Export/import touch the whole canvas, so they wait on any pending work. */
  isBusy?: boolean
}

/**
 * Contextual tool list rendered inside the collapsible sidebar section. The
 * section owns expansion; this component only groups and dispatches actions.
 */
export function CanvasToolsMenu({
  activeTool,
  onSelect,
  onExport,
  onImport,
  isBusy,
}: CanvasToolsMenuProps) {
  const { t } = useI18n()
  return (
    <div
      id="canvas-tools-options"
      role="group"
      aria-label={t('ferramentas.auxiliares')}
      data-canvas-tool-menu-trigger
      tabIndex={-1}
      className="felixo-sidebar-tool-list focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-sky-400"
    >
      {TOOL_GROUPS.map((group) => (
        <div key={group.label} className="felixo-sidebar-tool-group">
          <span className="felixo-sidebar-tool-group-label">{t(group.label)}</span>
          {group.tools.map(({ tool, icon: Icon }) => (
            <button
              key={tool}
              type="button"
              onPointerEnter={() => preloadCanvasTool(tool)}
              onFocus={() => preloadCanvasTool(tool)}
              onClick={() => onSelect(tool)}
              className={`felixo-btn felixo-sidebar-tool-action ${activeTool === tool ? 'is-active' : ''}`}
            >
              <Icon size={14} />
              {t(TOOL_LABELS[tool])}
            </button>
          ))}
        </div>
      ))}

      <div className="felixo-sidebar-tool-group">
        <span className="felixo-sidebar-tool-group-label">{t('ferramentas.transferencia')}</span>
        {[
          { label: t('ferramentas.exportar'), icon: Download, run: () => onExport() },
          // Opção separada: a saída vai crua (pode ter segredo que uma CLI imprimiu).
          {
            label: t('ferramentas.exportarSaida'),
            icon: ScrollText,
            run: () => onExport({ includeTerminalOutput: true }),
          },
          { label: t('ferramentas.importar'), icon: Upload, run: onImport },
        ].map(({ label, icon: Icon, run }) => (
          <button
            key={label}
            type="button"
            disabled={isBusy}
            onClick={run}
            className="felixo-btn felixo-sidebar-tool-action disabled:opacity-50"
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
