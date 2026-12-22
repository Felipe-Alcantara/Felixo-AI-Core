'use strict'

/**
 * @module window-live
 * Imagem ao vivo da janela de outro programa, para onde o encaixe não é
 * possível. Só começa por clique: a tela escolhe a janela (no Wayland, quem
 * escolhe é o seletor do sistema) e o pedido de captura seguinte leva essa
 * escolha, uma vez só. Nada é gravado, e título de janela não vai para log.
 */

const childProcess = require('node:child_process')

const SOURCE_ID = /^window:(\d+):\d+$/

const PERMISSAO_DO_MAC =
  'O macOS ainda não liberou a Gravação de Tela para o Felixo. Libere em Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela e abra o Felixo de novo.'
const FRENTE_NO_WAYLAND =
  'No Wayland um programa não pode trazer a janela de outro para a frente: use o Alt+Tab ou a visão geral do sistema (tecla Super).'
const FRENTE_NO_LINUX = 'Não deu para trazer a janela: use o Alt+Tab. Com o wmctrl instalado, o clique passa a funcionar.'
const FRENTE_FALHOU = 'Não deu para trazer a janela: abra-a pela barra de tarefas ou pelo Dock.'

// Do número da janela ao pacote do programa dono. Abrir o pacote o traz para a frente sem pedir Acessibilidade.
const APP_DA_JANELA_NO_MAC = `ObjC.import('CoreGraphics'); ObjC.import('AppKit')
function run(argv) {
  const janelas = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionIncludingWindow, Number(argv[0]))))
  const app = $.NSRunningApplication.runningApplicationWithProcessIdentifier(janelas[0].kCGWindowOwnerPID)
  return ObjC.unwrap(app.bundleURL.path)
}`

function createWindowLive({
  desktopCapturer,
  systemPreferences,
  getMainWindow,
  getAllWindows = () => [],
  platform = process.platform,
  env = process.env,
  execFile = childProcess.execFile,
}) {
  const wayland = platform === 'linux' && Boolean(env.WAYLAND_DISPLAY || env.XDG_SESSION_TYPE === 'wayland')
  /** A escolha da pessoa à espera do pedido de captura: o id da janela, ou `true` no seletor do sistema. */
  let armed = null

  const semPermissao = () => platform === 'darwin' && systemPreferences.getMediaAccessStatus('screen') !== 'granted'
  const janelas = () => desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })
  const rodar = (file, args) =>
    new Promise((resolve, reject) => {
      execFile(file, args, { timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout).trim())))
    })

  return {
    usesSystemPicker: wayland,

    /** As janelas que dá para mostrar; no Wayland a lista é a do sistema e não passa por aqui. */
    async sources() {
      try {
        // Pedir a lista é o que faz o macOS perguntar pela permissão na primeira vez.
        const found = await janelas()
        if (semPermissao()) return { ok: false, message: PERMISSAO_DO_MAC }
        const own = new Set(getAllWindows().map((win) => SOURCE_ID.exec(win.getMediaSourceId())?.[1]))
        const windows = found
          .filter((source) => source.name && !own.has(SOURCE_ID.exec(source.id)?.[1]))
          .map((source) => ({ id: source.id, title: source.name }))
        return { ok: true, windows }
      } catch {
        return { ok: false, message: semPermissao() ? PERMISSAO_DO_MAC : 'Não foi possível listar as janelas abertas.' }
      }
    },

    choose(id) {
      armed = wayland ? true : typeof id === 'string' && SOURCE_ID.test(id) ? id : null
    },

    /** `setDisplayMediaRequestHandler`: `callback()` sem nada recusa. */
    async grant(request, callback) {
      const choice = armed
      armed = null
      const win = getMainWindow()
      // Só a página do app, logo depois de uma escolha: nunca um site, um quadro ou um pedido solto.
      if (!choice || !win || win.isDestroyed() || request.frame?.frameTreeNodeId !== win.webContents.mainFrame.frameTreeNodeId) return callback()
      if (!wayland) return callback({ video: { id: choice, name: 'Janela' } })
      // Aqui o seletor do sistema abre; cancelar devolve lista vazia ou erro.
      const [picked] = await janelas().catch(() => [])
      return callback(picked ? { video: picked } : undefined)
    },

    /** O clique na imagem: traz a janela de verdade para a frente onde o sistema deixa. */
    async raise(id) {
      if (wayland) return { ok: false, message: FRENTE_NO_WAYLAND }
      const number = SOURCE_ID.exec(String(id))?.[1]
      try {
        if (number && platform === 'darwin') {
          const bundle = await rodar('osascript', ['-l', 'JavaScript', '-e', APP_DA_JANELA_NO_MAC, number])
          // Fora de um `.app`, o `open` abriria uma pasta no Finder.
          if (bundle.endsWith('.app')) {
            await rodar('open', [bundle])
            return { ok: true }
          }
        }
        if (number && platform === 'linux') {
          await rodar('wmctrl', ['-i', '-a', `0x${Number(number).toString(16)}`]).catch(() => rodar('xdotool', ['windowactivate', number]))
          return { ok: true }
        }
      } catch {
        // Ferramenta ausente ou janela que já sumiu: a mensagem diz o caminho manual.
      }
      return { ok: false, message: platform === 'linux' ? FRENTE_NO_LINUX : FRENTE_FALHOU }
    },
  }
}

module.exports = { createWindowLive }
