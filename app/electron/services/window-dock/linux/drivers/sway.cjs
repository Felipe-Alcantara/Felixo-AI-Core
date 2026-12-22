'use strict'

/**
 * sway, pelo `swaymsg`. A janela encaixada fica flutuante e sem borda (assim o
 * retângulo pedido é o do programa); "minimizar" é mandá-la para o scratchpad.
 * Flutuante fica sempre acima do mosaico, então não há o que levantar.
 */

const SCRATCH = '__i3_scratch'

/** As janelas da árvore, com o retângulo do programa (sem título nem borda). */
function windowsFromTree(tree) {
  const found = []
  const walk = (node, workspace) => {
    const here = node.type === 'workspace' ? node.name : workspace
    const children = [...(node.nodes ?? []), ...(node.floating_nodes ?? [])]
    if (node.pid && children.length === 0 && (node.type === 'con' || node.type === 'floating_con')) {
      const { rect, window_rect: inner, deco_rect: deco } = node
      found.push({
        id: String(node.id),
        title: node.name ?? '',
        app: node.app_id || node.window_properties?.class || '',
        pid: node.pid,
        x: rect.x + inner.x,
        y: rect.y + inner.y,
        width: inner.width,
        height: inner.height,
        minimized: here === SCRATCH,
        focused: Boolean(node.focused),
        workspace: here,
        floating: node.type === 'floating_con',
        fullscreen: node.fullscreen_mode > 0,
        border: node.border,
        borderWidth: node.current_border_width,
        // O que o `resize set` e o `move position` medem numa flutuante: com a barra de título.
        outer: { x: rect.x, y: rect.y - (deco?.height ?? 0), width: rect.width, height: rect.height + (deco?.height ?? 0) },
      })
    }
    for (const child of children) walk(child, here)
  }
  walk(tree, undefined)
  return found
}

const quoted = (name) => `"${String(name).replace(/[\\"]/g, '\\$&')}"`
const size = (rect) => `resize set width ${Math.round(rect.width)} px height ${Math.round(rect.height)} px`
const position = (rect) => `move absolute position ${Math.round(rect.x)} px ${Math.round(rect.y)} px`
const borderOf = ({ border, borderWidth }) => (border === 'normal' || border === 'pixel' ? `border ${border} ${borderWidth}` : `border ${border}`)

function createSwayDriver({ exec }) {
  const run = (win, parts) => exec('swaymsg', ['-r', '--', `[con_id=${Number(win.id)}] ${parts.join(', ')}`])
  return {
    relative: true,
    async availability() {
      await exec('swaymsg', ['-r', '-t', 'get_version'])
      return { available: true }
    },
    windows: async () => windowsFromTree(JSON.parse(await exec('swaymsg', ['-r', '-t', 'get_tree']))),
    move(win, rect, host) {
      const parts = []
      if (win.fullscreen) parts.push('fullscreen disable')
      if (host?.workspace && win.workspace !== host.workspace) parts.push(`move container to workspace ${quoted(host.workspace)}`)
      return run(win, [...parts, 'floating enable', 'border none', size(rect), position(rect)])
    },
    hide: (win) => run(win, ['move scratchpad']),
    async restore(original, win) {
      if (original.minimized) return run(win, [borderOf(original), 'move scratchpad'])
      const parts = [`move container to workspace ${quoted(original.workspace)}`]
      if (original.floating) parts.push('floating enable', borderOf(original), size(original.outer), position(original.outer))
      else parts.push('floating disable', borderOf(original))
      if (original.fullscreen) parts.push('fullscreen enable')
      return run(win, parts)
    },
    raise: async () => {},
    focus: (win) => run(win, ['focus']),
    dispose: () => {},
  }
}

module.exports = { createSwayDriver, windowsFromTree }
