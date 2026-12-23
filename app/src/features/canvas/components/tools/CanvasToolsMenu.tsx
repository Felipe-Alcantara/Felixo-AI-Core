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
import type { ToolAnchorId } from '../../../onboarding/onboarding-catalog'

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

type ToolEntry = { tool: CanvasTool; icon: LucideIcon; tourAnchor?: ToolAnchorId }

const TOOL_GROUPS: Array<{ label: MessageKey; tools: ToolEntry[] }> = [
  {
    label: 'ferramentas.workspace',
    tools: [
      { tool: 'projects', icon: FolderGit2 },
      { tool: 'notes', icon: Notebook, tourAnchor: 'tool-notes' },
      { tool: 'models', icon: LayoutList, tourAnchor: 'tool-models' },
      { tool: 'prompts', icon: Sparkles, tourAnchor: 'tool-prompts' },
      { tool: 'skills', icon: BrainCircuit, tourAnchor: 'tool-skills' },
      { tool: 'git', icon: GitBranch, tourAnchor: 'tool-git' },
    ],
  },
  {
    label: 'ferramentas.operacao',
    tools: [
      { tool: 'fetchAll', icon: RefreshCw, tourAnchor: 'tool-fetch-all' },
      { tool: 'notionTasks', icon: ListTodo, tourAnchor: 'tool-notion-tasks' },
      { tool: 'n8nExecutions', icon: Workflow, tourAnchor: 'tool-n8n-executions' },
      { tool: 'agentUsage', icon: Gauge, tourAnchor: 'tool-agent-usage' },
      { tool: 'orchestrator', icon: Network, tourAnchor: 'tool-orchestrator' },
      { tool: 'qaLogger', icon: Terminal, tourAnchor: 'tool-qa-logger' },
      { tool: 'agentCanvasWrite', icon: PenLine, tourAnchor: 'tool-agent-canvas-write' },
      { tool: 'agentPresets', icon: UserCog, tourAnchor: 'tool-agent-presets' },
      { tool: 'cliPlugins', icon: Puzzle, tourAnchor: 'tool-cli-plugins' },
      { tool: 'androidDevice', icon: Smartphone, tourAnchor: 'tool-android-device' },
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
          {group.tools.map(({ tool, icon: Icon, tourAnchor }) => (
            <button
              key={tool}
              type="button"
              data-felixo-tour-anchor={tourAnchor}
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
          { label: t('ferramentas.exportar'), icon: Download, run: () => onExport(), tourAnchor: 'tool-export' },
          // Opção separada: a saída vai crua (pode ter segredo que uma CLI imprimiu).
          {
            label: t('ferramentas.exportarSaida'),
            icon: ScrollText,
            run: () => onExport({ includeTerminalOutput: true }),
          },
          { label: t('ferramentas.importar'), icon: Upload, run: onImport },
        ].map(({ label, icon: Icon, run, tourAnchor }) => (
          <button
            key={label}
            type="button"
            data-felixo-tour-anchor={tourAnchor}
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
