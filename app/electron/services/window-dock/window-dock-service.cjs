'use strict'

/**
 * @module window-dock-service
 * Janelas de outros programas encaixadas nos painéis da mesa: o que é comum a
 * todo sistema. A tela manda o estado inteiro (quem está encaixado e onde), e
 * aqui ele vira as operações do adaptador. A janela continua sendo do programa
 * dela: o Felixo só a acompanha, e a devolve ao soltar.
 *
 * Contrato do adaptador (um por sistema; os pedidos valem na ordem em que são
 * feitos, e todos devolvem promessa):
 *   availability()        -> { available, reason? }
 *   list()                -> [{ id, title, app, resizable?, unavailable? }]
 *   dock(id)              guarda o retângulo original
 *   place(id, rect)       retângulo de tela, em pixels físicos; restaura se preciso
 *   minimize(id)          nunca esconde: a janela segue na barra de tarefas
 *   release(id)           devolve o retângulo original
 *   releaseAll()
 *   dispose()
 *   toScreen?(win, screen, rect)   quando o retângulo do painel não é em pixels do monitor
 *   focusHost?()                   onde o app sozinho não consegue vir para a frente
 *   onEvent(fn)           { type: 'closed', id } | { type: 'size', id, tooBig } | { type: 'lost' }
 *
 * Títulos de janela são dado da pessoa: não vão para log.
 */

const ID = /^[\w:.-]{1,64}$/
const TECLAS = { Mod: 'CommandOrControl', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down', Escape: 'Esc' }

/** O atalho guardado pela tela (`Mod+Alt+Shift+M`) no formato do `globalShortcut`; `null` se não presta. */
function toAccelerator(shortcut) {
  if (typeof shortcut !== 'string' || !/^(Mod\+)?(Alt\+)?(Shift\+)?[^+\s]+$/.test(shortcut) || !/^(Mod|Alt)\+/.test(shortcut)) return null
  return shortcut.split('+').map((part) => TECLAS[part] ?? part).join('+')
}

/** Retângulo ampliado por `k` a partir de `origin`, arredondando as bordas e não o tamanho. */
function scaleRect(rect, k, origin = { x: 0, y: 0 }) {
  const left = Math.round(origin.x + rect.x * k)
  const top = Math.round(origin.y + rect.y * k)
  return {
    x: left,
    y: top,
    width: Math.round(origin.x + (rect.x + rect.width) * k) - left,
    height: Math.round(origin.y + (rect.y + rect.height) * k) - top,
  }
}

const sameRect = (a, b) => ['x', 'y', 'width', 'height'].every((key) => a[key] === b?.[key])

function readRect(rect) {
  const values = rect && [rect.x, rect.y, rect.width, rect.height]
  if (!values || !values.every(Number.isFinite) || rect.width < 1 || rect.height < 1) return null
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
}

/**
 * @param {object} deps
 * @param {object} deps.adapter
 * @param {(rect: object) => object} [deps.toScreen] - Retângulo da tela do app para pixels do monitor.
 * @param {(event: object) => void} [deps.notify]
 * @param {{ register: (accelerator: string, handler: () => void) => boolean, unregister: (accelerator: string) => void }} deps.globalShortcut
 * @param {() => void} deps.focusHost - O atalho de voltar.
 */
function createWindowDockService({ adapter, toScreen = (rect) => rect, notify = () => {}, globalShortcut, focusHost }) {
  /** id -> retângulo do painel (`null`: minimizada) */
  const docked = new Map()
  /** id -> o último lugar pedido ao sistema */
  const placed = new Map()
  let hostVisible = true
  let wanted = null
  let registered = null

  const ignore = () => {}

  function updateShortcut() {
    const desired = docked.size > 0 ? wanted : null
    if (desired === registered) return true
    if (registered) globalShortcut.unregister(registered)
    registered = null
    if (!desired) return true
    try {
      if (globalShortcut.register(desired, focusHost)) registered = desired
    } catch {
      // Combinação que o sistema não aceita: a tela avisa.
    }
    return registered === desired
  }

  function apply(id) {
    const rect = docked.get(id)
    if (!rect || !hostVisible) return void adapter.minimize(id).catch(ignore)
    placed.set(id, toScreen(rect))
    adapter.place(id, placed.get(id)).catch(ignore)
  }

  function forget(id, event) {
    if (!docked.delete(id)) return
    updateShortcut()
    notify(event)
  }

  adapter.onEvent((event) => {
    if (event.type === 'closed') return forget(event.id, { type: 'closed', id: event.id })
    if (event.type === 'size' && docked.has(event.id)) return notify({ type: 'size', id: event.id, tooBig: Boolean(event.tooBig) })
    if (event.type === 'lost') for (const id of [...docked.keys()]) forget(id, { type: 'closed', id })
    return undefined
  })

  return {
    availability: () => adapter.availability(),
    /** Só o que dá para redimensionar e ainda não está na mesa. */
    async list() {
      const windows = await adapter.list()
      return windows.filter((w) => w.resizable !== false && !docked.has(w.id))
    },
    sync(state) {
      const next = new Map()
      for (const item of Array.isArray(state?.windows) ? state.windows : []) {
        if (typeof item?.id === 'string' && ID.test(item.id)) next.set(item.id, readRect(item.rect))
      }
      for (const id of [...docked.keys()]) {
        if (next.has(id)) continue
        docked.delete(id)
        adapter.release(id).catch(ignore)
      }
      for (const [id, rect] of next) {
        const isNew = !docked.has(id)
        docked.set(id, rect)
        if (isNew) adapter.dock(id).catch((error) => forget(id, { type: 'failed', id, message: error.message }))
        apply(id)
      }
      wanted = toAccelerator(state?.shortcut)
      return { shortcutOk: updateShortcut() }
    },
    /** O Felixo minimizou, foi para a bandeja ou voltou. */
    setHostVisible(visible) {
      if (visible === hostVisible) return
      hostVisible = visible
      for (const id of docked.keys()) apply(id)
    },
    /** O Felixo mudou de lugar ou de tamanho. */
    reposition() {
      if (!hostVisible) return
      // No mesmo lugar não há o que pedir: `place` reabriria a janela que a pessoa acabou de minimizar.
      for (const [id, rect] of docked) if (rect && !sameRect(toScreen(rect), placed.get(id))) apply(id)
    },
    releaseAll() {
      if (docked.size === 0) return
      docked.clear()
      updateShortcut()
      adapter.releaseAll().catch(ignore)
    },
    dispose() {
      this.releaseAll()
      adapter.dispose()
    },
  }
}

module.exports = { createWindowDockService, scaleRect, toAccelerator }
