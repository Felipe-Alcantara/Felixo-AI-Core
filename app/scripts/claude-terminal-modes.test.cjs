'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { findFailures, loadScrollbar, markers, privateModes, scrollSteps } = require('./claude-terminal-modes.cjs')

const scrollbar = loadScrollbar()

/** Um relatório como o do Claude de hoje: tela cheia com mouse, e cada gesto chegando onde devia. */
function relatorio({ modos = {}, gestos = {} } = {}) {
  return {
    modes: { default: ['1000', '1002', '1003', '1006', '1049', '2004'], classic: ['2004'], ...modos },
    scroll: scrollSteps(scrollbar).map(({ name, at, expected }) => ({
      name,
      at,
      expected,
      firstLine: at === 'end' ? 272 : 267,
      position: expected,
      ...gestos[name],
    })),
  }
}

test('os modos privados são os que ficaram ligados ao fim da saída', () => {
  const saida = '\u001b[?1049h\u001b[?1000;1002h\u001b[4h\u001b[?25l\u001b[?2004h\u001b[?1002l texto \u001b[?1006h'
  assert.deepEqual(privateModes(saida), ['1000', '1006', '1049', '2004'])
})

test('o roteiro lê a tela e manda as teclas com o módulo da barra do app', () => {
  const tela = 'felixo linha 284\nfelixo linha 285\n  Jump to bottom (ctrl+End) ↓'
  assert.equal(scrollbar.readAgentScrollPosition(tela), 'middle')
  assert.deepEqual(markers(tela), { firstLine: 284, lastLine: 285 })
  assert.deepEqual(markers('tela de abertura'), { firstLine: 0, lastLine: 0 })
  const teclas = scrollSteps(scrollbar).map((passo) => passo.input)
  assert.ok(['\u001b[5~', '\u001b[6~', '\u001b[1;5H', '\u001b[1;5F'].every((tecla) => teclas.includes(tecla)))
})

test('o Claude de hoje não tem falha', () => {
  assert.deepEqual(findFailures(relatorio()), [])
})

test('falha quando um modo muda, com e sem o Modo clássico', () => {
  const semMouse = findFailures(relatorio({ modos: { default: ['1049'] } }))
  assert.equal(semMouse.length, 2)
  assert.match(semMouse[0], /não liga mais \?1000/)
  assert.match(semMouse[1], /não liga mais \?1006/)

  const classico = findFailures(relatorio({ modos: { classic: ['1000'] } }))
  assert.equal(classico.length, 1)
  assert.match(classico[0], /passou a ligar \?1000/)
})

test('falha quando a tecla deixa de rolar ou o aviso muda', () => {
  const parada = findFailures(relatorio({ gestos: { PageUp: { firstLine: 272, position: 'end' } } }))
  assert.equal(parada.length, 1)
  assert.match(parada[0], /^PageUp: .*deixou de rolar/)

  // Tela sem nenhuma linha da conversa (outra visão aberta pela tecla) não conta como "rolou".
  assert.equal(findFailures(relatorio({ gestos: { PageUp: { firstLine: 0 } } })).length, 1)

  // Desceu, mas não até o fim.
  assert.match(findFailures(relatorio({ gestos: { PageDown: { firstLine: 270 } } }))[0], /^PageDown: .*no fim/)

  // Rolou, mas a expressão da barra não achou o aviso na tela.
  const avisoNovo = findFailures(relatorio({ gestos: { PageUp: { position: 'end' } } }))
  assert.equal(avisoNovo.length, 1)
  assert.match(avisoNovo[0], /mudou o aviso "Jump to bottom"/)
})
