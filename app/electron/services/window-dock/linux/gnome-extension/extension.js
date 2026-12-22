// Extensão do GNOME Shell do Felixo AI Core: a mesa encaixa a janela de outro
// programa num painel, e no Wayland só o próprio Shell pode mover janela.
//
// Segurança: o método é um só, no D-Bus da sessão, e só atende o Felixo. Quem
// chama tem de ser o executável gravado em `allowed.json` na instalação, e ele
// (ou quem o abriu) tem de ser dono de uma janela. Se o Felixo cair, as janelas
// voltam ao lugar.
import Gio from 'gi://Gio'
import GLib from 'gi://GLib'
import Meta from 'gi://Meta'
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js'

const PATH = '/io/github/felixo/Janelas'
const INTERFACE = `<node><interface name="io.github.felixo.Janelas">
  <method name="Chamar"><arg type="s" direction="in" name="pedido"/><arg type="s" direction="out" name="resposta"/></method>
</interface></node>`

const readText = (file) => new TextDecoder().decode(GLib.file_get_contents(file)[1])
const executable = (pid) => {
  try {
    return GLib.file_read_link(`/proc/${pid}/exe`)
  } catch {
    return ''
  }
}
const parentOf = (pid) => {
  try {
    const stat = readText(`/proc/${pid}/stat`)
    return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1])
  } catch {
    return 0
  }
}
const allWindows = () => global.get_window_actors().map((actor) => actor.meta_window)
const isMaximized = (w) => w.is_maximized?.() ?? Boolean(w.get_maximized?.())
// A assinatura mudou entre versões: sem argumento (49 em diante) ou com as direções.
const unmaximize = (w) => {
  try {
    w.unmaximize()
  } catch {
    w.unmaximize(Meta.MaximizeFlags.BOTH)
  }
}
const maximize = (w) => {
  try {
    w.maximize()
  } catch {
    w.maximize(Meta.MaximizeFlags.BOTH)
  }
}

function find(id) {
  const found = allWindows().find((w) => String(w.get_id()) === id)
  if (!found) throw new Error('closed')
  return found
}

function describe(w, stacking) {
  const rect = w.get_frame_rect()
  return {
    id: String(w.get_id()),
    title: w.get_title() ?? '',
    app: w.get_wm_class() ?? '',
    pid: w.get_pid(),
    x: rect.x,
    y: rect.y,
    width: rect.width,
    height: rect.height,
    resizable: w.allows_resize() || isMaximized(w) || w.is_fullscreen(),
    minimized: w.minimized,
    focused: w.has_focus(),
    z: stacking.indexOf(w),
    workspace: String(w.get_workspace()?.index() ?? ''),
    listed: w.get_window_type() === Meta.WindowType.NORMAL && !w.is_skip_taskbar(),
    maximized: isMaximized(w),
    fullscreen: w.is_fullscreen(),
  }
}

function windows() {
  const list = allWindows()
  const stacking = global.display.sort_windows_by_stacking(list)
  return list.map((w) => describe(w, stacking))
}

function restore(original) {
  const w = find(original.id)
  if (w.minimized) w.unminimize()
  const workspace = global.workspace_manager.get_workspace_by_index(Number(original.workspace))
  if (workspace && w.get_workspace() !== workspace) w.change_workspace(workspace)
  w.move_resize_frame(true, original.x, original.y, original.width, original.height)
  if (original.maximized) maximize(w)
  if (original.fullscreen) w.make_fullscreen()
  if (original.minimized) w.minimize()
}

export default class FelixoJanelas extends Extension {
  enable() {
    /** Quem já foi conferido -> como estava cada janela que ele moveu. */
    this._callers = new Map()
    this._dbus = Gio.DBusExportedObject.wrapJSObject(INTERFACE, this)
    this._dbus.export(Gio.DBus.session, PATH)
  }

  disable() {
    for (const sender of [...this._callers.keys()]) this._forget(sender)
    this._dbus.unexport()
    this._dbus = null
    this._callers = null
  }

  _forget(sender) {
    const caller = this._callers.get(sender)
    if (!caller) return
    this._callers.delete(sender)
    Gio.DBus.session.signal_unsubscribe(caller.watch)
    for (const original of caller.originals.values()) {
      try {
        restore(original)
      } catch {
        // A janela fechou nesse meio tempo.
      }
    }
  }

  _authorize(sender) {
    if (this._callers.has(sender)) return this._callers.get(sender)
    const [pid] = Gio.DBus.session
      .call_sync('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus', 'GetConnectionUnixProcessID',
        new GLib.Variant('(s)', [sender]), new GLib.VariantType('(u)'), Gio.DBusCallFlags.NONE, -1, null)
      .deepUnpack()
    const allowed = JSON.parse(readText(`${this.path}/allowed.json`))
    const name = allowed.exe.slice(allowed.exe.lastIndexOf('/'))
    // O AppImage monta num diretório novo a cada vez: vale o nome do executável dentro dele.
    const isFelixo = (candidate) => {
      const exe = executable(candidate)
      return exe === allowed.exe || (allowed.appImage && exe.startsWith('/tmp/.mount_') && exe.endsWith(name))
    }
    const owners = new Set(allWindows().map((w) => w.get_pid()))
    if (!isFelixo(pid) || ![pid, parentOf(pid)].some((candidate) => owners.has(candidate) && isFelixo(candidate))) return null
    const watch = Gio.DBus.session.signal_subscribe('org.freedesktop.DBus', 'org.freedesktop.DBus', 'NameOwnerChanged',
      '/org/freedesktop/DBus', sender, Gio.DBusSignalFlags.NONE, () => this._forget(sender))
    const caller = { watch, originals: new Map() }
    this._callers.set(sender, caller)
    return caller
  }

  _run(caller, request) {
    if (request.cmd === 'ping') return null
    if (request.cmd === 'windows') return windows()
    if (request.cmd === 'restore') {
      caller.originals.delete(request.original.id)
      return restore(request.original)
    }
    const w = find(request.id)
    if (request.cmd === 'move') {
      if (!caller.originals.has(request.id)) caller.originals.set(request.id, describe(w, []))
      if (w.is_fullscreen()) w.unmake_fullscreen()
      if (isMaximized(w)) unmaximize(w)
      if (w.minimized) w.unminimize()
      const workspace = request.host ? find(request.host).get_workspace() : null
      if (workspace && w.get_workspace() !== workspace) w.change_workspace(workspace)
      const { x, y, width, height } = request.rect
      return w.move_resize_frame(true, Math.round(x), Math.round(y), Math.round(width), Math.round(height))
    }
    if (request.cmd === 'hide') return w.minimize()
    if (request.cmd === 'raise') return w.raise()
    if (request.cmd === 'focus') return w.activate(global.get_current_time())
    throw new Error('unknown command')
  }

  ChamarAsync([text], invocation) {
    let reply
    try {
      const caller = this._authorize(invocation.get_sender())
      if (!caller) {
        invocation.return_dbus_error('org.freedesktop.DBus.Error.AccessDenied', 'Só o Felixo AI Core pode usar esta extensão.')
        return
      }
      reply = { result: this._run(caller, JSON.parse(text)) ?? null }
    } catch (error) {
      reply = { error: error.message }
    }
    invocation.return_value(new GLib.Variant('(s)', [JSON.stringify(reply)]))
  }
}
