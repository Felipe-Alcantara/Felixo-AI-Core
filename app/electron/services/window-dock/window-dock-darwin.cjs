'use strict'

/**
 * @module window-dock-darwin
 * Adaptador do macOS do encaixe de janelas (contrato em
 * `window-dock-service.cjs`). Quem mexe nas janelas é um `osascript` que fica
 * vivo (`window-dock-darwin.jxa`), pela Acessibilidade: sem módulo nativo para
 * compilar. Sem a permissão a pessoa não tem encaixe, e ela só é pedida quando
 * a pessoa clica.
 */

const path = require('node:path')
const { appText } = require('../../core/app-locale.cjs')
const { createHelperPipe } = require('./window-dock-helper.cjs')

// O osascript não lê de dentro do asar (`asarUnpack` no package.json).
const SCRIPT = path.join(__dirname, 'window-dock-darwin.jxa').replace('app.asar', 'app.asar.unpacked')

const MENSAGENS = {
  get closed() {
    return appText('A janela já foi fechada.', 'The window has already been closed.')
  },
}

const sourceNumber = (win) => Number(win.getMediaSourceId().split(':')[1])

function createMacDockAdapter({ spawn, ownPid = process.pid, systemPreferences, hostWindow }) {
  const pipe = createHelperPipe({ spawn, command: '/usr/bin/osascript', args: ['-l', 'JavaScript', SCRIPT], messages: MENSAGENS })
  const { send, sendIfRunning } = pipe
  let asked = false
  const trusted = () => systemPreferences.isTrustedAccessibilityClient(false)

  // Ninguém põe a janela de outro programa acima da janela ativa: quem desce é o Felixo.
  pipe.onEvent((event) => {
    if (event.type !== 'restack') return
    const win = hostWindow()
    if (!win) return
    try {
      win.moveAbove(`window:${event.above}:0`)
    } catch {
      // A referência fechou entre o aviso e a chamada: o próximo aviso traz outra.
    }
  })

  return {
    availability() {
      const accessibility = trusted()
      return Promise.resolve({ available: accessibility, accessibility })
    },
    /** Chamada pelo clique da pessoa: o diálogo do sistema aparece uma vez por execução. */
    requestPermission() {
      const granted = systemPreferences.isTrustedAccessibilityClient(!asked)
      asked = true
      return granted
    },
    list: async () => (await send('list', { pid: ownPid })) ?? [],
    dock: (id) => send('dock', { id }),
    place: (id, rect) => {
      const win = hostWindow()
      return win ? sendIfRunning('place', { id, rect, host: sourceNumber(win), pid: ownPid }) : Promise.resolve()
    },
    minimize: (id) => sendIfRunning('minimize', { id }),
    release: (id) => sendIfRunning('release', { id }),
    releaseAll: () => sendIfRunning('release-all'),
    dispose: pipe.dispose,
    onEvent: pipe.onEvent,
  }
}

module.exports = { SCRIPT, createMacDockAdapter }
