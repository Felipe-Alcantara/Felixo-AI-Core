/**
 * @module canvas-ipc-handlers
 * IPC bridge for canvas node persistence.
 *
 * Follows the project's `register*IpcHandlers` + repository convention. The
 * renderer owns the live canvas state; these handlers just persist node
 * type/position/size/data so the layout survives across sessions.
 */

const path = require('node:path')
const { ipcMain } = require('electron')
const { toErrorResult } = require('./ipc-result.cjs')
const {
  listAvailableSkills,
  listHiddenSkills,
} = require('./skills/skills-catalog.cjs')
const { builtinSkillPath } = require('./skills/skills-library.cjs')
const { marcarSkillsDaConta } = require('./skills/claude-synced-skills.cjs')
const { listarSkillsDoN8n, N8N_SKILLS_PASTA } = require('./n8n/n8n-skills.cjs')
const {
  createCanvasRepository,
} = require('./storage/canvas-repository.cjs')
const {
  createSettingsRepository,
} = require('./storage/settings-repository.cjs')
const {
  createCanvasBundle,
  parseCanvasBundle,
} = require('./canvas-transfer.cjs')

/** Settings key for the instruction injected when a file links to a terminal. */
const FILE_LINK_PROMPT_KEY = 'canvas.file-link-prompt'
/** Settings key for the bootstrap instruction (empty .md in a repo). */
const FILE_BOOTSTRAP_PROMPT_KEY = 'canvas.file-bootstrap-prompt'
/** Settings for the standing "follow the quality standard" instruction. */
const QUALITY_STANDARD_PROMPT_KEY = 'canvas.quality-standard-prompt'
const QUALITY_STANDARD_ENABLED_KEY = 'canvas.quality-standard-enabled'
const WORKFLOW_ENABLED_KEY = 'canvas.workflow-enabled'
const WORKFLOW_NOTION_ENABLED_KEY = 'canvas.workflow-notion-enabled'
/** Settings key for the canvas skill library (array of {id,name,description,path}). */
const SKILLS_KEY = 'canvas.skills'
// Skills de terceiros vêm LIGADAS: elas cobrem trabalho que a biblioteca
// própria não cobre, e são só referência à fonte original (nada é baixado).
const COMMUNITY_SKILLS_KEY = 'canvas.skills.communityEnabled'
// Skills do sistema (built-in ou de terceiros) que a pessoa tirou da lista que
// todo agente recebe continuam fora entre sessoes.
const HIDDEN_SKILLS_KEY = 'canvas.skills.hidden'

/** Keeps only non-empty string ids, trimmed and without repeats. */
function sanitizeSkillIds(value) {
  if (!Array.isArray(value)) {
    return []
  }
  const ids = value
    .filter((id) => typeof id === 'string')
    .map((id) => id.trim())
    .filter(Boolean)
  return [...new Set(ids)]
}

/** Keeps only well-formed skill entries, coercing fields to strings. */
function sanitizeSkills(value) {
  if (!Array.isArray(value)) {
    return []
  }
  return value
    .filter((skill) => skill && typeof skill === 'object')
    .map((skill) => ({
      id: String(skill.id ?? ''),
      name: String(skill.name ?? ''),
      description: String(skill.description ?? ''),
      path: String(skill.path ?? ''),
    }))
    .filter((skill) => skill.id && skill.name && skill.path)
}

function registerCanvasIpcHandlers(options = {}) {
  const repository = createCanvasRepository(options.database)
  const settings = createSettingsRepository(options.database)
  const skillsDir = options.skillsDir || ''
  // Contas do Claude com o ambiente do terminal de cada uma, para não repetir as skills delas.
  const claudeAccounts = options.claudeAccounts ?? (() => [])

  ipcMain.handle('canvas:list', () => {
    try {
      return { ok: true, nodes: repository.list() }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar o canvas.')
    }
  })

  ipcMain.handle('canvas:save', (_event, node) => {
    try {
      return { ok: true, node: repository.save(node) }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar o nó do canvas.')
    }
  })

  ipcMain.handle('canvas:delete', (_event, nodeId) => {
    try {
      const deleted = repository.delete(nodeId)
      options.onNodesRemoved?.()
      return { ok: true, deleted }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível excluir o nó do canvas.')
    }
  })

  ipcMain.handle('canvas:clear', async () => {
    try {
      const filesDeleted =
        typeof options.clearFiles === 'function' ? await options.clearFiles() : 0
      if (typeof options.revokeTextFiles === 'function') {
        options.revokeTextFiles()
      }
      const result = repository.clear()
      options.onNodesRemoved?.()
      return { ok: true, ...result, filesDeleted }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível limpar o canvas.')
    }
  })

  ipcMain.handle('canvas:export', async (_event, state = {}) => {
    try {
      const files =
        typeof options.exportFiles === 'function' ? await options.exportFiles() : []
      const nodes = Array.isArray(state.nodes) ? state.nodes : repository.list()
      // A saída dos terminais só viaja quando a pessoa pede (opção do menu).
      const terminalOutputs =
        state.includeTerminalOutput === true && typeof options.exportTerminalOutputs === 'function'
          ? await options.exportTerminalOutputs(nodes)
          : undefined
      const bundle = createCanvasBundle({
        nodes,
        edges: Array.isArray(state.edges) ? state.edges : repository.listEdges(),
        files,
        terminalOutputs,
      })
      return { ok: true, bundle }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível exportar o canvas.')
    }
  })

  ipcMain.handle('canvas:validate-import', (_event, content) => {
    try {
      const bundle = parseCanvasBundle(content)
      return {
        ok: true,
        nodeCount: bundle.nodes.length,
        edgeCount: bundle.edges.length,
        fileCount: bundle.files.length,
      }
    } catch (error) {
      return toErrorResult(error, 'Arquivo .fxcanvas invalido.')
    }
  })

  ipcMain.handle('canvas:import', async (_event, content) => {
    try {
      // Validate the entire package before replacing any current data.
      const bundle = parseCanvasBundle(content)
      const previousFiles =
        typeof options.exportFiles === 'function' ? await options.exportFiles() : []
      if (typeof options.replaceFiles === 'function') {
        try {
          await options.replaceFiles(bundle.files)
        } catch (error) {
          await restoreFiles(options.replaceFiles, previousFiles)
          throw error
        }
      }

      try {
        repository.replace(bundle.nodes, bundle.edges)
      } catch (error) {
        await restoreFiles(options.replaceFiles, previousFiles)
        throw error
      }

      // Depois do canvas já trocado e sem desfazê-lo: a saída é histórico de
      // leitura, e perdê-la não vale reverter os blocos que a pessoa importou.
      let terminalOutputsImported = 0
      if (bundle.terminalOutputs && typeof options.importTerminalOutputs === 'function') {
        try {
          await options.importTerminalOutputs(bundle.terminalOutputs)
          terminalOutputsImported = bundle.terminalOutputs.length
        } catch (error) {
          console.error('[felixo] não foi possível restaurar a saida dos terminais importados:', error)
        }
      }

      options.onNodesRemoved?.()
      return {
        ok: true,
        nodes: repository.list(),
        edges: repository.listEdges(),
        filesImported: bundle.files.length,
        terminalOutputsImported,
      }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível importar o canvas.')
    }
  })

  ipcMain.handle('canvas:list-edges', () => {
    try {
      return { ok: true, edges: repository.listEdges() }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar as conexões.')
    }
  })

  ipcMain.handle('canvas:save-edge', (_event, edge) => {
    try {
      return { ok: true, edge: repository.saveEdge(edge) }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar a conexão.')
    }
  })

  ipcMain.handle('canvas:delete-edge', (_event, edgeId) => {
    try {
      return { ok: true, deleted: repository.deleteEdge(edgeId) }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível excluir a conexão.')
    }
  })

  ipcMain.handle('canvas:get-file-link-prompt', () => {
    try {
      const value = settings.get(FILE_LINK_PROMPT_KEY)
      return { ok: true, prompt: typeof value === 'string' ? value : null }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar o prompt.')
    }
  })

  ipcMain.handle('canvas:set-file-link-prompt', (_event, prompt) => {
    try {
      // null = sem personalização (segue o padrão do app); o renderer lê como padrão.
      settings.set(FILE_LINK_PROMPT_KEY, prompt === null ? null : String(prompt ?? ''))
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar o prompt.')
    }
  })

  ipcMain.handle('canvas:get-file-bootstrap-prompt', () => {
    try {
      const value = settings.get(FILE_BOOTSTRAP_PROMPT_KEY)
      return { ok: true, prompt: typeof value === 'string' ? value : null }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar o prompt.')
    }
  })

  ipcMain.handle('canvas:set-file-bootstrap-prompt', (_event, prompt) => {
    try {
      // null = sem personalização (segue o padrão do app); o renderer lê como padrão.
      settings.set(FILE_BOOTSTRAP_PROMPT_KEY, prompt === null ? null : String(prompt ?? ''))
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar o prompt.')
    }
  })

  ipcMain.handle('canvas:get-quality-standard', () => {
    try {
      const prompt = settings.get(QUALITY_STANDARD_PROMPT_KEY)
      const enabled = settings.get(QUALITY_STANDARD_ENABLED_KEY)
      return {
        ok: true,
        prompt: typeof prompt === 'string' ? prompt : null,
        // Default ON when never set.
        enabled: enabled === null || enabled === undefined ? true : enabled === true,
        // Default OFF when never set: o Workflow só entra no contexto por escolha.
        workflowEnabled: settings.get(WORKFLOW_ENABLED_KEY) === true,
        workflowNotionEnabled: settings.get(WORKFLOW_NOTION_ENABLED_KEY) === true,
      }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar a configuração.')
    }
  })

  ipcMain.handle('canvas:set-quality-standard', (_event, params = {}) => {
    try {
      if (typeof params.prompt === 'string') {
        settings.set(QUALITY_STANDARD_PROMPT_KEY, params.prompt)
      }
      if (typeof params.enabled === 'boolean') {
        settings.set(QUALITY_STANDARD_ENABLED_KEY, params.enabled)
      }
      if (typeof params.workflowEnabled === 'boolean') {
        settings.set(WORKFLOW_ENABLED_KEY, params.workflowEnabled)
      }
      if (typeof params.workflowNotionEnabled === 'boolean') {
        settings.set(WORKFLOW_NOTION_ENABLED_KEY, params.workflowNotionEnabled)
      }
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar a configuração.')
    }
  })

  ipcMain.handle('canvas:list-available-skills', () => {
    try {
      const communityEnabled = settings.get(COMMUNITY_SKILLS_KEY) !== false
      const hiddenBuiltinIds = sanitizeSkillIds(settings.get(HIDDEN_SKILLS_KEY))
      const catalogOptions = {
        resolveBuiltinPath: (slug) => builtinSkillPath(skillsDir, slug),
        communityEnabled,
        hiddenBuiltinIds,
        extraSkills: skillsDir ? listarSkillsDoN8n(path.join(skillsDir, N8N_SKILLS_PASTA)) : [],
      }
      const skills = listAvailableSkills({
        ...catalogOptions,
        userSkills: sanitizeSkills(settings.get(SKILLS_KEY)),
      })
      // O painel precisa dos ids crus (grava a lista inteira de volta, inclusive
      // terceiros ocultos enquanto terceiros estao desligados) e das ocultas com
      // nome, para mostrar o que da para restaurar.
      return {
        ok: true,
        skills: marcarSkillsDaConta(skills, claudeAccounts()),
        communityEnabled,
        hiddenBuiltinIds,
        hiddenSkills: listHiddenSkills(catalogOptions),
      }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível listar as skills.')
    }
  })

  ipcMain.handle('canvas:set-skills-settings', (_event, params = {}) => {
    try {
      if (typeof params.communityEnabled === 'boolean') {
        settings.set(COMMUNITY_SKILLS_KEY, params.communityEnabled)
      }
      if (Array.isArray(params.hiddenBuiltinIds)) {
        settings.set(HIDDEN_SKILLS_KEY, sanitizeSkillIds(params.hiddenBuiltinIds))
      }
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar a configuração das skills.')
    }
  })

  ipcMain.handle('canvas:get-skills', () => {
    try {
      return { ok: true, skills: sanitizeSkills(settings.get(SKILLS_KEY)) }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível carregar as skills.')
    }
  })

  ipcMain.handle('canvas:set-skills', (_event, skills) => {
    try {
      const clean = sanitizeSkills(skills)
      settings.set(SKILLS_KEY, clean)
      return { ok: true, skills: clean }
    } catch (error) {
      return toErrorResult(error, 'Não foi possível salvar as skills.')
    }
  })
}

async function restoreFiles(replaceFiles, files) {
  if (typeof replaceFiles !== 'function') {
    return
  }
  try {
    await replaceFiles(files)
  } catch {
    // Preserve the original import failure.
  }
}

module.exports = {
  registerCanvasIpcHandlers,
}
