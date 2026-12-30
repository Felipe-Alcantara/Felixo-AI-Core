'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { createWindowDockService, toAccelerator } = require('./window-dock-service.cjs')
const { registerWindowDockIpcHandlers, screenRect } = require('./window-dock-ipc-handlers.cjs')
const { createWindowsDockAdapter } = require('./window-dock-win32.cjs')
const { createMacDockAdapter } = require('./window-dock-darwin.cjs')

const RECT = { x: 10, y: 40, width: 600, height: 400 }
const ORIGINAL = { x: 100, y: 100, width: 800, height: 600 }

/** Um sistema de janelas de mentira: cada uma tem retângulo, minimizada e o original guardado. */
function fakeAdapter() {
  const windows = new Map(
    [
      { id: '1', title: 'Editor', app: 'Code', resizable: true },
      { id: '2', title: 'Fixa', app: 'Calc', resizable: false },
      { id: '3', title: 'Admin', app: 'cmd', resizable: true, unavailable: 'Aberta como administrador' },
    ].map((info) => [info.id, { info, rect: ORIGINAL, minimized: false, original: null }]),
  )
  let listener = () => {}
  const release = (w) => {
    if (w.original) Object.assign(w, { rect: w.original, minimized: false, original: null })
  }
  const done = async () => {}
  return {
    windows,
    emit: (event) => listener(event),
    availability: async () => ({ available: true }),
    list: async () => [...windows.values()].map((w) => w.info),
    dock: async (id) => {
      const w = windows.get(id)
      if (w.info.unavailable) throw new Error(w.info.unavailable)
      w.original = w.rect
    },
    place: async (id, rect) => Object.assign(windows.get(id), { rect, minimized: false }),
    minimize: async (id) => Object.assign(windows.get(id), { minimized: true }),
    release: async (id) => release(windows.get(id)),
    releaseAll: async () => windows.forEach(release),
    dispose: done,
    onEvent: (fn) => (listener = fn),
  }
}

function setup(options = {}) {
  const adapter = fakeAdapter()
  const notices = []
  const shortcuts = new Map()
  const globalShortcut = {
    register: (accelerator, handler) => (accelerator === 'CommandOrControl+Alt+X' ? false : Boolean(shortcuts.set(accelerator, handler))),
    unregister: (accelerator) => shortcuts.delete(accelerator),
  }
  const service = createWindowDockService({ adapter, notify: (n) => notices.push(n), globalShortcut, focusHost: () => {}, ...options })
  const sync = (windows, shortcut = 'Mod+Alt+Shift+M') => service.sync({ windows, shortcut })
  return { adapter, service, notices, shortcuts, sync }
}

const tick = () => new Promise((resolve) => setImmediate(resolve))

test('lista só o que redimensiona e ainda não está na mesa, com o motivo de quem não dá', async () => {
  const { service, sync } = setup()
  assert.deepEqual((await service.list()).map((w) => w.id), ['1', '3'])
  assert.match((await service.list())[1].unavailable, /administrador/)
  sync([{ id: '1', rect: RECT }])
  assert.deepEqual((await service.list()).map((w) => w.id), ['3'])
})

test('encaixar, mover, minimizar, voltar e soltar devolve o retângulo original', async () => {
  const { adapter, sync } = setup({ toScreen: (rect) => ({ ...rect, x: rect.x + 1000 }) })
  const window = adapter.windows.get('1')
  sync([{ id: '1', rect: RECT }])
  assert.deepEqual(window.rect, { ...RECT, x: 1010 })
  sync([{ id: '1', rect: { ...RECT, width: 300 } }])
  assert.equal(window.rect.width, 300)
  sync([{ id: '1', rect: null }])
  assert.equal(window.minimized, true)
  sync([{ id: '1', rect: RECT }])
  assert.equal(window.minimized, false)
  sync([])
  assert.deepEqual(window.rect, ORIGINAL)
})

test('com o Felixo minimizado ou na bandeja as encaixadas minimizam e voltam com ele', () => {
  const { adapter, service, sync } = setup()
  sync([{ id: '1', rect: RECT }])
  service.setHostVisible(false)
  assert.equal(adapter.windows.get('1').minimized, true)
  sync([{ id: '1', rect: RECT }])
  assert.equal(adapter.windows.get('1').minimized, true)
  service.setHostVisible(true)
  assert.equal(adapter.windows.get('1').minimized, false)
})

test('programa fechado ou recusado sai da mesa e avisa a tela', async () => {
  const { adapter, notices, shortcuts, sync } = setup()
  sync([{ id: '1', rect: RECT }])
  adapter.emit({ type: 'closed', id: '1' })
  sync([{ id: '3', rect: RECT }])
  await tick()
  assert.deepEqual(notices, [
    { type: 'closed', id: '1' },
    { type: 'failed', id: '3', message: 'Aberta como administrador' },
  ])
  assert.equal(shortcuts.size, 0)
})

test('a janela que a pessoa minimizou só volta quando o painel muda de lugar', () => {
  let felixo = { x: 0, y: 0 }
  const { adapter, service, sync } = setup({ toScreen: (rect) => ({ ...rect, x: rect.x + felixo.x, y: rect.y + felixo.y }) })
  sync([{ id: '1', rect: RECT }])
  const editor = adapter.windows.get('1')
  editor.minimized = true
  // O Dock do macOS encolhe ao receber a janela, e o sistema avisa que a área da tela mudou.
  service.reposition()
  assert.equal(editor.minimized, true)

  felixo = { x: 50, y: 0 }
  service.reposition()
  assert.deepEqual([editor.minimized, editor.rect.x], [false, RECT.x + 50])
})

test('o ajudante que para esvazia todos os painéis', () => {
  const { adapter, notices, sync } = setup()
  sync([{ id: '1', rect: RECT }])
  adapter.emit({ type: 'lost' })
  assert.deepEqual(notices, [{ type: 'closed', id: '1' }])
})

test('o atalho de voltar só existe com janela encaixada e avisa quando está ocupado', () => {
  const { shortcuts, sync, service } = setup()
  assert.equal(shortcuts.size, 0)
  assert.deepEqual(sync([{ id: '1', rect: RECT }]), { shortcutOk: true })
  assert.deepEqual([...shortcuts.keys()], ['CommandOrControl+Alt+Shift+M'])
  assert.deepEqual(sync([{ id: '1', rect: RECT }], 'Mod+Alt+X'), { shortcutOk: false })
  assert.equal(shortcuts.size, 0)
  sync([{ id: '1', rect: RECT }], 'Alt+ArrowLeft')
  assert.deepEqual([...shortcuts.keys()], ['Alt+Left'])
  service.releaseAll()
  assert.equal(shortcuts.size, 0)
})

test('soltar tudo ao sair devolve cada janela', () => {
  const { adapter, service, sync } = setup()
  sync([{ id: '1', rect: RECT }])
  service.dispose()
  assert.deepEqual(adapter.windows.get('1').rect, ORIGINAL)
})

test('pedido fora do formato vindo da tela não vira chamada ao sistema', () => {
  const { adapter, sync } = setup()
  sync([{ id: 'a b;c', rect: RECT }, { id: 7, rect: RECT }])
  sync([{ id: '1', rect: { x: 'y', y: 0, width: 10, height: 10 } }])
  assert.equal(adapter.windows.get('1').minimized, true)
  assert.equal(toAccelerator('M'), null)
  assert.equal(toAccelerator('Shift+M'), null)
  assert.equal(toAccelerator(null), null)
})

test('o painel vira pixels do monitor com zoom e escala, arredondando as bordas', () => {
  const win = {
    getContentBounds: () => ({ x: 100, y: 50, width: 1000, height: 700 }),
    getBounds: () => ({}),
    webContents: { getZoomFactor: () => 1.1 },
  }
  const screen = {
    getDisplayMatching: () => ({ scaleFactor: 1.5 }),
    dipToScreenRect: (_win, r) => ({ x: r.x * 1.5, y: r.y * 1.5, width: r.width * 1.5, height: r.height * 1.5 }),
  }
  assert.deepEqual(screenRect(win, screen, { x: 10, y: 20, width: 101, height: 99 }), { x: 167, y: 108, width: 166, height: 163 })
})

test('o canal de estado liga a janela principal: minimizar, mover e fechar', async () => {
  const handlers = new Map()
  const adapter = fakeAdapter()
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { getZoomFactor: () => 1, send: () => {} }),
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    isFullScreen: () => false,
    getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }),
    getBounds: () => ({}),
  })
  registerWindowDockIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: new EventEmitter(),
    screen: new EventEmitter(),
    globalShortcut: { register: () => true, unregister: () => {} },
    getMainWindow: () => win,
    adapter,
  })
  handlers.get('window-dock:sync')({}, { windows: [{ id: '1', rect: RECT }], shortcut: 'Mod+Alt+Shift+M' })
  const window = adapter.windows.get('1')
  win.emit('minimize')
  assert.equal(window.minimized, true)
  win.emit('restore')
  assert.equal(window.minimized, false)
  win.webContents.emit('did-start-navigation', { isMainFrame: true, isSameDocument: false })
  assert.deepEqual(window.rect, ORIGINAL)
  assert.deepEqual(await handlers.get('window-dock:list')(), { ok: true, windows: [adapter.windows.get('1').info, adapter.windows.get('3').info] })
})

/** Um ajudante de janelas de mentira: guarda o que foi escrito e deixa o teste responder. */
function fakeHelper() {
  const helper = { written: [], child: null }
  const stream = () => Object.assign(new EventEmitter(), { setEncoding: () => {} })
  helper.spawn = () => {
    helper.child = Object.assign(new EventEmitter(), {
      stdout: stream(),
      stderr: stream(),
      stdin: Object.assign(new EventEmitter(), { write: (line) => helper.written.push(JSON.parse(line)), end: () => {} }),
    })
    return helper.child
  }
  return helper
}

test('no macOS, diálogo preso à janela e tela cheia do sistema minimizam as encaixadas', async () => {
  const handlers = new Map()
  const adapter = fakeAdapter()
  let fullScreen = false
  let visible = true
  const opened = []
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { getZoomFactor: () => 1, send: () => {} }),
    isDestroyed: () => false,
    isVisible: () => visible,
    isMinimized: () => false,
    isFullScreen: () => fullScreen,
    getContentBounds: () => ({ x: 0, y: 0, width: 1000, height: 700 }),
  })
  registerWindowDockIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: new EventEmitter(),
    screen: new EventEmitter(),
    globalShortcut: { register: () => true, unregister: () => {} },
    getMainWindow: () => win,
    platform: 'darwin',
    shell: { openExternal: async (url) => void opened.push(url) },
    adapter,
  })
  handlers.get('window-dock:sync')({}, { windows: [{ id: '1', rect: RECT }], shortcut: 'Mod+Alt+Shift+M' })
  const window = adapter.windows.get('1')
  for (const [begin, end] of [['sheet-begin', 'sheet-end'], ['enter-full-screen', 'leave-full-screen']]) {
    win.emit(begin)
    assert.equal(window.minimized, true, begin)
    win.emit(end)
    assert.equal(window.minimized, false, end)
  }
  // Só coberta por outra janela: o macOS avisa `hide`, e nada muda. Escondida de verdade, minimiza.
  win.emit('hide')
  assert.equal(window.minimized, false)
  visible = false
  win.emit('hide')
  assert.equal(window.minimized, true)
  fullScreen = true
  assert.match((await handlers.get('window-dock:list')()).message, /tela cheia do macOS/)
  await handlers.get('window-dock:open-permission')()
  assert.match(opened[0], /Privacy_Accessibility$/)
})

test('o adaptador do macOS pede a permissão uma vez, e põe o Felixo logo abaixo da encaixada', async () => {
  const helper = fakeHelper()
  const prompts = []
  const moved = []
  const adapter = createMacDockAdapter({
    spawn: helper.spawn,
    ownPid: 42,
    systemPreferences: { isTrustedAccessibilityClient: (prompt) => (prompts.push(prompt), false) },
    hostWindow: () => ({ getMediaSourceId: () => 'window:30:0', moveAbove: (source) => moved.push(source) }),
  })
  assert.deepEqual(await adapter.availability(), { available: false, accessibility: false })
  adapter.requestPermission()
  adapter.requestPermission()
  assert.deepEqual(prompts, [false, true, false])
  assert.equal(helper.child, null, 'sem permissão nada de subir o ajudante')

  adapter.list()
  assert.deepEqual(helper.written[0], { seq: 1, cmd: 'list', pid: 42 })
  adapter.place('39', RECT)
  assert.deepEqual(helper.written[1], { seq: 2, cmd: 'place', id: '39', rect: RECT, host: 30, pid: 42 })
  helper.child.stdout.emit('data', '{"type":"restack","above":38}\n')
  assert.deepEqual(moved, ['window:38:0'])
})

test('o adaptador do Windows fala por linhas com o ajudante e só o sobe quando precisa', async () => {
  const helper = fakeHelper()
  const { written, spawn } = helper
  const events = []
  const adapter = createWindowsDockAdapter({ spawn, ownPid: 42, hostHandle: () => '9' })
  adapter.onEvent((event) => events.push(event))
  await adapter.minimize('1')
  assert.equal(helper.child, null)

  const list = adapter.list()
  assert.deepEqual(written[0], { seq: 1, cmd: 'list', pid: 42 })
  const { child } = helper
  const answer = `${JSON.stringify({ seq: 1, ok: true, result: [{ id: '5', title: 'Ação', app: 'Bloco de Notas', resizable: true, elevated: true }] })}\n`
  child.stdout.emit('data', answer.slice(0, 20))
  child.stdout.emit('data', answer.slice(20))
  assert.match((await list)[0].unavailable, /administrador/)

  const dock = adapter.dock('5')
  child.stdout.emit('data', `${JSON.stringify({ seq: 2, ok: false, error: 'closed' })}\n{"type":"closed","id":"5"}\n`)
  await assert.rejects(dock, /já foi fechada/)
  assert.deepEqual(events, [{ type: 'closed', id: '5' }])

  const place = adapter.place('5', RECT)
  assert.deepEqual(written[2], { seq: 3, cmd: 'place', id: '5', rect: RECT, host: '9' })
  child.emit('exit', 1)
  await assert.rejects(place, /parou/)
  assert.deepEqual(events.at(-1), { type: 'lost' })
})
