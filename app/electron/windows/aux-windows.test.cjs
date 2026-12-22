'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const {
  MAX_AUX_WINDOWS,
  auxWindowOptions,
  createAuxWindowManager,
  parseAuxFrameName,
} = require('./aux-windows.cjs')
const { mainWindowOptions } = require('../core/window-options.cjs')

const MONITOR_A = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }
const MONITOR_B = { id: 2, workArea: { x: 1920, y: 0, width: 1080, height: 1920 } }

function janelaFalsa(bounds = { x: 100, y: 100, width: 800, height: 600 }) {
  const janela = new EventEmitter()
  let atual = bounds
  Object.assign(janela, {
    destroyed: false,
    closed: false,
    isDestroyed() { return this.destroyed },
    isMaximized: () => false,
    isFullScreen: () => false,
    getBounds: () => atual,
    setBounds(novo) { atual = novo },
    maximize() {},
    setFullScreen() {},
    close() { this.closed = true; this.emit('closed') },
    hide() { this.hidden = true },
    show() { this.hidden = false },
  })
  return janela
}

function montar({ displays = [MONITOR_A, MONITOR_B], salvo = {}, platformName = 'win32' } = {}) {
  const tela = new EventEmitter()
  Object.assign(tela, {
    getAllDisplays: () => displays,
    getPrimaryDisplay: () => displays[0],
    // O monitor onde o centro da janela cai, como o Electron faz.
    getDisplayMatching: (b) => displays.find((d) => b.x >= d.workArea.x && b.x < d.workArea.x + d.workArea.width) ?? displays[0],
  })
  const guardadas = []
  const repo = { dados: { ...salvo }, get(k) { return this.dados[k] }, set(k, v) { this.dados[k] = v } }
  const gerenciador = createAuxWindowManager({ settingsRepository: repo, screenApi: tela, applyGuards: (j) => guardadas.push(j), platformName })
  const principal = Object.assign(new EventEmitter(), { webContents: new EventEmitter() })
  return { gerenciador, guardadas, principal, repo, tela, setDisplays: (novos) => { displays = novos } }
}

test('parseAuxFrameName aceita só o prefixo fixo com id seguro', () => {
  assert.equal(parseAuxFrameName('felixo-aux-t1'), 't1')
  assert.equal(parseAuxFrameName('felixo-aux-'), null)
  assert.equal(parseAuxFrameName('outro-t1'), null)
  assert.equal(parseAuxFrameName('felixo-aux-../x'), null)
  assert.equal(parseAuxFrameName('felixo-aux-' + 'a'.repeat(41)), null)
  assert.equal(parseAuxFrameName(undefined), null)
})

test('window.open: só about:blank com nome de quadro permitido vira auxiliar', () => {
  const { gerenciador } = montar()
  const ok = gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  assert.equal(ok.action, 'allow')
  // Qualquer outro formato cai fora e segue a política de links (null = não é nosso).
  assert.equal(gerenciador.windowOpenHandler({ url: 'https://exemplo.com', frameName: 'felixo-aux-t1' }), null)
  assert.equal(gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'qualquer' }), null)
  assert.equal(gerenciador.windowOpenHandler({ url: 'about:blank', frameName: '' }), null)
  assert.equal(gerenciador.windowOpenHandler({ url: 'file:///c:/x', frameName: 'felixo-aux-t2' }), null)
})

test('as opções da auxiliar são fechadas: sandbox, contextIsolation, sem Node e sem preload', () => {
  const { gerenciador } = montar()
  const { overrideBrowserWindowOptions: opcoes } = gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  assert.equal(opcoes.webPreferences.sandbox, true)
  assert.equal(opcoes.webPreferences.contextIsolation, true)
  assert.equal(opcoes.webPreferences.nodeIntegration, false)
  assert.equal(opcoes.webPreferences.nodeIntegrationInSubFrames, false)
  assert.equal('preload' in opcoes.webPreferences, false)
  assert.equal(auxWindowOptions({ x: 1, y: 2, width: 3, height: 4 }).x, 1)
})

test('cada auxiliar criada recebe as guardas da principal e entra no registro', () => {
  const { gerenciador, guardadas } = montar()
  gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa()
  gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-t1' })
  assert.deepEqual(guardadas, [filha])
  assert.deepEqual(gerenciador.list(), ['t1'])
  assert.equal(gerenciador.isAuxWindow(filha), true)
  assert.equal(gerenciador.isAuxWindow(janelaFalsa()), false)
  filha.emit('closed')
  assert.deepEqual(gerenciador.list(), [])
})

test('sair com a pergunta aberta: a auxiliar não fecha por fora; no resto do tempo fecha', () => {
  const { gerenciador } = montar()
  gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa()
  gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-t1' })
  let barrados = 0
  const fechar = () => filha.emit('close', { preventDefault: () => { barrados += 1 } })

  fechar()
  assert.equal(barrados, 0)
  gerenciador.segurarFechamentoEnquanto(() => true)
  fechar()
  assert.equal(barrados, 1)
})

test('reabrir logo depois de fechar: a janela que ainda está fechando não barra a nova (medido em 21/12/2026)', () => {
  // Trazer de volta e abrir o picture-in-picture de novo, ou recarregar com a PiP aberta: o renderer
  // já esqueceu a janela antiga (por isso o window.open chega aqui), mas o "closed" dela ainda não veio.
  const { gerenciador } = montar()
  gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-pip-t1' })
  const antiga = janelaFalsa()
  gerenciador.onDidCreateWindow(antiga, { frameName: 'felixo-aux-pip-t1' })

  const pedido = gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-pip-t1' })
  assert.equal(pedido?.action, 'allow')
  const nova = janelaFalsa()
  gerenciador.onDidCreateWindow(nova, { frameName: 'felixo-aux-pip-t1' })
  // O "closed" atrasado da antiga não tira a nova do registro.
  antiga.emit('closed')
  assert.deepEqual(gerenciador.list(), ['pip-t1'])
  assert.equal(gerenciador.isAuxWindow(nova), true)
})

test('uma janela com nome fora do formato nunca é registrada nem guardada como auxiliar', () => {
  const { gerenciador, guardadas } = montar()
  gerenciador.onDidCreateWindow(janelaFalsa(), { frameName: 'felixo-aux-../x' })
  assert.deepEqual(guardadas, [])
  assert.deepEqual(gerenciador.list(), [])
})

test('limite de auxiliares abertas', () => {
  const { gerenciador } = montar()
  for (let i = 0; i < MAX_AUX_WINDOWS; i += 1) {
    assert.equal(gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-j${i}` }).action, 'allow')
  }
  assert.deepEqual(gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-extra' }), { action: 'deny' })
})

test('posição e tamanho vão para a chave própria window.aux.<id>.state e voltam na próxima abertura', () => {
  const { gerenciador, repo } = montar()
  gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa({ x: 2000, y: 50, width: 700, height: 500 })
  gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-t1' })
  filha.emit('close')
  assert.deepEqual(repo.dados['window.aux.t1.state'].bounds, { x: 2000, y: 50, width: 700, height: 500 })
  assert.equal(repo.dados['window.main.state'], undefined)

  const outro = montar({ salvo: { 'window.aux.t1.state': repo.dados['window.aux.t1.state'] } })
  const { overrideBrowserWindowOptions: opcoes } = outro.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  assert.equal(opcoes.x, 2000)
  assert.equal(opcoes.width, 700)
})

test('monitor que sumiu: a auxiliar volta para um monitor visível', () => {
  const ctx = montar()
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa({ x: 2100, y: 100, width: 800, height: 600 })
  ctx.gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-t1' })

  // Lista fabricada: o monitor B desaparece.
  ctx.setDisplays([MONITOR_A])
  ctx.gerenciador.reconcileDisplays()
  const b = filha.getBounds()
  assert.ok(b.x >= 0 && b.x + b.width <= 1920, `x=${b.x} w=${b.width}`)
  assert.equal(b.width, 800)

  // Quem já está visível não se mexe.
  const parada = janelaFalsa({ x: 10, y: 10, width: 300, height: 300 })
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t2' })
  ctx.gerenciador.onDidCreateWindow(parada, { frameName: 'felixo-aux-t2' })
  ctx.gerenciador.reconcileDisplays()
  assert.deepEqual(parada.getBounds(), { x: 10, y: 10, width: 300, height: 300 })
})

test('attachTo: reage aos eventos de monitor e fechar a principal fecha as auxiliares', () => {
  const ctx = montar()
  ctx.gerenciador.attachTo(ctx.principal)
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa({ x: 2100, y: 100, width: 800, height: 600 })
  ctx.principal.webContents.emit('did-create-window', filha, { frameName: 'felixo-aux-t1' })
  assert.deepEqual(ctx.gerenciador.list(), ['t1'])

  ctx.setDisplays([MONITOR_A])
  ctx.tela.emit('display-removed')
  assert.ok(filha.getBounds().x < 1920)

  ctx.principal.emit('closed')
  assert.equal(filha.closed, true)
  assert.equal(ctx.tela.listenerCount('display-removed'), 0)
})

// Recarregada, a principal perde o script que desenhava a auxiliar: a janela velha
// ficava aberta e vazia, e o novo `window.open` de mesmo nome a navegava de novo,
// apagando a lembrança de que ela precisava reabrir (medido em 27/11/2026).
test('recarregar ou travar a principal fecha as auxiliares; navegação de quadro ou de âncora não', () => {
  const abrir = (ctx, id) => {
    ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-${id}` })
    const filha = janelaFalsa()
    ctx.principal.webContents.emit('did-create-window', filha, { frameName: `felixo-aux-${id}` })
    return filha
  }
  const ctx = montar()
  ctx.gerenciador.attachTo(ctx.principal)

  const filha = abrir(ctx, 't1')
  ctx.principal.webContents.emit('did-start-navigation', { isMainFrame: false, isSameDocument: false })
  ctx.principal.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: true })
  assert.equal(filha.closed, false)

  ctx.principal.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.equal(filha.closed, true)
  assert.deepEqual(ctx.gerenciador.list(), [])

  const pip = abrir(ctx, 'pip-t1')
  ctx.principal.webContents.emit('render-process-gone', {}, { reason: 'crashed' })
  assert.equal(pip.closed, true)
})

test('esconder a principal (bandeja) não esconde as destacadas, e ela não é estrangulada enquanto houver alguma', () => {
  const ctx = montar()
  const estrangular = []
  ctx.principal.webContents.setBackgroundThrottling = (valor) => estrangular.push(valor)
  ctx.gerenciador.attachTo(ctx.principal)
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa()
  ctx.principal.webContents.emit('did-create-window', filha, { frameName: 'felixo-aux-t1' })
  ctx.principal.emit('hide')
  assert.equal(filha.hidden, undefined)
  assert.equal(filha.closed, false)
  filha.close()
  assert.deepEqual(estrangular, [false, true])
})

test('na automação a principal não volta a ser estrangulada quando a última destacada fecha', () => {
  const { webPreferences } = mainWindowOptions
  const antes = webPreferences.backgroundThrottling
  webPreferences.backgroundThrottling = false
  try {
    const ctx = montar()
    const estrangular = []
    ctx.principal.webContents.setBackgroundThrottling = (valor) => estrangular.push(valor)
    ctx.gerenciador.attachTo(ctx.principal)
    ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
    const filha = janelaFalsa()
    ctx.principal.webContents.emit('did-create-window', filha, { frameName: 'felixo-aux-t1' })
    filha.close()
    assert.deepEqual(estrangular, [false, false])
  } finally {
    webPreferences.backgroundThrottling = antes
  }
})

function janelaPipFalsa() {
  const janela = janelaFalsa({ x: 0, y: 0, width: 520, height: 320 })
  janela.noTopo = null
  janela.todasAreas = null
  janela.setAlwaysOnTop = (valor, nivel) => { janela.noTopo = { valor, nivel } }
  janela.setVisibleOnAllWorkspaces = (valor, opcoes) => { janela.todasAreas = valor; janela.opcoesDasAreas = opcoes }
  return janela
}

test('picture-in-picture: id pip-<...> abre pequena, sempre no topo, no canto inferior direito', () => {
  const { gerenciador } = montar()
  const { overrideBrowserWindowOptions: pip } = gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-pip-agente-1' })
  assert.equal(pip.alwaysOnTop, true)
  assert.equal(pip.width, 520)
  assert.equal(pip.height, 320)
  // Canto inferior direito do monitor principal (1920x1080), com margem.
  assert.equal(pip.x, 1920 - 520 - 24)
  assert.equal(pip.y, 1080 - 320 - 24)
  assert.equal(pip.minWidth < 360, true)

  // A janela comum continua como antes: sem sempre no topo.
  const { overrideBrowserWindowOptions: comum } = gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t-agente-1' })
  assert.equal(comum.alwaysOnTop, undefined)
  assert.equal(comum.width, 900)
})

test('toda auxiliar segue desenhando mesmo quando o Chromium a julga coberta', () => {
  for (const id of ['t-agente', 'pip-agente', 's-painel']) {
    const { gerenciador } = montar()
    const filha = janelaPipFalsa()
    const estrangular = []
    filha.webContents = { setBackgroundThrottling: (valor) => estrangular.push(valor) }
    gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-${id}` })
    gerenciador.onDidCreateWindow(filha, { frameName: `felixo-aux-${id}` })
    assert.deepEqual(estrangular, [false], id)
  }
})

test('picture-in-picture: a janela criada fica acima das outras em todas as áreas de trabalho', () => {
  // No Windows o 'floating' do Electron põe a janela logo atrás da barra de tarefas; com a barra fora do
  // topo, ela perdia o "por cima" e ia para o fundo de tudo (medido em 01/12/2026).
  for (const [platformName, nivel] of [['win32', 'pop-up-menu'], ['darwin', 'floating'], ['linux', 'floating']]) {
    const { gerenciador } = montar({ platformName })
    gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-pip-a' })
    const pip = janelaPipFalsa()
    gerenciador.onDidCreateWindow(pip, { frameName: 'felixo-aux-pip-a' })
    assert.deepEqual(pip.noTopo, { valor: true, nivel }, platformName)
    assert.equal(pip.todasAreas, true)
    // Sem isto o macOS tira o app do Dock enquanto a PiP existe, e lá não há bandeja para voltar.
    assert.equal(pip.opcoesDasAreas.skipTransformProcessType, true)
  }
})

test('picture-in-picture: segue visível com a principal na bandeja, e a principal não é estrangulada enquanto houver PiP', () => {
  const ctx = montar()
  const estrangular = []
  ctx.principal.webContents.setBackgroundThrottling = (valor) => estrangular.push(valor)
  ctx.gerenciador.attachTo(ctx.principal)

  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-pip-a' })
  const pip = janelaPipFalsa()
  ctx.principal.webContents.emit('did-create-window', pip, { frameName: 'felixo-aux-pip-a' })
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t-b' })
  const comum = janelaFalsa()
  ctx.principal.webContents.emit('did-create-window', comum, { frameName: 'felixo-aux-t-b' })
  assert.deepEqual(estrangular, [false])

  ctx.principal.emit('hide')
  assert.equal(comum.hidden, undefined)
  assert.equal(pip.hidden, undefined)

  // Só a última auxiliar fechada devolve o estrangulamento normal.
  pip.close()
  assert.deepEqual(estrangular, [false])
  comum.close()
  assert.deepEqual(estrangular, [false, true])
})

test('manter por cima: liga e desliga a destacada, nunca no Wayland nem na PiP', () => {
  const ctx = montar()
  ctx.gerenciador.attachTo(ctx.principal)
  const chamadas = []
  const abrir = (id) => {
    ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-${id}` })
    const filha = janelaFalsa()
    filha.setAlwaysOnTop = (valor, nivel) => chamadas.push([id, valor, nivel])
    filha.setVisibleOnAllWorkspaces = () => {}
    filha.removeMenu = () => { filha.semMenu = true }
    ctx.principal.webContents.emit('did-create-window', filha, { frameName: `felixo-aux-${id}` })
    return filha
  }
  const filha = abrir('s-painel')
  assert.equal(filha.semMenu, true)
  abrir('pip-a')
  chamadas.length = 0
  const canais = new Map()
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => canais.set(canal, fn) }, { platformName: 'win32', env: {} })
  assert.deepEqual(canais.get('aux-window:capabilities')(), { onTop: true, motivo: '' })
  assert.equal(canais.get('aux-window:set-on-top')(null, 's-painel', true), true)
  assert.equal(canais.get('aux-window:set-on-top')(null, 's-painel', false), true)
  assert.equal(canais.get('aux-window:set-on-top')(null, 'pip-a', false), false)
  assert.equal(canais.get('aux-window:set-on-top')(null, 'nao-existe', true), false)
  assert.deepEqual(chamadas, [['s-painel', true, 'pop-up-menu'], ['s-painel', false, 'pop-up-menu']])

  const outro = new Map()
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => outro.set(canal, fn) }, { platformName: 'linux', env: { WAYLAND_DISPLAY: 'wayland-0' } })
  assert.equal(outro.get('aux-window:capabilities')().onTop, false)
  assert.match(outro.get('aux-window:capabilities')().motivo, /Wayland/)
  assert.equal(outro.get('aux-window:set-on-top')(null, 's-painel', true), false)
  assert.equal(chamadas.length, 2)
})

test('focar uma destacada restaura e traz para a frente; mostrar a principal também', () => {
  const ctx = montar()
  const feito = []
  Object.assign(ctx.principal, { isMinimized: () => true, restore: () => feito.push('principal:restore'), show: () => feito.push('principal:show'), focus: () => feito.push('principal:focus'), isDestroyed: () => false })
  ctx.gerenciador.attachTo(ctx.principal)
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-t1' })
  const filha = janelaFalsa()
  Object.assign(filha, { isMinimized: () => false, show: () => feito.push('filha:show'), focus: () => feito.push('filha:focus') })
  ctx.principal.webContents.emit('did-create-window', filha, { frameName: 'felixo-aux-t1' })
  const canais = new Map()
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => canais.set(canal, fn) }, { platformName: 'win32', env: {} })
  assert.equal(canais.get('aux-window:focus')(null, 't1'), true)
  assert.equal(canais.get('aux-window:focus')(null, 'x'), false)
  assert.equal(canais.get('aux-window:show-main')(), true)
  assert.deepEqual(feito, ['filha:show', 'filha:focus', 'principal:restore', 'principal:show', 'principal:focus'])
})

test('a tela do canvas fecha quando o monitor dela é desligado; as outras auxiliares ficam', () => {
  const ctx = montar()
  ctx.gerenciador.attachTo(ctx.principal)
  const abrirEm = (id, x) => {
    ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-${id}` })
    const filha = janelaFalsa({ x, y: 0, width: 800, height: 600 })
    ctx.principal.webContents.emit('did-create-window', filha, { frameName: `felixo-aux-${id}` })
    return filha
  }
  const tela = abrirEm('s-screen-2-abc', 2000)
  const ferramenta = abrirEm('s-tool-search-abc', 2000)
  ctx.setDisplays([MONITOR_A])
  ctx.tela.emit('display-removed', {}, MONITOR_B)
  assert.equal(tela.closed, true)
  assert.equal(ferramenta.closed, false)
  assert.deepEqual(ctx.gerenciador.list(), ['s-tool-search-abc'])
})

test('a tela do canvas segue o monitor para onde a pessoa a arrastou, em cada sistema', () => {
  // O Electron não emite 'moved' no Linux: só o 'move' avisa que a janela mudou de monitor.
  for (const [platformName, evento] of [['win32', 'moved'], ['darwin', 'moved'], ['linux', 'move']]) {
    const ctx = montar({ platformName })
    ctx.gerenciador.attachTo(ctx.principal)
    ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-s-screen-2-abc' })
    const filha = janelaFalsa({ x: 2000, y: 0, width: 800, height: 600 })
    ctx.principal.webContents.emit('did-create-window', filha, { frameName: 'felixo-aux-s-screen-2-abc' })
    filha.setBounds({ x: 100, y: 0, width: 800, height: 600 })
    filha.emit(evento)
    ctx.tela.emit('display-removed', {}, MONITOR_B)
    assert.equal(filha.closed, false, platformName)
  }
})

// Principal com conteúdo em (0, 50) de 1200 px: o alvo vai de x 420 a 779 e de y 90 a 185.
const NO_ALVO = { x: 600, y: 120 }
const PERTO_DO_ALVO = { x: 600, y: 200 }

function arrastavel(opcoes = {}) {
  const base = montar(opcoes)
  const cursor = { atual: PERTO_DO_ALVO }
  base.tela.getCursorScreenPoint = () => cursor.atual
  const dicas = []
  Object.assign(base.principal, { visivel: true, isVisible() { return this.visivel }, isMinimized: () => false, getContentBounds: () => ({ x: 0, y: 50, width: 1200, height: 700 }), show() {}, focus() {} })
  base.principal.webContents.send = (canal, dica) => dicas.push(dica)
  base.gerenciador.attachTo(base.principal)
  const abrir = (id = 's-nota') => {
    const janela = janelaFalsa()
    Object.assign(janela, { titulo: 'Nota', opacidade: 1, getTitle() { return this.titulo }, setTitle(t) { this.titulo = t }, setOpacity(v) { this.opacidade = v } })
    base.gerenciador.onDidCreateWindow(janela, { frameName: `felixo-aux-${id}` })
    return janela
  }
  // Como o Windows: um 'will-move' por passo (o último já no lugar de soltar) e um 'moved' ao fim.
  const arrastar = (janela, caminho, { cancelar = false } = {}) => {
    const inicio = janela.getBounds()
    for (const ponto of caminho) {
      cursor.atual = ponto
      janela.emit('will-move')
      janela.setBounds({ ...inicio, x: ponto.x, y: ponto.y })
    }
    if (cancelar) janela.setBounds(inicio)
    janela.emit('moved')
  }
  return { ...base, abrir, arrastar, cursor, dicas }
}

test('arrastar uma destacada até o alvo da principal e soltar fecha a janela, que assim volta ao app', () => {
  const { abrir, arrastar, cursor, dicas } = arrastavel()
  const janela = abrir()
  cursor.atual = PERTO_DO_ALVO
  janela.emit('will-move')
  assert.equal(dicas.at(-1).sobre, false, 'o alvo aparece assim que o arrasto começa')
  assert.deepEqual(dicas.at(-1), { left: 420, top: 40, width: 360, height: 96, sobre: false })
  cursor.atual = NO_ALVO
  janela.emit('will-move')
  assert.equal(dicas.at(-1).sobre, true)
  assert.equal(janela.opacidade, 0.6)
  assert.equal(janela.titulo, 'Solte para encaixar de volta no app')
  arrastar(janela, [NO_ALVO])
  assert.equal(janela.closed, true)
  assert.equal(dicas.at(-1), null)
})

test('encaixar não dispara por mover perto, passar por cima, ajeitar sem sair do alvo ou cancelar com Esc', () => {
  const { abrir, arrastar, dicas } = arrastavel()
  for (const [caso, caminho, opcoes] of [
    ['solta perto', [NO_ALVO, PERTO_DO_ALVO]],
    ['pega já em cima do alvo e só ajeita', [NO_ALVO, { x: 610, y: 125 }]],
    ['Esc no meio do arrasto', [PERTO_DO_ALVO, NO_ALVO], { cancelar: true }],
  ]) {
    const janela = abrir()
    arrastar(janela, caminho, opcoes)
    assert.equal(janela.closed, false, caso)
    assert.equal(janela.opacidade, 1, caso)
    assert.equal(janela.titulo, 'Nota', caso)
    assert.equal(dicas.at(-1), null, caso)
  }
})

test('encaixar por arrasto: não vale para tela do canvas, fora do Windows nem com a principal escondida', () => {
  for (const [caso, opcoes, id, visivel] of [
    ['tela do canvas', {}, 's-screen-2-abc', true],
    ['macOS', { platformName: 'darwin' }, 's-nota', true],
    ['Linux', { platformName: 'linux' }, 's-nota', true],
    ['principal na bandeja', {}, 's-nota', false],
  ]) {
    const { abrir, arrastar, principal, dicas } = arrastavel(opcoes)
    principal.visivel = visivel
    const janela = abrir(id)
    arrastar(janela, [PERTO_DO_ALVO, NO_ALVO])
    assert.equal(janela.closed, false, caso)
    assert.deepEqual(dicas, [], caso)
  }
})

test('aux-window:full-screen só mexe na tela do canvas pedida', () => {
  const ctx = montar({ platformName: 'linux' })
  const handlers = new Map()
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => handlers.set(canal, fn) }, { platformName: 'linux', env: {} })
  const telas = ['s-screen-2-abc', 's-screen-3-abc', 's-tool-x-1'].map((id) => {
    const filha = janelaFalsa()
    filha.cheia = false
    filha.isFullScreen = () => filha.cheia
    filha.setFullScreen = (valor) => { filha.cheia = valor }
    ctx.gerenciador.onDidCreateWindow(filha, { frameName: `felixo-aux-${id}` })
    return filha
  })
  assert.equal(handlers.get('aux-window:full-screen')({}, 's-screen-2-abc', true), true)
  assert.equal(handlers.get('aux-window:full-screen')({}, 's-screen-2-abc'), true)
  assert.equal(handlers.get('aux-window:full-screen')({}, 's-tool-x-1', true), false)
  assert.equal(handlers.get('aux-window:full-screen')({}, 'sumida', true), false)
  assert.deepEqual(telas.map((tela) => tela.cheia), [true, false, false])
})

test('no macOS a tela do canvas não entra na tela cheia nativa, que criaria um Space', () => {
  const ctx = montar({ platformName: 'darwin', salvo: { 'window.aux.s-screen-2-abc.state': { bounds: { x: 0, y: 0, width: 900, height: 600 }, isFullScreen: true } } })
  const opcoes = (id) => ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: `felixo-aux-${id}` }).overrideBrowserWindowOptions
  assert.equal(opcoes('s-screen-2-abc').fullscreenable, false)
  assert.equal(opcoes('s-tool-x-1').fullscreenable, undefined)
  // Gravada em tela cheia nativa antes disto: volta maximizada.
  const filha = janelaFalsa()
  const chamadas = []
  filha.setFullScreen = () => chamadas.push('tela cheia')
  filha.maximize = () => chamadas.push('maximizada')
  ctx.gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-s-screen-2-abc' })
  assert.deepEqual(chamadas, ['maximizada'])
})

test('modo contínuo: o layout traz janelas e monitores, e é reenviado quando uma janela muda', () => {
  const ctx = montar()
  const enviados = []
  ctx.principal.webContents.send = (canal, dados) => enviados.push([canal, dados])
  let minimizada = false
  Object.assign(ctx.principal, { isMinimized: () => minimizada, getContentBounds: () => ({ x: 0, y: 30, width: 1920, height: 1050 }) })
  ctx.tela.dipToScreenRect = (_janela, b) => ({ x: b.x * 2, y: b.y * 2, width: b.width * 2, height: b.height * 2 })
  ctx.tela.getAllDisplays = () => [{ ...MONITOR_A, bounds: MONITOR_A.workArea, scaleFactor: 2 }]
  const handlers = new Map()
  ctx.gerenciador.attachTo(ctx.principal)
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => handlers.set(canal, fn) }, { platformName: 'win32', env: {} })
  const filha = janelaFalsa()
  filha.getContentBounds = () => ({ x: 1920, y: 30, width: 1080, height: 1800 })
  ctx.gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-s-screen-2-abc' })

  filha.emit('resize')
  const [canal, layout] = enviados.at(-1)
  assert.equal(canal, 'screens:layout-changed')
  assert.deepEqual(layout, handlers.get('screens:layout')())
  assert.equal(layout.available, true)
  assert.deepEqual(Object.keys(layout.windows), ['principal', 's-screen-2-abc'])
  assert.deepEqual(layout.monitors[0].physical, { x: 0, y: 0, width: 3840, height: 2160 })

  // Minimizada não entra: a posição dela não diz nada.
  minimizada = true
  ctx.principal.emit('move')
  assert.deepEqual(Object.keys(enviados.at(-1)[1].windows), ['s-screen-2-abc'])
})

test('screens:list e aux-window:place respondem pelo registro', async () => {
  const ctx = montar()
  const handlers = new Map()
  ctx.gerenciador.registerIpc({ handle: (canal, fn) => handlers.set(canal, fn) }, { platformName: 'win32', env: {} })
  const lista = handlers.get('screens:list')()
  assert.deepEqual(lista.displays.map((d) => d.id), [1, 2])
  assert.equal(lista.placement, true)
  ctx.gerenciador.windowOpenHandler({ url: 'about:blank', frameName: 'felixo-aux-s-screen-2-abc' })
  const filha = janelaFalsa()
  ctx.gerenciador.onDidCreateWindow(filha, { frameName: 'felixo-aux-s-screen-2-abc' })
  assert.equal(handlers.get('aux-window:place')({}, 's-screen-2-abc', 2), true)
  assert.deepEqual(filha.getBounds(), { x: 2028, y: 192, width: 864, height: 1536 })
  // Só tela do canvas e monitor que existe.
  assert.equal(handlers.get('aux-window:place')({}, 's-screen-2-abc', 99), false)
  ctx.gerenciador.onDidCreateWindow(janelaFalsa(), { frameName: 'felixo-aux-s-tool-x-1' })
  assert.equal(handlers.get('aux-window:place')({}, 's-tool-x-1', 2), false)
})
