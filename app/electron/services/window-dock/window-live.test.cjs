'use strict'

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const { test } = require('node:test')
const { registerWindowDockIpcHandlers } = require('./window-dock-ipc-handlers.cjs')
const { createWindowLive } = require('./window-live.cjs')

const QUADRO = { frameTreeNodeId: 7 }
const app = { isDestroyed: () => false, webContents: { mainFrame: QUADRO } }

/** Um sistema com a janela do próprio app (40), uma sem título e um editor. */
function montar({ platform = 'linux', env = {}, permissao = 'granted', saidas = {}, fontes } = {}) {
  const pedidos = []
  const comandos = []
  const live = createWindowLive({
    platform,
    env,
    getMainWindow: () => app,
    getAllWindows: () => [{ getMediaSourceId: () => 'window:40:1' }],
    systemPreferences: { getMediaAccessStatus: () => permissao },
    desktopCapturer: {
      getSources: async (opcoes) => {
        pedidos.push(opcoes)
        return (
          fontes ?? [
            { id: 'window:40:0', name: 'Felixo AI Core' },
            { id: 'window:41:0', name: '' },
            { id: 'window:255:0', name: 'projeto.ts' },
          ]
        )
      },
    },
    execFile: (file, args, _opcoes, fim) => {
      comandos.push([file, ...args])
      const saida = saidas[file]
      return saida === undefined ? fim(new Error('ENOENT')) : fim(null, saida)
    },
  })
  const pedir = async (request = { frame: QUADRO }) => {
    let resposta = 'sem resposta'
    await live.grant(request, (streams) => (resposta = streams ?? null))
    return resposta
  }
  return { live, pedidos, comandos, pedir }
}

test('lista as janelas dos outros, sem as do app e sem miniatura', async () => {
  const { live, pedidos } = montar()
  assert.deepEqual(await live.sources(), { ok: true, windows: [{ id: 'window:255:0', title: 'projeto.ts' }] })
  assert.deepEqual(pedidos, [{ types: ['window'], thumbnailSize: { width: 0, height: 0 } }])
})

test('no macOS sem Gravação de Tela pede a lista (é o que abre o pedido) e explica onde liberar', async () => {
  const { live, pedidos } = montar({ platform: 'darwin', permissao: 'denied' })
  const resposta = await live.sources()
  assert.equal(resposta.ok, false)
  assert.match(resposta.message, /Gravação de Tela/)
  assert.equal(pedidos.length, 1)
})

test('a captura só sai para a página do app, depois de uma escolha e uma vez só', async () => {
  const { live, pedir } = montar()
  assert.equal(await pedir(), null)

  live.choose('window:255:0')
  assert.equal(await pedir({ frame: { frameTreeNodeId: 9 } }), null)
  assert.equal(await pedir(), null, 'o pedido recusado gasta a escolha')

  live.choose('window:255:0')
  assert.deepEqual(await pedir(), { video: { id: 'window:255:0', name: 'Janela' } })
  assert.equal(await pedir(), null)

  live.choose('screen:0:0')
  assert.equal(await pedir(), null)
})

test('no Wayland quem escolhe é o seletor do sistema, aberto uma vez por captura', async () => {
  const picked = { id: 'window:3:0', name: 'Arquivos' }
  const { live, pedidos, pedir } = montar({ env: { XDG_SESSION_TYPE: 'wayland' }, fontes: [picked] })
  assert.equal(live.usesSystemPicker, true)
  assert.equal(pedidos.length, 0)
  live.choose(undefined)
  assert.deepEqual(await pedir(), { video: picked })
  assert.equal(pedidos.length, 1)

  const cancelado = montar({ env: { WAYLAND_DISPLAY: 'wayland-0' }, fontes: [] })
  cancelado.live.choose(undefined)
  assert.equal(await cancelado.pedir(), null)
  assert.match((await cancelado.live.raise('window:3:0')).message, /Alt\+Tab/)
  assert.deepEqual(cancelado.comandos, [])
})

test('o clique traz a janela no X11 com wmctrl ou xdotool; sem os dois, ensina o caminho', async () => {
  const comWmctrl = montar({ saidas: { wmctrl: '' } })
  assert.deepEqual(await comWmctrl.live.raise('window:255:0'), { ok: true })
  assert.deepEqual(comWmctrl.comandos, [['wmctrl', '-i', '-a', '0xff']])

  const comXdotool = montar({ saidas: { xdotool: '' } })
  assert.deepEqual(await comXdotool.live.raise('window:255:0'), { ok: true })
  assert.deepEqual(comXdotool.comandos.at(-1), ['xdotool', 'windowactivate', '255'])

  const semNada = montar()
  assert.match((await semNada.live.raise('window:255:0')).message, /Alt\+Tab/)
  assert.equal((await semNada.live.raise('window:abc:0')).ok, false)
  assert.equal(semNada.comandos.length, 2, 'id fora do formato não vira comando')
})

test('no macOS o clique abre o app dono da janela, e só se for um .app', async () => {
  const mac = montar({ platform: 'darwin', saidas: { osascript: '/Applications/Editor.app\n', open: '' } })
  assert.deepEqual(await mac.live.raise('window:255:0'), { ok: true })
  assert.equal(mac.comandos[0].at(-1), '255')
  assert.deepEqual(mac.comandos[1], ['open', '/Applications/Editor.app'])

  const solto = montar({ platform: 'darwin', saidas: { osascript: '/usr/local/bin', open: '' } })
  assert.equal((await solto.live.raise('window:255:0')).ok, false)
  assert.equal(solto.comandos.length, 1)
})

test('escolher uma janela liga os avisos da principal, e minimizar ou esconder manda parar a imagem', () => {
  const handlers = new Map()
  const enviados = []
  const win = Object.assign(new EventEmitter(), {
    webContents: Object.assign(new EventEmitter(), { send: (canal, evento) => enviados.push([canal, evento.type]) }),
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
  })
  registerWindowDockIpcHandlers({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    app: new EventEmitter(),
    screen: new EventEmitter(),
    globalShortcut: { register: () => true, unregister: () => {} },
    getMainWindow: () => win,
    platform: 'linux',
  })
  handlers.get('window-dock:live-choose')({}, 'window:255:0')
  win.emit('minimize')
  win.emit('hide')
  assert.deepEqual(enviados, [
    ['window-dock:event', 'host-hidden'],
    ['window-dock:event', 'host-hidden'],
  ])
})
