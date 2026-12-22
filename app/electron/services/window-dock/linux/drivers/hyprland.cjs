'use strict'

/**
 * Hyprland, pelo `hyprctl`. A janela encaixada fica flutuante; o Hyprland não
 * minimiza, então "minimizar" é mandá-la para um espaço especial do Felixo. As
 * versões com configuração em Lua mudaram o `dispatch`: falamos os dois.
 */

const HIDDEN = 'special:felixo'

const workspaceSelector = ({ id, name }) => (id > 0 ? String(id) : name.startsWith('special') ? name : `name:${name}`)

function windowsFromClients(clients) {
  return clients.map((client) => ({
    id: client.address,
    title: client.title ?? '',
    app: client.class ?? '',
    pid: client.pid,
    x: client.at[0],
    y: client.at[1],
    width: client.size[0],
    height: client.size[1],
    minimized: client.workspace.name === HIDDEN,
    focused: client.focusHistoryID === 0,
    workspace: workspaceSelector(client.workspace),
    floating: Boolean(client.floating),
    listed: client.mapped !== false,
  }))
}

/** Cada ação nas duas línguas: `[clássica, Lua]`. */
function actions(address) {
  const window = JSON.stringify(`address:${address}`)
  const target = `address:${address}`
  return {
    float: (on) => [`${on ? 'setfloating' : 'settiled'} ${target}`, `hl.dsp.window.float({ action = "${on ? 'enable' : 'disable'}", window = ${window} })`],
    send: (workspace) => [
      `movetoworkspacesilent ${workspace},${target}`,
      `hl.dsp.window.move({ workspace = ${JSON.stringify(workspace)}, follow = false, window = ${window} })`,
    ],
    resize: ({ width, height }) => [
      `resizewindowpixel exact ${Math.round(width)} ${Math.round(height)},${target}`,
      `hl.dsp.window.resize({ x = ${Math.round(width)}, y = ${Math.round(height)}, window = ${window} })`,
    ],
    move: ({ x, y }) => [
      `movewindowpixel exact ${Math.round(x)} ${Math.round(y)},${target}`,
      `hl.dsp.window.move({ x = ${Math.round(x)}, y = ${Math.round(y)}, window = ${window} })`,
    ],
    raise: () => [`alterzorder top,${target}`, `hl.dsp.window.alter_zorder({ mode = "top", window = ${window} })`],
    focus: () => [`focuswindow ${target}`, `hl.dsp.focus({ window = ${window} })`],
  }
}

function createHyprlandDriver({ exec }) {
  let lua
  async function dispatch(...list) {
    lua ??= (await exec('hyprctl', ['dispatch', 'hl.dsp.no_op()']).catch(() => '')).trim().startsWith('ok')
    for (const [classic, script] of list) {
      const [name, ...rest] = classic.split(' ')
      await exec('hyprctl', lua ? ['dispatch', script] : ['dispatch', name, rest.join(' ')])
    }
  }
  return {
    relative: true,
    async availability() {
      await exec('hyprctl', ['-j', 'version'])
      return { available: true }
    },
    windows: async () => windowsFromClients(JSON.parse(await exec('hyprctl', ['-j', 'clients']))),
    move(win, rect, host) {
      const act = actions(win.id)
      const list = []
      if (host?.workspace && win.workspace !== host.workspace) list.push(act.send(host.workspace))
      if (!win.floating) list.push(act.float(true))
      return dispatch(...list, act.resize(rect), act.move(rect))
    },
    hide: (win) => dispatch(actions(win.id).send(HIDDEN)),
    restore(original, win) {
      const act = actions(win.id)
      const list = [act.send(original.workspace)]
      if (original.floating) list.push(act.float(true), act.resize(original), act.move(original))
      else list.push(act.float(false))
      return dispatch(...list)
    },
    raise: (win) => dispatch(actions(win.id).raise()),
    focus: (win) => dispatch(actions(win.id).focus()),
    dispose: () => {},
  }
}

module.exports = { createHyprlandDriver, windowsFromClients }
