import type { CanvasTool } from './tools/CanvasToolsMenu'

type LoadedCanvasToolsGlobal = typeof globalThis & {
  __felixoLoadedCanvasTools?: CanvasTool[]
}

function markToolLoaded(tool: CanvasTool): void {
  const runtime = globalThis as LoadedCanvasToolsGlobal
  const loadedTools = runtime.__felixoLoadedCanvasTools ?? []
  if (!loadedTools.includes(tool)) {
    loadedTools.push(tool)
  }
  runtime.__felixoLoadedCanvasTools = loadedTools

  // A DOM marker keeps the benchmark observable across Electron's isolated
  // execution worlds as well as from the renderer itself.
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.felixoLoadedCanvasTools = loadedTools.join(',')
  }

  if (typeof performance !== 'undefined') {
    performance.mark(`felixo:chunk:${tool}:loaded`)
  }
}

export const loadSearchPanel = () =>
  import('./tools/SearchPanel').then(({ SearchPanel }) => {
    markToolLoaded('search')
    return { default: SearchPanel }
  })
export const loadProjectsPanel = () =>
  import('./tools/ProjectsPanel').then(({ ProjectsPanel }) => {
    markToolLoaded('projects')
    return { default: ProjectsPanel }
  })
export const loadNotesPanel = () =>
  import('./tools/NotesPanel').then(({ NotesPanel }) => {
    markToolLoaded('notes')
    return { default: NotesPanel }
  })
export const loadModelsPanel = () =>
  import('./tools/ModelsPanel').then(({ ModelsPanel }) => {
    markToolLoaded('models')
    return { default: ModelsPanel }
  })
export const loadPromptsPanel = () =>
  import('./tools/PromptsPanel').then(({ PromptsPanel }) => {
    markToolLoaded('prompts')
    return { default: PromptsPanel }
  })
export const loadSkillsPanel = () =>
  import('./tools/SkillsPanel').then(({ SkillsPanel }) => {
    markToolLoaded('skills')
    return { default: SkillsPanel }
  })
export const loadGitPanel = () =>
  import('./tools/GitPanel').then(({ GitPanel }) => {
    markToolLoaded('git')
    return { default: GitPanel }
  })
export const loadFetchAllPanel = () =>
  import('./tools/FetchAllPanel').then(({ FetchAllPanel }) => {
    markToolLoaded('fetchAll')
    return { default: FetchAllPanel }
  })
// Tarefas Notion não tem painel flutuante: a ferramenta abre o bloco
// NotionTasksNode. Este loader só aquece o mesmo chunk no hover do menu.
export const loadNotionTasksPanel = () =>
  import('./tools/NotionTasksPanel').then(({ NotionTasksPanel }) => {
    markToolLoaded('notionTasks')
    return { default: NotionTasksPanel }
  })
export const loadN8nExecutionsPanel = () =>
  import('./tools/N8nExecutionsPanel').then(({ N8nExecutionsPanel }) => {
    markToolLoaded('n8nExecutions')
    return { default: N8nExecutionsPanel }
  })
export const loadAgentUsagePanel = () =>
  import('./tools/AgentUsagePanel').then(({ AgentUsagePanel }) => {
    markToolLoaded('agentUsage')
    return { default: AgentUsagePanel }
  })
export const loadOrchestratorPanel = () =>
  import('./tools/OrchestratorPanel').then(({ OrchestratorPanel }) => {
    markToolLoaded('orchestrator')
    return { default: OrchestratorPanel }
  })
export const loadQaLoggerPanel = () =>
  import('./tools/QaLoggerPanel').then(({ QaLoggerPanel }) => {
    markToolLoaded('qaLogger')
    return { default: QaLoggerPanel }
  })
export const loadShortcutsPanel = () =>
  import('./tools/ShortcutsPanel').then(({ ShortcutsPanel }) => {
    markToolLoaded('shortcuts')
    return { default: ShortcutsPanel }
  })
export const loadAndroidDevicePanel = () =>
  import('./tools/AndroidDevicePanel').then(({ AndroidDevicePanel }) => {
    markToolLoaded('androidDevice')
    return { default: AndroidDevicePanel }
  })

export const loadCliPluginsPanel = () =>
  import('./tools/CliPluginsPanel').then(({ CliPluginsPanel }) => {
    markToolLoaded('cliPlugins')
    return { default: CliPluginsPanel }
  })
export const loadAgentPresetsPanel = () =>
  import('./tools/AgentPresetsPanel').then(({ AgentPresetsPanel }) => {
    markToolLoaded('agentPresets')
    return { default: AgentPresetsPanel }
  })
export const loadAgentCanvasWriteRequestsPanel = () =>
  import('./tools/AgentCanvasWriteRequestsPanel').then(({ AgentCanvasWriteRequestsPanel }) => {
    markToolLoaded('agentCanvasWrite')
    return { default: AgentCanvasWriteRequestsPanel }
  })
