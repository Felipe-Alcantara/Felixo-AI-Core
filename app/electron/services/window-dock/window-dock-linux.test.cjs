'use strict'

require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { createLinuxDock } = require('./linux/core.cjs')
const { decodeMessage, encodeMessage, socketPath } = require('./linux/dbus.cjs')
const { createGnomeDriver } = require('./linux/drivers/gnome.cjs')
const { createHyprlandDriver, windowsFromClients } = require('./linux/drivers/hyprland.cjs')
const { createKdeDriver } = require('./linux/drivers/kde.cjs')
const { createSwayDriver } = require('./linux/drivers/sway.cjs')
const { extensionDirectory, installExtension, isInstalled, removeExtension } = require('./linux/gnome-extension.cjs')
const { detectSession } = require('./linux/session.cjs')
const { createLinuxDockAdapter } = require('./window-dock-linux.cjs')
const { registerWindowDockIpcHandlers } = require('./window-dock-ipc-handlers.cjs')
/** `swaymsg -t get_tree` gravado no sway 1.11: a mesma janela em mosaico, flutuante e no scratchpad. */
const SWAY = require('../../__fixtures__/window-dock-sway-tree.json')
/** `hyprctl -j clients` gravado no Hyprland 0.57 com uma janela encaixada. */
const HYPRLAND = require('../../__fixtures__/window-dock-hypr-clients.json')

const RECT = { x: 10, y: 40, width: 600, height: 400 }

test('cada ambiente é reconhecido pelas variáveis que ele mesmo define', () => {
  const wayland = { WAYLAND_DISPLAY: 'wayland-0' }
  assert.equal(detectSession({ ...wayland, SWAYSOCK: '/run/sway.sock' }), 'sway')
  assert.equal(detectSession({ ...wayland, HYPRLAND_INSTANCE_SIGNATURE: 'abc' }), 'hyprland')
  assert.equal(detectSession({ ...wayland, XDG_CURRENT_DESKTOP: 'KDE' }), 'kde')
  assert.equal(detectSession({ XDG_SESSION_TYPE: 'wayland', XDG_CURRENT_DESKTOP: 'ubuntu:GNOME' }), 'gnome')
  assert.equal(detectSession({ ...wayland, XDG_CURRENT_DESKTOP: 'weston' }), 'other')
  assert.equal(detectSession({ DISPLAY: ':0', XDG_CURRENT_DESKTOP: 'GNOME' }), 'x11')
  assert.equal(detectSession({}), 'other')
})

/** Um compositor de mentira: o Felixo e um editor, com o que cada operação faz neles. */
function fakeDriver({ relative = true, minSize } = {}) {
  const host = { id: 'h', title: 'Felixo AI Core', pid: 42, x: 100, y: 50, width: 1000, height: 728, minimized: false, focused: true, workspace: '1', z: 0 }
  const editor = { id: '5', title: 'projeto.ts', app: 'code', pid: 7, x: 0, y: 0, width: 800, height: 600, resizable: true, minimized: false, focused: false, workspace: '2', z: 1 }
  const windows = new Map([host, editor].map((win) => [win.id, win]))
  const calls = []
  return {
    relative,
    windows: async () => [...windows.values()].map((win) => ({ ...win })),
    availability: async () => ({ available: true }),
    move: async (win, rect, onHost) => {
      calls.push('move')
      const size = minSize ? { width: Math.max(minSize, rect.width), height: rect.height } : rect
      Object.assign(windows.get(win.id), rect, size, { minimized: false, workspace: onHost?.workspace ?? '1' })
    },
    hide: async (win) => (calls.push('hide'), Object.assign(windows.get(win.id), { minimized: true })),
    restore: async (original, win) => (calls.push('restore'), Object.assign(windows.get(win.id), original)),
    raise: async (win) => void calls.push(`raise:${win.id}`),
    focus: async (win) => void calls.push(`focus:${win.id}`),
    all: windows,
    calls,
  }
}

function setup(t, options) {
  const driver = fakeDriver(options)
  const events = []
  const dock = createLinuxDock({ driver, emit: (event) => events.push(event), tickMs: 60_000 })
  t.after(() => dock.dispose())
  const host = { pid: 42, title: 'Felixo AI Core', offset: { x: 0, y: 28 } }
  return { driver, events, dock, host, editor: driver.all.get('5'), app: driver.all.get('h') }
}

test('no Wayland o painel vira posição a partir da janela que o compositor informa, e a janela a acompanha', async (t) => {
  const { dock, host, editor, app } = setup(t)
  assert.deepEqual((await dock.handle('list', { pid: 42 })).map((win) => win.id), ['5'])
  await dock.handle('dock', { id: '5', host })
  await dock.handle('place', { id: '5', rect: RECT, host })
  assert.deepEqual([editor.x, editor.y, editor.width, editor.height, editor.workspace], [110, 118, 600, 400, '1'])

  Object.assign(app, { x: 400 })
  await dock.tick()
  assert.equal(editor.x, 410, 'o Felixo mudou de lugar e a encaixada foi junto')

  app.minimized = true
  await dock.tick()
  assert.equal(editor.minimized, true)
  app.minimized = false
  await dock.tick()
  assert.equal(editor.minimized, false)

  await dock.handle('release', { id: '5' })
  assert.deepEqual([editor.x, editor.width, editor.workspace], [0, 800, '2'])
})

test('minimizada pela própria barra, fica até o painel pedir de novo; programa fechado avisa', async (t) => {
  const { driver, dock, host, editor, events } = setup(t)
  await dock.handle('dock', { id: '5', host })
  await dock.handle('place', { id: '5', rect: RECT, host })
  await dock.tick()
  editor.minimized = true
  await dock.tick()
  await dock.tick()
  assert.equal(editor.minimized, true)
  await dock.handle('place', { id: '5', rect: RECT, host })
  assert.equal(editor.minimized, false)

  driver.all.delete('5')
  await dock.tick()
  assert.deepEqual(events, [{ type: 'closed', id: '5' }])
  await assert.rejects(dock.handle('dock', { id: '5', host }), /closed/)
})

test('a janela que a pessoa reabre não é minimizada de novo pelo Felixo', async (t) => {
  const { driver, dock, host, editor, app } = setup(t)
  await dock.handle('dock', { id: '5', host })
  await dock.handle('place', { id: '5', rect: RECT, host })
  await dock.tick()

  // O Felixo a minimizou (saiu da tela cheia, modo texto, bandeja) e a pessoa clicou nela na barra de tarefas.
  for (const minimizar of [() => dock.handle('minimize', { id: '5' }), () => (app.minimized = true)]) {
    await minimizar()
    await dock.tick()
    await dock.tick()
    assert.equal(editor.minimized, true)
    editor.minimized = false
    await dock.tick()
    await dock.tick()
    assert.equal(editor.minimized, false)
    app.minimized = false
    await dock.handle('place', { id: '5', rect: RECT, host })
    await dock.tick()
  }

  // Minimizada por ela mesma: reaberta, volta a acompanhar o painel.
  editor.minimized = true
  await dock.tick()
  Object.assign(editor, { minimized: false, x: 0 })
  await dock.tick()
  await dock.tick()
  assert.deepEqual([editor.minimized, editor.x], [false, 110])
  assert.equal(driver.calls.filter((call) => call === 'hide').length, 2)
})

test('arrastada, só volta quando para; tamanho mínimo maior que o painel avisa e não vira laço', async (t) => {
  const { driver, dock, host, editor, events } = setup(t, { minSize: 700 })
  await dock.handle('dock', { id: '5', host })
  await dock.handle('place', { id: '5', rect: RECT, host })
  for (let turn = 0; turn < 8; turn += 1) await dock.tick()
  assert.deepEqual(events, [{ type: 'size', id: '5', tooBig: true }])
  assert.equal(driver.calls.filter((call) => call === 'move').length, 4)

  driver.calls.length = 0
  await dock.handle('place', { id: '5', rect: { ...RECT, width: 750 }, host })
  for (const x of [300, 320, 340]) {
    editor.x = x
    await dock.tick()
  }
  assert.deepEqual(driver.calls, ['move'], 'enquanto se mexe, nada')
  await dock.tick()
  assert.equal(editor.x, 110)
})

test('quem clica no Felixo ou na encaixada não a perde atrás dele; soltar tudo devolve', async (t) => {
  const { driver, dock, host, editor, app } = setup(t, { relative: false })
  app.focused = false
  await dock.handle('dock', { id: '5', host: { pid: 42, xid: 'h' } })
  await dock.handle('place', { id: '5', rect: RECT })
  assert.deepEqual([editor.x, editor.y], [10, 40], 'no X11 o retângulo já é o da tela')
  editor.z = 0
  Object.assign(app, { focused: true, z: 1 })
  await dock.tick()
  assert.ok(driver.calls.includes('raise:5'))

  driver.calls.length = 0
  editor.focused = true
  app.focused = false
  await dock.tick()
  assert.deepEqual(driver.calls, ['raise:h', 'raise:5'])

  await dock.handle('focus-host', {})
  assert.equal(driver.calls.at(-1), 'focus:h')
  await dock.dispose()
  assert.equal(editor.width, 800)
})

test('sway: lê da árvore o retângulo do programa, sem a barra de título, e sabe o que está no scratchpad', async () => {
  const commands = []
  let tree = SWAY.float
  const driver = createSwayDriver({ exec: async (file, args) => (commands.push(args.at(-1)), args.includes('get_tree') ? JSON.stringify(tree) : '[]') })
  const [floating] = await driver.windows()
  assert.deepEqual(
    [floating.id, floating.x, floating.y, floating.width, floating.height, floating.floating, floating.minimized],
    ['5', 102, 145, 696, 473, true, false],
  )
  assert.deepEqual(floating.outer, { x: 100, y: 120, width: 700, height: 500 })
  tree = SWAY.tiled
  const [tiled] = await driver.windows()
  assert.equal(tiled.floating, false)
  tree = SWAY.scratch
  assert.equal((await driver.windows())[0].minimized, true)

  await driver.move(tiled, { x: 10, y: 20, width: 640, height: 480 }, { workspace: 'meu "projeto"' })
  assert.equal(
    commands.at(-1),
    '[con_id=5] move container to workspace "meu \\"projeto\\"", floating enable, border none, resize set width 640 px height 480 px, move absolute position 10 px 20 px',
  )
  await driver.restore(tiled, floating)
  assert.equal(commands.at(-1), '[con_id=5] move container to workspace "1", floating disable, border normal 2')
})

test('Hyprland: lê os clientes e manda na sintaxe que a versão entende', async () => {
  const [felixo, alvo] = windowsFromClients(HYPRLAND)
  assert.deepEqual([felixo.title, felixo.floating, felixo.focused], ['Felixo AI Core', false, false])
  assert.deepEqual([alvo.x, alvo.y, alvo.width, alvo.height, alvo.floating, alvo.minimized, alvo.workspace], [22, 641, 1877, 417, true, false, '1'])

  for (const lua of [true, false]) {
    const sent = []
    const exec = async (file, args) => {
      if (args[1] === 'hl.dsp.no_op()') return lua ? 'ok' : 'Invalid dispatcher'
      sent.push(args.slice(1))
      return 'ok'
    }
    const driver = createHyprlandDriver({ exec })
    await driver.move({ ...alvo, floating: false }, RECT, { workspace: '2' })
    await driver.hide(alvo)
    const address = alvo.id
    if (lua) {
      const window = `window = "address:${address}" })`
      assert.deepEqual(sent.flat(), [
        `hl.dsp.window.move({ workspace = "2", follow = false, ${window}`,
        `hl.dsp.window.float({ action = "enable", ${window}`,
        `hl.dsp.window.resize({ x = 600, y = 400, ${window}`,
        `hl.dsp.window.move({ x = 10, y = 40, ${window}`,
        `hl.dsp.window.move({ workspace = "special:felixo", follow = false, ${window}`,
      ])
    } else {
      assert.deepEqual(sent, [
        ['movetoworkspacesilent', `2,address:${address}`],
        ['setfloating', `address:${address}`],
        ['resizewindowpixel', `exact 600 400,address:${address}`],
        ['movewindowpixel', `exact 10 40,address:${address}`],
        ['movetoworkspacesilent', `special:felixo,address:${address}`],
      ])
    }
  }
})

test('GNOME: sem a extensão, sem ligar e recusada são três recados diferentes', async () => {
  let answer = () => {
    throw new Error('org.freedesktop.DBus.Error.UnknownMethod')
  }
  let installed = false
  const driver = createGnomeDriver({ installed: () => installed, connect: async () => ({ call: async ({ body }) => answer(JSON.parse(body[0])), close: () => {} }) })
  assert.equal((await driver.availability()).extension, 'missing')
  installed = true
  assert.match((await driver.availability()).reason, /entre de novo/)
  answer = () => {
    throw new Error('org.freedesktop.DBus.Error.AccessDenied: não')
  }
  assert.match((await driver.availability()).reason, /outra instalação/)

  const sent = []
  answer = (request) => (sent.push(request), [JSON.stringify(request.cmd === 'hide' ? { error: 'closed' } : { result: null })])
  assert.deepEqual(await driver.availability(), { available: true, extension: 'active' })
  await driver.move({ id: '9' }, RECT, { id: '3' })
  assert.deepEqual(sent.at(-1), { cmd: 'move', id: '9', rect: RECT, host: '3' })
  await assert.rejects(driver.hide({ id: '9' }), /closed/)
})

test('GNOME: instalar copia a extensão, diz quem pode chamar e a liga; remover desfaz', async (t) => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gnome-'))
  const env = { XDG_DATA_HOME: data }
  let enabled = "['outra@exemplo']"
  const gsettings = async ([action, , , value]) => (action === 'set' ? (enabled = value) : enabled)
  t.after(() => [path.join(data, 'gnome-shell', 'extensions'), path.join(data, 'gnome-shell'), data].forEach((folder) => fs.rmdirSync(folder)))

  await installExtension({ env, execPath: process.execPath, gsettings })
  assert.equal(enabled, "['outra@exemplo', 'janelas@felixo-ai-core']")
  assert.equal(isInstalled(env), true)
  const allowed = JSON.parse(fs.readFileSync(path.join(extensionDirectory(env), 'allowed.json'), 'utf8'))
  assert.deepEqual(allowed, { exe: fs.realpathSync(process.execPath), appImage: false })

  await removeExtension({ env, gsettings })
  assert.equal(enabled, "['outra@exemplo']")
  assert.equal(isInstalled(env), false)
})

test('a extensão do GNOME só é instalada ou removida depois de confirmada no processo principal', async () => {
  const done = []
  const handlers = new Map()
  let response = 1
  const asked = []
  const quiet = async () => {}
  const adapter = {
    onEvent: () => {},
    releaseAll: quiet,
    dispose: () => {},
    gnomeExtension: { install: async () => done.push('install'), remove: async () => done.push('remove') },
  }
  registerWindowDockIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: { on: () => {} },
    screen: {},
    globalShortcut: { register: () => true, unregister: () => {} },
    getMainWindow: () => ({ isDestroyed: () => false }),
    adapter,
    dialog: { showMessageBox: async (_win, options) => (asked.push(options.message), { response }) },
  })
  const change = (action) => handlers.get('window-dock:gnome-extension')({}, action)

  assert.deepEqual(await change('install'), { ok: false })
  assert.deepEqual(done, [], 'recusado não instala')
  response = 0
  assert.deepEqual(await change('install'), { ok: true })
  assert.deepEqual(await change('remove'), { ok: true })
  assert.deepEqual(await change('constructor'), { ok: false })
  assert.deepEqual(done, ['install', 'remove'])
  assert.equal(asked.length, 3)
})

test('KDE: o script do KWin recebe um pedido por vez, e só o KWin é atendido', async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-kde-'))
  const calls = []
  const replies = []
  let onCall
  const bus = {
    call: async (message) => (calls.push([message.member, ...(message.body ?? [])]), message.member === 'GetNameOwner' ? [':1.7'] : [0]),
    onCall: (handler) => (onCall = handler),
    reply: (message, _signature, [text]) => replies.push(JSON.parse(text)),
    replyError: (message, text) => replies.push(text),
    close: () => {},
  }
  const driver = createKdeDriver({ connect: async () => bus, pid: 42, directory })
  t.after(async () => {
    await driver.dispose()
    fs.rmdirSync(directory)
  })

  const windows = driver.windows()
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(calls.map(([member]) => member), ['GetNameOwner', 'RequestName', 'unloadScript', 'loadScript', 'start'])
  assert.match(fs.readFileSync(path.join(directory, 'felixo-janelas-42.js'), 'utf8'), /var SERVICE = 'io\.github\.felixo\.Janelas\.p42'/)

  onCall({ member: 'Proximo', sender: ':1.99', body: ['{}'] })
  assert.equal(replies.at(-1), 'denied')
  onCall({ member: 'Proximo', sender: ':1.7', body: ['{}'] })
  assert.deepEqual(replies.at(-1), { seq: 1, cmd: 'windows' })
  onCall({ member: 'Proximo', sender: ':1.7', body: [JSON.stringify({ seq: 1, ok: true, result: [{ id: 'a' }] })] })
  assert.deepEqual(await windows, [{ id: 'a' }])
})

test('D-Bus: a mensagem que sai é a que se lê, também aos pedaços', () => {
  const bytes = encodeMessage({ type: 1, serial: 3, destination: 'org.kde.KWin', path: '/Scripting', iface: 'org.kde.kwin.Scripting', member: 'loadScript', signature: 'ssu', body: ['/tmp/ação.js', 'felixo', 7] })
  assert.equal(decodeMessage(bytes.subarray(0, bytes.length - 1)), null)
  const message = decodeMessage(Buffer.concat([bytes, bytes]))
  assert.deepEqual([message.type, message.serial, message.path, message.member, message.destination], [1, 3, '/Scripting', 'loadScript', 'org.kde.KWin'])
  assert.deepEqual(message.body, ['/tmp/ação.js', 'felixo', 7])
  assert.equal(message.size, bytes.length)
  assert.equal(socketPath('unix:path=/run/user/1000/bus,guid=1'), '/run/user/1000/bus')
  assert.equal(socketPath('unix:abstract=/tmp/dbus-x'), '\0/tmp/dbus-x')
  assert.throws(() => socketPath(''), /D-Bus/)
})

test('o processo principal manda ao ajudante onde está o conteúdo da janela do Felixo', async () => {
  const written = []
  let started
  const spawn = (command, args, options) => {
    started = { command, args, options }
    const child = new EventEmitter()
    child.stdout = Object.assign(new EventEmitter(), { setEncoding: () => {} })
    child.stderr = Object.assign(new EventEmitter(), { setEncoding: () => {} })
    child.stdin = Object.assign(new EventEmitter(), { write: (line) => written.push(JSON.parse(line)), end: () => {} })
    return child
  }
  const win = {
    getTitle: () => 'Felixo AI Core',
    getBounds: () => ({ x: 22, y: 19, width: 700, height: 500 }),
    getContentBounds: () => ({ x: 22, y: 84, width: 700, height: 435 }),
    webContents: { getZoomFactor: () => 1.5 },
  }
  const screen = { getDisplayMatching: () => ({ scaleFactor: 2 }) }
  const env = { WAYLAND_DISPLAY: 'wayland-0', XDG_CURRENT_DESKTOP: 'GNOME' }
  const wayland = createLinuxDockAdapter({ spawn, env, execPath: '/opt/felixo', ownPid: 42, hostWindow: () => win, hostHandle: () => '9' })
  wayland.dock('5')
  assert.equal(started.command, '/opt/felixo')
  assert.equal(started.options.env.ELECTRON_RUN_AS_NODE, '1')
  assert.deepEqual(written[0], { seq: 1, cmd: 'dock', id: '5', host: { pid: 42, title: 'Felixo AI Core', offset: { x: 0, y: 65 } } })
  assert.deepEqual(wayland.toScreen(win, screen, RECT), { x: 15, y: 60, width: 900, height: 600 })
  assert.ok(wayland.gnomeExtension)

  const x11 = createLinuxDockAdapter({ spawn, env: { DISPLAY: ':0' }, hostWindow: () => win, hostHandle: () => '9' })
  assert.deepEqual(x11.toScreen(win, screen, RECT), { x: 74, y: 288, width: 1800, height: 1200 })
  assert.equal(x11.gnomeExtension, undefined)
})
