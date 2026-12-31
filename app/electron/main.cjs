// Com ELECTRON_RUN_AS_NODE o Electron vira um Node comum, sem janela e sem `app`: sem este aviso o erro é um
// TypeError que não diz o motivo. Só vale para o código-fonte: o pacote nesse modo nem carrega este arquivo.
if (process.env.ELECTRON_RUN_AS_NODE) {
  console.error('[felixo] O app não abre com ELECTRON_RUN_AS_NODE definida. Apague a variável neste terminal e abra de novo.')
  process.exit(1)
}

const {
  app,
  autoUpdater,
  BrowserWindow,
  desktopCapturer,
  dialog,
  Menu,
  ipcMain,
  nativeImage,
  net,
  powerMonitor,
  powerSaveBlocker,
  protocol,
  safeStorage,
  screen,
  session,
  shell,
  systemPreferences,
  Tray,
} = require('electron')
const path = require('node:path')
const fs = require('node:fs')
const vm = require('node:vm')
const { execFileSync } = require('node:child_process')
const { createMainWindow, criarPerguntaNativa } = require('./windows/main-window.cjs')
const { confirmarAtualizacao } = require('./windows/close-guard.cjs')
const { watchBoot } = require('./windows/boot-probe.cjs')
const { createMainWindowLifecycle } = require('./windows/main-window-lifecycle.cjs')
const { registerWindowThemeIpc } = require('./core/window-background.cjs')
const { appText, onAppLocaleChange, registerAppLocaleIpc } = require('./core/app-locale.cjs')
const { readCloseBehavior, registerCloseBehaviorIpc } = require('./core/close-behavior.cjs')
const { createAuxWindowManager } = require('./windows/aux-windows.cjs')
const { createTrayController, trayEnabled, trayIconVisible } = require('./windows/tray-controller.cjs')
const { applyWindowGuards } = require('./windows/window-guards.cjs')
const { registerWindowZoom } = require('./services/window-zoom-shortcuts.cjs')
const { registerFullScreenIpc } = require('./windows/full-screen.cjs')
const { instalarMenuDoApp } = require('./windows/app-menu.cjs')
const { registerDefaultTheme } = require('./windows/default-theme.cjs')
const { registerCliIpcHandlers } = require('./services/ipc-handlers.cjs')
const {
  registerOfficialCliAccountIpcHandlers,
} = require('./services/official-cli-account-ipc-handlers.cjs')
const { registerPtyIpcHandlers } = require('./services/pty-ipc-handlers.cjs')
const { createPtyCliHealthGate } = require('./services/pty-cli-health-gate.cjs')
const { PtyProcessManager, isClaudeCommandName } = require('./services/pty-process-manager.cjs')
const { createMcpRegistry } = require('./services/mcp/mcp-registry.cjs')
const { createMcpInjection } = require('./services/mcp/mcp-injection.cjs')
const { createPtyHostKeeper, registerPtyHostIpc } = require('./services/pty-host-keeper.cjs')
const { createPhoneSessions } = require('./services/phone-sessions/phone-sessions-service.cjs')
const { registerPhoneSessionsIpc } = require('./services/phone-sessions/phone-sessions-ipc.cjs')
const { resolveNativeClaude } = require('./services/cloud-session/cloud-session-executable.cjs')
const { getManagedCliLayout } = require('./core/managed-cli-paths.cjs')
const { createCanvasRepository } = require('./services/storage/canvas-repository.cjs')
const { createContinueAfterUpdate, registerContinueAfterUpdateIpc } = require('./core/continue-after-update.cjs')
const { acertarConversasNaAbertura } = require('./services/agent-session-follow.cjs')
const { registerAgentToolsIpcHandlers } = require('./core/agent-tools-catalog.cjs')
const { cliSyncTarget, createCliSync } = require('./services/mcp/cli-sync.cjs')
const { createMcpImport, listPlaces } = require('./services/mcp/mcp-import.cjs')
const { createMcpCodexLogin } = require('./services/mcp/mcp-codex-login.cjs')
const { createMcpClaudeStatus } = require('./services/mcp/mcp-claude-status.cjs')
const { createMcpCodexStatus } = require('./services/mcp/mcp-codex-status.cjs')
const { createMcpSaude } = require('./services/mcp/saude.cjs')
const { situacaoDoStorybook } = require('./services/mcp/storybook-mcp.cjs')
const { registerMcpIpcHandlers } = require('./services/mcp/mcp-ipc-handlers.cjs')
const { readGmailComEnvio, registerGoogleIpc } = require('./services/claude-google-connectors.cjs')
const { createGithubMcp } = require('./services/mcp/github-mcp.cjs')
const { createContext7Cota } = require('./services/mcp/context7-cota.cjs')
const { createBundledMcpCatalog } = require('./services/mcp/mcp-catalog-app.cjs')
const { createObsMcp } = require('./services/mcp/obs-mcp.cjs')
const { criarConsulta } = require('./services/domains/registro-br-rdap.cjs')
const { createMeusDominios } = require('./services/domains/meus-dominios.cjs')
const { registerDominiosIpcHandlers } = require('./services/domains/dominios-ipc-handlers.cjs')
const { createBlenderMcp } = require('./services/mcp/blender-mcp.cjs')
const { createYoutubeMcp } = require('./services/mcp/youtube-mcp.cjs')
const { createRemotionProjeto } = require('./services/mcp/remotion-projeto.cjs')
const { createNotionAgentEnv } = require('./services/notion-agent-env.cjs')
const { createCliAccountStore } = require('./services/cli-account-store.cjs')
const { createAccountChainRepository } = require('./services/storage/account-chain-repository.cjs')
const { createAgentUsageRepository } = require('./services/storage/agent-usage-repository.cjs')
const { acaoDaSessao, gravarAcao } = require('./services/agent-action-log.cjs')
const { createAgentSessionLogRepository } = require('./services/storage/agent-session-log-repository.cjs')
const { applyProfileEnv, getProfileDir, isClaudeRemoteControlAvailable, listPresentInheritedCredentialNames } = require('./services/cli-account-profiles.cjs')
const {
  createClaudeApiSessionManager,
} = require('./services/claude-api/claude-api-session-manager.cjs')
const { registerClaudeApiIpcHandlers } = require('./services/claude-api/claude-api-ipc-handlers.cjs')
const {
  listClaudeApiSessions,
  readClaudeApiTranscript,
} = require('./services/claude-api/claude-api-sessions.cjs')
const { createAccountChainRuntime } = require('./services/accounts/account-chain-runtime.cjs')
const { createAccountOutputWatcher } = require('./services/accounts/account-output-watcher.cjs')
const {
  registerAccountChainIpcHandlers,
} = require('./services/account-chain-ipc-handlers.cjs')
const {
  registerCliAccountIpcHandlers,
} = require('./services/cli-account-ipc-handlers.cjs')
const { registerOpeniaIpcHandlers } = require('./services/openia-service.cjs')
const { createCliPluginsService } = require('./services/cli-plugins-service.cjs')
const { registerCliPluginsIpcHandlers } = require('./services/cli-plugins-ipc-handlers.cjs')
const { runBufferedCommand } = require('./services/official-cli-service.cjs')
const { createGithubSessions } = require('./services/github-sessions.cjs')
const { createGithubLogin } = require('./services/github-login.cjs')
const { registerGithubSessionsIpcHandlers } = require('./services/github-sessions-ipc-handlers.cjs')
const { AGENT_TOOLS } = require('./core/agent-tools-catalog.cjs')
const { detectCli: detectGhCli, resolveCommandPath: resolveGhCommandPath } = require('./core/cli-detector.cjs')
const {
  createOpeniaImageService,
  readImageReceipt,
  registerOpeniaImageIpcHandlers,
} = require('./services/openia-image-service.cjs')
const {
  registerFileAttachmentIpcHandlers,
  saveGeneratedImage,
} = require('./services/file-attachments-ipc-handlers.cjs')
const {
  createAndroidDeviceService,
  registerAndroidDeviceIpcHandlers,
} = require('./services/android-device-service.cjs')
const { registerFileExportIpcHandlers } = require('./services/file-export-ipc-handlers.cjs')
const { registerQaLoggerIpcHandlers, logQaEvent, initQaDiskStore } = require('./services/qa-logger.cjs')
const { MIGRATION_PAGE_URL, registerAppProtocol, registerAppScheme } = require('./core/app-protocol.cjs')
const { registerEmbedFrameHeaders } = require('./services/embed-frame-headers.cjs')
const { rendererBuildPath } = require('./core/paths.cjs')
const { migrateFileOriginStorage } = require('./services/renderer-origin-migration.cjs')
const { createQaLogDiskStore } = require('./services/qa-log-disk-store.cjs')
const { registerProjectsIpcHandlers } = require('./services/projects-ipc-handlers.cjs')
const { registerNotesIpcHandlers } = require('./services/notes-ipc-handlers.cjs')
const { registerCanvasIpcHandlers } = require('./services/canvas-ipc-handlers.cjs')
const {
  getBundledSkillsDir,
  installBuiltinSkills,
} = require('./services/skills/skills-library.cjs')
const {
  registerCanvasFilesIpcHandlers,
} = require('./services/canvas-files-ipc-handlers.cjs')
const {
  registerContextFilesIpcHandlers,
} = require('./services/context-files-ipc-handlers.cjs')
const {
  registerTextFileIpcHandlers,
} = require('./services/text-file-ipc-handlers.cjs')
const { createGeneratedMediaWatcher } = require('./services/generated-media-watcher.cjs')
const { createOpeniaMcp } = require('./services/mcp/openia-mcp.cjs')
const {
  registerAutomationsIpcHandlers,
} = require('./services/automations-ipc-handlers.cjs')
const {
  createAgentScheduleService,
} = require('./services/agent-schedule-service.cjs')
const {
  registerAgentScheduleIpcHandlers,
} = require('./services/agent-schedule-ipc-handlers.cjs')
const { createApprovalWindowReminder } = require('./services/approval-window-reminder.cjs')
const { registerDesktopAttentionIpcHandlers } = require('./services/desktop-attention.cjs')
const { registerWindowDockIpcHandlers } = require('./services/window-dock/window-dock-ipc-handlers.cjs')
const {
  registerModelsIpcHandlers,
} = require('./services/models-ipc-handlers.cjs')
const {
  registerAgentModelsIpcHandlers,
} = require('./services/agent-models-ipc-handlers.cjs')
const {
  registerSystemDesignIpcHandlers,
} = require('./services/system-design-ipc-handlers.cjs')
const { registerChatHistoryIpcHandlers } = require('./services/chat-history-ipc-handlers.cjs')
const { registerGitIpcHandlers } = require('./services/git-ipc-handlers.cjs')
const { registerGitCloneIpcHandlers } = require('./services/git-clone-ipc-handlers.cjs')
const {
  registerFetchAllIpcHandlers,
} = require('./services/fetch-all-ipc-handlers.cjs')
const {
  registerSpeechIpcHandlers,
} = require('./services/speech/speech-ipc-handlers.cjs')
const {
  registerWebviewProfilesIpcHandlers,
} = require('./services/webview-profiles-ipc-handlers.cjs')
const {
  registerAgentPresetsIpcHandlers,
} = require('./services/agent-presets-ipc-handlers.cjs')
const { registerNotionIpcHandlers } = require('./services/notion-ipc-handlers.cjs')
const {
  registerAgentBrowserIpcHandlers,
} = require('./services/agent-browser-ipc-handlers.cjs')
const {
  registerAgentWebpageInspectIpcHandlers,
} = require('./services/agent-webpage-inspect-ipc-handlers.cjs')
const { createAgentPermissions } = require('./services/agent-permissions.cjs')
const { createAgentRequestFollowup } = require('./services/agent-request-followup.cjs')
const { registerAgentWebpageActIpcHandlers } = require('./services/agent-webpage-act-ipc-handlers.cjs')
const { registerGithubRequestIpcHandlers } = require('./services/github-request-ipc-handlers.cjs')
const {
  registerAgentCanvasReadIpcHandlers,
} = require('./services/agent-canvas-read-ipc-handlers.cjs')
const {
  registerAgentCanvasWriteIpcHandlers,
} = require('./services/agent-canvas-write-ipc-handlers.cjs')
const {
  registerAgentQuestionIpcHandlers,
} = require('./services/agent-question-ipc-handlers.cjs')
const { registerAgentReviewIpcHandlers } = require('./services/agent-review-ipc-handlers.cjs')
const {
  registerAgentLaunchIpcHandlers,
} = require('./services/agent-launch-ipc-handlers.cjs')
const { anotarScript, observarPagina: observarPaginaWeb } = require('./services/agent-webpage-log.cjs')
const { observarScripts } = require('./services/agent-userscripts.cjs')
const { registerAgentScriptIpcHandlers } = require('./services/agent-script-ipc-handlers.cjs')
const { createRoutineService } = require('./services/routines-service.cjs')
const { registerRoutineIpcHandlers } = require('./services/routines-ipc-handlers.cjs')
const { createSystemRecipeService } = require('./services/system-recipes/service.cjs')
const { registerSystemRecipeIpcHandlers } = require('./services/system-recipes-ipc-handlers.cjs')
const {
  instalarComandoDoAgente: installAgentCommand,
  caminhoDoComando,
} = require('./services/agent-command-install.cjs')
const { registerAutoUpdateHandlers } = require('./services/auto-updater.cjs')
const {
  registerCliAutoInstallHandlers,
} = require('./services/cli-auto-install.cjs')
const { isAutoInstallEnabled } = require('./services/cli-auto-install-plan.cjs')
const {
  createCliAutoInstallTimer,
  readCliAutoInstall,
  registerCliAutoInstallPreferenceIpc,
} = require('./core/cli-setup-preference.cjs')
const {
  registerOrchestratorSettingsIpcHandlers,
} = require('./services/orchestrator-settings-ipc-handlers.cjs')
const { registerOnboardingIpcHandlers } = require('./services/onboarding-ipc-handlers.cjs')
const { resolveOnboardingAutomation } = require('./core/onboarding-automation.cjs')
const { installIpcInvokeProbe } = require('./core/ipc-invoke-probe.cjs')
const { loadDevtoolsFakeCliPty } = require('./core/devtools-fake-cli-pty-guard.cjs')
const { loadDevtoolsFakeOpenia } = require('./core/devtools-fake-openia-guard.cjs')
const { registerDevtoolsMainEval } = require('./core/devtools-main-eval.cjs')
const { loadAutomationShellOpen } = require('./core/devtools-shell-open-guard.cjs')
const { loadAutomationProjectDialog } = require('./core/devtools-project-folder-guard.cjs')
const { loadAutomationSaveDialog } = require('./core/devtools-save-file-guard.cjs')
const { createAgentUsageService } = require('./services/agent-usage-service.cjs')
const { readLocalIdentity } = require('./services/agent-usage-local-probes.cjs')
const { queryClaudeUsage } = require('./services/claude-usage-query.cjs')
const {
  consumeCodexRateLimitReset,
  queryCodexRateLimits,
} = require('./services/codex-account-rate-limits.cjs')
const { queryCodexStatus } = require('./services/codex-status-query.cjs')
const {
  registerAgentUsageIpcHandlers,
} = require('./services/agent-usage-ipc-handlers.cjs')
const {
  createClaudeStatuslineService,
} = require('./services/claude-statusline-service.cjs')
const { listExternalClaudeSessions } = require('./services/claude-external-sessions.cjs')
const { createClaudeTerminalDefaults } = require('./services/claude-terminal-defaults.cjs')
const {
  registerClaudeTerminalDefaultsIpcHandlers,
} = require('./services/claude-terminal-defaults-ipc-handlers.cjs')
const {
  createCloudSessionService,
  describeCloudSessionEvent,
} = require('./services/cloud-session/cloud-session-service.cjs')
const { registerCloudSessionIpcHandlers } = require('./services/cloud-session-ipc-handlers.cjs')
const { createAccountCliEnv, createCliEnv } = require('./services/cli-process-manager.cjs')
const { createStorageDatabase } = require('./services/storage/sqlite-database.cjs')
const { createSettingsRepository } = require('./services/storage/settings-repository.cjs')
const { createTerminalLogStore } = require('./services/terminal-log-store.cjs')
const {
  createPtyOutputArchive,
  exportCanvasTerminalOutputs,
  importCanvasTerminalOutputs,
} = require('./services/pty-output-archive.cjs')
const { initAppPaths, resolveDevUserDataOverride } = require('./core/app-paths.cjs')
const { shouldQuitWhenAllWindowsClosed } = require('./core/app-lifecycle.cjs')
const { holdQuitForInstalls } = require('./core/active-installs.cjs')
const { holdQuitForShells } = require('./services/node-pty-windows-kill.cjs')
const { isReleaseSmokeProcess } = require('./core/release-smoke-mode.cjs')
const { createSecretVault } = require('./services/secret-vault.cjs')
const { aquecerCofres } = require('./core/encrypted-file.cjs')
const { createVaultMirror, resumoDoCofre } = require('./services/vault-mirror.cjs')
const { claimSingleInstance, fileFromArgv } = require('./core/single-instance.cjs')
const { OPENABLE_EXTENSIONS, isOpenableFile, readOpenedFile } = require('./core/opened-file.cjs')
const { abrirInstalacaoNova, concluirMudancaDePasta } = require('./core/mudanca-de-pasta.cjs')
const { wantsQuickQuestion, ensureQuickQuestionFolder } = require('./core/quick-question.cjs')
const {
  persistGraphicsMode,
  readPersistedGraphicsMode,
  resolveGraphicsProfile,
  shouldUseSoftwareRendering,
} = require('./core/graphics-mode.cjs')
const {
  clearGraphicsRecommendation,
  createGpuCrashRecorder,
  dismissGraphicsRecommendation,
  evaluateGpuAfterReady,
  readGraphicsRecommendation,
} = require('./core/graphics-recommendation.cjs')
const { startGpuPreference } = require('./core/gpu-launch.cjs')
const { getNodeExecutable } = require('./core/node-runtime.cjs')
const { createGpuInfoWatcher } = require('./core/gpu-info-watcher.cjs')
const { createGpuPreferenceSession } = require('./services/gpu-preference-session.cjs')
const { registerAppRelaunchIpcHandlers } = require('./services/app-relaunch-ipc-handlers.cjs')
const { registerN8nIpcHandlers } = require('./services/n8n/n8n-ipc-handlers.cjs')
const { describeHardwareProfile } = require('./core/hardware-profile.cjs')
const { getAutoStartStatus, refreshLinuxAutostart, setAutoStartEnabled } = require('./core/autostart.cjs')
const { detectAllClis, formatDetectionSummary } = require('./core/cli-detector.cjs')
const { createAgentCliVersions, detectAgentCliVersion } = require('./services/agent-cli-versions.cjs')
const platform = require('./core/platform/index.cjs')
const { runPackagedReleaseSmoke } = require('./release-smoke.cjs')
const { obterCofreNativo } = require('./core/native-loader.cjs')
const { registerGlobalErrorHandlers, wrapIpcHandleWithLogging } = require('./services/global-error-handlers.cjs')
const { registerSessionSecurity } = require('./services/session-security.cjs')
const { guardIpcSender } = require('./services/ipc-sender-guard.cjs')
const { createSitePermissionBroker } = require('./services/webview-site-permissions.cjs')
const { createDownloadDialogs, handleDownload } = require('./services/download-guard.cjs')
const { createWebviewSitePermissionsRepository } = require('./services/storage/webview-site-permissions-repository.cjs')
const {
  observeUnansweredPermissions,
  registerWebviewSitePermissionsIpcHandlers,
} = require('./services/webview-site-permissions-ipc-handlers.cjs')
const { registerWebviewHistoryIpcHandlers } = require('./services/webview-history.cjs')
const { startPerformanceRecovery } = require('./services/performance-recovery.cjs')

// O mais cedo possível — antes de qualquer `ipcMain.handle` de outro módulo
// registrar, e antes de `app.whenReady()`. Task "Observabilidade": nenhum
// destes quatro era tratado, então a maioria dos travamentos relatados não
// deixava rastro. `logQaEvent` já funciona neste ponto (o buffer em memória
// do módulo existe desde o `require`); só a persistência em disco depende de
// `appPaths`, ligada depois dentro de `whenReady` (ver `initQaDiskStore`).
registerGlobalErrorHandlers({ log: logQaEvent, processObj: process, electronApp: app })
wrapIpcHandleWithLogging(ipcMain, logQaEvent)
// Antes de qualquer sessão existir: a permissão `openExternal` de toda sessão
// (padrão e partições do navegador interno) passa pela política de URL, e as
// outras permissões de um site (bloco Página Web) perguntam à pessoa. O broker
// nasce depois do banco; até lá, pedido de site é negado.
let webviewSitePermissions = null
registerSessionSecurity(app, session, console, {
  getSitePermissions: () => webviewSitePermissions,
  // Todo download: diálogo de salvar em Downloads; programa ou script confirma
  // antes, com a origem; o registro leva só host, nome, tamanho e resultado.
  onDownload: (item) => {
    void handleDownload({
      item,
      dialogs: createDownloadDialogs({ dialog, getParentWindow: () => mainWindowLifecycle.current(), env: process.env, devtoolsPort }),
      downloadsDir: app.getPath('downloads'),
      tempDir: path.join(app.getPath('temp'), 'felixo-downloads'),
      log: (entry) => logQaEvent({ level: 'info', scope: 'download', message: entry.result, details: entry }),
    })
  },
})
// Popup de um bloco: a pergunta de permissão aparece no bloco que o abriu.
const linkWebviewPopup = (child, parent) => webviewSitePermissions?.linkPopup(child, parent)

const mainWindowLifecycle = createMainWindowLifecycle()
// Antes do primeiro canal: todo IPC registrado daqui em diante só atende a janela principal.
guardIpcSender(ipcMain, mainWindowLifecycle.current, logQaEvent)
let auxWindows = null
let trayController = null
let ptyHandlers = null
let agentKeeper = null
let agentSessionLog = null
let openiaImageService = null
let openiaMcp = null
let mcpCatalog = null
let remotionProjeto = null
let mcpCodexLogin = null
let mcpSaude = null
let githubLogin = null
let canvasFilesHandlers = null
let contextFilesHandlers = null
let textFileHandlers = null
let storageDatabase = null
let settingsRepository = null
let continueAfterUpdate = null
let agentScheduleService = null
let approvalWindowReminder = null
let terminalLogStore = null
let ptyOutputArchive = null
let cliAutoInstall = null
let agentUsageWatching = null
let cloudSessionService = null
let phoneSessions = null
let claudeApiSessions = null
let notionHandlers = null
let agentBrowserWatching = null
let agentWebpageInspectWatching = null
let agentWebpageActWatching = null
let githubRequestWatching = null
let agentRequestFollowup = null
let agentCanvasReadWatching = null
let agentCanvasWriteWatching = null
let agentQuestionWatching = null
let agentReviewWatching = null
let agentLaunchWatching = null
let agentScriptWatching = null
let routineWatching = null
let systemRecipeWatching = null
let stopAccountChainSweeper = null

// Espera o renderer pedir com `file:get-pending`. Na primeira abertura o Windows e
// o Linux entregam o arquivo no `argv`; o macOS, no evento `open-file`.
let pendingFilePath = fileFromArgv(process.argv, process.cwd(), OPENABLE_EXTENSIONS)
// `--pergunta` chegou antes de a janela carregar: o renderer pede com `quick-question:get-pending`.
let pendingQuickQuestion = wantsQuickQuestion(process.argv)
// Em apps empacotados no Windows, switches desconhecidos podem ser consumidos
// pelo bootstrap do Chromium e não chegar a `process.argv`. O runner mantém o
// argumento para compatibilidade e usa esta flag de ambiente como sinal
// autoritativo, antes de qualquer acesso ao perfil normal da pessoa.
const isReleaseSmoke = isReleaseSmokeProcess()
// O renderer empacotado carrega por app://felixo, não file:// (core/app-protocol.cjs).
// O esquema precisa existir antes do `ready`, inclusive no modo de smoke.
registerAppScheme(protocol)
const devtoolsPort = Number.parseInt(process.env.FELIXO_DEVTOOLS_PORT ?? '', 10)
// Cópia dos segredos no Gerenciador de Credenciais (vault-mirror.cjs). Só no app instalado do Windows: macOS e Linux
// esperam a medição do R4, e desenvolvimento e testes não podem mexer no chaveiro da pessoa (o prefixo é um só).
const copiaLigada = () => app.isPackaged && process.platform === 'win32' && !isReleaseSmoke && !(devtoolsPort > 0)
let cofreDaCopia = null
let espelhoDoCofre = null
const cofreDoSistema = () => (cofreDaCopia ??= createSecretVault({ userData: app.getPath('userData'), safeStorage }))
// Com a cópia ligada, o ditado usa a chave dentro do Rust e o JS não a decifra (speech-settings-store.cjs).
const addonDoDitado = () => (copiaLigada() ? obterCofreNativo().addon : null)
function copiaNoCofre(area) {
  if (!copiaLigada()) return undefined
  return (antes, depois) => {
    espelhoDoCofre ??= createVaultMirror({
      vault: cofreDoSistema(),
      log: (mensagem) => console.warn(`[felixo] ${mensagem}`),
    })
    return espelhoDoCofre.apply(area, antes, depois)
  }
}

// Sonda de invocações IPC, só na instância de automação e antes de qualquer
// módulo registrar canais: o smoke do tutorial prova com ela que percorrer o
// tour não chama PTY, CLI, rede nem crédito. O app normal nunca a instala.
const ipcProbe =
  Number.isInteger(devtoolsPort) && devtoolsPort > 0 && devtoolsPort <= 65535
    ? installIpcInvokeProbe(ipcMain)
    : null

// PTY roteirizado no lugar do node-pty, só na instância de automação que pediu
// (FELIXO_DEVTOOLS_FAKE_CLI_PTY=1, mesma guarda do hardware:get-profile): o
// smoke da cadeia de contas passa pelo onData real do main sem abrir CLI
// nenhuma. O app normal recebe null aqui e nunca carrega o módulo.
const devtoolsFakeCliPty = loadDevtoolsFakeCliPty({ env: process.env, devtoolsPort })

// Openia roteirizado (catálogo, preço, geração, versão e instalação) para o smoke do popover "Gerar imagem", só na
// instância de automação que pediu (FELIXO_DEVTOOLS_FAKE_OPENIA=1). O app normal recebe null: nada vai à OpenRouter
// por engano e o módulo nunca é carregado.
const devtoolsFakeOpenia = loadDevtoolsFakeOpenia({ env: process.env, devtoolsPort })

// `shell.openExternal` que sempre falha, só na instância de automação que
// pediu (FELIXO_DEVTOOLS_SHELL_OPEN=falha): o smoke prova o aviso de "não foi
// possível abrir no navegador" sem abrir navegador nenhum. O app normal
// recebe null e usa o shell do Electron.
const automationShell = loadAutomationShellOpen({ env: process.env, devtoolsPort })

// Seletor de pasta dos projetos que "escolhe" a pasta combinada (FELIXO_DEVTOOLS_PROJECT_FOLDER), só na instância de
// automação que pediu: o smoke dos painéis precisa de um projeto real e o seletor nativo não é acionável por teste.
const automationProjectDialog = loadAutomationProjectDialog({ env: process.env, devtoolsPort })
// "Salvar como" do export do canvas que grava no arquivo combinado (FELIXO_DEVTOOLS_SAVE_FILE), só na automação que pediu.
const automationSaveDialog = loadAutomationSaveDialog({ env: process.env, devtoolsPort })

// O Chromium só aceita a porta de depuração antes de ficar pronto. A flag é
// exclusiva da instância que o `felixo devtools` criou; o app normal não abre
// nenhuma porta adicional.
if (Number.isInteger(devtoolsPort) && devtoolsPort > 0 && devtoolsPort <= 65535) {
  app.commandLine.appendSwitch('remote-debugging-port', String(devtoolsPort))
  // Medido no CI (runs 34827616284/34828636528): sob Xvfb em runner Linux do
  // GitHub Actions (contêiner sem CAP_SYS_ADMIN), o Chromium nunca chega a
  // abrir a porta CDP — o sandbox de SO do próprio Chromium exige o helper
  // SUID, que o contêiner não concede. Os outros scripts de benchmark que já
  // abrem Electron no mesmo CI (terminal-scrollback-benchmark.cjs,
  // bundle-load-benchmark.cjs) evitam o problema abrindo BrowserWindows
  // próprias com `sandbox: false` em vez de subir o app inteiro; a instância
  // de automação do DevTools sobe o `main.cjs` real, então o switch precisa
  // vir daqui. Exclusivo desta instância — o app normal do usuário nunca
  // recebe FELIXO_DEVTOOLS_PORT e mantém o sandbox do Chromium ativo.
  app.commandLine.appendSwitch('no-sandbox')
  // ATENÇÃO: este switch chega TARDE no Linux, onde o zygote já subiu antes deste arquivo. Por isso
  // `felixo devtools launch` também passa `--no-sandbox` na linha de comando. Sem ela:
  // - sandbox indisponível (runner Ubuntu): o Electron aborta na checagem do SUID e o CDP nunca abre;
  // - sandbox funcionando, Electron 41 a 44: o renderer nasce preso no zygote, mas recebe daqui `--no-sandbox`,
  //   abre /dev/shm direto em vez de pedir ao navegador e morre ("Unable to access /dev/shm"). A porta
  //   segue aberta com a página muda, e todo `connectOverCDP` estoura em 30 s. Era o travamento de
  //   14/09/2026, com qualquer playwright-core (rodadas 52721296804 e 52723746734). No 45 não morre mais.
}

if (isReleaseSmoke && process.env.FELIXO_RELEASE_SMOKE_USER_DATA) {
  app.setPath('userData', process.env.FELIXO_RELEASE_SMOKE_USER_DATA)
}

// Sem isto, `npm run dev` e o app instalado escrevem no mesmo `felixo.sqlite`
// — ver o porquê em `resolveDevUserDataOverride`.
const devUserDataOverride = resolveDevUserDataOverride({
  isPackaged: app.isPackaged,
  isReleaseSmoke,
  defaultUserData: app.getPath('userData'),
})
if (devUserDataOverride) {
  app.setPath('userData', devUserDataOverride)
}

const createAppRoutineService = (configDir) =>
  createRoutineService({
    configDir,
    isPackaged: app.isPackaged,
    openPath: (target) => shell.openPath(target),
    ajustes: createSystemRecipeService({ userData: app.getPath('userData') }),
  })

// `--rotina=<id>`: o agendador do sistema chamou o app. Faz a ação e sai, sem janela, sem a trava de instância
// única (o app pode estar aberto), sem GPU e com os dados do Chromium numa pasta à parte.
const routineId = app.commandLine.getSwitchValue('rotina')
if (routineId) {
  app.disableHardwareAcceleration()
  app.dock?.hide()
  const sessionData = path.join(app.getPath('userData'), 'rotinas-sessao')
  fs.mkdirSync(sessionData, { recursive: true })
  app.setPath('sessionData', sessionData)
  app
    .whenReady()
    .then(() => createAppRoutineService(initAppPaths().config).run(routineId))
    .catch((error) => console.error('[felixo] rotina falhou:', error))
    .finally(() => app.quit())
  return
}

// O app saiu de %TEMP% e isto ainda é a pasta antiga (ícone fixado, "iniciar com o
// Windows"): abre a nova e encerra na hora, antes da trava que a nova vai pedir.
if (!isReleaseSmoke) abrirInstalacaoNova({ app })

// Uma instância por pasta de dados (`core/single-instance.cjs`): abrir de novo
// foca a janela que já existe e entrega a ela o `.fxcanvas` pedido. Vem logo depois
// do `userData` e antes da GPU e do marcador de sessão, que a segunda abertura
// não pode tocar. O release smoke usa a própria pasta e sai sozinho.
if (!isReleaseSmoke) {
  claimSingleInstance({
    app,
    onSecondInstance: ({ argv, workingDirectory }) => {
      const filePath = fileFromArgv(argv, workingDirectory, OPENABLE_EXTENSIONS)
      if (filePath) handleFileOpen(filePath)
      else if (wantsQuickQuestion(argv)) openQuickQuestion()
      else mainWindowLifecycle.focus()
    },
  })
}

// A aceleração precisa ser decidida antes de `app.whenReady()`. O modo padrão
// preserva o GPU; só o heurístico explícito de Windows com pouca memória ou a
// escolha manual de modo compatível ativa rasterização por software. DevTools
// continua seguro para captura de janela oculta, salvo pedido explícito de
// hardware no lançamento (ver `shouldUseSoftwareRendering`).
const graphicsProfile = resolveGraphicsProfile({
  userDataPath: app.getPath('userData'),
})
// Wayland: o atalho de voltar da janela encaixada na mesa só é global pelo portal do sistema.
if (process.platform === 'linux') {
  const features = app.commandLine.getSwitchValue('enable-features')
  app.commandLine.appendSwitch('enable-features', [features, 'GlobalShortcutsPortal'].filter(Boolean).join(','))
}
const useSoftwareRendering = shouldUseSoftwareRendering({
  devtoolsActive: Number.isInteger(devtoolsPort) && devtoolsPort > 0 && devtoolsPort <= 65535,
  graphicsProfile,
})
if (useSoftwareRendering) {
  app.commandLine.appendSwitch('disable-gpu')
}

// Placa de vídeo (Automático / Integrada / Dedicada), decidida aqui pelo mesmo
// motivo: o processo de GPU só lê a linha de comando quando é lançado. Um
// início anterior com a escolha que não terminou saudável volta para
// Automático antes de aplicar (ver `electron/core/gpu-start-guard.cjs`). Quando
// o plano pede um relançamento com o ambiente limpo e ele começa, o
// `app.exit(0)` lá dentro encerra este processo na hora (medido em 26/09/2026
// no Electron 41.10.7): nada abaixo roda, nem o whenReady.
const { gpuStart, gpuLaunch } = startGpuPreference({
  app,
  userDataPath: isReleaseSmoke ? '' : app.getPath('userData'),
  environment: process.env,
  softwareRendering: useSoftwareRendering,
  isDevelopment: Boolean(process.env.VITE_DEV_SERVER_URL),
})
const performanceRecovery = isReleaseSmoke ? null : startPerformanceRecovery({ userData: app.getPath('userData'), version: app.getVersion() })
// No smoke do pacote não há recuperação nem canais: a janela dele não é a principal.
if (performanceRecovery) {
  ipcMain.handle('performance-recovery:status', () => Boolean(performanceRecovery.needsRecovery()))
  ipcMain.handle('performance-recovery:acknowledge', () => {
    performanceRecovery.acknowledge()
  })
}
app.on('render-process-gone', (_event, contents, details) => {
  if (contents === mainWindowLifecycle.current()?.webContents && details?.reason !== 'clean-exit') performanceRecovery?.rendererCrashed()
})
app.on('will-quit', () => performanceRecovery?.close())
// Antes do whenReady, para não perder o primeiro `gpu-info-update`: só depois
// dele `app.getGPUFeatureStatus()` deixa de ser o padrão `disabled_software`.
const gpuInfoWatcher = createGpuInfoWatcher(app)

function graphicsStatus() {
  return {
    mode: graphicsProfile.mode,
    softwareRenderingActive: useSoftwareRendering,
    automatic: graphicsProfile.automatic,
    automaticLowEnd: graphicsProfile.automaticLowEnd,
    reason: graphicsProfile.reason,
    source: graphicsProfile.source,
    platform: graphicsProfile.platform,
    totalMemoryBytes: graphicsProfile.totalMemoryBytes,
    cpuCount: graphicsProfile.cpuCount,
    // Lido do disco a cada consulta: o `graphicsProfile` é de quando o app abriu e não vê o que foi salvo depois.
    persistedMode: readPersistedGraphicsMode(app.getPath('userData')),
    // Sugestão baseada em sinal real de GPU (detectada num boot anterior,
    // depois de app.whenReady() — não dá pra saber isso antes). Só uma
    // recomendação pendente de aceite; nunca é o modo já aplicado.
    recommendation: readGraphicsRecommendation(app.getPath('userData')),
  }
}

// Só avisa: o canvas carrega depois da janela, então o renderer pede o arquivo
// quando puder importar.
function handleFileOpen(filePath) {
  if (!isOpenableFile(filePath)) return
  pendingFilePath = filePath
  mainWindowLifecycle.current()?.webContents.send('file:opened')
  mainWindowLifecycle.focus()
}

/**
 * Traz a janela e abre a caixa "Perguntar". O pedido fica pendente até o canvas
 * buscá-lo: a janela pode estar fechada ou com o chat na tela, sem a caixa montada.
 */
function openQuickQuestion() {
  const existing = mainWindowLifecycle.current()
  pendingQuickQuestion = true
  mainWindowLifecycle.focus()
  existing?.webContents.send('quick-question:open')
}

// macOS: file opened via Finder or drag-and-drop
app.on('open-file', (event, filePath) => {
  event.preventDefault()
  handleFileOpen(filePath)
})

function resolveRuntimeAppVersion() {
  const developmentVersion = process.env.FELIXO_APP_VERSION?.trim()
  return !app.isPackaged && developmentVersion ? developmentVersion : app.getVersion()
}

// Cada bloco Página Web (webview) ganha o registro de console e navegação que o agente lê, com permissão, por `felixo browser logs`.
app.on('web-contents-created', (_event, contents) => {
  if (contents.getType() === 'webview') {
    observarPaginaWeb(contents)
    // "Tampermonkey nativo": os scripts que a pessoa aprovou rodam em toda página que casa com o @match.
    observarScripts(contents, anotarScript)
    observeUnansweredPermissions(contents, () => webviewSitePermissions)
  }
})

app.whenReady().then(async () => {
  // Antes do smoke: ele também abre o renderer por app://. A imagem local do
  // Markdown só é autorizada depois que os handlers de arquivo existem.
  registerAppProtocol({
    protocol,
    net,
    distDir: path.dirname(rendererBuildPath),
    authorizeLocalImage: (filePath) => {
      if (!textFileHandlers) throw new Error('Acesso a arquivos ainda não registrado.')
      return textFileHandlers.authorizeImageNear(filePath)
    },
    resolveMedia: (id) => textFileHandlers?.resolveMedia(id) ?? null,
  })

  // YouTube, Gist e Reddit recusam o frame partindo de app:// (ver o módulo).
  registerEmbedFrameHeaders(session.defaultSession.webRequest)

  // Cofre em Rust (R1): só tenta o addon e registra uma vez qual caminho está em uso
  // (addon ou reserva em JS). Nada usa o addon ainda; o app sobe sem ele.
  obterCofreNativo()

  if (isReleaseSmoke) {
    try {
      await runPackagedReleaseSmoke({ app })
      app.exit(0)
    } catch (error) {
      console.error('[felixo] release smoke falhou:', error)
      app.exit(1)
    }
    return
  }

  // Só agora (depois de whenReady) app.getGPUFeatureStatus() existe de
  // verdade. Não bloqueia o boot (sem await aqui) nem afeta a sessão
  // corrente — só persiste uma recomendação pra próxima abertura mostrar,
  // se houver sinal real de driver/GPU recusado pelo Chromium. Quando este
  // início trocou a placa de vídeo, uma GPU desligada é culpa da troca, e
  // quem responde é a volta automática para Automático, não o modo compatível.
  if (!gpuStart.guarded) {
    evaluateGpuAfterReady({
      userDataPath: app.getPath('userData'),
      getGPUFeatureStatus: () => app.getGPUFeatureStatus(),
      // No whenReady o status ainda é o padrão `disabled_software`: sem esta
      // espera, toda abertura podia recomendar o modo compatível à toa.
      waitForGpuInfo: () => gpuInfoWatcher.wait(),
      // E o primeiro evento não é o veredito: a GPU pode cair para software
      // logo depois (41 ms, medido), então os seguintes, numa janela curta,
      // também contam.
      onGpuInfoUpdate: (listener) => gpuInfoWatcher.onUpdate(listener),
      // Depois da janela, uma GPU que cai para software ainda grava a
      // recomendação, para a próxima abertura.
      keepWatching: true,
      alreadyUsingSoftwareRendering: useSoftwareRendering,
    }).catch(() => {})
    // Driver instável derruba o processo de GPU no meio do uso, não no boot:
    // a 2ª queda da sessão grava a recomendação (a sessão segue como está).
    if (!useSoftwareRendering) {
      const gpuCrashRecorder = createGpuCrashRecorder({ userDataPath: app.getPath('userData') })
      app.on('child-process-gone', (_event, details) => {
        try {
          gpuCrashRecorder.record(details)
        } catch (error) {
          console.error('[felixo] falha ao gravar a recomendação por queda da GPU:', error)
        }
      })
    }
  }

  const appPaths = initAppPaths()
  // Antes de qualquer outra coisa: sem isso, um crash no boot (ex.: banco
  // corrompido, path inválido) ficava só em memória e sumia no restart que a
  // própria falha ia forçar. Não bloqueia o boot no erro — log em disco é
  // melhor esforço (ver initQaDiskStore).
  initQaDiskStore(createQaLogDiskStore({ directory: path.join(appPaths.logs, 'qa') })).catch((error) => {
    console.error('[felixo] falha ao inicializar o QA log em disco:', error)
  })
  storageDatabase = createStorageDatabase({
    databaseDir: appPaths.database,
  })
  settingsRepository = createSettingsRepository(storageDatabase)
  continueAfterUpdate = createContinueAfterUpdate({ settingsRepository, version: app.getVersion() })
  // Antes da primeira janela: ela já nasce com o zoom gravado.
  registerWindowZoom({ ipcMain, settingsRepository })
  terminalLogStore = createTerminalLogStore({
    directory: path.join(appPaths.logs, 'terminal-output'),
  })
  // Saída dos terminais do canvas em disco, 14 dias (`pty-output-archive.cjs`).
  // A poda roda no boot, sem segurar a janela.
  ptyOutputArchive = createPtyOutputArchive({ directory: path.join(appPaths.userData, 'pty-output') })
  void ptyOutputArchive.prune().catch((error) => {
    console.error('[felixo] falha ao podar o arquivo da saída dos terminais:', error)
  })
  // Remover uma conta também a tira da cadeia (membro, espera e checagem).
  const accountChainRepository = createAccountChainRepository(storageDatabase)
  const agentUsageRepository = createAgentUsageRepository(storageDatabase)
  // Registro de uso por sessão de agente: só metadados, nunca o texto digitado. O que ficou
  // aberto da última execução (app fechado ou caído) é fechado como `app_closed`.
  agentSessionLog = createAgentSessionLogRepository(storageDatabase, {
    onEnd: (sessao) => gravarAcao(appPaths.agentActions, acaoDaSessao(sessao)),
  })
  try {
    agentSessionLog.closeOpen('app_closed')
  } catch (error) {
    console.error('[felixo] falha ao fechar o registro de sessões anterior:', error)
  }
  ipcMain.handle('agent-session-log:export', (_event, params = {}) => {
    try {
      const format = params.format === 'csv' ? 'csv' : 'json'
      const content = agentSessionLog.exportPeriod({ from: params.from, to: params.to, format })
      return { ok: true, content, format }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao exportar o registro.' }
    }
  })
  ipcMain.handle('agent-session-log:report', (_event, params = {}) => {
    try {
      const timeZone = typeof params.timeZone === 'string' ? params.timeZone : undefined
      const { report, markdown } = agentSessionLog.sessionReport({ from: params.from, to: params.to, timeZone })
      return { ok: true, report, markdown }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao gerar o relatório da sessão.' }
    }
  })
  ipcMain.handle('agent-session-log:daily-summary', (_event, params = {}) => {
    try {
      return { ok: true, summary: agentSessionLog.dailySummary({ from: params.from, to: params.to }) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao montar o resumo.' }
    }
  })
  // Troca antecipada por limiar: cada medição gravada avisa a cadeia, que nasce mais abaixo
  // (até lá, a referência é nula e nada é avisado). Fora do caminho da gravação: nunca a atrasa.
  let accountChainForUsage = null
  const saveUsageSample = agentUsageRepository.saveSample
  agentUsageRepository.saveSample = (sample) => {
    const saved = saveUsageSample(sample)
    const accountId = typeof sample?.accountId === 'string' ? sample.accountId : null
    if (accountId && accountChainForUsage) {
      setImmediate(() => {
        void accountChainForUsage?.service?.onUsageMeasured?.({ accountId })
      })
    }
    return saved
  }
  // Retenção das amostras de uso (200 por conta): a primeira poda depois da mudança tira dezenas
  // de milhares de linhas e compacta o banco. Síncrona e antes da janela, para não congelar a tela.
  try {
    const maintenance = agentUsageRepository.maintainSamples()
    if (maintenance.deleted > 0) {
      logQaEvent({
        level: 'info',
        scope: 'agent-usage:retencao',
        message: `${maintenance.deleted} amostras de uso antigas removidas${maintenance.vacuumed ? '; banco compactado' : ''}.`,
        details: maintenance,
      })
    }
  } catch (error) {
    logQaEvent({
      level: 'warn',
      scope: 'agent-usage:retencao',
      message: 'Não foi possível podar as amostras de uso antigas.',
      details: { message: error instanceof Error ? error.message : String(error) },
    })
  }
  const mergeAccountReferences = ({ canonicalId, duplicateIds }) => {
    let firstFailure = null
    try {
      accountChainRepository.mergeAccountIds({
        canonicalId,
        duplicateIds,
        nowIso: new Date().toISOString(),
      })
    } catch (error) {
      firstFailure = error
    }

    try {
      agentUsageRepository.mergeAccountIds({
        canonicalId,
        duplicateIds,
        nowIso: new Date().toISOString(),
      })
    } catch (error) {
      firstFailure ??= error
    }

    if (firstFailure) {
      throw firstFailure
    }
  }
  // Decifra os arquivos de segredo antes das lojas e da janela: o terminal nasce de forma síncrona
  // e lê a chave da memória (core/encrypted-file.cjs).
  // A do ditado fica de fora quando o Rust a usa: a loja dele decifra só se a cópia no cofre faltar.
  await aquecerCofres({
    userData: appPaths.userData,
    safeStorage,
    fora: addonDoDitado() ? ['config/speech-key.bin'] : [],
  })
  // A loja vem antes do serviço de uso: é ela que diz quais contas têm login
  // próprio, e é da pasta de cada uma que a quota é lida. Os terminais vivos
  // entram por getter porque o gerenciador de PTY nasce depois.
  const cliAccounts = createCliAccountStore({
    userData: appPaths.userData,
    safeStorage,
    mirror: copiaNoCofre('cli-accounts'),
    listLiveSessions: () => ptyHandlers?.manager?.listarSessoesVivas?.() ?? [],
    // A conta removida sai também do painel: a linha ficava sem login, em erro a cada rodada.
    forgetChainAccount: (accountId) => {
      agentUsageRepository.archiveAccount(accountId)
      return accountChainRepository.forgetAccount(accountId, new Date().toISOString())
    },
    mergeAccountReferences,
  })
  // Caminho do `gh` em cache: as sessões do GitHub o consultam de forma síncrona.
  // Zera depois de `installGh` e é preenchido de novo pela próxima consulta.
  let ghPathCache = null
  const detectGhPath = async () => {
    const found = await detectGhCli(AGENT_TOOLS.gh, createCliEnv())
    ghPathCache = found.detected ? found.path : null
    return ghPathCache
  }
  const githubSessions = createGithubSessions({
    cliAccounts,
    settings: settingsRepository,
    // Síncrono de propósito (o spawn do PTY não espera): sem cache, procura no PATH na hora.
    resolveGhPath: () => ghPathCache ?? resolveGhCommandPath('gh', createCliEnv()),
    userData: appPaths.userData,
  })
  void detectGhPath().catch(() => {})
  // Na instância de automação com a CLI roteirizada nenhuma CLI real roda:
  // nem a detecção do catálogo, nem as consultas de uso, nem a checagem de
  // login da cadeia. O executor falso responde só ao `codex login status`.
  const fakeAuthCommandRunner = devtoolsFakeCliPty?.createFakeAuthCommandRunner() ?? null
  const usageCliOptions = fakeAuthCommandRunner
    ? {
        runCommand: fakeAuthCommandRunner,
        listCatalog: async () => [],
        queryLiveUsage: {},
        queryResetCredits: null,
        consumeResetCreditQuery: null,
      }
    : {
        queryLiveUsage: {
          'claude-status': queryClaudeUsage,
          // O `/status` inteiro: limites, conta, configuração e histórico pelo
          // app-server, mais o texto da tela (codex-status-query.cjs).
          'codex-rate-limits': queryCodexStatus,
        },
        queryResetCredits: queryCodexRateLimits,
        consumeResetCreditQuery: consumeCodexRateLimitReset,
        readIdentity: readLocalIdentity,
      }
  const agentUsageService = createAgentUsageService({
    database: storageDatabase,
    repository: agentUsageRepository,
    ...usageCliOptions,
    // Task Limites (mais reportado no Mac): "às vezes falha, sem motivo
    // aparente" não tinha nenhum log — sem isso, a próxima falha real
    // continua sem evidência pra fechar a causa raiz.
    onLiveQueryFailure: ({ providerId, targetAccountId, platform: platformName, message }) => {
      logQaEvent({
        level: 'warn',
        scope: 'agent-usage:live-query',
        message: message ?? 'A consulta ao uso ao vivo falhou sem mensagem.',
        details: { providerId, targetAccountId, platform: platformName },
      })
    },
    // A conta do Claude por chave de API não tem quota de assinatura para
    // ler: o `/status` dela só gastaria um processo e voltaria vazio.
    listProfiles: () =>
      // Sessão do GitHub não tem quota de assinatura para ler.
      cliAccounts.list().filter((conta) => conta.authKind !== 'api-key' && conta.providerId !== 'github').map((conta) => ({
        id: conta.id,
        providerId: conta.providerId,
        label: conta.label,
        // Sob demanda: cada um relê o registro em disco, e quase sempre o serviço só quer saber os ids.
        get probeOptions() {
          return cliAccounts.buildProbeOptions(conta.id)
        },
        get profileEnv() {
          return cliAccounts.buildEnv(conta.id)
        },
      })),
  })

  // Menu próprio ANTES da janela: sem ele vale o menu padrão do Electron, que
  // no macOS entrega ⌘+W para fechar a janela — atalho que ninguém escolheu e
  // que quem vem do Windows acerta sem querer, matando os terminais junto.
  instalarMenuDoApp({ Menu })
  // Menu e bandeja são montados uma vez: refeitos quando o idioma muda.
  onAppLocaleChange(() => {
    instalarMenuDoApp({ Menu })
    trayController?.refazerTextos()
  })

  // Função, não número: `ptyHandlers` só é criado algumas linhas abaixo. Lido
  // agora daria sempre zero, e a guarda nunca perguntaria nada.
  // Saindo para atualizar, os do serviço de terminais não morrem e não entram na pergunta.
  const contarSessoesVivas = () =>
    ptyHandlers?.manager?.contarSessoesVivas?.({ foraDoServico: Boolean(agentKeeper?.keepsSessions()) }) ?? 0

  // Uma vez: o localStorage da origem file:// vai para app://felixo antes de o
  // app subir (a cópia antiga fica). Em dev o renderer é o servidor do Vite.
  if (!process.env.VITE_DEV_SERVER_URL) {
    const migracao = await migrateFileOriginStorage({
      BrowserWindow,
      userData: app.getPath('userData'),
      targetUrl: MIGRATION_PAGE_URL,
    })
    if (migracao.status !== 'feita') {
      logQaEvent({
        level: migracao.status === 'falhou' ? 'warn' : 'info',
        scope: 'origem-app',
        message: `migracao do localStorage: ${migracao.status}`,
        details: migracao,
      })
    }
  }

  // Janelas auxiliares (mesmo renderer): nascem na principal com as mesmas guardas dela.
  auxWindows = createAuxWindowManager({
    settingsRepository,
    screenApi: screen,
    show: process.env.FELIXO_DEVTOOLS_HEADLESS !== '1',
    applyGuards: (child) => applyWindowGuards(child, { electronShell: automationShell ?? undefined, onWebviewPopup: linkWebviewPopup }),
  })
  auxWindows.registerIpc(ipcMain, { platformName: process.platform, env: process.env })
  // Agentes que seguem vivos quando o app atualiza ou trava (desligado por padrão): pty-host-keeper.cjs.
  let mcpInjection = null
  agentKeeper = createPtyHostKeeper({
    userData: appPaths.userData,
    settings: settingsRepository,
    runtimeBin: getManagedCliLayout({ userData: appPaths.userData }).runtimeBin,
    listScreens: () => {
      try {
        return new Set(createCanvasRepository(storageDatabase).list().map((node) => `canvas:${node.id}`))
      } catch {
        return null
      }
    },
    ask: (pergunta) => criarPerguntaNativa(mainWindowLifecycle.current())(pergunta),
    onAdopted: (sessionIds) => {
      mcpInjection?.limparSobras(sessionIds)
      for (const sessionId of sessionIds) agentSessionLog?.reopen(sessionId)
    },
  })
  registerPtyHostIpc({ ipcMain, keeper: agentKeeper })
  // O X esconde o app na bandeja e os agentes seguem; o Sair confirma antes de encerrar (Windows e Linux empacotados).
  trayController = createTrayController({
    enabled: trayEnabled({
      platformName: platform.name,
      isDevelopment: Boolean(process.env.VITE_DEV_SERVER_URL),
      isReleaseSmoke,
      devtoolsPort,
      env: process.env,
    }),
    app,
    Tray,
    Menu,
    nativeImage,
    // No Windows a bandeja pede 16 a 32 px: o .ico traz o export de cada tamanho, e o PNG de 64 saía serrilhado ao ser reduzido.
    iconPath: path.join(__dirname, '..', 'public', 'brand', ...(process.platform === 'win32'
      ? ['favicons', 'favicon.ico']
      : ['logos', 'png', 'felixo-app-icon-dark-64.png'])),
    getMainWindow: mainWindowLifecycle.current,
    contarSessoesVivas,
    getCloseBehavior: () => readCloseBehavior(settingsRepository),
    iconeVisivel: () => trayIconVisible({ platformName: platform.name, env: process.env, execFileSync }),
  })
  // Uma receita só para a janela principal: guarda de fechamento e sonda.
  mainWindowLifecycle.start(() => {
    const mainWindow = createMainWindow({
      contarSessoesVivas,
      settingsRepository,
      electronShell: automationShell ?? undefined,
      onWebviewPopup: linkWebviewPopup,
      auxWindows,
      trayController,
      // Só então o preload expõe quem continuou vivo, e o canvas espera por isso.
      preloadArguments: agentKeeper.mayHaveSessions() ? ['--felixo-agentes-vivos'] : [],
    })
    watchBoot(mainWindow, { log: logQaEvent })
    agentUsageWatching?.watchWindow(mainWindow)
    return mainWindow
  })
  // Nunca cai numa auxiliar: os handlers que usam isto assumem a janela do app.
  const getMainWindow = mainWindowLifecycle.current
  // O que cada agente faz sem perguntar. Já decifrado por `aquecerCofres`; com o chaveiro travado, tudo pergunta.
  const agentPermissions = createAgentPermissions({ userData: appPaths.userData, safeStorage, getMainWindow, ipcMain })
  void agentPermissions.carregar()
  registerFullScreenIpc({ ipcMain, getMainWindow })

  const gpuSession = createGpuPreferenceSession({
    app,
    ipcMain,
    userDataPath: app.getPath('userData'),
    gpuStart,
    gpuInfoWatcher,
    getMainWindow,
    log: logQaEvent,
  })
  gpuSession.register()
  // "App pronto + janela carregada + GPU saudável" apaga o marcador do início.
  gpuSession.watchWindow(getMainWindow())
  const relaunchInProgress = gpuStart.notApplied === 'relaunch-in-progress'
  if (
    gpuStart.revertedFromPreviousStart ||
    gpuStart.relaunchFailure ||
    relaunchInProgress ||
    gpuLaunch.switches.length > 0 ||
    gpuLaunch.unsetEnv.length > 0
  ) {
    const reverted = Boolean(gpuStart.revertedFromPreviousStart || gpuStart.relaunchFailure)
    logQaEvent({
      level: reverted ? 'warn' : 'info',
      scope: 'graphics:gpu-preference',
      message: gpuStart.relaunchFailure
        ? 'relaunch-failed'
        : reverted
          ? 'reverted-before-start'
          : relaunchInProgress
            ? 'relaunch-in-progress'
            : 'applied',
      details: {
        requested: gpuStart.requested,
        applied: gpuStart.applied,
        notApplied: gpuStart.notApplied,
        switches: gpuLaunch.switches,
        unsetEnv: gpuLaunch.unsetEnv,
        restoredEnv: gpuLaunch.restoredEnv ?? [],
        notes: gpuStart.plan?.notes ?? [],
        revertedFromPreviousStart: gpuStart.revertedFromPreviousStart,
        relaunchFailure: gpuStart.relaunchFailure,
      },
    })
  }

  // CPUs lógicas: a interface sugere o Modo Performance em máquina com poucas.
  // Na instância de automação a sugestão só aparece com pedido explícito
  // (FELIXO_DEVTOOLS_HARDWARE_NOTICES=1), para não cobrir botões nem entrar nas
  // capturas da matriz visual.
  ipcMain.handle('hardware:get-profile', () =>
    describeHardwareProfile({
      automation:
        Number.isInteger(devtoolsPort) &&
        devtoolsPort > 0 &&
        process.env.FELIXO_DEVTOOLS_HARDWARE_NOTICES !== '1',
    }),
  )

  // Estado do cofre para o tópico Privacidade: só modo e contagens (vault-mirror.cjs).
  ipcMain.handle('vault:status', () => resumoDoCofre(copiaLigada() ? cofreDoSistema() : null))

  ipcMain.handle('graphics:get-config', async () => ({
    ok: true,
    config: { ...graphicsStatus(), gpu: await gpuSession.describe() },
  }))
  ipcMain.handle('graphics:set-mode', (_event, mode) => {
    try {
      const userDataPath = app.getPath('userData')
      const hadRecommendation = Boolean(readGraphicsRecommendation(userDataPath))
      const savedMode = persistGraphicsMode({ userDataPath, mode })
      // Uma escolha explícita de modo — seja aceitando o compatível ou
      // mantendo/trocando pra outro — resolve qualquer recomendação
      // pendente. Sem isto ela continuaria aparecendo depois de já decidida.
      clearGraphicsRecommendation(userDataPath)
      logQaEvent({
        level: 'info',
        scope: 'graphics:recommendation',
        message: hadRecommendation
          ? savedMode === 'software'
            ? 'accepted'
            : 'overridden-with-other-mode'
          : 'manual-mode-change',
        details: { mode: savedMode },
      })

      return {
        ok: true,
        mode: savedMode,
        requiresRestart: true,
        message:
          'Modo gráfico salvo. Ele será aplicado na próxima abertura do Felixo.',
      }
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : 'Não foi possível salvar o modo gráfico.',
      }
    }
  })
  ipcMain.handle('graphics:dismiss-recommendation', () => {
    const userDataPath = app.getPath('userData')
    const hadRecommendation = Boolean(readGraphicsRecommendation(userDataPath))
    // Não só limpa — lembra qual sinal foi recusado, pra um boot seguinte
    // com o MESMO problema não voltar a incomodar (só um sinal diferente
    // justifica perguntar de novo).
    dismissGraphicsRecommendation(userDataPath)
    if (hadRecommendation) {
      logQaEvent({
        level: 'info',
        scope: 'graphics:recommendation',
        message: 'dismissed',
      })
    }
    return { ok: true }
  })

  ipcMain.handle('autostart:get-config', () => ({
    ok: true,
    config: getAutoStartStatus({
      getLoginItemSettings: () => app.getLoginItemSettings(),
      // Avisa quando este exe mora em %TEMP% (ver isInsideTemporaryDirectory).
      execPath: app.isPackaged ? app.getPath('exe') : undefined,
    }),
  }))
  ipcMain.handle('autostart:set-enabled', (_event, enabled) => {
    const result = setAutoStartEnabled({
      enabled: Boolean(enabled),
      setLoginItemSettings: (settings) => app.setLoginItemSettings(settings),
      // No Linux vira o Exec= do .desktop; nos três SOs é o que permite
      // recusar ligar o autostart a partir de uma cópia em pasta temporária.
      execPath: app.getPath('exe'),
    })
    logQaEvent({
      level: result.ok ? 'info' : 'warn',
      scope: 'autostart:set-enabled',
      message: result.ok ? (result.enabled ? 'enabled' : 'disabled') : result.message,
    })
    return result
  })

  // CDP alcança o renderer, não o processo main. A ponte abaixo só nasce na
  // instância DevTools, que usa userData isolado e porta local aleatória. Ela
  // fornece captura nativa (que funciona mesmo quando a janela não pinta pelo
  // compositor Windows) e uma avaliação em contexto `vm` sem `require`/`process`, com `app`/`mainWindow`
  // atrás de uma membrana (core/devtools-main-eval.cjs). Equivale a controle total
  // de `app` e `mainWindow`: não é sandbox para código não confiável.
  // `ipcProbe` entra no contexto só com `snapshot()` (leitura dos contadores).
  // Com a CLI roteirizada entra também a porta da vigia do terminal: nenhuma frase de CLI no terminal é
  // ambígua hoje, e o smoke precisa entregar uma detecção assim para exercitar "Tratar como limite?".
  if (Number.isInteger(devtoolsPort) && devtoolsPort > 0) {
    const probeView = ipcProbe ? Object.freeze({ snapshot: () => ipcProbe.snapshot() }) : null
    ipcMain.handle('devtools:capture-page', async () => {
      const target = getMainWindow()
      if (!target || target.isDestroyed()) throw new Error('Janela DevTools indisponível.')
      return (await target.webContents.capturePage()).toDataURL()
    })
    registerDevtoolsMainEval({
      ipcMain,
      devtoolsPort,
      vm,
      getScope: () => ({
        ...{ app, BrowserWindow, mainWindow: getMainWindow(), ipcProbe: probeView },
        ...(devtoolsFakeCliPty ? { accountChainDetect: (detection) => accountChain.service.onOutputFailure(detection) } : {}),
      }),
    })
  }

  registerQaLoggerIpcHandlers(getMainWindow, {
    getReportContext: async () => ({
      appVersion: resolveRuntimeAppVersion(),
      platformName: process.platform,
      arch: process.arch,
      cliDetectionResults: await detectAllClis(),
      reportsDirectory: appPaths.reports,
    }),
  })
  // Um só registro de MCP: o cadastro (IPC), o chat e os terminais leem o mesmo.
  // Cada mudança no cadastro vai também para as CLIs do login do sistema.
  let mcpCliSync = null
  const mcpRegistry = createMcpRegistry({
    userData: appPaths.userData,
    safeStorage,
    onChange: () => {
      mcpCliSync?.sync()
      mcpSaude?.sincronizar()
    },
    mirror: copiaNoCofre('mcp'),
    nodeExecutable: getNodeExecutable(),
  })
  const destinoNasClis = cliSyncTarget({ env: process.env, isPackaged: app.isPackaged, devtoolsPort, isReleaseSmoke })
  if (destinoNasClis) {
    mcpCliSync = createCliSync({ registry: mcpRegistry, userData: appPaths.userData, ...destinoNasClis })
    mcpCliSync.sync()
  }
  registerCliIpcHandlers(getMainWindow, {
    mcpRegistry,
    terminalLogStore,
    database: storageDatabase,
    // Conta do chat e dos sub-agentes do orquestrador (Login do sistema, conta fixa ou cadeia).
    cliAccounts,
    // A cadeia nasce logo abaixo; o chat só a consulta quando a pessoa envia.
    getAccountChain: () => accountChain.service,
    // Última versão lida, sem esperar; a releitura vencida corre por fora e vale no pedido seguinte.
    getCliVersion: (provider) => {
      void agentCliVersions.get(provider)
      return agentCliVersions.peek(provider)
    },
  })
  registerOfficialCliAccountIpcHandlers({
    getPtyManager: () => ptyHandlers?.manager ?? null,
    ...(devtoolsFakeOpenia ? { installOfficial: devtoolsFakeOpenia.installOfficial } : {}),
  })
  registerOpeniaIpcHandlers()
  // Ambiente de um terminal Claude da conta (vazio = Login do sistema).
  const claudeTerminalEnv = (accountId) =>
    accountId
      ? createAccountCliEnv({ providerId: 'claude', profileEnv: cliAccounts.buildEnv(accountId, 'claude') })
      : createCliEnv()
  // Contas (das CLIs e do GitHub) mudaram: cada janela relê o que mostra.
  const announceAccountsChanged = () => {
    for (const window of BrowserWindow.getAllWindows()) window.webContents.send('accounts:changed')
  }
  registerCliAccountIpcHandlers({
    store: cliAccounts,
    claudeEnv: claudeTerminalEnv,
    removalProblem: (accountId) =>
      phoneSessions?.usesAccount(accountId)
        ? appText(
            'As sessões do celular usam esta conta. Troque a conta delas em Configurações → Agentes antes de removê-la.',
            'Phone sessions use this account. Change their account in Settings → Agents before removing it.',
          )
        : null,
    onChanged: (accountWithNewKey) => {
      agentUsageService.announceAccountsChanged()
      announceAccountsChanged()
      // Chave recém-guardada: "sem chave" sai da tela sem esperar o próximo Atualizar. A conta do Claude por
      // chave não tem quota para ler, e o serviço a recusa.
      if (accountWithNewKey) agentUsageService.refreshAccount(accountWithNewKey).catch(() => {})
    },
  })
  // Plugins e extensões das CLIs, na pasta de login da conta escolhida.
  registerCliPluginsIpcHandlers({
    service: createCliPluginsService({
      runCommand: runBufferedCommand,
      resolveAccountEnv: (providerId, accountId) => {
        if (accountId) {
          const valid = cliAccounts.validateAccount(accountId, providerId)
          if (!valid.ok) return valid
        }
        return {
          ok: true,
          env: createAccountCliEnv({
            providerId,
            profileEnv: accountId ? cliAccounts.buildEnv(accountId, providerId) : {},
          }),
        }
      },
    }),
  })
  // Cadeia de contas: nasce desligada (sem linha no banco). O serviço lê os
  // terminais vivos do PTY, que é montado logo abaixo, por isso o acesso é
  // preguiçoso; os pushes passam pelos canais registrados em seguida.
  let accountChainIpc = null
  const accountChain = createAccountChainRuntime({
    database: storageDatabase,
    repository: accountChainRepository,
    cliAccounts,
    listLiveSessions: () => ptyHandlers?.manager?.listarSessoesVivas?.() ?? [],
    setSessionAccountMode: (sessionId, mode) => ptyHandlers?.manager?.setAccountMode?.(sessionId, mode) === true,
    emit: (channel, payload) => accountChainIpc?.emit(channel, payload),
    // Só a transição (sem texto cru da CLI): o serviço já redige a mensagem.
    log: ({ scope, transition, ...details }) =>
      logQaEvent({ level: 'info', scope, message: transition ?? 'account-chain', details }),
    ...(fakeAuthCommandRunner ? { runCommand: fakeAuthCommandRunner } : {}),
    getLatestMeasurement: agentUsageService.getLatestMeasurement,
  })
  accountChainForUsage = accountChain
  accountChainIpc = registerAccountChainIpcHandlers({
    getService: () => accountChain.service,
    view: accountChain.view,
    getMainWindow,
    listEnvCredentialNames: () => listPresentInheritedCredentialNames(process.env),
  })
  // Antes da trava de instância única (`core/single-instance.cjs`), uma segunda
  // instância no MESMO perfil invalidava aqui as propostas e tickets abertos
  // pela primeira (fail-closed: vencem, nada é executado). Agora a segunda
  // abertura sai antes de chegar a este ponto; a de automação usa perfil isolado.
  try {
    accountChain.service.recoverOnStartup()
  } catch (error) {
    logQaEvent({
      level: 'warn',
      scope: 'account-chain',
      message: 'recover-failed',
      details: { message: error instanceof Error ? error.message.slice(0, 200) : 'erro' },
    })
  }
  stopAccountChainSweeper = accountChain.service.startExpirySweeper()
  // Versão de cada CLI de agente, para a retomada de conversa: o canvas decide
  // o método por ela e o PTY a grava junto da conversa descoberta. Reaproveita
  // a detecção da abertura (`seed`, mais abaixo); a instância roteirizada não
  // roda CLI nenhuma, então ali nenhuma versão é conhecida.
  // Conta do Claude por chave de API não abre terminal: o Claude Code
  // interativo só cobra saldo comprado, e ela existe para o bloco de conversa
  // (claude-api-session-manager.cjs), que roda o Claude sem tela.
  function validatePtyAccount(accountId, providerId) {
    if (cliAccounts.isApiKeyAccount(accountId)) {
      return {
        ok: false,
        message:
          'Conta do Claude por chave de API abre no bloco de conversa, não no terminal.',
      }
    }
    return cliAccounts.validateAccount(accountId, providerId)
  }
  const agentCliVersions = createAgentCliVersions({
    detect: fakeAuthCommandRunner
      ? async () => null
      : (provider) => detectAgentCliVersion(provider, createCliEnv()),
  })
  // Um só serviço da status line do Claude: o lançamento dos terminais (`--settings` por
  // terminal) e o painel de limites usam a mesma pasta de captura.
  const claudeStatuslineDir = path.join(appPaths.userData, 'claude-statusline')
  // Padrão da aba Config do /status para os terminais do Claude (global + exceção por conta).
  const claudeTerminalDefaults = createClaudeTerminalDefaults({
    baseDir: path.join(appPaths.userData, 'claude-terminal-defaults'),
  })
  registerClaudeTerminalDefaultsIpcHandlers({ terminalDefaults: claudeTerminalDefaults })
  const claudeStatusline = createClaudeStatuslineService({
    baseDir: claudeStatuslineDir,
    terminalDefaults: claudeTerminalDefaults,
    agentCommandPath: caminhoDoComando(appPaths.bin),
  })
  // Áudio, vídeo e imagem do Openia gerados por agentes: pasta vigiada por bloco, avisada pelo canal da imagem gerada.
  const generatedMedia = createGeneratedMediaWatcher({
    root: path.join(appPaths.userData, 'generated-media'),
    readReceipt: readImageReceipt,
    notify: (artifact) => getMainWindow()?.webContents?.send('canvas:image-generated', artifact),
  })
  generatedMedia.start()
  openiaMcp = createOpeniaMcp({ pastaDoBloco: generatedMedia.folderFor })
  mcpInjection = createMcpInjection({
    registry: mcpRegistry,
    entregarOpenia: openiaMcp.entregar,
    owned: (cli, env) => mcpCliSync?.owned(cli, env) ?? new Set(),
    userData: appPaths.userData,
    deferCleanup: agentKeeper.mayHaveSessions(),
  })
  ptyHandlers = registerPtyIpcHandlers(getMainWindow, {
    service: agentKeeper,
    sessionLog: agentSessionLog,
    // A status line diz qual conversa cada terminal Claude está usando agora.
    statuslineSessionsDir: claudeStatusline.sessionsDir,
    validateAccount: validatePtyAccount,
    onSessionExit: (sessionId) => {
      accountChain.service.onSessionExit(sessionId)
      agentRequestFollowup?.aoFecharTerminal(sessionId)
    },
    // A troca só abre o bloco novo com o ticket confirmado, uma vez, na conta
    // confirmada; o bloco que reabre sem ticket mantém a linhagem da troca.
    chainTickets: {
      begin: (request) => accountChain.service.beginTicketSpawn(request),
      finish: (request) => accountChain.service.finishTicketSpawn(request),
      lineage: (request) => accountChain.service.lineageForSession(request),
    },
    cliVersions: agentCliVersions,
    // Sem o fake do devtools: ali o comando é de mentira e nada instala.
    // Modo fast do Claude cobra crédito pago: o padrão do app só o liga com "sim" a cada terminal.
    fastModeRequested: ({ command, accountId, askedByAgent }) =>
      isClaudeCommandName(command) && (askedByAgent || claudeTerminalDefaults.resolve(accountId).fastModeRequested),
    confirmFastMode: async () => {
      const options = {
        type: 'warning',
        title: appText('Modo fast do Claude', 'Claude fast mode'),
        message: appText('Ligar o modo fast neste terminal?', 'Turn on fast mode in this terminal?'),
        detail:
          appText('O modo fast (só no Opus) cobra crédito de uso pago, fora do limite da sua assinatura. Você pediu para ligá-lo, no agente ou no padrão; confirme para este terminal. Sem confirmar, ele abre sem o modo fast.', 'Fast mode (Opus only) charges paid usage credit, outside your subscription limit. You asked to turn it on, in the agent or in the default; confirm for this terminal. Without confirmation, it opens without fast mode.'),
        buttons: [appText('Abrir sem o modo fast', 'Open without fast mode'), appText('Ligar o modo fast', 'Turn on fast mode')],
        defaultId: 0,
        cancelId: 0,
        noLink: true,
      }
      const parent = getMainWindow()
      const { response } = parent ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
      return response === 1
    },
    cliHealthGate: fakeAuthCommandRunner || devtoolsFakeCliPty
      ? null
      : createPtyCliHealthGate({
          getInstaller: () => cliAutoInstall,
          getEnv: () => createCliEnv(),
          canRepair: () => readCliAutoInstall(settingsRepository),
        }),
    manager: new PtyProcessManager({
      spawnPty: devtoolsFakeCliPty?.createFakeCliPtyFactory(),
      claudeSessionLaunch: (context) => claudeStatusline.sessionLaunch({ ...context, gmailComEnvio: readGmailComEnvio(settingsRepository) }),
      claudeChromeArgs: (accountId) => claudeStatusline.chromeArgs(accountId),
      statuslineSessionsDir: claudeStatusline.sessionsDir,
      afterUpdateLaunch: ({ sessionId, args, env }) =>
        continueAfterUpdate.claudeLaunch({ sessionId, args, remoteControl: () => isClaudeRemoteControlAvailable(env) }),
      getCliVersion: (provider) => agentCliVersions.peek(provider),
      validateAccount: validatePtyAccount,
      buildAccountEnv: (accountId, providerId) =>
        cliAccounts.buildEnv(accountId, providerId),
      // Vigia de falha por conta no onData: limite, login e crédito da CLI
      // viram detecção para o serviço da cadeia (que nunca troca sozinho).
      createOutputWatcher: createAccountOutputWatcher,
      // Fica no log de diagnóstico quando a conpty.dll não abre o terminal do Claude.
      logDiagnostic: logQaEvent,
      onOutputFailure: (detection) => {
        void accountChain.service.onOutputFailure(detection)
      },
      outputArchive: ptyOutputArchive,
      // O token da conexão Notion do app só entra no ambiente do terminal; `notionHandlers` nasce depois.
      buildNotionEnv: createNotionAgentEnv({ getConnectionStore: () => notionHandlers?.connectionStore }),
      // Sessão do GitHub escolhida: GH_CONFIG_DIR, autor e helper do git só no ambiente deste terminal.
      buildGithubEnv: (choice, env) => githubSessions.buildEnvForChoice(choice, env),
      buildMediaDir: generatedMedia.folderFor,
      buildMcpInjection: mcpInjection,
      resolveServiceSpawn: () => agentKeeper.spawn(),
      releaseSessionMcp: (sessionId) => mcpInjection.liberarSessao(sessionId),
      agentPass: agentPermissions.crachaPara,
      mayRunRemoteControl: (args) => phoneSessions?.mayRunInTerminal(args) === true,
    }),
  })
  agentKeeper.start(ptyHandlers.manager)
  mcpCatalog = createBundledMcpCatalog({ userData: appPaths.userData, registry: mcpRegistry, isPackaged: app.isPackaged, fetchImpl: (...args) => net.fetch(...args) })
  const mcpImporter = createMcpImport({
    registry: mcpRegistry,
    places: () =>
      listPlaces({
        home: destinoNasClis?.home,
        env: destinoNasClis?.env ?? process.env,
        accounts: cliAccounts.list().map((account) => ({ ...account, profileDir: getProfileDir(appPaths.userData, account.providerId, account.id) })),
      }),
  })
  mcpCodexLogin = createMcpCodexLogin({
    registry: mcpRegistry,
    runCommand: runBufferedCommand,
    spawn: require('cross-spawn'),
    resolveAccountEnv: (accountId) => {
      const valid = accountId ? cliAccounts.validateAccount(accountId, 'codex') : { ok: true }
      if (!valid.ok) return valid
      return { ok: true, env: createAccountCliEnv({ providerId: 'codex', profileEnv: accountId ? cliAccounts.buildEnv(accountId, 'codex') : {} }) }
    },
  })
  // Ferramentas que os presets de agente podem exigir; os MCPs vêm do mesmo registro.
  registerAgentToolsIpcHandlers({ registry: mcpRegistry, getEnv: () => createCliEnv() })
  // GitHub MCP: o acesso vem da conta do GitHub já conectada no app; o padrão é só leitura (github-mcp.cjs).
  const githubMcp = createGithubMcp({
    registry: mcpRegistry,
    githubSessions,
    resolveGhPath: () => ghPathCache ?? resolveGhCommandPath('gh', createCliEnv()),
    getEnv: () => createCliEnv(),
  })
  // OBS MCP: a senha e a porta vêm do arquivo do próprio OBS, com a permissão da pessoa (obs-mcp.cjs).
  const obsMcp = createObsMcp({ registry: mcpRegistry })
  // Estado dos MCPs e processo dos compartilhados (um só por servidor, para todos os agentes).
  mcpSaude = createMcpSaude({
    registry: mcpRegistry,
    logsDir: path.join(appPaths.userData, 'logs', 'mcp'),
    spawn: require('cross-spawn'),
    fetchImpl: (...args) => net.fetch(...args),
    getEnv: () => createCliEnv(),
    onChange: (servidores) => {
      for (const window of BrowserWindow.getAllWindows()) window.webContents.send('mcp:health-changed', servidores)
    },
  })
  const contasDoMcp = (providerId) => ({
    registry: mcpRegistry,
    contas: () => [{ id: null, label: 'Login do sistema' }, ...cliAccounts.list(providerId).map(({ id, label }) => ({ id, label }))],
    resolveAccountEnv: (accountId) => {
      const valid = accountId ? cliAccounts.validateAccount(accountId, providerId) : { ok: true }
      return valid.ok ? { ok: true, env: accountId ? cliAccounts.buildEnv(accountId, providerId) : {} } : valid
    },
  })
  const mcpClaudeStatus = createMcpClaudeStatus({ ...contasDoMcp('claude'), pasta: path.join(appPaths.userData, 'mcp-conferir') })
  const mcpCodexStatus = createMcpCodexStatus(contasDoMcp('codex'))
  const blenderMcp = createBlenderMcp({ registry: mcpRegistry, fetchImpl: (...args) => net.fetch(...args) })
  // YouTube MCP: o login do Google é feito pelo app, com o client_secret.json da pessoa (youtube-mcp.cjs).
  const youtubeMcp = createYoutubeMcp({
    registry: mcpRegistry,
    fetchImpl: (...args) => net.fetch(...args),
    openExternal: (url) => (automationShell ?? shell).openExternal(url),
    escolherArquivo: async () => {
      const options = { title: appText('client_secret.json do seu projeto Google', 'client_secret.json from your Google project'), properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }] }
      const parent = mainWindowLifecycle.current()
      const { canceled, filePaths } = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
      return canceled ? null : filePaths[0]
    },
  })
  const situacaoStorybook = (cwd) =>
    situacaoDoStorybook(cwd, { saidas: (pasta) => ptyHandlers?.manager?.saidasDoStorybook?.(pasta) ?? [] })
  remotionProjeto = createRemotionProjeto({ userData: appPaths.userData, openPath: (pasta) => shell.openPath(pasta) })
  registerMcpIpcHandlers({
    remotion: remotionProjeto,
    registry: mcpRegistry,
    catalog: mcpCatalog,
    cliSync: mcpCliSync,
    importer: mcpImporter,
    codexLogin: mcpCodexLogin,
    githubMcp,
    obsMcp,
    blenderMcp,
    youtubeMcp,
    storybook: situacaoStorybook,
    getNotionStore: () => notionHandlers?.connectionStore,
    saude: mcpSaude,
    statusPorConta: [mcpClaudeStatus, mcpCodexStatus],
    context7Cota: createContext7Cota({ registry: mcpRegistry, fetchImpl: (...args) => net.fetch(...args) }),
    // Na automação que pediu, o seletor "escolhe" a pasta combinada (a mesma dos projetos).
    pickFolder: async (title) => {
      const escolha = await (automationProjectDialog ?? dialog).showOpenDialog(getMainWindow(), { title, properties: ['openDirectory', 'createDirectory'] })
      return escolha.canceled ? null : (escolha.filePaths[0] ?? null)
    },
  })
  mcpSaude.iniciar()
  registerDominiosIpcHandlers({
    servico: createMeusDominios({
      filePath: path.join(appPaths.config, 'meus-dominios.json'),
      consultar: criarConsulta({ fetch: (...args) => net.fetch(...args) }),
    }),
  })
  const resolveGhPathAsync = async () => ghPathCache ?? (await detectGhPath())
  githubLogin = createGithubLogin({
    cliAccounts,
    githubSessions,
    resolveGhPath: resolveGhPathAsync,
    invalidateGhPath: () => {
      ghPathCache = null
    },
    getProfileDir: (accountId) => getProfileDir(appPaths.userData, 'github', accountId),
    openExternalUrl: (url) => (automationShell ?? shell).openExternal(url).catch(() => {}),
    runCommand: runBufferedCommand,
    spawn: require('cross-spawn'),
  })
  registerGithubSessionsIpcHandlers({
    cliAccounts,
    githubSessions,
    login: githubLogin,
    resolveGhPath: resolveGhPathAsync,
    fetchImpl: (...args) => net.fetch(...args),
    onChanged: announceAccountsChanged,
  })
  // Sobra de instalação interrompida na última execução.
  void mcpCatalog.limpar().catch((error) => console.warn(`[felixo] limpeza de MCPs: ${error.message}`))
  registerFileAttachmentIpcHandlers(appPaths, {
    getMainWindow,
    // Só na automação que pediu (smoke do bloco de imagem): o arquivo combinado no lugar dos diálogos de salvar e de
    // abrir, e o "Abrir no sistema" que falha sem abrir programa nenhum.
    ...automationSaveDialog,
    ...(automationShell ? { openPath: automationShell.openPath } : {}),
  })
  // Geração de imagem: filho do Openia + arquivo de saída. Grava no MESMO diretório e pelo mesmo
  // caminho seguro das outras imagens geradas, e só depois avisa o canvas.
  openiaImageService = createOpeniaImageService({
    userData: appPaths.userData,
    saveImage: (params) =>
      saveGeneratedImage(params, path.join(appPaths.userData, 'generated-images')),
    notify: (artifact) => getMainWindow()?.webContents?.send('canvas:image-generated', artifact),
    ...(devtoolsFakeOpenia
      ? {
          fetchCatalog: devtoolsFakeOpenia.fetchCatalog,
          fetchPricing: devtoolsFakeOpenia.fetchPricing,
          runImage: devtoolsFakeOpenia.runImage,
          readVersion: devtoolsFakeOpenia.readVersion,
        }
      : {}),
  })
  registerOpeniaImageIpcHandlers({ service: openiaImageService })
  void openiaImageService.sweepOrphans()
  // Celular Android: aparelhos por adb, espelhamento pelo scrcpy e captura que vira bloco de imagem.
  registerAndroidDeviceIpcHandlers({
    service: createAndroidDeviceService({
      getEnv: createCliEnv,
      saveImage: (params) => saveGeneratedImage(params, path.join(appPaths.userData, 'generated-images')),
      notify: (artifact) => getMainWindow()?.webContents?.send('canvas:image-generated', artifact),
    }),
  })
  registerFileExportIpcHandlers(getMainWindow, {
    ...(automationSaveDialog ? { saveDialog: automationSaveDialog } : {}),
    ...(automationProjectDialog ? { folderDialog: automationProjectDialog } : {}),
  })
  const projectsHandlers = registerProjectsIpcHandlers(getMainWindow, {
    database: storageDatabase,
    ...(automationProjectDialog ? { dialog: automationProjectDialog } : {}),
  })
  registerNotesIpcHandlers({ database: storageDatabase })
  registerDesktopAttentionIpcHandlers({
    ipcMain,
    app,
    Notification: require('electron').Notification,
    getMainWindow,
  })
  // Janelas de outros programas encaixadas nos painéis da mesa.
  registerWindowDockIpcHandlers({
    ipcMain,
    app,
    screen,
    globalShortcut: require('electron').globalShortcut,
    getMainWindow,
    session,
    desktopCapturer,
    systemPreferences,
    shell: automationShell ?? shell,
    dialog,
    getAllWindows: () => BrowserWindow.getAllWindows(),
  })
  canvasFilesHandlers = registerCanvasFilesIpcHandlers(getMainWindow, appPaths)
  contextFilesHandlers = registerContextFilesIpcHandlers(appPaths, {
    ...(agentKeeper.mayHaveSessions() ? { survivors: agentKeeper.whenAdopted() } : {}),
    onSessionFiles: (sessionId, files) => ptyHandlers?.manager?.noteContextFiles(sessionId, files),
    logDelivery: (entry) => logQaEvent(entry),
    notify: (channel, payload) => {
      const target = getMainWindow()
      if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
    },
  })
  textFileHandlers = registerTextFileIpcHandlers(getMainWindow, {
    // Inclui as pastas abertas no navegador de arquivos: ali também se abre no canvas e no VS Code.
    listProjectRoots: projectsHandlers.listFileRoots,
    appMediaDir: generatedMedia.root,
  })
  // A biblioteca de skills e materializada a cada inicio: instala o que falta,
  // atualiza o que a pessoa nao editou e preserva o que ela editou.
  try {
    installBuiltinSkills({
      bundledDir: getBundledSkillsDir({ isPackaged: app.isPackaged }),
      targetDir: appPaths.skills,
    })
  } catch (error) {
    console.error('[felixo] nao foi possivel instalar as skills:', error)
  }

  // O comando `felixo` vive numa pasta propria que entra no PATH dos terminais
  // do canvas. E o que permite um agente qualquer usar as ferramentas do app
  // sem saber nada da nossa arquitetura: ele roda um comando e le texto.
  try {
    installAgentCommand({
      binDir: appPaths.bin,
      execPath: process.execPath,
      entrypoint: path.join(__dirname, 'cli', 'felixo.cjs'),
      userData: appPaths.userData,
    })
  } catch (error) {
    console.error('[felixo] nao foi possivel instalar o comando do agente:', error)
  }

  // Depois de uma atualização o AppImage tem outro nome: o "iniciar com o sistema" ligado passa a apontar para ele.
  if (app.isPackaged && !isReleaseSmoke && refreshLinuxAutostart({ execPath: app.getPath('exe') })) {
    logQaEvent({ level: 'info', scope: 'autostart:refresh', message: 'exec-updated' })
  }

  registerCanvasIpcHandlers({
    onNodesRemoved: () => agentKeeper?.dropRemoved(),
    database: storageDatabase,
    skillsDir: appPaths.skills,
    claudeAccounts: () => {
      let contas = []
      try {
        contas = cliAccounts.list('claude')
      } catch {
        // registro de contas ilegível: a lista de skills não cai, vale só o Login do sistema
      }
      return ['', ...contas.map((conta) => conta.id)].flatMap((accountId) => {
        try {
          return [{ accountId, env: claudeTerminalEnv(accountId) }]
        } catch {
          return [] // uma conta com problema não pode derrubar a lista de skills
        }
      })
    },
    clearFiles: () => canvasFilesHandlers.clear(),
    exportFiles: () => canvasFilesHandlers.exportFiles(),
    replaceFiles: (files) => canvasFilesHandlers.replaceFiles(files),
    // Só quando a pessoa pede "Exportar com a saída dos terminais".
    exportTerminalOutputs: (nodes) => exportCanvasTerminalOutputs(ptyOutputArchive, nodes),
    importTerminalOutputs: (outputs) => importCanvasTerminalOutputs(ptyOutputArchive, outputs),
    // Limpar o canvas apaga os blocos que carregavam as permissoes de arquivo;
    // manter as concessoes vivas depois disso seria guardar acesso sem dono.
    revokeTextFiles: () => {
      textFileHandlers?.revokeAll()
      projectsHandlers.revokeBrowsedFolders()
    },
  })
  registerAutomationsIpcHandlers({ database: storageDatabase })
  // Agendamento de agentes: so avisa no canvas e espera o clique (nada roda sozinho).
  agentScheduleService = createAgentScheduleService({
    settings: settingsRepository,
    notify: (channel, payload) => {
      const target = getMainWindow()
      if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
    },
  })
  registerAgentScheduleIpcHandlers({ getService: () => agentScheduleService })
  agentScheduleService.start()
  // Janelas fixas de aprovação (12h e 18h): só lembra o painel de aprovações.
  approvalWindowReminder = createApprovalWindowReminder({
    notify: (channel, payload) => {
      const target = getMainWindow()
      if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
    },
  })
  approvalWindowReminder.start()
  registerModelsIpcHandlers({ database: storageDatabase })
  registerAgentPresetsIpcHandlers({ database: storageDatabase })
  registerSpeechIpcHandlers({
    userData: appPaths.userData,
    dependencies: { mirror: copiaNoCofre('speech'), addon: addonDoDitado() },
  })
  registerAgentModelsIpcHandlers(appPaths, {
    // Cada conta vê os próprios modelos: o mesmo ambiente com que o terminal dela abre.
    buildAccountEnv: (accountId, providerId) =>
      createAccountCliEnv({ providerId, profileEnv: accountId ? cliAccounts.buildEnv(accountId, providerId) : {} }),
  })
  // Painel de Git, Fetch All e System Design falam com o GitHub pela conta global.
  const getGlobalGitEnv = () => githubSessions.buildGlobalGitEnv()
  require('./services/fetch-all/repo-analyzer.cjs').setGitEnvProvider(getGlobalGitEnv)
  registerSystemDesignIpcHandlers(appPaths, {
    getGitEnv: getGlobalGitEnv,
    database: storageDatabase,
    authorizeProjectDirectory: projectsHandlers.authorizeProjectDirectory,
  })
  registerChatHistoryIpcHandlers({ database: storageDatabase })
  registerGitIpcHandlers({
    getGitEnv: getGlobalGitEnv,
    listLiveSessions: () => ptyHandlers?.manager?.listarSessoesVivas?.() ?? [],
    authorizeDirectory: projectsHandlers.authorizeProjectDirectory,
  })
  registerGitCloneIpcHandlers({
    githubSessions,
    resolveGhPath: resolveGhPathAsync,
    getEnv: () => createCliEnv(),
    authorizeDirectory: projectsHandlers.authorizeProjectDirectory,
    listProjectRoots: projectsHandlers.listProjectRoots,
  })
  // Na automação que pediu, o seletor de pastas das raízes "escolhe" a pasta combinada (a mesma dos projetos).
  registerFetchAllIpcHandlers(getMainWindow, appPaths, automationProjectDialog ? { dialog: automationProjectDialog } : {})
  notionHandlers = registerNotionIpcHandlers({
    appPaths,
    database: storageDatabase,
    mirror: copiaNoCofre('notion'),
  })
  webviewSitePermissions = createSitePermissionBroker({
    repository: createWebviewSitePermissionsRepository(storageDatabase),
    notify: (channel, payload) => {
      const target = getMainWindow()
      if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
    },
  })
  registerWebviewSitePermissionsIpcHandlers({ getBroker: () => webviewSitePermissions })
  registerWebviewHistoryIpcHandlers(ipcMain)
  const webviewProfiles = registerWebviewProfilesIpcHandlers({
    database: storageDatabase,
    // As decisões de permissão do perfil saem junto com os logins dele.
    onProfileDeleted: (profileId) => webviewSitePermissions?.forgetProfile(profileId),
  })
  // Adição opcional do n8n (Docker ou instância por URL); o editor abre no perfil "n8n".
  registerN8nIpcHandlers({ ipcMain, getMainWindow, profiles: webviewProfiles.repository, userData: appPaths.userData, safeStorage, mcpRegistry, skillsDir: appPaths.skills })
  agentBrowserWatching = registerAgentBrowserIpcHandlers(getMainWindow, appPaths, {
    // A mesma troca da janela: com FELIXO_DEVTOOLS_SHELL_OPEN=falha, o
    // "Abrir no navegador" do cartão de pedido também não abre nada.
    shell: automationShell ?? undefined,
    findProfileByName: (name) => webviewProfiles.repository.findByName(name),
    permissoes: agentPermissions,
  })
  const comPermissoes = { dependencies: { permissoes: agentPermissions } }
  agentWebpageInspectWatching = registerAgentWebpageInspectIpcHandlers({ getMainWindow, appPaths, ...comPermissoes })
  agentWebpageActWatching = registerAgentWebpageActIpcHandlers({ getMainWindow, appPaths, ...comPermissoes })
  githubRequestWatching = registerGithubRequestIpcHandlers({
    getMainWindow,
    appPaths,
    githubSessions,
    resolveGhPath: () => ghPathCache ?? resolveGhCommandPath('gh', createCliEnv()),
    ...comPermissoes,
  })
  agentCanvasReadWatching = registerAgentCanvasReadIpcHandlers({
    database: storageDatabase,
    appPaths,
    getTerminalLogStore: () => terminalLogStore,
    getPtyManager: () => ptyHandlers?.manager ?? null,
  })
  agentCanvasWriteWatching = registerAgentCanvasWriteIpcHandlers({
    getMainWindow,
    database: storageDatabase,
    appPaths,
    ...comPermissoes,
  })
  agentQuestionWatching = registerAgentQuestionIpcHandlers({ getMainWindow, appPaths })
  agentReviewWatching = registerAgentReviewIpcHandlers({ getMainWindow, appPaths })
  agentLaunchWatching = registerAgentLaunchIpcHandlers({ getMainWindow, appPaths, database: storageDatabase, ...comPermissoes })
  agentRequestFollowup = createAgentRequestFollowup({ getMainWindow, appPaths })
  agentScriptWatching = registerAgentScriptIpcHandlers({ getMainWindow, appPaths })
  routineWatching = registerRoutineIpcHandlers({ getMainWindow, appPaths, service: createAppRoutineService(appPaths.config) })
  systemRecipeWatching = registerSystemRecipeIpcHandlers({ getMainWindow, appPaths, service: createSystemRecipeService({ userData: appPaths.userData }) })
  registerAutoUpdateHandlers(getMainWindow, {
    settingsRepository,
    confirmInstall: async () => {
      // Os agentes do serviço de terminais seguem: só pergunta pelos que morrem com o app.
      const mantem = agentKeeper.enabled()
      const podeInstalar = await confirmarAtualizacao({
        sessoesVivas: ptyHandlers?.manager?.contarSessoesVivas?.({ foraDoServico: mantem }) ?? 0,
        perguntar: criarPerguntaNativa(getMainWindow()),
        continuaSozinho: continueAfterUpdate.enabled(),
      })
      // Já confirmado: sem isto a guarda da janela perguntaria de novo, com o instalador rodando.
      if (podeInstalar) ptyHandlers?.manager?.killAll?.({ force: true, keepService: mantem })
      return podeInstalar
    },
  })
  // Com a janela carregada, a instalação nova provou que abre: a de %TEMP% pode sair.
  getMainWindow()?.webContents.once('did-finish-load', () => {
    concluirMudancaDePasta({ app, shell, fileSystem: require('original-fs') }).then(
      (resultado) => {
        if (resultado !== 'nada') logQaEvent({ level: 'info', scope: 'mudanca-de-pasta', message: resultado })
      },
      (error) => logQaEvent({ level: 'warn', scope: 'mudanca-de-pasta', message: error.message }),
    )
  })
  cliAutoInstall = registerCliAutoInstallHandlers(getMainWindow, {
    appPaths,
    appVersion: resolveRuntimeAppVersion(),
    setTimeoutFn: createCliAutoInstallTimer(settingsRepository),
  })
  registerGoogleIpc({ ipcMain, settingsRepository, listClaudeAccounts: () => cliAccounts.list('claude'), claudeEnv: claudeTerminalEnv })
  registerCliAutoInstallPreferenceIpc({
    ipcMain,
    settingsRepository,
    // Religar roda na hora; o FELIXO_AUTO_INSTALL_CLIS=0 das automações continua valendo.
    onEnable: () => {
      if (isAutoInstallEnabled()) void cliAutoInstall?.run('startup')
    },
  })
  registerOrchestratorSettingsIpcHandlers(appPaths, { database: storageDatabase })
  registerAppLocaleIpc({ ipcMain, settingsRepository })
  registerWindowThemeIpc({ ipcMain, settingsRepository, listWindows: () => BrowserWindow.getAllWindows() })
  registerDefaultTheme({ getMainWindow: mainWindowLifecycle.current })
  registerContinueAfterUpdateIpc({ ipcMain, continueAfterUpdate })
  registerCloseBehaviorIpc({ ipcMain, settingsRepository, isTrayAvailable: () => Boolean(trayController?.disponivel()) })
  // Tutorial do canvas: estado no SQLite com compare-and-set. A instância de
  // automação (com porta de depuração) não abre nem grava nada sozinha, salvo
  // FELIXO_DEVTOOLS_ONBOARDING=1 (mesmo molde do hardware:get-profile).
  registerOnboardingIpcHandlers({
    ipcMain,
    database: storageDatabase,
    settingsRepository,
    getAppVersion: resolveRuntimeAppVersion,
    automation: resolveOnboardingAutomation({ env: process.env, devtoolsPort }),
  })
  // Conversas e sessões do Claude e do Codex ficam no login do sistema e na pasta de cada perfil de conta.
  const providerRoots = (providerId, systemDir, envKey) => {
    const roots = new Map([[path.join(require('node:os').homedir(), systemDir), null]])
    for (const conta of cliAccounts.list()) {
      if (conta.providerId !== providerId) continue
      try {
        const dir = cliAccounts.buildEnv(conta.id, providerId)[envKey]
        if (dir && !roots.has(dir)) roots.set(dir, conta.id)
      } catch {
        // conta removida no meio da leitura
      }
    }
    return [...roots].map(([dir, accountId]) => ({ dir, accountId }))
  }
  const claudeRoots = () => providerRoots('claude', '.claude', 'CLAUDE_CONFIG_DIR')
  // Antes do registro abaixo, que apaga as capturas da execução anterior.
  try {
    const canvasRepository = createCanvasRepository(storageDatabase)
    const nodes = canvasRepository.list()
    continueAfterUpdate.expect(nodes.filter((node) => node.type === 'terminal').map((node) => [`canvas:${node.id}`, node.data?.label?.trim() || 'Felixo']))
    acertarConversasNaAbertura({
      sessionsDir: claudeStatusline.sessionsDir,
      nodes,
      saveNode: (node) => canvasRepository.save(node),
      configDirOf: (accountId) => (accountId ? cliAccounts.buildEnv(accountId, 'claude').CLAUDE_CONFIG_DIR : process.env.CLAUDE_CONFIG_DIR),
    })
  } catch (error) {
    console.error('[felixo] conversas dos blocos não conferidas:', error instanceof Error ? error.message : error)
  }
  agentUsageWatching = registerAgentUsageIpcHandlers({
    service: agentUsageService,
    statuslineDir: claudeStatuslineDir,
    statusline: claudeStatusline,
    getMainWindow,
    getClaudeRoots: () => claudeRoots().map((root) => root.dir),
    getCodexRoots: () => providerRoots('codex', '.codex', 'CODEX_HOME').map((root) => root.dir),
    listExternalSessions: () => listExternalClaudeSessions({ roots: claudeRoots() }),
    getActiveSessions: () => ptyHandlers?.manager?.listarSessoesParaUso?.() ?? [],
    onSessionReading: (reading) => {
      agentSessionLog.observeReading(reading)
      ptyHandlers?.manager?.followAgentSession(reading.ptySessionId, reading.agentSessionId)
    },
    onSessionReadings: (leituras) => agentLaunchWatching?.registrarCustos(leituras),
    powerMonitor,
    onSchedulerMetrics: (event) => logQaEvent(event),
  })
  // Agente na nuvem: a conta escolhida vira o ambiente do `claude --cloud`
  // pelo mesmo cadastro que os terminais usam; sem conta vale o Login do sistema.
  cloudSessionService = createCloudSessionService({
    resolveProfileEnv: (accountId) => {
      if (cliAccounts.isApiKeyAccount(accountId)) {
        throw new Error(
          'A sessão na nuvem precisa de uma conta do Claude com login; conta por chave de API não serve.',
        )
      }
      return cliAccounts.buildEnv(accountId, 'claude')
    },
    // Falha de integração com o Claude fica rastreável no QA Logger, sem a
    // tarefa, a mensagem, a pasta nem o ID da sessão.
    onEvent: (event) => logQaEvent({ scope: 'cloud-session', ...describeCloudSessionEvent(event) }),
  })
  registerCloudSessionIpcHandlers({
    ipcMain,
    service: cloudSessionService,
    // Mesma troca do "Abrir no navegador" do cartão de pedido: na instância de
    // automação que pediu falha de navegador, nada abre.
    shell: automationShell ?? shell,
  })

  // Conversas começadas no celular: um `claude remote-control` por pasta escolhida (desligado por padrão).
  phoneSessions = createPhoneSessions({
    settings: settingsRepository,
    baseDir: path.join(appPaths.userData, 'phone-sessions'),
    homeDir: require('node:os').homedir(),
    listProjects: projectsHandlers.listProjectRoots,
    validateAccount: (accountId) =>
      cliAccounts.isApiKeyAccount(accountId)
        ? { ok: false, message: appText('O celular precisa de uma conta do Claude com login; chave de API não serve.', "Your phone needs a Claude account with a login; an API key won't work.") }
        : cliAccounts.validateAccount(accountId, 'claude'),
    // Também no Login do sistema: com uma chave de API herdada, o Claude recusa o Remote Control.
    buildEnv: (accountId) =>
      applyProfileEnv(createCliEnv(), { providerId: 'claude', profileEnv: accountId ? cliAccounts.buildEnv(accountId, 'claude') : {} }),
    getVersion: () => agentCliVersions.get('claude'),
    gmailComEnvio: () => readGmailComEnvio(settingsRepository),
    nodeDir: () => claudeStatusline.nodeDir(),
    resolveClaude: (env) => resolveNativeClaude({ env }).command,
    ask: (pergunta) => criarPerguntaNativa(getMainWindow())(pergunta),
    endAnswerTerminal: (settingsFile) => {
      for (const { sessionId, args } of ptyHandlers?.manager?.listarSessoesVivas?.() ?? []) {
        if (!args?.includes(settingsFile)) continue
        ptyHandlers.manager.kill(sessionId, { force: true })
        getMainWindow()?.webContents.send('phone-sessions:answered', { nodeId: sessionId.replace(/^canvas:/, '') })
      }
    },
    powerSaveBlocker,
    emit: (channel, payload) => {
      const target = getMainWindow()
      if (target && !target.isDestroyed()) target.webContents.send(channel, payload)
    },
  })
  registerPhoneSessionsIpc({
    ipcMain,
    service: phoneSessions,
    pickFolder: async () => {
      const title = appText('Pasta que o celular pode abrir', 'Folder your phone can open')
      const { canceled, filePaths } = await (automationProjectDialog ?? dialog).showOpenDialog(getMainWindow(), { title, properties: ['openDirectory'] })
      return canceled ? null : (filePaths[0] ?? null)
    },
  })
  void phoneSessions.start().catch((error) => logQaEvent({ level: 'error', scope: 'phone-sessions', message: error.message }))

  // Bloco de conversa do Claude por chave de API: um `claude -p` por bloco,
  // no ambiente da conta (perfil + ANTHROPIC_API_KEY), sem as credenciais
  // herdadas do app.
  claudeApiSessions = createClaudeApiSessionManager({
    spawnProcess: (command, args, options) => require('cross-spawn')(command, args, options),
    validateAccount: (accountId) => {
      if (!cliAccounts.isApiKeyAccount(accountId)) {
        return { ok: false, message: 'Escolha uma conta do Claude por chave de API.' }
      }
      return cliAccounts.validateAccount(accountId, 'claude')
    },
    buildAccountEnv: (accountId) =>
      createAccountCliEnv({ providerId: 'claude', profileEnv: cliAccounts.buildEnv(accountId, 'claude') }),
    emit: (sessionId, event) => {
      const window = getMainWindow()
      if (window && !window.isDestroyed()) {
        window.webContents.send('claude-api:event', { sessionId, event })
      }
    },
    log: (entry) => logQaEvent({ scope: 'claude-api', ...entry }),
    writeContextFile: (sessionId, text) => {
      const dir = path.join(appPaths.userData, 'claude-api-context')
      fs.mkdirSync(dir, { recursive: true })
      const file = path.join(dir, `${sessionId}.md`)
      fs.writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 })
      return file
    },
  })
  // Pasta de conversas da conta: só conta por chave, nunca a de outra conta.
  const claudeApiConfigDir = (accountId) =>
    cliAccounts.isApiKeyAccount(accountId)
      ? cliAccounts.buildEnv(accountId, 'claude').CLAUDE_CONFIG_DIR
      : null
  registerClaudeApiIpcHandlers({
    ipcMain,
    manager: claudeApiSessions,
    sessions: {
      list: ({ accountId, cwd }) => listClaudeApiSessions({ configDir: claudeApiConfigDir(accountId), cwd }),
      read: ({ accountId, cwd, sessionId }) =>
        readClaudeApiTranscript({ configDir: claudeApiConfigDir(accountId), cwd, sessionId }),
    },
  })

  // Expõe a versão empacotada (definida pelo CI no release, não no
  // package.json versionado) para a interface conseguir mostrá-la.
  ipcMain.handle('app:get-version', () => resolveRuntimeAppVersion())

  // "Reiniciar agora" das configurações que só valem ao reabrir. Os terminais
  // morrem antes do `quit` para a guarda de fechamento não perguntar de novo.
  registerAppRelaunchIpcHandlers({
    ipcMain,
    app,
    countLiveSessions: () => ptyHandlers?.manager?.contarSessoesVivas?.({ foraDoServico: agentKeeper.enabled() }) ?? 0,
    quit: () => {
      agentKeeper.markRestarting()
      ptyHandlers?.manager?.killAll?.({ force: true, keepService: agentKeeper.keepsSessions() })
      // No AppImage o processo novo já nasceu: sem isto ele acharia este marcador.
      performanceRecovery?.close()
      app.quit()
    },
  })

  ipcMain.handle('quick-question:get-pending', () => {
    const pending = pendingQuickQuestion
    pendingQuickQuestion = false
    return pending
  })
  ipcMain.handle('quick-question:folder', () => ensureQuickQuestionFolder(app.getPath('userData')))

  ipcMain.handle('file:get-pending', () => {
    const filePath = pendingFilePath
    pendingFilePath = null
    return filePath ? readOpenedFile(filePath) : null
  })

  // A detecção roda `--version` de cada CLI: a instância roteirizada não roda nenhuma.
  // A versão das CLIs de agente sai daqui mesmo, sem um segundo `--version`.
  const startupCliDetection = fakeAuthCommandRunner ? Promise.resolve([]) : detectAllClis(createCliEnv())
  agentCliVersions.seed(startupCliDetection)
  startupCliDetection.then((results) => {
    logQaEvent({
      level: 'info',
      scope: 'app:startup',
      message: 'CLI detection completed.',
      details: {
        summary: formatDetectionSummary(results),
        detected: results.filter((r) => r.detected).map((r) => r.name),
        missing: results.filter((r) => !r.detected).map((r) => r.name),
        userData: appPaths.userData,
        database: storageDatabase.path,
        isPackaged: appPaths.isPackaged,
        platform: appPaths.platform,
        graphics: graphicsStatus(),
      },
    })
  })

  app.on('activate', () => mainWindowLifecycle.ensure())
})

// `will-quit`, não `before-quit`: este vem ANTES do `close` das janelas, e os
// terminais morriam ali. A guarda de fechamento contava zero, e o ⌘+Q e o Sair
// da bandeja encerravam os agentes sem perguntar.
app.on('will-quit', (event) => {
  mainWindowLifecycle.stop()
  // Sessões ainda abertas ao fechar o app ficam marcadas como encerradas com ele.
  try {
    agentSessionLog?.closeOpen('app_closed')
  } catch {
    // O registro nunca impede o app de fechar.
  }
  agentScheduleService?.stop()
  // Instalação de CLI no meio: a saída espera o npm/pip morrer (e a versão anterior voltar) e
  // este handler roda de novo. Os timers param antes, para nada nascer durante a espera.
  cliAutoInstall?.stop()
  if (holdQuitForInstalls(event, app)) return
  // As conversas do celular rodam em servidores do app: nenhum fica no ar sem ele.
  if (phoneSessions?.holdQuit(event, app)) return
  // No "Sair" o serviço de terminais encerra antes de o app terminar; atualização e reinício só o soltam.
  if (agentKeeper?.holdQuit(event, app)) return
  // Os terminais encerram já aqui, com o resto do app de pé: no Windows a saída espera o aviso de fim de cada shell,
  // que derruba o processo quando chega com o Node já saindo. A última saída vai para o disco antes.
  ptyHandlers?.manager?.outputArchive?.flushAllSync?.()
  ptyHandlers?.manager?.killAll?.({ force: true, keepService: Boolean(agentKeeper?.keepsSessions()) })
  if (holdQuitForShells(event, app)) return
  // Nenhum instalador de MCP continua rodando depois do app.
  mcpCatalog?.encerrar()
  remotionProjeto?.encerrar()
  mcpCodexLogin?.encerrar()
  mcpSaude?.encerrar()
  githubLogin?.cancelar()
  approvalWindowReminder?.stop()
  // Interrompe gerações de imagem em andamento (mata o filho do Openia e a pasta temporária).
  openiaImageService?.shutdown()
  openiaMcp?.encerrar()
  // Encerra os PTY descartáveis de um disparo em andamento.
  cloudSessionService?.dispose()
  claudeApiSessions?.stopAll()
  if (agentBrowserWatching) {
    try {
      agentBrowserWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentBrowserWatching = null
  }

  if (agentWebpageInspectWatching) {
    try {
      agentWebpageInspectWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentWebpageInspectWatching = null
  }

  if (agentWebpageActWatching) {
    try {
      agentWebpageActWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentWebpageActWatching = null
  }

  agentRequestFollowup?.parar()
  agentRequestFollowup = null
  if (githubRequestWatching) {
    try {
      githubRequestWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    githubRequestWatching = null
  }

  if (agentCanvasReadWatching) {
    try {
      agentCanvasReadWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentCanvasReadWatching = null
  }

  if (agentCanvasWriteWatching) {
    try {
      agentCanvasWriteWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentCanvasWriteWatching = null
  }

  if (agentQuestionWatching) {
    try {
      agentQuestionWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentQuestionWatching = null
  }

  if (agentReviewWatching) {
    try {
      agentReviewWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentReviewWatching = null
  }

  if (agentLaunchWatching) {
    try {
      agentLaunchWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentLaunchWatching = null
  }

  if (agentScriptWatching) {
    try {
      agentScriptWatching.pararDeObservarPedidos()
    } catch {
      // Best effort during app shutdown.
    }
    agentScriptWatching = null
  }

  routineWatching?.pararDeObservarPedidos()
  routineWatching = null
  systemRecipeWatching?.pararDeObservarPedidos()
  systemRecipeWatching = null

  if (agentUsageWatching) {
    try {
      agentUsageWatching.stopWatching()
    } catch {
      // Best effort during app shutdown.
    }
    agentUsageWatching = null
  }

  notionHandlers = null

  if (stopAccountChainSweeper) {
    stopAccountChainSweeper()
    stopAccountChainSweeper = null
  }

  if (cliAutoInstall) {
    try {
      cliAutoInstall.stop()
    } catch {
      // Best effort during app shutdown.
    }
    cliAutoInstall = null
  }

  // Antes de soltá-los: os arquivos de contexto de quem segue vivo não expiram.
  const aindaVivas = new Set(agentKeeper?.keepsSessions() ? ptyHandlers?.manager?.sessoesNoServico() : [])

  if (ptyHandlers) {
    try {
      ptyHandlers.dispose()
    } catch {
      // Best effort during app shutdown.
    }
    ptyHandlers = null
  }
  agentKeeper?.disconnect()

  if (canvasFilesHandlers) {
    try {
      canvasFilesHandlers.dispose()
    } catch {
      // Best effort during app shutdown.
    }
    canvasFilesHandlers = null
  }

  if (contextFilesHandlers) {
    void contextFilesHandlers.dispose({ keep: aindaVivas }).catch(() => {})
    contextFilesHandlers = null
  }

  if (textFileHandlers) {
    try {
      textFileHandlers.dispose()
    } catch {
      // Best effort during app shutdown.
    }
    textFileHandlers = null
  }

  const terminalLogStoreToClose = terminalLogStore
  terminalLogStore = null

  if (terminalLogStoreToClose) {
    void terminalLogStoreToClose.dispose().catch(() => {})
  }

  const databaseToClose = storageDatabase
  storageDatabase = null
  settingsRepository = null

  if (databaseToClose) {
    try {
      databaseToClose.close()
    } catch {
      // Best effort during app shutdown.
    }
  }
})

// No Windows e no Linux o instalador da atualização já está rodando quando o app
// recebe o pedido de sair: perguntar ali deixaria um à espera do outro.
autoUpdater.on('before-quit-for-update', () => {
  // O app sai para voltar: o que vive no serviço de terminais fica.
  agentKeeper?.markRestarting()
  if (process.platform !== 'darwin') {
    ptyHandlers?.manager?.killAll?.({ force: true, keepService: Boolean(agentKeeper?.keepsSessions()) })
  }
})

app.on('window-all-closed', () => {
  // Vale também no macOS: fechar a janela encerra o app e os agentes (a guarda perguntou antes).
  if (
    shouldQuitWhenAllWindowsClosed({
      isReleaseSmoke,
      // As janelas ocultas da migração de origem fecham antes da principal existir.
      mainWindowCreated: mainWindowLifecycle.wasCreated(),
    })
  ) {
    app.quit()
  }
})
