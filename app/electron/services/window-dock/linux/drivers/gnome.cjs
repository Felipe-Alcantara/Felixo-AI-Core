'use strict'

/**
 * GNOME (Wayland): o Shell é o único que move janela, e quem expõe isso é a
 * extensão do Felixo (`gnome-extension/`). Sem ela, `availability` diz o que
 * falta para a tela oferecer a instalação.
 */

const { appText } = require('../../../../core/app-locale.cjs')
const { connectSessionBus } = require('../dbus.cjs')
const { isInstalled } = require('../gnome-extension.cjs')

const METHOD = { destination: 'org.gnome.Shell', path: '/io/github/felixo/Janelas', iface: 'io.github.felixo.Janelas', member: 'Chamar', signature: 's' }

const semExtensao = () =>
  appText('No GNOME com Wayland, encaixar precisa de uma extensão do Felixo, que ainda não está instalada.', "On GNOME with Wayland, docking needs a Felixo extension, which isn't installed yet.")
const desligada = () =>
  appText(
    'A extensão do Felixo está instalada, mas o GNOME ainda não a ligou: saia da sessão e entre de novo (em Extensões, ela precisa estar ativada).',
    "The Felixo extension is installed, but GNOME hasn't turned it on yet: log out and back in (in Extensions, it must be enabled).",
  )
const recusada = () =>
  appText('A extensão do Felixo é de outra instalação do app: remova, instale de novo e entre na sessão outra vez.', 'The Felixo extension is from another installation of the app: remove it, install it again and log back in.')

function createGnomeDriver({ connect = connectSessionBus, installed = () => isInstalled() } = {}) {
  let bus = null
  async function send(cmd, fields = {}) {
    bus ??= connect().catch((error) => {
      bus = null
      throw error
    })
    const [text] = await (await bus).call({ ...METHOD, body: [JSON.stringify({ cmd, ...fields })] })
    const reply = JSON.parse(text)
    if (reply.error) throw new Error(reply.error)
    return reply.result
  }

  return {
    relative: true,
    async availability() {
      try {
        await send('ping')
        return { available: true, extension: 'active' }
      } catch (error) {
        if (!installed()) return { available: false, extension: 'missing', reason: semExtensao() }
        return { available: false, extension: 'inactive', reason: /AccessDenied/.test(error.message) ? recusada() : desligada() }
      }
    },
    windows: () => send('windows'),
    move: (win, rect, host) => send('move', { id: win.id, rect, host: host?.id }),
    hide: (win) => send('hide', { id: win.id }),
    restore: (original) => send('restore', { original }),
    raise: (win) => send('raise', { id: win.id }),
    focus: (win) => send('focus', { id: win.id }),
    dispose: async () => (await bus)?.close(),
  }
}

module.exports = { createGnomeDriver }
