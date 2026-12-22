'use strict'
require('./test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { carregarNativo, prepararNodePty } = require('./preparar-node-pty.cjs')

/** `app` de mentira; `ligado` faz o `node_modules` apontar para o de outra pasta. */
function criarApp({ ligado }) {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pretest-'))
  const appRoot = path.join(raiz, 'app')
  const nodeModules = path.join(appRoot, 'node_modules')
  fs.mkdirSync(appRoot)
  if (ligado) {
    const alvo = path.join(raiz, 'node_modules-do-outro')
    fs.mkdirSync(alvo)
    fs.symlinkSync(alvo, nodeModules, 'junction')
  } else {
    fs.mkdirSync(nodeModules)
  }
  return appRoot
}

function preparar({ ligado, carrega }) {
  const chamadas = { rebuild: 0, avisos: [] }
  const codigo = prepararNodePty({
    appRoot: criarApp({ ligado }),
    carregar: () => {
      if (!carrega) throw new Error('Failed to load native module')
    },
    rebuild: () => {
      chamadas.rebuild += 1
      return 7
    },
    avisar: (texto) => chamadas.avisos.push(texto),
  })
  return { codigo, ...chamadas }
}

describe('pretest do node-pty', () => {
  it('não recompila quando o binário já carrega', () => {
    for (const ligado of [false, true]) {
      assert.deepEqual(preparar({ ligado, carrega: true }), { codigo: 0, rebuild: 0, avisos: [] })
    }
  })

  it('recompila quando o binário não carrega e o node_modules é do próprio checkout', () => {
    assert.deepEqual(preparar({ ligado: false, carrega: false }), { codigo: 7, rebuild: 1, avisos: [] })
  })

  it('nunca recompila por um node_modules ligado: falha dizendo onde rodar', () => {
    const { codigo, rebuild, avisos } = preparar({ ligado: true, carrega: false })

    assert.equal(codigo, 1)
    assert.equal(rebuild, 0)
    assert.match(avisos.join('\n'), /npm run rebuild:node/)
  })

  it('a verificação carrega o node-pty instalado nesta plataforma', () => {
    assert.doesNotThrow(carregarNativo)
  })
})
