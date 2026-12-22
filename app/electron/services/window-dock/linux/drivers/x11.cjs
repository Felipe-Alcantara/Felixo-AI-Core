'use strict'

/** X11: quem fala EWMH com o gerenciador de janelas é o ajudante em Python (`x11.py`), por linhas JSON. */

const { appText } = require('../../../../core/app-locale.cjs')
const path = require('node:path')
const { createHelperPipe } = require('../../window-dock-helper.cjs')

// O Python não lê de dentro do asar (`asarUnpack` no package.json).
const SCRIPT = path.join(__dirname, '..', 'x11.py').replace('app.asar', 'app.asar.unpacked')

function createX11Driver({ spawn }) {
  const pipe = createHelperPipe({ spawn, command: 'python3', args: [SCRIPT] })
  const { send } = pipe
  return {
    relative: false,
    availability: () =>
      send('availability').catch(() => ({ available: false, reason: appText('Para encaixar no X11 o Felixo usa o python3, que não foi encontrado neste sistema.', "To dock on X11, Felixo uses python3, which wasn't found on this system.") })),
    windows: () => send('windows'),
    move: (win, rect, host) => send('move', { id: win.id, rect, workspace: host?.workspace }),
    hide: (win) => send('hide', { id: win.id }),
    restore: (original) => send('restore', { window: original }),
    raise: (win) => send('raise', { id: win.id }),
    focus: (win) => send('focus', { id: win.id }),
    dispose: pipe.dispose,
  }
}

module.exports = { SCRIPT, createX11Driver }
