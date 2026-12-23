'use strict'

/**
 * KDE (Wayland): um script do KWin faz o trabalho (`kwin-script.js`). O Felixo
 * pega um nome no D-Bus, carrega o script e responde cada "Proximo" dele com o
 * próximo pedido. Só o próprio KWin é atendido.
 */

const { appText } = require('../../../../core/app-locale.cjs')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { connectSessionBus } = require('../dbus.cjs')

const SCRIPT = path.join(__dirname, '..', 'kwin-script.js')
const BUS = { destination: 'org.freedesktop.DBus', path: '/org/freedesktop/DBus', iface: 'org.freedesktop.DBus' }
const SCRIPTING = { destination: 'org.kde.KWin', path: '/Scripting', iface: 'org.kde.kwin.Scripting' }
/** Menos que o prazo de resposta do D-Bus (25 s): sem resposta, o script pararia de perguntar. */
const IDLE_MS = 15_000

function createKdeDriver({ connect = connectSessionBus, pid = process.pid, directory = os.tmpdir(), timeoutMs = 5000 } = {}) {
  const service = `io.github.felixo.Janelas.p${pid}`
  const plugin = `felixo-janelas-${pid}`
  const file = path.join(directory, `${plugin}.js`)
  const queue = []
  const pending = new Map()
  let bus = null
  let starting = null
  let waiting = null
  let idle = null
  let seq = 0

  const answer = (text) => {
    clearTimeout(idle)
    bus.reply(waiting, 's', [text])
    waiting = null
  }
  const flush = () => {
    if (waiting && queue.length > 0) answer(queue.shift())
  }

  async function start() {
    bus = await connect()
    const [kwin] = await bus.call({ ...BUS, member: 'GetNameOwner', signature: 's', body: ['org.kde.KWin'] })
    bus.onCall((message) => {
      if (message.member !== 'Proximo' || message.sender !== kwin) return bus.replyError(message, 'denied')
      const reply = JSON.parse(message.body[0])
      const request = pending.get(reply.seq)
      if (request) {
        pending.delete(reply.seq)
        if (reply.ok) request.resolve(reply.result)
        else request.reject(new Error(reply.error))
      }
      waiting = message
      idle = setTimeout(() => answer('{}'), IDLE_MS)
      return flush()
    })
    await bus.call({ ...BUS, member: 'RequestName', signature: 'su', body: [service, 4] })
    fs.writeFileSync(file, fs.readFileSync(SCRIPT, 'utf8').replace('__SERVICE__', service), { mode: 0o600 })
    await bus.call({ ...SCRIPTING, member: 'unloadScript', signature: 's', body: [plugin] })
    await bus.call({ ...SCRIPTING, member: 'loadScript', signature: 'ss', body: [file, plugin] })
    await bus.call({ ...SCRIPTING, member: 'start' })
  }

  async function send(cmd, fields = {}) {
    starting ??= start().catch((error) => {
      starting = null
      throw error
    })
    await starting
    return new Promise((resolve, reject) => {
      const id = ++seq
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(appText('O KWin não respondeu.', "KWin didn't respond.")))
      }, timeoutMs)
      const settle = (done) => (value) => {
        clearTimeout(timer)
        done(value)
      }
      pending.set(id, { resolve: settle(resolve), reject: settle(reject) })
      queue.push(JSON.stringify({ seq: id, cmd, ...fields }))
      flush()
    })
  }

  return {
    relative: true,
    availability: () =>
      send('windows').then(
        () => ({ available: true }),
        () => ({ available: false, reason: appText('Não foi possível conversar com o KWin para mover janelas.', "Couldn't talk to KWin to move windows.") }),
      ),
    windows: () => send('windows'),
    move: (win, rect, host) => send('move', { id: win.id, rect, host: host?.id }),
    hide: (win) => send('hide', { id: win.id }),
    restore: (original) => send('restore', { original }),
    raise: (win) => send('raise', { id: win.id }),
    focus: (win) => send('focus', { id: win.id }),
    async dispose() {
      clearTimeout(idle)
      if (!bus) return
      await bus.call({ ...SCRIPTING, member: 'unloadScript', signature: 's', body: [plugin] }).catch(() => {})
      if (fs.existsSync(file)) fs.unlinkSync(file)
      bus.close()
    },
  }
}

module.exports = { createKdeDriver }
