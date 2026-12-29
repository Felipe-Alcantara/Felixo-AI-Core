/**
 * @module app-paths
 * Central path resolver for Felixo AI Core.
 *
 * Resolves all user-data, config, cache, logs, temp and internal asset paths
 * in a cross-platform way, adapting to both development and packaged modes.
 *
 * Usage:
 *   const { getAppPaths } = require('./app-paths.cjs')
 *   const paths = getAppPaths()
 *   paths.userData   // ~/.config/felixo-ai-core (Linux)
 *   paths.logs       // ~/.config/felixo-ai-core/logs (Linux)
 *   paths.config     // ~/.config/felixo-ai-core/config (Linux)
 *   paths.cache      // ~/.cache/felixo-ai-core (Linux)
 *   paths.temp       // /tmp/felixo-ai-core (Linux)
 *   paths.assets     // <app>/public (dev) or <app>/dist (packaged)
 */

const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const platform = require('./platform/index.cjs')

const APP_NAME = 'felixo-ai-core'
/** Environment override used by the standalone agent command shim. */
const USER_DATA_ENV_KEY = 'FELIXO_USER_DATA_DIR'

/**
 * Try to load Electron app. Returns null in non-Electron environments (tests).
 * @returns {{ isPackaged: boolean, getPath: (name: string) => string } | null}
 */
function tryLoadElectronApp() {
  // Fora do Electron o `require` pega o pacote do npm: não há `app` e, sem o binário, ele
  // baixa um dentro do node_modules (que outras worktrees podem estar usando).
  if (!process.versions.electron) return null
  try {
    return require('electron').app
  } catch {
    return null
  }
}

/**
 * Resolve all application paths based on the current platform and mode.
 *
 * @param {object} [options] - Optional overrides for testing.
 * @param {object} [options.electronApp] - Electron app object override.
 * @param {Record<string, string>} [options.environment] - Environment override.
 * @param {string} [options.platformName] - Platform override for tests.
 * @param {string} [options.homeDir] - Home directory override for tests.
 * @returns {{
 *   userData: string,
 *   config: string,
 *   logs: string,
 *   cache: string,
 *   temp: string,
 *   database: string,
 *   exports: string,
 *   notes: string,
 *   reports: string,
 *   canvasFiles: string,
 *   contextFiles: string,
 *   agentRequests: string,
 *   agentReviews: string,
 *   agentActions: string,
 *   bin: string,
 *   skills: string,
 *   assets: string,
 *   appRoot: string,
 *   isPackaged: boolean,
 *   platform: string,
 * }}
 */
function getAppPaths(options = {}) {
  const electronApp = options.electronApp || tryLoadElectronApp()
  const environment = options.environment || process.env
  const isPackaged = electronApp?.isPackaged ?? false
  const runtimePlatform = options.platformName || process.platform
  // Tests and release smoke checks can resolve a target platform while they
  // execute on another host. Use the target platform's path semantics for
  // every path derived from userData; otherwise a Windows runner would turn
  // a simulated macOS `/Users/...` profile into `\\Users\\...`.
  const platformPath = runtimePlatform === 'win32' ? path.win32 : path.posix

  // `ELECTRON_RUN_AS_NODE=1` deliberately makes `require('electron').app`
  // unavailable in the `felixo` shim. The main process passes this path to the
  // shim so the standalone command still uses the exact same profile on every
  // OS, instead of guessing from the shell's home directory.
  const overriddenUserData =
    typeof environment[USER_DATA_ENV_KEY] === 'string'
      ? environment[USER_DATA_ENV_KEY].trim()
      : ''
  const userData = electronApp
    ? electronApp.getPath('userData')
    : overriddenUserData || resolveDefaultUserData({
        platformName: runtimePlatform,
        homeDir: options.homeDir || os.homedir(),
        environment,
      })

  // Perfil isolado leva os logs junto: no macOS o `logs` do Electron é ~/Library/Logs, fora dele.
  const profileLogs = platformPath.join(userData, 'logs')
  const logs = overriddenUserData ? profileLogs : safeGetPath(electronApp, 'logs', profileLogs)
  const cache = safeGetPath(
    electronApp,
    'sessionData',
    platformPath.join(getCacheBase(), APP_NAME),
  )
  const temp = platformPath.join(os.tmpdir(), APP_NAME)

  const config = platformPath.join(userData, 'config')
  const database = platformPath.join(userData, 'database')
  const exports = platformPath.join(userData, 'exports')
  const notes = platformPath.join(userData, 'notes')
  const reports = platformPath.join(userData, 'reports')
  // Shared markdown files that canvas file-blocks render and agents edit.
  const canvasFiles = platformPath.join(userData, 'canvas-files')
  // Short-lived, read-only payloads delivered to agent terminals. This is a
  // separate channel from canvas-files, whose Markdown files are live and
  // intentionally editable scratchpads.
  const contextFiles = platformPath.join(userData, 'context-deliveries')
  // Skill library shipped with the app, materialized here so the agent can
  // read it and the person can edit it without rebuilding anything.
  const skills = platformPath.join(userData, 'skills')
  // Pedidos que um agente deixa para o app executar depois da confirmação da
  // pessoa. É um canal deliberadamente burro — arquivo numa pasta — porque o
  // agente só precisa PEDIR; quem escreve no disco continua sendo o app, com
  // um clique humano no meio.
  const agentRequests = platformPath.join(userData, 'agent-requests')
  // Revisões produtor × checador (`felixo revisao`): resultado retido até a aprovação.
  const agentReviews = platformPath.join(userData, 'agent-reviews')
  // Registro de ações dos agentes, um JSON por linha (agent-action-log.cjs).
  const agentActions = platformPath.join(userData, 'agent-actions')
  // Onde mora o comando `felixo` exposto no PATH dos terminais do canvas.
  const bin = platformPath.join(userData, 'bin')

  const appRoot = path.join(__dirname, '..')
  const assets = isPackaged
    ? path.join(appRoot, '..', 'dist')
    : path.join(appRoot, '..', 'public')

  return {
    userData,
    config,
    logs,
    cache,
    temp,
    database,
    exports,
    notes,
    reports,
    canvasFiles,
    contextFiles,
    skills,
    agentRequests,
    agentReviews,
    agentActions,
    bin,
    assets,
    appRoot,
    isPackaged,
    platform: runtimePlatform,
  }
}

/**
 * Resolve the native user-data base used when Electron is unavailable.
 *
 * The standalone `felixo` shim runs with Electron disabled. Falling back to a
 * Linux-only `~/.config` path there made a context created on macOS or Windows
 * look like it belonged to another machine/profile. Keep this resolver pure so
 * the three layouts can be tested without pretending that the host OS changed.
 *
 * @param {object} [options]
 * @param {string} [options.platformName]
 * @param {string} [options.homeDir]
 * @param {Record<string, string>} [options.environment]
 * @returns {string}
 */
function resolveDefaultUserData({
  platformName = process.platform,
  homeDir = os.homedir(),
  environment = process.env,
} = {}) {
  const configured = (name) => {
    const value = environment?.[name]
    return typeof value === 'string' ? value.trim() : ''
  }

  if (platformName === 'win32') {
    const appData = configured('APPDATA')
    return path.win32.join(appData || path.win32.join(homeDir, 'AppData', 'Roaming'), APP_NAME)
  }

  if (platformName === 'darwin') {
    return path.posix.join(homeDir, 'Library', 'Application Support', APP_NAME)
  }

  const configHome = configured('XDG_CONFIG_HOME') || path.posix.join(homeDir, '.config')
  return path.posix.join(configHome, APP_NAME)
}

/**
 * Decide se o processo em modo desenvolvimento (`npm run dev`) deve usar uma
 * pasta de `userData` própria, separada da que o app instalado usa.
 *
 * O Electron calcula `app.getPath('userData')` só a partir de `app.name` (o
 * `name` do `package.json`), sem olhar `isPackaged` — então, sem isto,
 * `npm run dev` e o app instalado apontam para o MESMO `felixo.sqlite` e o
 * mesmo estado de canvas. Quem usa o app instalado para programar o próprio
 * app (um agente testando uma mudança do código-fonte clonado com
 * `npm run dev` enquanto a instalação continua aberta) via dois processos do
 * Electron vivos ao mesmo tempo escrevendo no mesmo banco — a instância
 * instalada passa a se comportar como a de desenvolvimento porque, em boa
 * parte, está mesmo operando sobre o estado que a outra também mexe.
 *
 * `FELIXO_USER_DATA_DIR` continua valendo por cima disto — o mesmo override
 * que o smoke test de release e o comando `felixo` standalone já respeitam.
 *
 * @param {object} options
 * @param {boolean} options.isPackaged - `app.isPackaged` do processo atual.
 * @param {boolean} [options.isReleaseSmoke] - Já tem isolamento próprio; não
 *   duplica a decisão aqui.
 * @param {string} options.defaultUserData - O que `app.getPath('userData')`
 *   devolveria sem nenhum override — a base para o sufixo `-dev`.
 * @param {Record<string, string>} [options.environment]
 * @returns {string | null} O caminho a passar para `app.setPath('userData',
 *   ...)`, ou `null` quando não há nada a fazer (app empacotado, smoke de
 *   release, ou já isolado por overriddenUserData explícito).
 */
function resolveDevUserDataOverride({
  isPackaged,
  isReleaseSmoke = false,
  defaultUserData,
  environment = process.env,
}) {
  if (isReleaseSmoke) {
    return null
  }

  // O override explícito vence ANTES da checagem de `isPackaged` — a
  // docstring desta função já prometia isso ("continua valendo por cima
  // disto"), mas o código voltava `null` cedo demais para o app empacotado
  // e nunca chegava a olhar `environment`. Bug real, medido ao vivo: `felixo
  // devtools launch --packaged` (que pede exatamente este isolamento)
  // conectava ao perfil REAL de quem roda o comando, porque não havia
  // caminho nenhum para o override chegar ao app empacotado.
  const overridden =
    typeof environment[USER_DATA_ENV_KEY] === 'string' ? environment[USER_DATA_ENV_KEY].trim() : ''
  if (overridden) {
    return overridden
  }

  if (isPackaged) {
    return null
  }

  if (typeof defaultUserData !== 'string' || !defaultUserData) {
    throw new Error('resolveDevUserDataOverride requer defaultUserData.')
  }

  return `${defaultUserData}-dev`
}

/**
 * Ensure a directory exists, creating it recursively if needed.
 * Safe to call on paths that already exist.
 *
 * @param {string} dirPath - Absolute path to ensure.
 * @returns {string} The same dirPath for chaining.
 */
function ensureDir(dirPath) {
  if (!dirPath || typeof dirPath !== 'string') {
    throw new Error('ensureDir requires a non-empty string path.')
  }

  fs.mkdirSync(dirPath, { recursive: true })
  return dirPath
}

/**
 * Initialize all user-data directories. Call once at app startup.
 *
 * @param {object} [options] - Optional overrides for testing.
 * @returns {ReturnType<typeof getAppPaths>}
 */
function initAppPaths(options = {}) {
  const paths = getAppPaths(options)

  ensureDir(paths.userData)
  ensureDir(paths.config)
  ensureDir(paths.logs)
  ensureDir(paths.cache)
  ensureDir(paths.database)
  ensureDir(paths.exports)
  ensureDir(paths.notes)
  ensureDir(paths.reports)
  ensureDir(paths.canvasFiles)
  ensureDir(paths.contextFiles)
  ensureDir(paths.skills)

  return paths
}

/**
 * Safely try to use app.getPath, falling back to a default.
 *
 * @param {object | null} electronApp - Electron app object.
 * @param {string} name - Electron path name.
 * @param {string} fallback - Fallback path.
 * @returns {string}
 */
function safeGetPath(electronApp, name, fallback) {
  if (!electronApp) return fallback

  try {
    return electronApp.getPath(name)
  } catch {
    return fallback
  }
}

/**
 * Get the platform-appropriate cache base directory.
 *
 * @returns {string}
 */
function getCacheBase() {
  return platform.getCacheBase()
}

module.exports = {
  APP_NAME,
  USER_DATA_ENV_KEY,
  ensureDir,
  getAppPaths,
  getCacheBase,
  initAppPaths,
  resolveDefaultUserData,
  resolveDevUserDataOverride,
}
