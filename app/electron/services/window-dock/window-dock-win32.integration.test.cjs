'use strict'

// O ajudante de verdade mexendo em janelas de verdade (só no Windows, e só em
// janelas que o próprio teste abre).

const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { test } = require('node:test')
const { createWindowLab, sameRect } = require('../../__fixtures__/window-dock-lab.cjs')
const { createWindowsDockAdapter } = require('./window-dock-win32.cjs')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function until(label, read, check, timeoutMs = 8_000) {
  const limit = Date.now() + timeoutMs
  let value = await read()
  while (!check(value)) {
    if (Date.now() > limit) assert.fail(`${label}: ${JSON.stringify(value)}`)
    await sleep(100)
    value = await read()
  }
  return value
}

test('encaixa, acompanha, minimiza e devolve janelas de verdade', { skip: process.platform !== 'win32', timeout: 180_000 }, async (t) => {
  const lab = createWindowLab()
  t.after(() => lab.close())
  const host = await lab.call('create', { title: 'felixo-teste-mesa', x: 20, y: 20, width: 900, height: 700 })
  const target = await lab.call('create', { title: 'felixo-teste-alvo', x: 250, y: 220, width: 500, height: 380 })
  const state = (hwnd = target) => () => lab.call('state', { hwnd })
  const above = () => lab.call('above', { hwnd: target, other: host })
  const at = (label, rect) => until(label, state(), (s) => !s.iconic && sameRect(s, rect))

  const adapter = createWindowsDockAdapter({ hostHandle: () => host })
  t.after(() => adapter.dispose())
  const events = []
  adapter.onEvent((event) => events.push(event))

  const listed = (await adapter.list()).find((w) => w.title === 'felixo-teste-alvo')
  assert.equal(listed?.id, target)
  assert.equal(listed.resizable, true)
  assert.ok(listed.app, 'a janela vem com o nome do programa')

  const original = await state()()
  const first = { x: 100, y: 120, width: 600, height: 420 }
  await adapter.dock(target)
  await adapter.place(target, first)
  await at('encaixar', first)
  await until('acima do Felixo', above, Boolean)

  await lab.call('front', { hwnd: host })
  await until('volta para cima depois de o Felixo vir à frente', above, Boolean)

  const second = { x: 340, y: 90, width: 520, height: 500 }
  await adapter.place(target, second)
  await at('mover e redimensionar', second)

  await lab.call('move', { hwnd: target, x: 0, y: 0, width: 300, height: 300 })
  await at('janela que se reposiciona volta ao painel', second)

  await adapter.minimize(target)
  await until('minimizar', state(), (s) => s.iconic)
  await adapter.place(target, second)
  await at('restaurar', second)

  await lab.call('hang', { ms: 4_000 })
  const before = Date.now()
  await adapter.place(target, first)
  await adapter.list()
  assert.ok(Date.now() - before < 3_000, `janela travada segurou o ajudante por ${Date.now() - before} ms`)
  await sleep(4_500)
  await at('a janela destravada vai para o painel', first)

  await adapter.release(target)
  await at('soltar devolve o retângulo original', original)

  await lab.call('maximize', { hwnd: target })
  await adapter.dock(target)
  await adapter.place(target, first)
  await at('encaixar uma maximizada', first)
  await adapter.release(target)
  await until('soltar devolve maximizada', state(), (s) => s.zoomed)

  const extra = await lab.call('create', { title: 'felixo-teste-extra', x: 300, y: 300, width: 400, height: 300 })
  const extraOriginal = await state(extra)()
  await adapter.dock(extra)
  await adapter.place(extra, second)
  await until('encaixar a segunda', state(extra), (s) => sameRect(s, second))

  await adapter.dock(target)
  await adapter.place(target, first)
  await lab.call('close', { hwnd: target })
  await until('avisa a janela fechada', () => events, (list) => list.some((e) => e.type === 'closed' && e.id === target))

  // O Felixo saindo: a entrada fecha e o ajudante devolve o que sobrou.
  adapter.dispose()
  await until('fechar devolve a que sobrou', state(extra), (s) => sameRect(s, extraOriginal))
})

test('o Felixo cai com uma janela encaixada: ela volta ao lugar', { skip: process.platform !== 'win32', timeout: 120_000 }, async (t) => {
  const lab = createWindowLab()
  t.after(() => lab.close())
  const host = await lab.call('create', { title: 'felixo-teste-mesa', x: 20, y: 20, width: 900, height: 700 })
  const target = await lab.call('create', { title: 'felixo-teste-alvo', x: 250, y: 220, width: 500, height: 380 })
  const state = () => lab.call('state', { hwnd: target })
  const original = await state()

  // Outro processo faz o papel do Felixo, para poder ser derrubado.
  const felixo = spawn(process.execPath, ['-e', `
    const { createWindowsDockAdapter } = require(${JSON.stringify(require.resolve('./window-dock-win32.cjs'))})
    const adapter = createWindowsDockAdapter({ hostHandle: () => '${host}' })
    adapter.dock('${target}').then(() => adapter.place('${target}', { x: 100, y: 120, width: 600, height: 420 }))
    setInterval(() => {}, 1000)
  `], { windowsHide: true, stdio: 'ignore' })
  t.after(() => felixo.kill())
  await until('encaixar', state, (s) => !sameRect(s, original), 40_000)
  felixo.kill('SIGKILL')
  await until('devolver depois da queda', state, (s) => !s.iconic && sameRect(s, original))
})
