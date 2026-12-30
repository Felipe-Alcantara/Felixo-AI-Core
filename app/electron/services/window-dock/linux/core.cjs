'use strict'

/**
 * @module window-dock/linux/core
 * O encaixe no Linux, igual no X11 e nos compositores do Wayland: guarda como a
 * janela estava, põe sobre o painel, confere a cada volta e devolve. O que muda
 * de um ambiente para outro é o "driver":
 *   relative            o retângulo chega relativo ao conteúdo do Felixo (Wayland)
 *   availability()      -> { available, reason? }
 *   windows()           -> [{ id, title, app, pid, x, y, width, height, surface?, resizable?,
 *                            minimized, focused, workspace?, z?, listed? }]
 *                          (retângulo visível nas coordenadas do compositor; `surface` é onde
 *                          começa a área do programa, quando a moldura fica por fora)
 *   move(win, rect, host)   restaura, tira do mosaico se preciso e põe no lugar
 *   hide(win)               "minimizar": nunca fecha
 *   restore(original, win)
 *   raise(win)              por cima, sem tirar o foco
 *   focus(win)
 *   dispose()
 */

const TRIES = 4
const TICK_MS = 200

/** A janela principal do Felixo entre as do compositor: pelo id do X11, ou pelo processo e título. */
function findHost(windows, host) {
  if (host.xid) return windows.find((win) => win.id === host.xid) ?? null
  const own = windows.filter((win) => win.pid === host.pid)
  return own.find((win) => win.title === host.title) ?? own.sort((a, b) => b.width * b.height - a.width * a.height)[0] ?? null
}

/** No Wayland o app não sabe onde está: o compositor diz, e o Electron diz quanto há até o conteúdo. */
function contentOrigin(win, offset) {
  const surface = win.surface ?? win
  return { x: surface.x + offset.x, y: surface.y + offset.y }
}

/** Um pedido recusado numa janela (acabou de fechar) não pode parar as outras: a volta seguinte confere. */
const ignore = () => {}
const rectOf = (win) => `${win.x},${win.y},${win.width},${win.height}`
const near = (win, rect) => ['x', 'y', 'width', 'height'].every((key) => Math.abs(win[key] - rect[key]) <= 1)

function createLinuxDock({ driver, emit = () => {}, tickMs = TICK_MS }) {
  /** id -> como estava, o retângulo do painel e o que já foi pedido */
  const items = new Map()
  let host = null
  let hostWasFocused = false
  let timer = null
  let ticking = false
  let chain = Promise.resolve()

  /** Um pedido de cada vez: duas voltas juntas brigariam pela mesma janela. */
  const queue = (task) => {
    const next = chain.then(task)
    chain = next.catch(() => {})
    return next
  }

  async function check() {
    if (items.size === 0) return
    const windows = await driver.windows()
    const byId = new Map(windows.map((win) => [win.id, win]))
    for (const id of [...items.keys()]) {
      if (byId.has(id)) continue
      items.delete(id)
      emit({ type: 'closed', id })
    }
    const hostWindow = host ? findHost(windows, host) : null
    let origin = { x: 0, y: 0 }
    if (driver.relative) origin = hostWindow && !hostWindow.minimized ? contentOrigin(hostWindow, host.offset) : null
    const hostGotFocus = Boolean(hostWindow?.focused) && !hostWasFocused
    hostWasFocused = Boolean(hostWindow?.focused)

    for (const [id, item] of items) {
      const win = byId.get(id)
      // Encaixada há pouco: a tela ainda não disse se é para mostrar ou minimizar.
      if (item.shown === undefined) continue
      if (!item.shown || !origin) {
        Object.assign(item, { settled: false, tries: 0 })
        // Só até ela sumir uma vez: se a pessoa a reabrir, é para usar, e esconder de novo a prenderia.
        if (win.minimized) item.hidden = true
        else if (!item.hidden) await driver.hide(win).catch(ignore)
        continue
      }
      item.hidden = false
      // Minimizada pela própria barra de título: fica assim até a pessoa a reabrir ou o painel mudar.
      if (item.settled && win.minimized) continue
      const target = {
        x: Math.round(origin.x + item.rect.x),
        y: Math.round(origin.y + item.rect.y),
        width: item.rect.width,
        height: item.rect.height,
      }
      const key = `${rectOf(target)},${hostWindow?.workspace ?? ''}`
      if (key !== item.key) Object.assign(item, { key, tries: 0 })
      const together = !hostWindow || win.workspace === hostWindow.workspace
      if (item.tries > 0) {
        const tooBig = win.width > target.width + 1 || win.height > target.height + 1
        if (tooBig !== item.tooBig) emit({ type: 'size', id, tooBig })
        item.tooBig = tooBig
      }
      if (!win.minimized && together && near(win, target)) Object.assign(item, { tries: 0, settled: true })
      // Só com a janela parada (ninguém arrastando) e poucas vezes, para não brigar em laço.
      else if (item.tries < TRIES && (item.tries === 0 || rectOf(win) === item.seen)) {
        item.tries += 1
        await driver.move(win, target, hostWindow).catch(ignore)
      }
      item.seen = rectOf(win)

      const gotFocus = Boolean(win.focused) && !item.focused
      item.focused = Boolean(win.focused)
      if (!hostWindow || win.minimized) continue
      // Clicou numa encaixada: o Felixo sobe junto, logo abaixo dela.
      if (gotFocus && win.z !== undefined) {
        await driver.raise(hostWindow).catch(ignore)
        await driver.raise(win).catch(ignore)
      } else if (hostGotFocus || (hostWindow.focused && win.z < hostWindow.z)) await driver.raise(win).catch(ignore)
    }
  }

  function schedule() {
    if (items.size === 0) {
      clearInterval(timer)
      timer = null
    } else {
      timer ??= setInterval(() => {
        // Compositor lento: uma volta por vez, sem fila crescendo. A que falha não derruba nada.
        if (ticking) return
        ticking = true
        void queue(check)
          .catch(ignore)
          .finally(() => (ticking = false))
      }, tickMs)
    }
  }

  async function release(id, windows) {
    const item = items.get(id)
    if (!item) return
    items.delete(id)
    const win = windows.find((other) => other.id === id)
    if (win) await driver.restore(item.original, win)
  }

  const commands = {
    availability: () =>
      driver.availability().catch(() => ({ available: false, reason: 'Não foi possível falar com o gerenciador de janelas deste ambiente.' })),
    async list({ pid }) {
      const windows = await driver.windows()
      return windows
        .filter((win) => win.pid !== pid && win.listed !== false)
        .map((win) => ({ id: win.id, title: win.title, app: win.app, resizable: win.resizable !== false }))
    },
    async dock({ id, host: next }) {
      if (items.has(id)) return
      host = next ?? host
      // O erro cru de um comando do sistema não serve de recado no painel.
      const windows = await driver.windows().catch(() => {
        throw new Error('compositor')
      })
      const original = windows.find((win) => win.id === id)
      if (!original) throw new Error('closed')
      if (driver.relative && !(host && findHost(windows, host))) throw new Error('host')
      items.set(id, { original, tries: 0, tooBig: false })
    },
    async place({ id, rect, host: next }) {
      const item = items.get(id)
      if (!item) return
      host = next ?? host
      Object.assign(item, { shown: true, settled: false, rect })
      await check()
    },
    async minimize({ id }) {
      const item = items.get(id)
      if (!item) return
      item.shown = false
      await check()
    },
    release: async ({ id }) => release(id, await driver.windows()),
    async 'release-all'() {
      if (items.size === 0) return
      const windows = await driver.windows()
      for (const id of [...items.keys()]) await release(id, windows).catch(() => {})
    },
    async 'focus-host'({ host: next }) {
      const win = findHost(await driver.windows(), next ?? host)
      if (win) await driver.focus(win)
    },
  }

  return {
    handle(cmd, fields = {}) {
      return queue(async () => {
        if (!Object.hasOwn(commands, cmd)) throw new Error('unknown command')
        const result = await commands[cmd](fields)
        schedule()
        return result
      })
    },
    tick: () => queue(check),
    async dispose() {
      await this.handle('release-all').catch(() => {})
      clearInterval(timer)
      timer = null
      items.clear()
      await driver.dispose?.()
    },
  }
}

module.exports = { contentOrigin, createLinuxDock, findHost }
