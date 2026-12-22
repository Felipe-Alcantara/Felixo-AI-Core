'use strict'

const { readWindowBackground } = require('../core/window-background.cjs')
const { mainWindowOptions } = require('../core/window-options.cjs')
const { applyWindowState, registerWindowStatePersistence, resolveWindowState } = require('./window-state.cjs')
const { describeDisplays, isScreenAuxId, placeOnDisplay, placementSupport, screenFullScreen } = require('./screens.cjs')
const { appText } = require('../core/app-locale.cjs')

/**
 * Janelas auxiliares, no modelo do VS Code: a principal chama
 * `window.open('about:blank', 'felixo-aux-<id>')` e desenha nelas por portal. O
 * renderer é UM só (o da principal), então canvas e terminais continuam com um
 * estado só e mudam de janela sem reiniciar. Fechar a principal fecha as
 * auxiliares (elas não vivem sem o renderer que as desenha).
 *
 * O módulo não importa `electron`: tudo que toca a plataforma entra por
 * parâmetro, e o teste usa janelas falsas.
 */

const AUX_FRAME_PREFIX = 'felixo-aux-'
const AUX_ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/i
const AUX_STATE_KEY_PREFIX = 'window.aux.'
const MAX_AUX_WINDOWS = 16

const AUX_DEFAULT_BOUNDS = { width: 900, height: 640 }

/**
 * Onde soltar uma destacada para encaixá-la de volta: no alto, ao centro, do conteúdo da principal. Pequeno de
 * propósito (mover uma destacada por cima do app não pode encaixá-la) e afastado do alto da tela (Aero Snap).
 */
const ALVO_DE_ENCAIXE = { width: 360, height: 96, top: 40 }
const tituloSobreOAlvo = () => appText('Solte para encaixar de volta no app', 'Release to dock back into the app')

function alvoDeEncaixe(content) {
  const width = Math.min(ALVO_DE_ENCAIXE.width, content.width)
  return { x: content.x + Math.round((content.width - width) / 2), y: content.y + ALVO_DE_ENCAIXE.top, width, height: ALVO_DE_ENCAIXE.height }
}

const contem = (r, p) => p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height

/**
 * Picture-in-picture: auxiliar de id `pip-<...>`, pequena e sempre no topo. Ela
 * continua visível quando a principal vai para a bandeja (é o motivo de existir:
 * acompanhar um agente com o app escondido).
 */
const PIP_ID_PREFIX = 'pip-'
const PIP_DEFAULT_SIZE = { width: 520, height: 320 }
const PIP_MARGIN = 24

const isPipId = (id) => typeof id === 'string' && id.startsWith(PIP_ID_PREFIX)

/** Canto inferior direito da área útil do monitor principal. */
function pipDefaultBounds(primaryDisplay) {
  const area = primaryDisplay?.workArea
  if (!area) return { ...PIP_DEFAULT_SIZE }
  return {
    ...PIP_DEFAULT_SIZE,
    x: Math.round(area.x + area.width - PIP_DEFAULT_SIZE.width - PIP_MARGIN),
    y: Math.round(area.y + area.height - PIP_DEFAULT_SIZE.height - PIP_MARGIN),
  }
}

/** No Wayland o aplicativo não consegue manter uma janela por cima das outras. */
function onTopSupport(platformName, env = {}) {
  const wayland = platformName === 'linux' && Boolean(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland')
  return wayland
    ? { onTop: false, motivo: appText('No Wayland o sistema não deixa o app manter uma janela por cima. Use uma regra de janela do seu ambiente, pelo título.', 'On Wayland the system doesn\'t let the app keep a window on top. Use a window rule of your environment, by title.') }
    : { onTop: true, motivo: '' }
}

/** O id da auxiliar a partir do nome do quadro do `window.open`, ou null se o nome não é nosso. */
function parseAuxFrameName(frameName) {
  if (typeof frameName !== 'string' || !frameName.startsWith(AUX_FRAME_PREFIX)) return null
  const id = frameName.slice(AUX_FRAME_PREFIX.length)
  return AUX_ID_PATTERN.test(id) ? id : null
}

/**
 * Opções fechadas da auxiliar: sem Node, sandbox e contextIsolation ligados. Não
 * leva preload próprio (a auxiliar só hospeda DOM que a principal escreve), e o
 * `webviewTag` fica porque o bloco "Página Web" pode ser movido para lá.
 */
function auxWindowOptions(bounds, { show = true, backgroundColor = '#09090b', pip = false, semTelaCheiaNativa = false } = {}) {
  return {
    ...bounds,
    minWidth: pip ? 280 : 360,
    minHeight: pip ? 160 : 240,
    show,
    backgroundColor,
    title: 'Felixo AI Core',
    ...(pip ? { alwaysOnTop: true } : {}),
    ...(pip || semTelaCheiaNativa ? { fullscreenable: false } : {}),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      sandbox: true,
      webviewTag: true,
    },
  }
}

/**
 * @param {object} deps
 * @param {{ get: (key: string) => unknown, set: (key: string, value: unknown) => void }} [deps.settingsRepository]
 * @param {{ getAllDisplays?: () => object[], getPrimaryDisplay?: () => object, on?: Function, removeListener?: Function }} [deps.screenApi]
 * @param {(browserWindow: object) => void} deps.applyGuards - as mesmas guardas da principal
 * @param {boolean} [deps.show]
 */
function createAuxWindowManager({ settingsRepository, screenApi, applyGuards, show = true, platformName = process.platform } = {}) {
  // No Windows os níveis de 'floating' a 'status' põem a janela atrás da barra de tarefas; quando a barra não
  // está por cima, a janela perde o "por cima" e vai para o fundo de tudo. 'pop-up-menu' fica fora dessa regra.
  const nivelPorCima = platformName === 'win32' ? 'pop-up-menu' : 'floating'
  /** @type {Map<string, object>} */
  const windows = new Map()
  const reserved = new Set()
  let segurarFechamento = () => false

  const displays = () => screenApi?.getAllDisplays?.() ?? []
  // No macOS a tela cheia nativa (botão verde, menu Visualizar) cria um Space e pode apagar os outros monitores.
  const semTelaCheiaNativa = (id) => platformName === 'darwin' && isScreenAuxId(id)

  function readSavedState(id) {
    try {
      return settingsRepository?.get(`${AUX_STATE_KEY_PREFIX}${id}.state`) ?? null
    } catch {
      return null
    }
  }

  function stateFor(id) {
    const primary = screenApi?.getPrimaryDisplay?.()
    const salvo = readSavedState(id)
    // PiP nova nasce no canto (o padrão do resolveWindowState centraliza); a que já foi movida volta para onde estava.
    if (isPipId(id) && !salvo) return { bounds: pipDefaultBounds(primary), isMaximized: false, isFullScreen: false }
    return resolveWindowState(salvo, displays(), primary, isPipId(id) ? PIP_DEFAULT_SIZE : AUX_DEFAULT_BOUNDS)
  }

  // A principal desenha todas as auxiliares (mesmo renderer): escondida na bandeja,
  // ela teria os timers estrangulados e as destacadas atualizariam uma vez por segundo.
  let principal = null
  function ajustarEstrangulamento() {
    const webContents = principal?.isDestroyed?.() ? null : principal?.webContents
    // Na automação a principal nasce sem estrangulamento e fica assim.
    webContents?.setBackgroundThrottling?.(windows.size === 0 && mainWindowOptions.webPreferences.backgroundThrottling)
  }

  /**
   * `setWindowOpenHandler` da principal. Devolve o resultado só para o formato
   * permitido (`about:blank` + nome de quadro com o prefixo fixo e id válido);
   * qualquer outro `window.open` devolve null e segue a política de links.
   */
  function windowOpenHandler(details) {
    const id = parseAuxFrameName(details?.frameName)
    if (!id || details?.url !== 'about:blank') return null
    // Uma janela viva com este nome seria reaproveitada pelo próprio window.open, sem chegar aqui. Se chegou e o
    // id ainda está no registro, a antiga está fechando: barrar a nova mostrava "O app não abriu este link".
    if (windows.size + reserved.size >= MAX_AUX_WINDOWS && !reserved.has(id) && !windows.has(id)) return { action: 'deny' }
    reserved.add(id)
    return {
      action: 'allow',
      overrideBrowserWindowOptions: auxWindowOptions(stateFor(id).bounds, {
        show,
        backgroundColor: readWindowBackground(settingsRepository),
        pip: isPipId(id),
        semTelaCheiaNativa: semTelaCheiaNativa(id),
      }),
    }
  }

  /** `did-create-window` da principal: registra a janela e aplica as guardas. */
  function onDidCreateWindow(child, details) {
    const id = parseAuxFrameName(details?.frameName)
    if (!id) return
    reserved.delete(id)
    windows.set(id, child)

    applyGuards(child)
    // Sair com agente rodando: fechada enquanto a pergunta está aberta, a destacada parecia um X da pessoa, o app a
    // esquecia e o "Cancelar" não a trazia de volta. O `window.close()` do renderer não passa por aqui.
    child.on?.('close', (event) => { if (segurarFechamento()) event.preventDefault() })
    // O Chromium esconde a página da janela que julga coberta, e nisso se engana: já com o foco, ela aceitava a
    // digitação e não desenhava nada, como se tivesse travado (medido em 21/12/2026). A opção de mesmo nome nas
    // webPreferences não vale para janela aberta por window.open.
    child.webContents?.setBackgroundThrottling?.(false)
    // A destacada não leva o menu do app: a barra dela mora no conteúdo.
    child.removeMenu?.()
    const estado = stateFor(id)
    // Tela gravada em tela cheia nativa antes da regra acima volta maximizada.
    applyWindowState(child, semTelaCheiaNativa(id) && estado.isFullScreen ? { ...estado, isFullScreen: false, isMaximized: true } : estado)
    // A tela do canvas não é um elemento que se encaixa: ela é outra vista.
    if (isScreenAuxId(id)) {
      acompanharMonitorDaTela(child)
      avisarAoMudar(child)
    }
    else if (platformName === 'win32') acompanharEncaixe(child)
    if (isPipId(id)) {
      child.setAlwaysOnTop?.(true, nivelPorCima)
      // Sem o skip, o macOS transforma o app em acessório para a PiP cobrir apps em tela cheia: o ícone some do
      // Dock e, sem bandeja lá, não sobra por onde voltar à principal. Ela segue visível em todas as mesas.
      child.setVisibleOnAllWorkspaces?.(true, { visibleOnFullScreen: true, skipTransformProcessType: true })
    }
    if (windows.size === 1) ajustarEstrangulamento()
    const stopPersisting = registerWindowStatePersistence(child, settingsRepository, `${AUX_STATE_KEY_PREFIX}${id}.state`)
    child.once('closed', () => {
      stopPersisting()
      if (windows.get(id) === child) windows.delete(id)
      if (windows.size === 0) ajustarEstrangulamento()
    })
  }

  /**
   * Em que monitor cada tela do canvas está. Ao desligar o monitor o sistema já
   * trouxe a janela para outro, então o lugar atual não diz mais nada: é o monitor
   * lembrado que decide quem fecha.
   */
  const monitorDaTela = new Map()
  function atualizarMonitorDaTela(child) {
    const id = screenApi?.getDisplayMatching?.(child.getBounds())?.id
    if (id !== undefined) monitorDaTela.set(child, id)
  }
  function acompanharMonitorDaTela(child) {
    atualizarMonitorDaTela(child)
    const aoMover = () => atualizarMonitorDaTela(child)
    // O 'moved' (fim do arrasto) não existe no Linux; lá só há o 'move'.
    child.on?.(platformName === 'linux' ? 'move' : 'moved', aoMover)
    child.once?.('closed', () => monitorDaTela.delete(child))
  }

  /** Monitor desligado: a tela dele fecha e os blocos seguem no canvas, visíveis na principal. */
  function fecharTelasDoMonitor(_event, monitorRemovido) {
    for (const [child, monitorId] of [...monitorDaTela]) {
      if (monitorId === monitorRemovido?.id && !child.isDestroyed?.()) child.close()
    }
  }

  /**
   * Encaixar de volta arrastando: a destacada solta sobre o alvo fecha, e o conteúdo volta como no X. Só no
   * Windows há o fim do arrasto ('moved' no macOS é o próprio 'move'; no Linux não existe).
   */
  function acompanharEncaixe(child) {
    let arrasto = null
    const avisar = (dica) => {
      if (principal && !principal.isDestroyed?.()) principal.webContents.send('aux-window:dock-hint', dica)
    }
    function terminar() {
      if (!arrasto) return
      if (arrasto.sobre && !child.isDestroyed?.()) {
        child.setOpacity(1)
        child.setTitle(arrasto.titulo)
      }
      arrasto = null
      avisar(null)
    }
    // 'will-move' e 'moved' só saem de arrasto feito pela pessoa, nunca de setBounds.
    child.on?.('will-move', () => {
      if (!principal || principal.isDestroyed?.() || !principal.isVisible() || principal.isMinimized()) return terminar()
      const content = principal.getContentBounds()
      const alvo = alvoDeEncaixe(content)
      const dentro = contem(alvo, screenApi.getCursorScreenPoint())
      arrasto ??= { inicio: child.getBounds(), titulo: child.getTitle(), armado: false }
      // Quem já pega a janela em cima do alvo só a está ajeitando: vale depois de ter saído dele.
      arrasto.armado ||= !dentro
      const sobre = arrasto.armado && dentro
      if (sobre === arrasto.sobre) return
      arrasto.sobre = sobre
      child.setOpacity(sobre ? 0.6 : 1)
      child.setTitle(sobre ? tituloSobreOAlvo() : arrasto.titulo)
      const zoom = principal.webContents.getZoomFactor?.() || 1
      avisar({ left: (alvo.x - content.x) / zoom, top: (alvo.y - content.y) / zoom, width: alvo.width / zoom, height: alvo.height / zoom, sobre })
    })
    child.on?.('moved', () => {
      if (!arrasto) return
      const { x, y } = child.getBounds()
      // Esc no meio do arrasto devolve a janela ao lugar de onde saiu: não é soltar.
      const encaixar = arrasto.sobre && (x !== arrasto.inicio.x || y !== arrasto.inicio.y)
      terminar()
      if (!encaixar) return
      trazerParaFrente(principal)
      child.close()
    })
    child.once('closed', terminar)
  }

  /** Nenhuma auxiliar pode ser tratada como "a janela principal" (getMainWindow). */
  function isAuxWindow(browserWindow) {
    for (const item of windows.values()) if (item === browserWindow) return true
    return false
  }

  /** Traz de volta, para um monitor visível, a auxiliar cujo monitor sumiu. */
  function reconcileDisplays() {
    for (const child of windows.values()) {
      if (child.isDestroyed?.()) continue
      const atual = child.getBounds()
      const { bounds } = resolveWindowState({ bounds: atual }, displays(), screenApi?.getPrimaryDisplay?.(), atual)
      if (['x', 'y', 'width', 'height'].some((key) => bounds[key] !== atual[key])) child.setBounds(bounds)
    }
  }

  function closeAll() {
    for (const child of [...windows.values()]) {
      if (!child.isDestroyed?.()) child.close()
    }
  }

  /**
   * Liga o gerenciador à principal: registra as auxiliares que ela cria, fecha
   * todas quando ela fecha e reage a monitor que some ou muda de escala.
   */
  function attachTo(mainWindow) {
    principal = mainWindow
    mainWindow.webContents.on('did-create-window', onDidCreateWindow)
    screenApi?.on?.('display-removed', fecharTelasDoMonitor)
    screenApi?.on?.('display-removed', reconcileDisplays)
    screenApi?.on?.('display-metrics-changed', reconcileDisplays)
    avisarAoMudar(mainWindow)
    for (const evento of ['display-added', 'display-removed', 'display-metrics-changed']) screenApi?.on?.(evento, avisarLayout)
    // Minimizar ou mandar a principal para a bandeja não mexe nas auxiliares: elas
    // existem para seguir visíveis (decisão de 01/12/2026). Só destruí-la as fecha.
    // Recarregada ou travada, a principal perde o script que desenha as auxiliares:
    // elas fecham junto, e o renderer novo as reabre pela própria lembrança.
    mainWindow.webContents.on('did-start-navigation', (details) => {
      if (details?.isMainFrame && !details.isSameDocument) closeAll()
    })
    mainWindow.webContents.on('render-process-gone', closeAll)
    mainWindow.once('closed', () => {
      screenApi?.removeListener?.('display-removed', fecharTelasDoMonitor)
      screenApi?.removeListener?.('display-removed', reconcileDisplays)
      screenApi?.removeListener?.('display-metrics-changed', reconcileDisplays)
      for (const evento of ['display-added', 'display-removed', 'display-metrics-changed']) screenApi?.removeListener?.(evento, avisarLayout)
      closeAll()
    })
  }

  // Modo contínuo do canvas: onde estão as janelas dele e os monitores, em DIP.
  let ambiente = {}
  function layoutDasTelas() {
    const janelas = {}
    const anotar = (chave, win) => {
      // Minimizada, a posição não diz nada (no Windows vai a -32000): o renderer guarda a última.
      if (win && !win.isDestroyed?.() && !win.isMinimized?.() && win.getContentBounds) janelas[chave] = win.getContentBounds()
    }
    anotar('principal', principal)
    for (const [id, child] of windows) if (isScreenAuxId(id)) anotar(id, child)
    return {
      available: placementSupport(ambiente.platformName ?? platformName, ambiente.env).placement,
      windows: janelas,
      monitors: displays().map((display) => ({
        bounds: display.bounds,
        scaleFactor: display.scaleFactor ?? 1,
        // Só o Windows tem uma escala por monitor com o ponteiro medido em px físicos.
        ...(platformName === 'win32' && screenApi?.dipToScreenRect ? { physical: screenApi.dipToScreenRect(null, display.bounds) } : {}),
      })),
    }
  }

  function avisarLayout() {
    if (principal && !principal.isDestroyed?.()) principal.webContents.send?.('screens:layout-changed', layoutDasTelas())
  }

  const avisarAoMudar = (win) => {
    for (const evento of ['move', 'resize', 'restore']) win.on?.(evento, avisarLayout)
  }

  const viva = (id) => {
    const child = windows.get(id)
    return child && !child.isDestroyed?.() ? child : null
  }
  function trazerParaFrente(child) {
    if (child.isMinimized?.()) child.restore()
    child.show()
    child.focus()
  }

  /** Só a principal tem preload, então só ela chama estes canais. */
  function registerIpc(ipcMain, { platformName, env } = {}) {
    const suporte = onTopSupport(platformName, env)
    ambiente = { platformName, env }
    ipcMain.handle('screens:layout', () => layoutDasTelas())
    ipcMain.handle('aux-window:capabilities', () => suporte)
    ipcMain.handle('aux-window:set-on-top', (_event, id, onTop) => {
      const child = viva(id)
      // A PiP é sempre por cima, por definição.
      if (!child || isPipId(id) || !suporte.onTop) return false
      child.setAlwaysOnTop(Boolean(onTop), nivelPorCima)
      return true
    })
    ipcMain.handle('aux-window:focus', (_event, id) => {
      const child = viva(id)
      if (!child) return false
      trazerParaFrente(child)
      return true
    })
    ipcMain.handle('screens:list', () => {
      const primario = screenApi?.getPrimaryDisplay?.()
      const doApp = principal && !principal.isDestroyed?.() ? screenApi?.getDisplayMatching?.(principal.getBounds())?.id : undefined
      return {
        displays: describeDisplays(displays(), primario?.id),
        principalDisplayId: doApp ?? primario?.id ?? null,
        ...placementSupport(platformName, env),
      }
    })
    ipcMain.handle('aux-window:place', (_event, id, displayId) => {
      const child = viva(id)
      const alvo = displays().find((item) => item.id === displayId)
      if (!child || !alvo || !isScreenAuxId(id)) return false
      const posicionada = placeOnDisplay(child, alvo, { platformName, env })
      if (posicionada) monitorDaTela.set(child, alvo.id)
      return posicionada
    })
    ipcMain.handle('aux-window:full-screen', (_event, id, valor) => {
      const child = viva(id)
      return Boolean(child && isScreenAuxId(id) && screenFullScreen(child, platformName, valor))
    })
    ipcMain.handle('aux-window:show-main', () => {
      if (!principal || principal.isDestroyed?.()) return false
      trazerParaFrente(principal)
      return true
    })
  }

  return {
    attachTo,
    /** `condicao` diz quando as auxiliares não podem ser fechadas de fora (a guarda da principal, ao sair). */
    segurarFechamentoEnquanto: (condicao) => { segurarFechamento = condicao },
    registerIpc,
    closeAll,
    isAuxWindow,
    list: () => [...windows.keys()],
    onDidCreateWindow,
    reconcileDisplays,
    windowOpenHandler,
  }
}

module.exports = {
  AUX_FRAME_PREFIX,
  AUX_STATE_KEY_PREFIX,
  MAX_AUX_WINDOWS,
  PIP_ID_PREFIX,
  auxWindowOptions,
  createAuxWindowManager,
  isPipId,
  parseAuxFrameName,
  pipDefaultBounds,
}
