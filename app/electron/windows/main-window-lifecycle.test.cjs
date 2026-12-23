'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createMainWindowLifecycle } = require('./main-window-lifecycle.cjs')

function criarJanela(id) {
  return {
    id,
    destruida: false,
    minimizada: false,
    chamadas: [],
    isDestroyed() { return this.destruida },
    isMinimized() { return this.minimizada },
    restore() { this.chamadas.push('restore') },
    show() { this.chamadas.push('show') },
    focus() { this.chamadas.push('focus') },
  }
}

function montar() {
  const abertas = []
  const ciclo = createMainWindowLifecycle()
  const abrir = () => {
    abertas.push(criarJanela(abertas.length + 1))
    return abertas.at(-1)
  }
  return { ciclo, abertas, abrir }
}

test('antes da primeira janela, focar não abre nada: a segunda abertura chega durante o boot', () => {
  const { ciclo, abertas } = montar()
  assert.equal(ciclo.focus(), null)
  assert.equal(ciclo.ensure(), null)
  assert.equal(ciclo.wasCreated(), false)
  assert.equal(abertas.length, 0)
})

test('com a janela viva, activate não duplica e a segunda abertura a traz para a frente', () => {
  const { ciclo, abertas, abrir } = montar()
  const primeira = ciclo.start(abrir)
  primeira.minimizada = true
  assert.equal(ciclo.ensure(), primeira)
  assert.equal(ciclo.focus(), primeira)
  assert.deepEqual(primeira.chamadas, ['restore', 'show', 'focus'])
  assert.equal(abertas.length, 1)
})

for (const caminho of ['ensure', 'focus']) {
  test(`com a janela principal destruída e o processo ainda vivo, ${caminho} abre uma nova e ela vira a atual`, () => {
    const { ciclo, abertas, abrir } = montar()
    ciclo.start(abrir).destruida = true
    assert.equal(ciclo.current(), null, 'janela destruída nunca é a atual')
    assert.equal(ciclo.wasCreated(), true)

    const nova = ciclo[caminho]()
    assert.equal(nova.id, 2)
    assert.equal(ciclo.current(), nova)
    assert.equal(ciclo[caminho](), nova, 'chamar de novo não abre uma terceira')
    assert.equal(abertas.length, 2)
  })
}

test('saindo, nada reabre a janela', () => {
  const { ciclo, abertas, abrir } = montar()
  ciclo.start(abrir).destruida = true
  ciclo.stop()
  assert.equal(ciclo.focus(), null)
  assert.equal(abertas.length, 1)
})

test('contrato: no main.cjs todo caminho de volta passa pelo ciclo, e a janela nova recebe as ligações da primeira', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8').replace(/\r\n/g, '\n')
  assert.equal(main.split('createMainWindow({').length - 1, 1, 'uma única receita de janela principal')
  assert.match(main, /app\.on\('activate', \(\) => mainWindowLifecycle\.ensure\(\)\)/)
  assert.match(main, /const getMainWindow = mainWindowLifecycle\.current/)
  const receita = main.slice(main.indexOf('mainWindowLifecycle.start(() => {'))
  const corpo = receita.slice(0, receita.indexOf('\n  })\n'))
  for (const ligacao of ['contarSessoesVivas', 'auxWindows', 'trayController', 'watchBoot(', 'agentUsageWatching?.watchWindow(']) {
    assert.ok(corpo.includes(ligacao), `a janela nova ficou sem: ${ligacao}`)
  }
})

test('contrato: os terminais só morrem depois da guarda de fechamento, nunca no before-quit', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.cjs'), 'utf8')
  assert.doesNotMatch(main, /app\.(on|once)\('before-quit'/)
  const saida = main.indexOf("app.on('will-quit', (event) => {")
  assert.ok(saida >= 0 && main.indexOf('ptyHandlers.dispose()') > saida)
  // Encerrados, a saída ainda espera o fim de cada shell: sem isso o app aborta no Windows (node-pty-windows-kill.cjs).
  assert.match(main.slice(saida), /killAll\?\.\(\{ force: true, [^\n]+\r?\n  if \(holdQuitForShells\(event, app\)\) return/)
})
