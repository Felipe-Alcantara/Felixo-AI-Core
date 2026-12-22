'use strict'

// O ajudante de verdade mexendo em janelas de verdade (só no macOS com a Acessibilidade liberada, e só em
// janelas que o próprio teste abre). Nos runners do GitHub a permissão já vem dada.

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const { test } = require('node:test')
const { createWindowLab, sameRect } = require('../../__fixtures__/window-dock-lab.cjs')
const { createMacDockAdapter } = require('./window-dock-darwin.cjs')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const trusted = () =>
  execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', "ObjC.import('ApplicationServices'); $.AXIsProcessTrusted()"], { encoding: 'utf8' }).trim() === 'true'

async function until(label, read, check, timeoutMs = 10_000) {
  const limit = Date.now() + timeoutMs
  let value = await read()
  while (!check(value)) {
    if (Date.now() > limit) assert.fail(`${label}: ${JSON.stringify(value)}`)
    await sleep(100)
    value = await read()
  }
  return value
}

test('encaixa, acompanha, minimiza e devolve janelas de verdade', { skip: process.platform !== 'darwin', timeout: 180_000 }, async (t) => {
  if (!trusted()) return t.skip('sem a permissão de Acessibilidade neste Mac')
  const felixo = createWindowLab()
  const outro = createWindowLab()
  t.after(() => [felixo, outro].forEach((lab) => lab.close()))
  const host = await felixo.call('create', { title: 'felixo-teste-mesa', x: 0, y: 40, width: 900, height: 620 })
  const vizinha = await outro.call('create', { title: 'felixo-teste-vizinha', x: 500, y: 200, width: 400, height: 300 })
  const target = await outro.call('create', { title: 'felixo-teste-alvo', x: 250, y: 160, width: 500, height: 380 })
  const id = String(target)
  const state = (number = target) => () => outro.call('state', { number })
  const at = (label, rect, number) => until(label, state(number), (s) => !s.iconic && sameRect(s, rect))
  // Acima do Felixo e, como no clique dele, sem tirar o foco.
  const above = (label) => until(label, () => felixo.call('stack'), (stack) => stack.indexOf(target) >= 0 && stack.indexOf(target) < stack.indexOf(host))

  const hostWindow = () => ({
    getMediaSourceId: () => `window:${host}:0`,
    moveAbove: (source) => void felixo.call('moveAbove', { number: host, above: Number(source.split(':')[1]) }),
  })
  const adapter = createMacDockAdapter({ ownPid: felixo.pid, systemPreferences: { isTrustedAccessibilityClient: () => true }, hostWindow })
  t.after(() => adapter.dispose())
  const events = []
  adapter.onEvent((event) => events.push(event))

  const listed = await adapter.list()
  const alvo = listed.find((w) => w.title === 'felixo-teste-alvo')
  assert.equal(alvo?.id, id)
  assert.equal(alvo.resizable, true)
  assert.ok(alvo.app, 'a janela vem com o nome do programa')
  assert.ok(!listed.some((w) => w.title === 'felixo-teste-mesa'), 'as janelas do próprio Felixo ficam fora')

  const original = await state()()
  const first = { x: 100, y: 80, width: 600, height: 420 }
  await felixo.call('front', { number: host })
  await adapter.dock(id)
  await adapter.place(id, first)
  await at('encaixar', first)
  await above('acima do Felixo')

  await felixo.call('front', { number: host })
  await above('volta para cima depois de o Felixo vir à frente')
  assert.equal((await felixo.call('state', { number: host })).focused, true, 'o Felixo segue com o foco')

  const second = { x: 340, y: 60, width: 520, height: 500 }
  await adapter.place(id, second)
  await at('mover e redimensionar', second)

  await outro.call('move', { number: target, x: 0, y: 40, width: 320, height: 300 })
  await at('janela que se reposiciona volta ao painel', second)

  await adapter.minimize(id)
  await until('minimizar', state(), (s) => s.iconic)
  await sleep(500)
  assert.deepEqual(events.filter((e) => e.type === 'closed'), [], 'minimizada não é fechada')
  await adapter.place(id, second)
  await at('restaurar', second)

  await outro.call('hang', { ms: 4_000 })
  await sleep(300)
  const before = Date.now()
  await adapter.place(id, first)
  await adapter.list()
  assert.ok(Date.now() - before < 3_500, `janela travada segurou o ajudante por ${Date.now() - before} ms`)
  await sleep(4_500)
  await at('a janela destravada vai para o painel', first)

  await adapter.release(id)
  await at('soltar devolve o retângulo original', original)

  await adapter.dock(id)
  await adapter.place(id, first)
  await adapter.minimize(id)
  await until('minimizar encaixada', state(), (s) => s.iconic)
  await adapter.release(id)
  await at('soltar uma minimizada pelo Felixo a devolve à tela', original)

  await outro.call('minimize', { number: target })
  await until('minimizada antes de encaixar', state(), (s) => s.iconic)
  await adapter.dock(id)
  await adapter.place(id, first)
  await at('encaixar uma minimizada', first)
  await adapter.release(id)
  await until('soltar devolve minimizada', state(), (s) => s.iconic)

  const extraOriginal = await state(vizinha)()
  await adapter.dock(String(vizinha))
  await adapter.place(String(vizinha), second)
  await at('encaixar a segunda', second, vizinha)

  await adapter.dock(id)
  await adapter.place(id, first)
  await at('encaixar de novo', first)
  await outro.call('close', { number: target })
  await until('avisa a janela fechada', () => events, (list) => list.some((e) => e.type === 'closed' && e.id === id))
  await assert.rejects(adapter.dock(id), /já foi fechada/)

  // O Felixo saindo: a entrada fecha e o ajudante devolve o que sobrou.
  adapter.dispose()
  await at('fechar devolve a que sobrou', extraOriginal, vizinha)
})
