const { contextBridge, ipcRenderer, webFrame, webUtils } = require('electron')

const WINDOW_FOCUS_CHANNEL = 'window:focus-state'
const GPU_PREFERENCE_CHANGED_CHANNEL = 'graphics:gpu-preference-changed'
const AGENT_BROWSER_CHANNEL = 'agent-browser:open-webpage'
const pendingAgentBrowserEvents = []
const agentBrowserListeners = new Set()
const IMAGE_GENERATED_CHANNEL = 'canvas:image-generated'
const pendingImageGeneratedEvents = []
const imageGeneratedListeners = new Set()

// The main process may deliver an embedded request at did-finish-load, before
// React has mounted CanvasView and subscribed. Keep that small event in the
// isolated preload bridge until the renderer registers its listener.
ipcRenderer.on(AGENT_BROWSER_CHANNEL, (_event, data) => {
  if (agentBrowserListeners.size === 0) {
    pendingAgentBrowserEvents.push(data)
    return
  }

  for (const listener of agentBrowserListeners) listener(data)
})

ipcRenderer.on(IMAGE_GENERATED_CHANNEL, (_event, data) => {
  if (imageGeneratedListeners.size === 0) {
    pendingImageGeneratedEvents.push(data)
    return
  }

  for (const listener of imageGeneratedListeners) listener(data)
})

/** Contas das CLIs e do GitHub mudaram (um canal só: a conta do GitHub é uma conta do app). */
function onAccountsChanged(callback) {
  const handler = () => callback()
  ipcRenderer.on('accounts:changed', handler)
  return () => ipcRenderer.removeListener('accounts:changed', handler)
}

contextBridge.exposeInMainWorld('felixo', {
  platform: process.platform,
  versions: {
    chrome: process.versions.chrome,
    electron: process.versions.electron,
    node: process.versions.node,
  },
  windowFocus: {
    onChange: (callback) => {
      const handler = (_event, focused) => callback(Boolean(focused))
      ipcRenderer.on(WINDOW_FOCUS_CHANNEL, handler)
      return () => ipcRenderer.removeListener(WINDOW_FOCUS_CHANNEL, handler)
    },
  },
  // Zoom da janela (Ctrl+=/−/0 e Configurações > Aparência, `window-zoom-shortcuts.cjs`); 1 sem zoom. O
  // `context-menu` do <webview> entrega o ponto do clique em DIP da janela, e
  // o menu de link é desenhado em pixels CSS da página do app: a conversão é
  // dividir por este fator. Lido a cada gesto, porque o zoom muda sem aviso.
  windowZoom: {
    getFactor: () => webFrame.getZoomFactor(),
    // 'in' | 'out' | 'reset': o main aplica com os limites dele e grava.
    apply: (action) => ipcRenderer.send('window-zoom:apply', action),
  },
  // Tela cheia do app inteiro (F11, ou ⌃⌘F no macOS; `windows/full-screen.cjs`).
  windowFullScreen: {
    get: () => ipcRenderer.invoke('window-full-screen:get'),
    toggle: () => ipcRenderer.send('window-full-screen:toggle'),
    onChanged: (callback) => {
      const handler = (_event, cheia) => callback(cheia)
      ipcRenderer.on('window-full-screen:changed', handler)
      return () => ipcRenderer.removeListener('window-full-screen:changed', handler)
    },
  },
  // Um link pedido pelo menu (ou pelo botão da Página Web) que não abriu: a
  // política recusou, ou o sistema não entregou a um navegador.
  externalLinks: {
    onOpenFailed: (callback) => {
      const handler = (_event, failure) => callback(failure)
      ipcRenderer.on('external-links:open-failed', handler)
      return () => ipcRenderer.removeListener('external-links:open-failed', handler)
    },
  },
  getFilePath: (file) => webUtils?.getPathForFile(file) ?? '',
  getVersion: () => ipcRenderer.invoke('app:get-version'),
  // Reinicia o app; com terminal vivo o main devolve `needsConfirmation` até receber `confirmed: true`.
  relaunch: (request) => ipcRenderer.invoke('app:relaunch', { confirmed: request?.confirmed === true }),
  performanceRecovery: {
    status: () => ipcRenderer.invoke('performance-recovery:status'),
    acknowledge: () => ipcRenderer.invoke('performance-recovery:acknowledge'),
  },
  graphics: {
    getConfig: () => ipcRenderer.invoke('graphics:get-config'),
    setMode: (mode) => ipcRenderer.invoke('graphics:set-mode', mode),
    dismissRecommendation: () => ipcRenderer.invoke('graphics:dismiss-recommendation'),
    setGpuPreference: (preference) => ipcRenderer.invoke('graphics:set-gpu-preference', preference),
    acknowledgeGpuFallback: () => ipcRenderer.invoke('graphics:acknowledge-gpu-fallback'),
    // A volta automática para Automático pode acontecer depois que a tela já
    // leu a configuração (a GPU desliga no meio da sessão).
    onGpuPreferenceChange: (callback) => {
      const handler = (_event, gpu) => callback(gpu)
      ipcRenderer.on(GPU_PREFERENCE_CHANGED_CHANNEL, handler)
      return () => ipcRenderer.removeListener(GPU_PREFERENCE_CHANGED_CHANNEL, handler)
    },
  },
  hardware: {
    getProfile: () => ipcRenderer.invoke('hardware:get-profile'),
  },
  // Adição do n8n: a tela só pede a ação; comando e argumentos do Docker ficam no main.
  n8n: {
    status: () => ipcRenderer.invoke('n8n:status'),
    install: (request) => ipcRenderer.invoke('n8n:install', { confirmed: request?.confirmed === true }),
    enableExternalRunners: (request) => ipcRenderer.invoke('n8n:enable-runners', { confirmed: request?.confirmed === true }),
    update: (request) => ipcRenderer.invoke('n8n:update', { confirmed: request?.confirmed === true }),
    onProgress: (callback) => {
      const handler = (_event, progresso) => callback(progresso)
      ipcRenderer.on('n8n:progress', handler)
      return () => ipcRenderer.removeListener('n8n:progress', handler)
    },
    start: () => ipcRenderer.invoke('n8n:start'),
    stop: () => ipcRenderer.invoke('n8n:stop'),
    setAutostart: (ligado) => ipcRenderer.invoke('n8n:set-autostart', ligado === true),
    uninstall: () => ipcRenderer.invoke('n8n:uninstall'),
    deleteData: (request) => ipcRenderer.invoke('n8n:delete-data', { confirmed: request?.confirmed === true }),
    connectUrl: (url) => ipcRenderer.invoke('n8n:connect-url', String(url ?? '')),
    disconnect: () => ipcRenderer.invoke('n8n:disconnect'),
    openEditor: (request) => ipcRenderer.invoke('n8n:open-editor', {
      workflowId: request?.workflowId,
      executionId: request?.executionId,
    }),
    executions: (request) => ipcRenderer.invoke('n8n:executions', { workflowId: request?.workflowId }),
    watchFailures: (ligado) => ipcRenderer.invoke('n8n:watch-failures', ligado === true),
    onFailures: (callback) => {
      const handler = (_event, falhas) => callback(falhas)
      ipcRenderer.on('n8n:failures', handler)
      return () => ipcRenderer.removeListener('n8n:failures', handler)
    },
    retryExecution: (request) => ipcRenderer.invoke('n8n:execution-retry', { id: request?.id, confirmed: request?.confirmed === true }),
    stopExecution: (request) => ipcRenderer.invoke('n8n:execution-stop', { id: request?.id, confirmed: request?.confirmed === true }),
    setApiKey: (key) => ipcRenderer.invoke('n8n:set-api-key', String(key ?? '')),
    clearApiKey: () => ipcRenderer.invoke('n8n:clear-api-key'),
    // O token do MCP só entra: nenhuma resposta o devolve.
    setMcpToken: (token) => ipcRenderer.invoke('n8n:set-mcp-token', String(token ?? '')),
    clearMcpToken: () => ipcRenderer.invoke('n8n:clear-mcp-token'),
  },
  // Só modo e contagem por área; nenhum segredo cruza para o renderer.
  vault: {
    status: () => ipcRenderer.invoke('vault:status'),
  },
  // Estado do tutorial do canvas: o main é a única autoridade (SQLite com
  // compare-and-set), e a leitura traz a política de automação decidida lá.
  onboarding: {
    read: () => ipcRenderer.invoke('onboarding:read'),
    write: (request) => ipcRenderer.invoke('onboarding:write', request),
    // "Abrir o tutorial sozinho": vale a partir da próxima abertura do app.
    getAutoOpen: () => ipcRenderer.invoke('onboarding:get-auto-open'),
    setAutoOpen: (enabled) => ipcRenderer.invoke('onboarding:set-auto-open', enabled),
  },
  routines: {
    list: () => ipcRenderer.invoke('routines:list'),
    remove: (id) => ipcRenderer.invoke('routines:remove', { id }),
    setPaused: (id, pausada) => ipcRenderer.invoke('routines:set-paused', { id, pausada }),
  },
  systemRecipes: {
    history: () => ipcRenderer.invoke('system-recipes:history'),
    undo: (id) => ipcRenderer.invoke('system-recipes:undo', { id }),
  },
  autostart: {
    getConfig: () => ipcRenderer.invoke('autostart:get-config'),
    setEnabled: (enabled) => ipcRenderer.invoke('autostart:set-enabled', enabled),
  },
  // Esta ponte só existe na instância isolada iniciada por `felixo devtools`.
  // Não é carregada pelo app normal nem pela instância com perfil real.
  ...(process.env.FELIXO_DEVTOOLS_PORT
    ? {
        devtools: {
          capturePage: () => ipcRenderer.invoke('devtools:capture-page'),
          mainEval: (expression) => ipcRenderer.invoke('devtools:main-eval', expression),
          // O smoke de interações injeta este sinal numa sessão isolada para
          // que o renderer use o store de PTY fake e nunca abra um CLI real.
          mockPty: process.env.FELIXO_DEVTOOLS_MOCK_PTY === '1',
          // A primeira abertura como a pessoa vê (tutorial e pergunta de idioma), só quando o roteiro pede.
          onboarding: process.env.FELIXO_DEVTOOLS_ONBOARDING === '1',
        },
      }
    : {}),
  cli: {
    send: (params) => ipcRenderer.invoke('cli:send', params),
    stop: (params) => ipcRenderer.invoke('cli:stop', params),
    resetThread: (params) => ipcRenderer.invoke('cli:reset-thread', params),
    listOfficial: () => ipcRenderer.invoke('cli:list-official'),
    installOfficial: (params) => ipcRenderer.invoke('cli:install-official', params),
    cancelInstallOfficial: (params) => ipcRenderer.invoke('cli:cancel-install-official', params),
    openOfficialLogin: (params) =>
      ipcRenderer.invoke('cli:open-official-login', params),
    getOfficialAccountStatus: (params) =>
      ipcRenderer.invoke('cli:official-account-status', params),
    getOfficialAccountSessions: (params) =>
      ipcRenderer.invoke('cli:official-account-sessions', params),
    switchOfficialAccount: (params) =>
      ipcRenderer.invoke('cli:switch-official-account', params),
    orchestrationStatus: (params) =>
      ipcRenderer.invoke('cli:orchestration-status', params),
    // Troca de provedor do orquestrador: o renderer só lista e responde; quem
    // decide e executa é o runner no main.
    listProviderSwitches: () => ipcRenderer.invoke('cli:provider-switch:list'),
    respondProviderSwitch: (params) =>
      ipcRenderer.invoke('cli:provider-switch:respond', params),
    getTerminalLogs: () => ipcRenderer.invoke('cli:terminal-logs:get'),
    clearTerminalLogs: (params) =>
      ipcRenderer.invoke('cli:terminal-logs:clear', params),
    onStream: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('cli:stream', handler)
      return () => ipcRenderer.removeListener('cli:stream', handler)
    },
    onRawOutput: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('cli:terminal-output', handler)
      return () => ipcRenderer.removeListener('cli:terminal-output', handler)
    },
    onTerminalOutput: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('cli:terminal-output', handler)
      return () => ipcRenderer.removeListener('cli:terminal-output', handler)
    },
  },
  openia: {
    listInterfaces: () => ipcRenderer.invoke('openia:list-interfaces'),
    listModels: (params) => ipcRenderer.invoke('openia:list-models', params),
    keyStatus: () => ipcRenderer.invoke('openia:key-status'),
    setKey: (params) => ipcRenderer.invoke('openia:set-key', params),
    // Geração de imagem: o renderer só pede { prompt, model, requestId } e recebe estados/artefatos
    // já saneados; nunca chave, cabeçalho, stderr nem caminho de saída.
    listImageModels: () => ipcRenderer.invoke('openia:image-models'),
    imagePricing: (params) => ipcRenderer.invoke('openia:image-pricing', params),
    generateImage: (params) => ipcRenderer.invoke('openia:generate-image', params),
    cancelImage: (params) => ipcRenderer.invoke('openia:cancel-image', params),
    imageStatus: (params) => ipcRenderer.invoke('openia:image-status', params),
  },
  pty: {
    spawn: (params) => ipcRenderer.invoke('pty:spawn', params),
    write: (params) => ipcRenderer.invoke('pty:write', params),
    resize: (params) => ipcRenderer.invoke('pty:resize', params),
    kill: (params) => ipcRenderer.invoke('pty:kill', params),
    // Só existe com o serviço de terminais em jogo: sem ele o canvas segue síncrono, como sempre.
    ...(process.argv.includes('--felixo-agentes-vivos') ? { survivors: () => ipcRenderer.invoke('pty:survivors') } : {}),
    liveSessions: () => ipcRenderer.invoke('pty:live-sessions'),
    onData: (callback) => {
      // O main manda em lote ([{ sessionId, data }, ...]); quem assina recebe um evento por sessão.
      const handler = (_event, payload) => {
        if (!Array.isArray(payload)) return callback(payload)
        for (const item of payload) {
          try {
            callback(item)
          } catch (error) {
            // Erro de uma sessão não pode tirar a saída das outras do mesmo lote.
            queueMicrotask(() => {
              throw error
            })
          }
        }
      }
      ipcRenderer.on('pty:data', handler)
      return () => ipcRenderer.removeListener('pty:data', handler)
    },
    onExit: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('pty:exit', handler)
      return () => ipcRenderer.removeListener('pty:exit', handler)
    },
    onSession: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('pty:session', handler)
      return () => ipcRenderer.removeListener('pty:session', handler)
    },
    cliVersions: () => ipcRenderer.invoke('pty:cli-versions'),
    listSessions: (params) => ipcRenderer.invoke('pty:list-sessions', params),
    readArchive: (params) => ipcRenderer.invoke('pty:archive-read', params),
    clearArchive: () => ipcRenderer.invoke('pty:archive-clear'),
    readConversation: (params) => ipcRenderer.invoke('pty:read-conversation', params),
    flow: (params) => ipcRenderer.invoke('pty:flow', params),
  },
  projects: {
    pickFolder: () => ipcRenderer.invoke('projects:pick-folder'),
    pickBrowseFolder: () => ipcRenderer.invoke('projects:pick-browse-folder'),
    thumbnail: (params) => ipcRenderer.invoke('projects:thumbnail', params),
    detectRepos: (folderPath) => ipcRenderer.invoke('projects:detect-repos', folderPath),
    openFolder: (folderPath) => ipcRenderer.invoke('projects:open-folder', folderPath),
    list: () => ipcRenderer.invoke('projects:list'),
    save: (project) => ipcRenderer.invoke('projects:save', project),
    delete: (projectId) => ipcRenderer.invoke('projects:delete', projectId),
    loadActiveIds: () => ipcRenderer.invoke('projects:load-active-ids'),
    saveActiveIds: (projectIds) =>
      ipcRenderer.invoke('projects:save-active-ids', projectIds),
    buildDocsIndex: (params) =>
      ipcRenderer.invoke('projects:build-docs-index', params),
    listDirectory: (params) =>
      ipcRenderer.invoke('projects:list-directory', params),
  },
  notes: {
    list: () => ipcRenderer.invoke('notes:list'),
    save: (note) => ipcRenderer.invoke('notes:save', note),
    delete: (noteId) => ipcRenderer.invoke('notes:delete', noteId),
  },
  notion: {
    listConnections: () => ipcRenderer.invoke('notion:connections:list'),
    saveConnection: (input) => ipcRenderer.invoke('notion:connections:save', input),
    removeConnection: (connectionId) =>
      ipcRenderer.invoke('notion:connections:remove', connectionId),
    testConnection: (connectionId) =>
      ipcRenderer.invoke('notion:connections:test', connectionId),
    listDatabases: (input) => ipcRenderer.invoke('notion:databases:list', input),
    listTasks: (input) => ipcRenderer.invoke('notion:tasks:list', input),
    getCachedTasks: (input) => ipcRenderer.invoke('notion:tasks:cached', input),
    getTaskContent: (input) => ipcRenderer.invoke('notion:tasks:content', input),
    createTask: (input) => ipcRenderer.invoke('notion:tasks:create', input),
    updateTask: (input) => ipcRenderer.invoke('notion:tasks:update', input),
    archiveTask: (input) => ipcRenderer.invoke('notion:tasks:archive', input),
    cliStatus: () => ipcRenderer.invoke('notion:cli:status'),
    installCli: () => ipcRenderer.invoke('notion:cli:install'),
  },
  canvas: {
    list: () => ipcRenderer.invoke('canvas:list'),
    save: (node) => ipcRenderer.invoke('canvas:save', node),
    delete: (nodeId) => ipcRenderer.invoke('canvas:delete', nodeId),
    clear: () => ipcRenderer.invoke('canvas:clear'),
    exportBundle: (state) => ipcRenderer.invoke('canvas:export', state),
    validateImport: (content) => ipcRenderer.invoke('canvas:validate-import', content),
    importBundle: (content) => ipcRenderer.invoke('canvas:import', content),
    listEdges: () => ipcRenderer.invoke('canvas:list-edges'),
    saveEdge: (edge) => ipcRenderer.invoke('canvas:save-edge', edge),
    deleteEdge: (edgeId) => ipcRenderer.invoke('canvas:delete-edge', edgeId),
    getFileLinkPrompt: () => ipcRenderer.invoke('canvas:get-file-link-prompt'),
    setFileLinkPrompt: (prompt) =>
      ipcRenderer.invoke('canvas:set-file-link-prompt', prompt),
    getFileBootstrapPrompt: () =>
      ipcRenderer.invoke('canvas:get-file-bootstrap-prompt'),
    setFileBootstrapPrompt: (prompt) =>
      ipcRenderer.invoke('canvas:set-file-bootstrap-prompt', prompt),
    getQualityStandard: () => ipcRenderer.invoke('canvas:get-quality-standard'),
    setQualityStandard: (params) =>
      ipcRenderer.invoke('canvas:set-quality-standard', params),
    getSkills: () => ipcRenderer.invoke('canvas:get-skills'),
    setSkills: (skills) => ipcRenderer.invoke('canvas:set-skills', skills),
    listAvailableSkills: () => ipcRenderer.invoke('canvas:list-available-skills'),
    setSkillsSettings: (params) => ipcRenderer.invoke('canvas:set-skills-settings', params),
    onAgentBrowserOpen: (callback) => {
      agentBrowserListeners.add(callback)
      while (pendingAgentBrowserEvents.length > 0) {
        callback(pendingAgentBrowserEvents.shift())
      }
      return () => agentBrowserListeners.delete(callback)
    },
    // Pedidos de agente para abrir página esperam a pessoa escolher o destino.
    listBrowserRequests: () => ipcRenderer.invoke('agent-browser:list-requests'),
    decideBrowserRequest: (params) => ipcRenderer.invoke('agent-browser:decide', params),
    onBrowserRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('agent-browser:requests', handler)
      return () => ipcRenderer.removeListener('agent-browser:requests', handler)
    },
    // Pedidos de agente para olhar (captura ou DOM) um bloco Página Web.
    listWebpageInspectRequests: () => ipcRenderer.invoke('agent-webpage:list-requests'),
    decideWebpageInspectRequest: (params) => ipcRenderer.invoke('agent-webpage:decide', params),
    onWebpageInspectRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('agent-webpage:requests', handler)
      return () => ipcRenderer.removeListener('agent-webpage:requests', handler)
    },
    // Pedidos de agente para clicar e digitar num bloco Página Web, e a sessão curta que a pessoa abre.
    listWebpageActRequests: () => ipcRenderer.invoke('agent-webpage-act:list-requests'),
    decideWebpageActRequest: (params) => ipcRenderer.invoke('agent-webpage-act:decide', params),
    onWebpageActRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('agent-webpage-act:requests', handler)
      return () => ipcRenderer.removeListener('agent-webpage-act:requests', handler)
    },
    listWebpageActSessions: () => ipcRenderer.invoke('agent-webpage-act:list-sessions'),
    endWebpageActSession: (params) => ipcRenderer.invoke('agent-webpage-act:end-session', params),
    onWebpageActSessions: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('agent-webpage-act:sessions', handler)
      return () => ipcRenderer.removeListener('agent-webpage-act:sessions', handler)
    },
    listWriteRequests: () => ipcRenderer.invoke('canvas:list-write-requests'),
    resolveWriteRequest: (params) => ipcRenderer.invoke('canvas:resolve-write-request', params),
    reportSendDelivery: (params) => ipcRenderer.invoke('canvas:report-send-delivery', params),
    onWriteRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-write-requests', handler)
      return () => ipcRenderer.removeListener('canvas:agent-write-requests', handler)
    },
    onRequestAnswered: (callback) => {
      const handler = (_event, answer) => callback(answer)
      ipcRenderer.on('agent-requests:answered', handler)
      return () => ipcRenderer.removeListener('agent-requests:answered', handler)
    },
    // Escrita confirmada já foi persistida pelo processo principal; este
    // evento só avisa o renderer pra aplicar o mesmo `data` no nó vivo, sem
    // esperar um reload nem deixar a próxima autosave sobrescrever com a
    // cópia velha que o React ainda tem em memória.
    listQuestions: () => ipcRenderer.invoke('canvas:list-questions'),
    answerQuestion: (params) => ipcRenderer.invoke('canvas:answer-question', params),
    onQuestions: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-questions', handler)
      return () => ipcRenderer.removeListener('canvas:agent-questions', handler)
    },
    // Revisões produtor × checador em aberto; só a pessoa libera a escalada.
    listReviews: () => ipcRenderer.invoke('canvas:list-reviews'),
    releaseReview: (params) => ipcRenderer.invoke('canvas:release-review', params),
    onReviews: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-reviews', handler)
      return () => ipcRenderer.removeListener('canvas:agent-reviews', handler)
    },
    // Pedidos de um coordenador para abrir um agente por task: esperam a pessoa aceitar.
    listAgentLaunches: () => ipcRenderer.invoke('canvas:list-agent-launches'),
    decideAgentLaunch: (params) => ipcRenderer.invoke('canvas:decide-agent-launch', params),
    // Lote escrito pela própria pessoa no painel Orquestrador: o main só aplica os tetos à quantidade.
    planAgentLaunch: (params) => ipcRenderer.invoke('canvas:plan-agent-launch', params),
    // Scripts de usuário (Tampermonkey nativo) que um agente propõe: esperam a pessoa ler o código e aceitar.
    listAgentScripts: () => ipcRenderer.invoke('canvas:list-agent-scripts'),
    decideAgentScript: (params) => ipcRenderer.invoke('canvas:decide-agent-script', params),
    onAgentScripts: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-scripts', handler)
      return () => ipcRenderer.removeListener('canvas:agent-scripts', handler)
    },
    // Rotinas do sistema que um agente propõe criar ou remover: esperam o clique da pessoa.
    listRoutineRequests: () => ipcRenderer.invoke('canvas:list-routine-requests'),
    decideRoutineRequest: (params) => ipcRenderer.invoke('canvas:decide-routine-request', params),
    onRoutineRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:routine-requests', handler)
      return () => ipcRenderer.removeListener('canvas:routine-requests', handler)
    },
    // Ajustes do sistema que um agente propõe aplicar ou desfazer: esperam o clique da pessoa.
    listSystemRequests: () => ipcRenderer.invoke('canvas:list-system-requests'),
    decideSystemRequest: (params) => ipcRenderer.invoke('canvas:decide-system-request', params),
    onSystemRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:system-requests', handler)
      return () => ipcRenderer.removeListener('canvas:system-requests', handler)
    },
    // Comandos git/gh que um agente pede com OUTRA conta do GitHub (`felixo github pedir`).
    listGithubRequests: () => ipcRenderer.invoke('github:list-requests'),
    decideGithubRequest: (params) => ipcRenderer.invoke('github:decide-request', params),
    onGithubRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('github:agent-requests', handler)
      return () => ipcRenderer.removeListener('github:agent-requests', handler)
    },
    onAgentLaunches: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-launches', handler)
      return () => ipcRenderer.removeListener('canvas:agent-launches', handler)
    },
    onNodeUpdated: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas:agent-node-updated', handler)
      return () => ipcRenderer.removeListener('canvas:agent-node-updated', handler)
    },
    onImageGenerated: (callback) => {
      imageGeneratedListeners.add(callback)
      while (pendingImageGeneratedEvents.length > 0) {
        callback(pendingImageGeneratedEvents.shift())
      }
      return () => imageGeneratedListeners.delete(callback)
    },
  },
  canvasFiles: {
    list: () => ipcRenderer.invoke('canvas-file:list'),
    read: (params) => ipcRenderer.invoke('canvas-file:read', params),
    write: (params) => ipcRenderer.invoke('canvas-file:write', params),
    resolve: (params) => ipcRenderer.invoke('canvas-file:resolve', params),
    watch: (params) => ipcRenderer.invoke('canvas-file:watch', params),
    unwatch: (params) => ipcRenderer.invoke('canvas-file:unwatch', params),
    onChanged: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('canvas-file:changed', handler)
      return () => ipcRenderer.removeListener('canvas-file:changed', handler)
    },
  },
  contextFiles: {
    write: (params) => ipcRenderer.invoke('context-file:write', params),
    markPathTyped: (params) => ipcRenderer.invoke('context-file:path-typed', params),
    release: (params) => ipcRenderer.invoke('context-file:release', params),
    onReadStatus: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('context-file:read-status', handler)
      return () => ipcRenderer.removeListener('context-file:read-status', handler)
    },
  },
  // Arquivos de texto que ja existem no disco, abertos num bloco do canvas.
  // Diferente de `canvasFiles`, aqui o bloco nao e dono do arquivo: so aponta.
  textFiles: {
    pick: () => ipcRenderer.invoke('text-file:pick'),
    openInProject: (params) => ipcRenderer.invoke('text-file:open-in-project', params),
    openInVsCode: (params) => ipcRenderer.invoke('text-file:open-in-vscode', params),
    ideWindow: (params) => ipcRenderer.invoke('text-file:ide-window', params),
    read: (params) => ipcRenderer.invoke('text-file:read', params),
    mediaUrl: (params) => ipcRenderer.invoke('text-file:media-url', params),
    openInSystem: (params) => ipcRenderer.invoke('text-file:open-in-system', params),
    resolveEditor: () => ipcRenderer.invoke('text-file:resolve-editor'),
    write: (params) => ipcRenderer.invoke('text-file:write', params),
    watch: (params) => ipcRenderer.invoke('text-file:watch', params),
    unwatch: (params) => ipcRenderer.invoke('text-file:unwatch', params),
    onChanged: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('text-file:changed', handler)
      return () => ipcRenderer.removeListener('text-file:changed', handler)
    },
  },
  automations: {
    list: () => ipcRenderer.invoke('automations:list'),
    save: (automation) => ipcRenderer.invoke('automations:save', automation),
    delete: (automationId) =>
      ipcRenderer.invoke('automations:delete', automationId),
  },
  agentSchedule: {
    list: () => ipcRenderer.invoke('agent-schedule:list'),
    save: (input) => ipcRenderer.invoke('agent-schedule:save', input),
    remove: (nodeId) => ipcRenderer.invoke('agent-schedule:remove', nodeId),
    pending: () => ipcRenderer.invoke('agent-schedule:pending'),
    confirm: (noticeId) => ipcRenderer.invoke('agent-schedule:confirm', noticeId),
    dismiss: (noticeId) => ipcRenderer.invoke('agent-schedule:dismiss', noticeId),
    onDue: (callback) => {
      const handler = (_event, notice) => callback(notice)
      ipcRenderer.on('agent-schedule:due', handler)
      return () => ipcRenderer.removeListener('agent-schedule:due', handler)
    },
  },
  agentPermissions: {
    list: () => ipcRenderer.invoke('agent-permissions:list'),
    set: (params) => ipcRenderer.invoke('agent-permissions:set', params),
    onChanged: (callback) => {
      const handler = (_event, permissoes) => callback(permissoes)
      ipcRenderer.on('agent-permissions:changed', handler)
      return () => ipcRenderer.removeListener('agent-permissions:changed', handler)
    },
  },
  desktopAttention: {
    notify: (payload) => ipcRenderer.invoke('desktop-attention:notify', payload),
    setUnread: (count) => ipcRenderer.invoke('desktop-attention:set-unread', count),
    onOpen: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('desktop-attention:open', handler)
      return () => ipcRenderer.removeListener('desktop-attention:open', handler)
    },
  },
  // Janelas de outros programas na mesa: a tela manda quem está onde, o principal mexe; `live*` é a imagem ao vivo.
  windowDock: {
    availability: () => ipcRenderer.invoke('window-dock:availability'),
    list: () => ipcRenderer.invoke('window-dock:list'),
    sync: (state) => ipcRenderer.invoke('window-dock:sync', state),
    requestPermission: () => ipcRenderer.invoke('window-dock:request-permission'),
    openPermission: () => ipcRenderer.invoke('window-dock:open-permission'),
    gnomeExtension: (action) => ipcRenderer.invoke('window-dock:gnome-extension', action),
    liveSources: () => ipcRenderer.invoke('window-dock:live-sources'),
    liveChoose: (id) => ipcRenderer.invoke('window-dock:live-choose', id),
    liveRaise: (id) => ipcRenderer.invoke('window-dock:live-raise', id),
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('window-dock:event', handler)
      return () => ipcRenderer.removeListener('window-dock:event', handler)
    },
  },
  approvalWindows: {
    onWindow: (callback) => {
      const handler = (_event, window) => callback(window)
      ipcRenderer.on('approvals:window', handler)
      return () => ipcRenderer.removeListener('approvals:window', handler)
    },
  },
  models: {
    list: () => ipcRenderer.invoke('models:list'),
    save: (model) => ipcRenderer.invoke('models:save', model),
    delete: (modelId) => ipcRenderer.invoke('models:delete', modelId),
  },
  speech: {
    getConfig: () => ipcRenderer.invoke('speech:get-config'),
    saveConfig: (config) => ipcRenderer.invoke('speech:save-config', config),
    setKey: (key) => ipcRenderer.invoke('speech:set-key', key),
    clearKey: () => ipcRenderer.invoke('speech:clear-key'),
    transcribe: (params) => ipcRenderer.invoke('speech:transcribe', params),
    getMicrophoneStatus: () => ipcRenderer.invoke('speech:microphone-status'),
    requestMicrophone: () => ipcRenderer.invoke('speech:request-microphone'),
  },
  webviewProfiles: {
    list: () => ipcRenderer.invoke('webview-profiles:list'),
    save: (profile) => ipcRenderer.invoke('webview-profiles:save', profile),
    delete: (profileId) => ipcRenderer.invoke('webview-profiles:delete', profileId),
  },
  // Popup de um bloco Página Web negado por passar do limite (aviso no bloco).
  webviewPopups: {
    onBlocked: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('webview-popups:blocked', handler)
      return () => ipcRenderer.removeListener('webview-popups:blocked', handler)
    },
  },
  // Página Web mudando de janela: o processo principal guarda o histórico do guest para o novo.
  // Síncrono para o `<webview>` só sair depois de lido.
  webviewHistory: {
    keep: (guestId) => ipcRenderer.sendSync('webview-history:keep', guestId),
  },
  // Scripts de usuário instalados: as Configurações listam e o bloco Página Web diz quais rodaram.
  userscripts: {
    list: () => ipcRenderer.invoke('userscripts:list'),
    setActive: (params) => ipcRenderer.invoke('userscripts:set-active', params),
    remove: (params) => ipcRenderer.invoke('userscripts:remove', params),
    ranIn: (params) => ipcRenderer.invoke('userscripts:ran-in', params),
    onRan: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('userscripts:ran', handler)
      return () => ipcRenderer.removeListener('userscripts:ran', handler)
    },
  },
  // Permissões dos sites nos blocos Página Web: a faixa responde, as listas revogam.
  webviewPermissions: {
    pending: () => ipcRenderer.invoke('webview-permissions:pending'),
    respond: (params) => ipcRenderer.invoke('webview-permissions:respond', params),
    list: (params) => ipcRenderer.invoke('webview-permissions:list', params),
    revoke: (params) => ipcRenderer.invoke('webview-permissions:revoke', params),
    onPending: (callback) => {
      const handler = (_event, pending) => callback(pending)
      ipcRenderer.on('webview-permissions:pending', handler)
      return () => ipcRenderer.removeListener('webview-permissions:pending', handler)
    },
    onChanged: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('webview-permissions:changed', handler)
      return () => ipcRenderer.removeListener('webview-permissions:changed', handler)
    },
  },
  // Registro central de MCPs. O valor de um segredo só vai; nenhuma resposta o traz.
  // Janelas destacadas: quem as abre é o window.open do renderer; daqui só saem os comandos.
  auxWindows: {
    capabilities: () => ipcRenderer.invoke('aux-window:capabilities'),
    setOnTop: (id, onTop) => ipcRenderer.invoke('aux-window:set-on-top', id, onTop),
    focus: (id) => ipcRenderer.invoke('aux-window:focus', id),
    place: (id, displayId) => ipcRenderer.invoke('aux-window:place', id, displayId),
    fullScreen: (id, valor) => ipcRenderer.invoke('aux-window:full-screen', id, valor),
    listScreens: () => ipcRenderer.invoke('screens:list'),
    // Modo contínuo: onde cada janela do canvas e cada monitor está, agora e a cada mudança.
    screenLayout: () => ipcRenderer.invoke('screens:layout'),
    onScreenLayout: (callback) => {
      const handler = (_event, layout) => callback(layout)
      ipcRenderer.on('screens:layout-changed', handler)
      return () => ipcRenderer.removeListener('screens:layout-changed', handler)
    },
    showMain: () => ipcRenderer.invoke('aux-window:show-main'),
    // Enquanto uma destacada é arrastada: onde soltar para encaixar de volta (null quando o arrasto acaba).
    onDockHint: (callback) => {
      const handler = (_event, dica) => callback(dica)
      ipcRenderer.on('aux-window:dock-hint', handler)
      return () => ipcRenderer.removeListener('aux-window:dock-hint', handler)
    },
  },
  // Ferramentas que um preset exige: a interface manda ids; comando e instalação moram no processo principal.
  agentTools: {
    list: () => ipcRenderer.invoke('agent-tools:list'),
    check: (ids) => ipcRenderer.invoke('agent-tools:check', ids),
  },
  mcp: {
    list: () => ipcRenderer.invoke('mcp:list'),
    save: (server, secrets) => ipcRenderer.invoke('mcp:save', { server, secrets }),
    remove: (id) => ipcRenderer.invoke('mcp:remove', id),
    // Importação só lê; a resposta traz nomes de segredo, nunca valores.
    scanExisting: () => ipcRenderer.invoke('mcp:import-scan'),
    importExisting: (key) => ipcRenderer.invoke('mcp:import', key),
    context7Uso: () => ipcRenderer.invoke('mcp:context7-uso'),
    codexLogin: (id, accountId) => ipcRenderer.invoke('mcp:codex-login', { id, accountId }),
    cancelCodexLogin: (id) => ipcRenderer.invoke('mcp:codex-login-cancel', id),
    onCodexLoginUrl: (callback) => {
      const handler = (_event, entry) => callback(entry)
      ipcRenderer.on('mcp:codex-login-url', handler)
      return () => ipcRenderer.removeListener('mcp:codex-login-url', handler)
    },
    // Estado de cada MCP do cadastro; o processo principal é quem sonda e reinicia.
    health: () => ipcRenderer.invoke('mcp:health'),
    checkHealth: (id) => ipcRenderer.invoke('mcp:health-check', id),
    restartServer: (id) => ipcRenderer.invoke('mcp:health-restart', id),
    serverLog: (id) => ipcRenderer.invoke('mcp:health-log', id),
    accountHealth: () => ipcRenderer.invoke('mcp:health-accounts'),
    // MCP do Storybook do próprio projeto: existe, está aberto?
    storybook: (cwd) => ipcRenderer.invoke('mcp:storybook', cwd),
    onHealthChanged: (callback) => {
      const handler = (_event, servidores) => callback(servidores)
      ipcRenderer.on('mcp:health-changed', handler)
      return () => ipcRenderer.removeListener('mcp:health-changed', handler)
    },
  },
  // Sessões do GitHub por conta: o token fica na pasta da sessão e nunca chega aqui.
  githubSessions: {
    onChanged: onAccountsChanged,
    list: () => ipcRenderer.invoke('github-sessions:list'),
    login: () => ipcRenderer.invoke('github-sessions:login'),
    onLoginCode: (callback) => {
      const handler = (_event, entry) => callback(entry)
      ipcRenderer.on('github-sessions:login-code', handler)
      return () => ipcRenderer.removeListener('github-sessions:login-code', handler)
    },
    cancelLogin: () => ipcRenderer.invoke('github-sessions:cancel-login'),
    setGlobal: (id) => ipcRenderer.invoke('github-sessions:set-global', id),
    updateCommitIdentity: (id, identity) => ipcRenderer.invoke('github-sessions:update-commit-identity', id, identity),
    logout: (id, options) => ipcRenderer.invoke('github-sessions:logout', id, options),
    installGh: () => ipcRenderer.invoke('github-sessions:install-gh'),
  },
  // Catálogo curado: preparar (arquivos), testar, concluir (cofre e registro); descartar cancela.
  // "Meus domínios" .br: a consulta e os avisos de vencimento saem do processo principal.
  dominios: {
    conferir: () => ipcRenderer.invoke('dominios:conferir'),
    adicionar: (nome) => ipcRenderer.invoke('dominios:adicionar', nome),
    remover: (dominio) => ipcRenderer.invoke('dominios:remover', dominio),
    marcarVisto: (dominio, chave) => ipcRenderer.invoke('dominios:visto', { dominio, chave }),
  },
  mcpCatalog: {
    list: () => ipcRenderer.invoke('mcp-catalog:list'),
    prepare: (id, opcoes) => ipcRenderer.invoke('mcp-catalog:prepare', { id, variante: opcoes?.variante, aceite: opcoes?.aceite }),
    pickFolder: (id) => ipcRenderer.invoke('mcp-catalog:pick-folder', id),
    login: (id, conta) => ipcRenderer.invoke('mcp-catalog:login', { id, conta }),
    cancelLogin: (id) => ipcRenderer.invoke('mcp-catalog:cancel-login', id),
    onCode: (callback) => {
      const handler = (_event, entry) => callback(entry)
      ipcRenderer.on('mcp-catalog:code', handler)
      return () => ipcRenderer.removeListener('mcp-catalog:code', handler)
    },
    // `opcoes`: usarSenhaDoObs e somenteLeitura; em `finish`, também emTodoAgente.
    test: (id, secrets, opcoes) => ipcRenderer.invoke('mcp-catalog:test', { ...opcoes, id, secrets }),
    finish: (id, secrets, opcoes) => ipcRenderer.invoke('mcp-catalog:finish', { ...opcoes, id, secrets }),
    discard: (id) => ipcRenderer.invoke('mcp-catalog:discard', id),
    uninstall: (id) => ipcRenderer.invoke('mcp-catalog:uninstall', id),
    // Registro oficial (não curado): o rascunho é lido de novo pelo nome no processo principal.
    search: (query, cursor) => ipcRenderer.invoke('mcp-catalog:search', { query, cursor }),
    draft: (name) => ipcRenderer.invoke('mcp-catalog:draft', name),
    updates: () => ipcRenderer.invoke('mcp-catalog:updates'),
    onLog: (callback) => {
      const handler = (_event, entry) => callback(entry)
      ipcRenderer.on('mcp-catalog:log', handler)
      return () => ipcRenderer.removeListener('mcp-catalog:log', handler)
    },
  },
  // Gmail do claude.ai nos agentes: só leitura e rascunho (padrão) ou com envio confirmado.
  gmail: {
    getComEnvio: () => ipcRenderer.invoke('gmail:get-com-envio'),
    setComEnvio: (comEnvio) => ipcRenderer.invoke('gmail:set-com-envio', comEnvio),
  },
  // Drive e Agenda do claude.ai: em quais contas do Claude já estão conectados.
  google: {
    contasConectadas: () => ipcRenderer.invoke('google:contas-conectadas'),
  },
  // GitHub MCP: se está conectado e se a escrita (issues e PRs) foi liberada ao lado do padrão só leitura.
  githubMcp: {
    status: () => ipcRenderer.invoke('github-mcp:status'),
    setWrite: (ligar) => ipcRenderer.invoke('github-mcp:write', { ligar }),
  },
  // OBS MCP instalado: `check(true)` lê antes a senha atual no arquivo do OBS. Ela não volta à tela.
  obsMcp: {
    check: (lerSenha) => ipcRenderer.invoke('obs-mcp:check', { lerSenha }),
  },
  // Blender (as duas variantes): instala o add-on no Blender do computador e diz se ele responde.
  blenderMcp: {
    installAddon: (id) => ipcRenderer.invoke('blender-mcp:addon', id),
    check: (id) => ipcRenderer.invoke('blender-mcp:check', id),
  },
  // Remotion sem MCP: o projeto de vídeo, o render de teste e a prévia rodam no main.
  remotion: {
    estado: () => ipcRenderer.invoke('remotion:estado'),
    criar: (empresaGrande) => ipcRenderer.invoke('remotion:criar', { empresaGrande }),
    cancelar: () => ipcRenderer.invoke('remotion:cancelar'),
    abrirStudio: () => ipcRenderer.invoke('remotion:abrir-studio'),
    pararStudio: () => ipcRenderer.invoke('remotion:parar-studio'),
    abrirPasta: () => ipcRenderer.invoke('remotion:abrir-pasta'),
    onProgresso: (callback) => {
      const handler = (_event, texto) => callback(texto)
      ipcRenderer.on('remotion:progresso', handler)
      return () => ipcRenderer.removeListener('remotion:progresso', handler)
    },
  },
  // YouTube: login do Google com o projeto da pessoa (o cliente e o token ficam no main, no cofre).
  youtubeMcp: {
    login: (outroArquivo) => ipcRenderer.invoke('youtube-mcp:login', { outroArquivo }),
    check: () => ipcRenderer.invoke('youtube-mcp:check'),
    cancel: () => ipcRenderer.invoke('youtube-mcp:cancel'),
  },
  agentPresets: {
    list: () => ipcRenderer.invoke('agent-presets:list'),
    save: (preset) => ipcRenderer.invoke('agent-presets:save', preset),
    delete: (presetId) => ipcRenderer.invoke('agent-presets:delete', presetId),
  },
  // Modelos que cada CLI de agente oferece hoje: `get` lê o cache (imediato,
  // é o que abre o menu), `refresh` consulta as CLIs em background.
  agentModels: {
    get: () => ipcRenderer.invoke('agent-models:get'),
    refresh: () => ipcRenderer.invoke('agent-models:refresh'),
    // Lista de uma conta: `accountId` vazio é o login do sistema.
    getAccount: (request) => ipcRenderer.invoke('agent-models:get-account', { providerId: request?.providerId, accountId: request?.accountId }),
    refreshAccount: (request) => ipcRenderer.invoke('agent-models:refresh-account', { providerId: request?.providerId, accountId: request?.accountId }),
  },
  // Contas por terminal: cada uma tem o próprio login, sem logout entre elas.
  claudeTerminalDefaults: {
    get: () => ipcRenderer.invoke('claude-terminal-defaults:get'),
    set: (change) => ipcRenderer.invoke('claude-terminal-defaults:set', change),
  },
  cliAccounts: {
    onChanged: onAccountsChanged,
    list: (providerId) => ipcRenderer.invoke('cli-accounts:list', providerId),
    create: (params) => ipcRenderer.invoke('cli-accounts:create', params),
    // Sem `{ confirmed: true }` nada é apagado: a resposta lista os terminais
    // vivos na conta para a confirmação nomeá-los.
    remove: (accountId, options) =>
      ipcRenderer.invoke('cli-accounts:remove', accountId, options),
    rename: (params) => ipcRenderer.invoke('cli-accounts:rename', params),
    setSecret: (params) => ipcRenderer.invoke('cli-accounts:set-secret', params),
    claudeRemoteControl: (accountId) => ipcRenderer.invoke('cli-accounts:claude-remote-control', accountId),
  },
  // Plugins e extensões das CLIs na pasta da conta. Alterar exige `confirmed: true`.
  cliPlugins: {
    list: (params) => ipcRenderer.invoke('cli-plugins:list', params),
    install: (params) => ipcRenderer.invoke('cli-plugins:install', params),
    remove: (params) => ipcRenderer.invoke('cli-plugins:remove', params),
    setEnabled: (params) => ipcRenderer.invoke('cli-plugins:set-enabled', params),
    update: (params) => ipcRenderer.invoke('cli-plugins:update', params),
    addMarketplace: (params) => ipcRenderer.invoke('cli-plugins:add-marketplace', params),
    removeMarketplace: (params) => ipcRenderer.invoke('cli-plugins:remove-marketplace', params),
  },
  // Celular Android: aparelhos ligados por adb, espelhamento (scrcpy) e captura de tela.
  androidDevice: {
    status: () => ipcRenderer.invoke('android:status'),
    mirror: (params) => ipcRenderer.invoke('android:mirror', params),
    screenshot: (params) => ipcRenderer.invoke('android:screenshot', params),
  },
  // Cadeia de contas: o main decide tudo (elegibilidade, ordem, espera,
  // proposta, ticket); a interface só lê, confirma e recusa.
  accountChain: {
    getState: () => ipcRenderer.invoke('account-chain:get-state'),
    updateSettings: (params) => ipcRenderer.invoke('account-chain:update-settings', params),
    updateMembers: (params) => ipcRenderer.invoke('account-chain:update-members', params),
    checkLogin: (params) => ipcRenderer.invoke('account-chain:check-login', params),
    previewLaunch: (params) => ipcRenderer.invoke('account-chain:preview-launch', params),
    confirm: (params) => ipcRenderer.invoke('account-chain:confirm', params),
    decline: (params) => ipcRenderer.invoke('account-chain:decline', params),
    resolveAmbiguous: (params) => ipcRenderer.invoke('account-chain:resolve-ambiguous', params),
    requestSwitch: (params) => ipcRenderer.invoke('account-chain:request-switch', params),
    dismissDetection: (params) => ipcRenderer.invoke('account-chain:dismiss-detection', params),
    discardPreview: (params) => ipcRenderer.invoke('account-chain:discard-preview', params),
    setSessionMode: (params) => ipcRenderer.invoke('account-chain:set-session-mode', params),
    releaseCooldown: (params) => ipcRenderer.invoke('account-chain:release-cooldown', params),
    redactTranscript: (params) => ipcRenderer.invoke('account-chain:redact-transcript', params),
    recordManual: (params) => ipcRenderer.invoke('account-chain:record-manual', params),
    history: (params) => ipcRenderer.invoke('account-chain:history', params),
    onChanged: (callback) => {
      const handler = (_event, state) => callback(state)
      ipcRenderer.on('account-chain:changed', handler)
      return () => ipcRenderer.removeListener('account-chain:changed', handler)
    },
    onProposal: (callback) => {
      const handler = (_event, proposalEvent) => callback(proposalEvent)
      ipcRenderer.on('account-chain:proposal', handler)
      return () => ipcRenderer.removeListener('account-chain:proposal', handler)
    },
    onDetection: (callback) => {
      const handler = (_event, detection) => callback(detection)
      ipcRenderer.on('account-chain:detection', handler)
      return () => ipcRenderer.removeListener('account-chain:detection', handler)
    },
  },
  agentUsage: {
    list: () => ipcRenderer.invoke('agent-usage:list'),
    refresh: () => ipcRenderer.invoke('agent-usage:refresh'),
    refreshAccount: (accountId) => ipcRenderer.invoke('agent-usage:refresh-account', accountId),
    setSchedulerState: (consumerId, state) =>
      ipcRenderer.send('agent-usage:scheduler-state', consumerId, state),
    reconnect: () => ipcRenderer.invoke('agent-usage:reconnect'),
    removeAccount: (accountId) =>
      ipcRenderer.invoke('agent-usage:remove-account', accountId),
    consumeResetCredit: (params) =>
      ipcRenderer.invoke('agent-usage:consume-reset-credit', params),
    claudeStatuslineStatus: () =>
      ipcRenderer.invoke('agent-usage:claude-statusline-status'),
    enableClaudeStatusline: () =>
      ipcRenderer.invoke('agent-usage:enable-claude-statusline'),
    disableClaudeStatusline: () =>
      ipcRenderer.invoke('agent-usage:disable-claude-statusline'),
    claudeCostHistory: (params) => ipcRenderer.invoke('agent-usage:claude-cost-history', params),
    usageStats: () => ipcRenderer.invoke('agent-usage:usage-stats'),
    aiPricing: (params) => ipcRenderer.invoke('agent-usage:ai-pricing', params),
    // Empurrado pelo processo principal: o painel inteiro depois de uma rodada agendada.
    onChanged: (callback) => {
      const handler = (_event, dashboard) => callback(dashboard)
      ipcRenderer.on('agent-usage:changed', handler)
      return () => ipcRenderer.removeListener('agent-usage:changed', handler)
    },
    // Uma conta só, quando a status line ou o rollout trazem um número novo (ou confirmam o
    // valor com o painel aberto).
    onAccountChanged: (callback) => {
      const handler = (_event, account) => callback(account)
      ipcRenderer.on('agent-usage:account-changed', handler)
      return () => ipcRenderer.removeListener('agent-usage:account-changed', handler)
    },
    // Andamento do que a pessoa pediu para atualizar: `{ done, total, pending: loginId[] }`.
    onProgress: (callback) => {
      const handler = (_event, progress) => callback(progress)
      ipcRenderer.on('agent-usage:progress', handler)
      return () => ipcRenderer.removeListener('agent-usage:progress', handler)
    },
    // Consumo de cada terminal de agente vivo (Claude): lista inicial e lotes de mudança
    // `{ changed: SessionReading[], removed: string[] }`.
    listSessions: () => ipcRenderer.invoke('agent-usage:sessions'),
    listExternalSessions: () => ipcRenderer.invoke('agent-usage:external-sessions'),
    onSessionsChanged: (callback) => {
      const handler = (_event, batch) => callback(batch)
      ipcRenderer.on('agent-usage:session-changed', handler)
      return () => ipcRenderer.removeListener('agent-usage:session-changed', handler)
    },
  },
  // Conversas começadas no celular (services/phone-sessions/).
  phoneSessions: {
    status: () => ipcRenderer.invoke('phone-sessions:status'),
    configure: (patch) => ipcRenderer.invoke('phone-sessions:configure', patch),
    pickFolder: () => ipcRenderer.invoke('phone-sessions:pick-folder'),
    retry: (folder) => ipcRenderer.invoke('phone-sessions:retry', folder),
    list: () => ipcRenderer.invoke('phone-sessions:list'),
    placed: (id) => ipcRenderer.invoke('phone-sessions:placed', id),
    conversation: (id) => ipcRenderer.invoke('phone-sessions:conversation', id),
    onChanged: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('phone-sessions:changed', handler)
      return () => ipcRenderer.removeListener('phone-sessions:changed', handler)
    },
    onAnswered: (callback) => {
      const handler = (_event, terminal) => callback(terminal)
      ipcRenderer.on('phone-sessions:answered', handler)
      return () => ipcRenderer.removeListener('phone-sessions:answered', handler)
    },
    onSession: (callback) => {
      const handler = (_event, session) => callback(session)
      ipcRenderer.on('phone-sessions:session', handler)
      return () => ipcRenderer.removeListener('phone-sessions:session', handler)
    },
  },
  // Agente na nuvem: o main cria a sessão e valida cada pedido; o renderer só
  // entrega o que a pessoa confirmou no cartão.
  cloudSession: {
    launch: (params) => ipcRenderer.invoke('cloud-session:launch', params),
    followUp: (params) => ipcRenderer.invoke('cloud-session:follow-up', params),
    open: (params) => ipcRenderer.invoke('cloud-session:open', params),
  },
  // Bloco de conversa do Claude por chave de API. A chave nunca passa por
  // aqui: o renderer manda só o id da conta.
  claudeApi: {
    start: (params) => ipcRenderer.invoke('claude-api:start', params),
    send: (params) => ipcRenderer.invoke('claude-api:send', params),
    respondPermission: (params) => ipcRenderer.invoke('claude-api:respond-permission', params),
    interrupt: (sessionId) => ipcRenderer.invoke('claude-api:interrupt', sessionId),
    stop: (sessionId) => ipcRenderer.invoke('claude-api:stop', sessionId),
    listSessions: (params) => ipcRenderer.invoke('claude-api:list-sessions', params),
    readTranscript: (params) => ipcRenderer.invoke('claude-api:read-transcript', params),
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload)
      ipcRenderer.on('claude-api:event', handler)
      return () => ipcRenderer.removeListener('claude-api:event', handler)
    },
  },
  systemDesign: {
    getConfig: () => ipcRenderer.invoke('system-design:get-config'),
    saveConfig: (partial) =>
      ipcRenderer.invoke('system-design:save-config', partial),
    // Sem argumento: o primeiro guia do usuário (forma de antes); `{ guideKey }`
    // escolhe o guia (git ou pasta local de um projeto).
    listDocuments: (request) => ipcRenderer.invoke('system-design:list-documents', request),
    getDocument: (documentPath, guideKey) =>
      ipcRenderer.invoke('system-design:get-document', documentPath, guideKey),
    // Sem argumento: os guias do usuário; `{ projectRoot }`: os que já valem no projeto.
    sync: (request) => ipcRenderer.invoke('system-design:sync', request),
    resetCache: () => ipcRenderer.invoke('system-design:reset-cache'),
    resolveProject: (directory) => ipcRenderer.invoke('system-design:resolve-project', directory),
    saveProject: (root, change) => ipcRenderer.invoke('system-design:save-project', root, change),
  },
  chats: {
    list: (params) => ipcRenderer.invoke('chats:list', params),
    save: (session) => ipcRenderer.invoke('chats:save', session),
    delete: (chatId) => ipcRenderer.invoke('chats:delete', chatId),
  },
  files: {
    pickContext: (params) =>
      ipcRenderer.invoke('files:pick-context', params),
    readImageAttachment: (params) =>
      ipcRenderer.invoke('files:read-image-attachment', params),
    pickImage: () => ipcRenderer.invoke('files:pick-image'),
    openImage: (params) => ipcRenderer.invoke('files:open-image', params),
    saveImageCopy: (params) => ipcRenderer.invoke('files:save-image-copy', params),
    duplicateImage: (params) => ipcRenderer.invoke('files:duplicate-image', params),
    removeGeneratedImage: (params) =>
      ipcRenderer.invoke('files:remove-generated-image', params),
    saveAttachment: (params) => ipcRenderer.invoke('files:save-attachment', params),
    saveClipboardImage: () => ipcRenderer.invoke('files:save-clipboard-image'),
    saveTextFile: (params) => ipcRenderer.invoke('files:save-text', params),
    saveTextFolder: (params) => ipcRenderer.invoke('files:save-text-folder', params),
    saveXlsxFile: (params) => ipcRenderer.invoke('files:save-xlsx', params),
  },
  agentSessionLog: {
    export: (params) => ipcRenderer.invoke('agent-session-log:export', params),
    report: (params) => ipcRenderer.invoke('agent-session-log:report', params),
    dailySummary: (params) => ipcRenderer.invoke('agent-session-log:daily-summary', params),
  },
  settings: {
    loadOrchestrator: () => ipcRenderer.invoke('settings:load-orchestrator'),
    saveOrchestrator: (settings) =>
      ipcRenderer.invoke('settings:save-orchestrator', settings),
    // Fundo da janela no próximo boot (window-background.cjs); `getTheme` devolve esse espelho quando o localStorage chega vazio.
    setTheme: (theme) => ipcRenderer.send('settings:set-theme', theme),
    setLocale: (locale) => ipcRenderer.send('settings:set-locale', locale),
    getTheme: () => ipcRenderer.invoke('settings:get-theme'),
    // O mesmo espelho para a lista de temas importados.
    setCustomThemes: (themes) => ipcRenderer.send('settings:set-custom-themes', themes),
    getCustomThemes: () => ipcRenderer.invoke('settings:get-custom-themes'),
    // "Voltar ao tema padrão", do menu Exibir e do atalho (windows/default-theme.cjs).
    onResetTheme: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('settings:reset-theme', handler)
      return () => ipcRenderer.removeListener('settings:reset-theme', handler)
    },
  },
  // "Ao fechar a janela": bandeja ou encerrar (core/close-behavior.cjs).
  closeBehavior: {
    get: () => ipcRenderer.invoke('app:get-close-behavior'),
    set: (behavior) => ipcRenderer.invoke('app:set-close-behavior', behavior),
  },
  // "Depois de atualizar, continuar os agentes sozinho" (core/continue-after-update.cjs).
  agentsAfterUpdate: {
    get: () => ipcRenderer.invoke('agents-after-update:get'),
    done: () => ipcRenderer.invoke('agents-after-update:done'),
    set: (enabled) => ipcRenderer.invoke('agents-after-update:set', enabled),
  },
  // "Manter os agentes vivos quando o app atualiza ou trava" (services/pty-host-keeper.cjs).
  ptyHost: {
    status: () => ipcRenderer.invoke('pty-host:status'),
    setEnabled: (enabled) => ipcRenderer.invoke('pty-host:set-enabled', enabled),
  },
  updates: {
    getStatus: () => ipcRenderer.invoke('updates:get-status'),
    check: () => ipcRenderer.invoke('updates:check'),
    install: () => ipcRenderer.invoke('updates:install'),
    download: () => ipcRenderer.invoke('updates:download'),
    setAutoDownload: (enabled) => ipcRenderer.invoke('updates:set-auto-download', enabled),
    onStatus: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('updates:status', handler)
      return () => ipcRenderer.removeListener('updates:status', handler)
    },
  },
  // Instalacao automatica das CLIs de IA: roda em segundo plano na primeira
  // abertura do app instalado, e o status vira um indicador discreto.
  cliSetup: {
    getStatus: () => ipcRenderer.invoke('clis:get-setup-status'),
    // Só lê: explica por que uma CLI não é vista, sem instalar nada.
    diagnose: () => ipcRenderer.invoke('clis:diagnose'),
    retry: () => ipcRenderer.invoke('clis:retry-setup'),
    getAutoInstall: () => ipcRenderer.invoke('clis:get-auto-install'),
    setAutoInstall: (enabled) => ipcRenderer.invoke('clis:set-auto-install', enabled),
    onStatus: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('clis:setup-status', handler)
      return () => ipcRenderer.removeListener('clis:setup-status', handler)
    },
  },
  git: {
    getSummary: (params) => ipcRenderer.invoke('git:get-summary', params),
    cloneListGithub: (params) => ipcRenderer.invoke('git:clone-list-github', params),
    cloneListKnown: () => ipcRenderer.invoke('git:clone-known'),
    clonePreview: (params) => ipcRenderer.invoke('git:clone-preview', params),
    clone: (params) => ipcRenderer.invoke('git:clone', params),
    listFiles: (params) => ipcRenderer.invoke('git:list-files', params),
    listBranches: (params) => ipcRenderer.invoke('git:list-branches', params),
    switchBranch: (params) => ipcRenderer.invoke('git:switch-branch', params),
    createBranch: (params) => ipcRenderer.invoke('git:create-branch', params),
    resolveFolder: (params) => ipcRenderer.invoke('git:resolve-folder', params),
    init: (params) => ipcRenderer.invoke('git:init', params),
    getCommit: (params) => ipcRenderer.invoke('git:get-commit', params),
    getCommitDiff: (params) => ipcRenderer.invoke('git:get-commit-diff', params),
    fetch: (params) => ipcRenderer.invoke('git:fetch', params),
    worktreeInspect: (params) => ipcRenderer.invoke('git:worktree-inspect', params),
    worktreeCreate: (params) => ipcRenderer.invoke('git:worktree-create', params),
    worktreeStatus: (params) => ipcRenderer.invoke('git:worktree-status', params),
    worktreeDiff: (params) => ipcRenderer.invoke('git:worktree-diff', params),
    worktreeMerge: (params) => ipcRenderer.invoke('git:worktree-merge', params),
    worktreeRemove: (params) => ipcRenderer.invoke('git:worktree-remove', params),
    getLog: (params) => ipcRenderer.invoke('git:get-log', params),
    push: (params) => ipcRenderer.invoke('git:push', params),
    pull: (params) => ipcRenderer.invoke('git:pull', params),
    discardFile: (params) => ipcRenderer.invoke('git:discard-file', params),
    readFile: (params) => ipcRenderer.invoke('git:read-file', params),
    stageAll: (params) => ipcRenderer.invoke('git:stage-all', params),
    unstageAll: (params) => ipcRenderer.invoke('git:unstage-all', params),
    commit: (params) => ipcRenderer.invoke('git:commit', params),
    getFileDiff: (params) => ipcRenderer.invoke('git:get-file-diff', params),
  },
  // Fetch All: varre os discos atras de repositorios git, classifica cada um
  // e sincroniza os seguros. O progresso chega por evento porque a varredura
  // demora minutos e a interface precisa mostrar o avanco.
  fetchAll: {
    getState: () => ipcRenderer.invoke('fetch-all:get-state'),
    getSettings: () => ipcRenderer.invoke('fetch-all:get-settings'),
    saveSettings: (settings) =>
      ipcRenderer.invoke('fetch-all:save-settings', { settings }),
    // Só abre o seletor nativo e devolve as pastas escolhidas; gravar as
    // raízes continua sendo `saveSettings`.
    pickRoots: (params) => ipcRenderer.invoke('fetch-all:pick-roots', params),
    getScope: () => ipcRenderer.invoke('fetch-all:get-scope'),
    scan: (params) => ipcRenderer.invoke('fetch-all:scan', params),
    execute: (params) => ipcRenderer.invoke('fetch-all:execute', params),
    cancel: () => ipcRenderer.invoke('fetch-all:cancel'),
    ignorePath: (params) => ipcRenderer.invoke('fetch-all:ignore-path', params),
    unignorePath: (params) => ipcRenderer.invoke('fetch-all:unignore-path', params),
    onProgress: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('fetch-all:progress', handler)
      return () => ipcRenderer.removeListener('fetch-all:progress', handler)
    },
    // Pedidos deixados por agentes nos terminais do canvas. Eles nunca
    // escrevem: so pedem, e quem confirma e a pessoa, aqui na tela.
    listRequests: () => ipcRenderer.invoke('fetch-all:list-requests'),
    resolveRequest: (params) => ipcRenderer.invoke('fetch-all:resolve-request', params),
    onRequests: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('fetch-all:agent-requests', handler)
      return () => ipcRenderer.removeListener('fetch-all:agent-requests', handler)
    },
  },
  fileOpen: {
    getPending: () => ipcRenderer.invoke('file:get-pending'),
    onOpened: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('file:opened', handler)
      return () => ipcRenderer.removeListener('file:opened', handler)
    },
  },
  quickQuestion: {
    getPending: () => ipcRenderer.invoke('quick-question:get-pending'),
    folder: () => ipcRenderer.invoke('quick-question:folder'),
    onOpen: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('quick-question:open', handler)
      return () => ipcRenderer.removeListener('quick-question:open', handler)
    },
  },
  qaLogger: {
    getEntries: () => ipcRenderer.invoke('qa-logger:get'),
    clear: () => ipcRenderer.invoke('qa-logger:clear'),
    log: (entry) => ipcRenderer.invoke('qa-logger:log', entry),
    onEntry: (callback) => {
      const handler = (_event, data) => callback(data)
      ipcRenderer.on('qa-logger:entry', handler)
      return () => ipcRenderer.removeListener('qa-logger:entry', handler)
    },
    onCleared: (callback) => {
      const handler = () => callback()
      ipcRenderer.on('qa-logger:cleared', handler)
      return () => ipcRenderer.removeListener('qa-logger:cleared', handler)
    },
    buildReport: () => ipcRenderer.invoke('qa-logger:build-report'),
  },
})
