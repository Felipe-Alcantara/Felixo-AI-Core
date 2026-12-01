'use strict'

/**
 * Ferramentas que um preset de agente pode exigir. O preset só cita o id: o
 * comando, o argumento de versão e a instrução de instalação moram aqui, porque
 * um preset pode ter vindo de um arquivo de outra pessoa. Nenhum preset define
 * variável de ambiente.
 */

const { detectCli } = require('./cli-detector.cjs')

const MAX_CHECKS = 20

const ferramenta = (dados) => Object.freeze({ category: 'tool', versionFlag: '--version', ...dados })

const AGENT_TOOLS = Object.freeze({
  'notion-tasks': ferramenta({
    name: 'CLI do Notion (notion-tasks)',
    command: 'notion-tasks',
    windowsAliases: ['notion-tasks.exe', 'notion-tasks.cmd'],
    // A CLI não tem `--version`; a ajuda prova que ela abre.
    versionFlag: '--help',
    install: 'Instale pelo repositório https://github.com/Felipe-Alcantara/Automa-es-do-Notion.',
  }),
  git: ferramenta({ name: 'Git', command: 'git', windowsAliases: ['git.exe'], install: 'Baixe em https://git-scm.com/downloads.' }),
  gh: ferramenta({ name: 'GitHub CLI (gh)', command: 'gh', windowsAliases: ['gh.exe'], install: 'Baixe em https://cli.github.com.' }),
  node: ferramenta({ name: 'Node.js', command: 'node', windowsAliases: ['node.exe'], minVersion: '20', install: 'Baixe em https://nodejs.org.' }),
  python: ferramenta({
    name: 'Python',
    command: process.platform === 'win32' ? 'python' : 'python3',
    windowsAliases: ['python.exe', 'py.exe'],
    minVersion: '3.10',
    install: 'Baixe em https://www.python.org/downloads.',
  }),
  ffmpeg: ferramenta({ name: 'FFmpeg', command: 'ffmpeg', windowsAliases: ['ffmpeg.exe'], versionFlag: '-version', install: 'Baixe em https://ffmpeg.org/download.html.' }),
})

function listAgentTools() {
  return Object.entries(AGENT_TOOLS).map(([id, tool]) => ({ id, name: tool.name }))
}

function olderThan(version, minimum) {
  const parts = (value) => String(value).split('.').map((part) => Number.parseInt(part, 10) || 0)
  const [a, b] = [parts(version), parts(minimum)]
  for (let i = 0; i < b.length; i += 1) {
    if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) < b[i]
  }
  return false
}

async function checkOne(id, { detect, registry, env }) {
  if (id.startsWith('mcp:')) {
    const server = registry?.list().find((item) => item.id === id.slice(4))
    if (!server) return { id, ok: false, name: `MCP ${id.slice(4)}`, message: 'Não está cadastrado em Configurações → MCPs dos agentes.' }
    const missing = server.segredos.filter((name) => !server.segredosConfigurados.includes(name))
    const name = `MCP ${server.nome}`
    return missing.length > 0 ? { id, ok: false, name, message: `Falta preencher a senha ou chave: ${missing.join(', ')}.` } : { id, ok: true, name, message: '' }
  }
  if (!Object.hasOwn(AGENT_TOOLS, id)) return { id, ok: false, name: id, message: 'Esta versão do Felixo não conhece essa ferramenta; atualize o app.' }
  const tool = AGENT_TOOLS[id]
  const found = await detect(tool, env)
  if (!found.detected) return { id, ok: false, name: tool.name, message: `O programa não foi encontrado neste computador. ${tool.install}` }
  if (tool.minVersion && found.version && olderThan(found.version, tool.minVersion)) {
    return { id, ok: false, name: tool.name, message: `A versão ${found.version} é antiga; é preciso a ${tool.minVersion} ou mais nova. ${tool.install}` }
  }
  return { id, ok: true, name: tool.name, message: '' }
}

async function checkAgentTools(ids, { detect = detectCli, registry = null, env } = {}) {
  return Promise.all(ids.slice(0, MAX_CHECKS).map((id) => checkOne(id, { detect, registry, env })))
}

function registerAgentToolsIpcHandlers({ ipcMain = require('electron').ipcMain, registry = null, detect = detectCli, getEnv = () => process.env } = {}) {
  ipcMain.handle('agent-tools:list', async () => ({ ok: true, tools: listAgentTools() }))
  ipcMain.handle('agent-tools:check', async (_event, ids) => {
    if (!Array.isArray(ids)) return { ok: false, message: 'Lista de ferramentas inválida.' }
    try {
      return { ok: true, results: await checkAgentTools(ids.filter((id) => typeof id === 'string'), { detect, registry, env: getEnv() }) }
    } catch {
      return { ok: false, message: 'Não foi possível conferir as ferramentas.' }
    }
  })
}

module.exports = { AGENT_TOOLS, checkAgentTools, listAgentTools, registerAgentToolsIpcHandlers }
