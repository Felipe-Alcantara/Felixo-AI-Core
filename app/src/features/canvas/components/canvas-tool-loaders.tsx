import { lazy } from 'react'
import {
  loadAgentCanvasWriteRequestsPanel,
  loadAgentPresetsPanel,
  loadCliPluginsPanel,
  loadAndroidDevicePanel,
  loadShortcutsPanel,
  loadAgentUsagePanel,
  loadFetchAllPanel,
  loadGitPanel,
  loadModelsPanel,
  loadNotesPanel,
  loadOrchestratorPanel,
  loadProjectsPanel,
  loadPromptsPanel,
  loadQaLoggerPanel,
  loadSearchPanel,
  loadSkillsPanel,
} from './canvas-tool-imports'

export const LazySearchPanel = lazy(loadSearchPanel)
export const LazyProjectsPanel = lazy(loadProjectsPanel)
export const LazyNotesPanel = lazy(loadNotesPanel)
export const LazyModelsPanel = lazy(loadModelsPanel)
export const LazyPromptsPanel = lazy(loadPromptsPanel)
export const LazySkillsPanel = lazy(loadSkillsPanel)
export const LazyGitPanel = lazy(loadGitPanel)
export const LazyFetchAllPanel = lazy(loadFetchAllPanel)
export const LazyAgentUsagePanel = lazy(loadAgentUsagePanel)
export const LazyOrchestratorPanel = lazy(loadOrchestratorPanel)
export const LazyQaLoggerPanel = lazy(loadQaLoggerPanel)
export const LazyAgentPresetsPanel = lazy(loadAgentPresetsPanel)
export const LazyCliPluginsPanel = lazy(loadCliPluginsPanel)
export const LazyAndroidDevicePanel = lazy(loadAndroidDevicePanel)
export const LazyShortcutsPanel = lazy(loadShortcutsPanel)
export const LazyAgentCanvasWriteRequestsPanel = lazy(loadAgentCanvasWriteRequestsPanel)
