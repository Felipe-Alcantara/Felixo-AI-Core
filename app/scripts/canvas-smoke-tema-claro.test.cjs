'use strict'

const assert = require('node:assert/strict')
const { test } = require('node:test')
const { achadosNoClaro } = require('./canvas-smoke-tema-claro.cjs')

const branco = [255, 255, 255, 1]
const cinza = (valor) => [valor, valor, valor, 1]

test('tema claro: reprova texto apagado e superfície quase preta', () => {
  const achados = achadosNoClaro({
    textos: [
      { texto: 'tinta', cor: cinza(20), camadas: [branco], grande: false },
      { texto: 'apagado', cor: cinza(150), camadas: [branco], grande: false },
      // 3:1 basta para texto grande e não para o pequeno.
      { texto: 'título', cor: cinza(140), camadas: [branco], grande: true },
      // Véu preto translúcido sobre o papel: o texto é medido sobre a composição.
      { texto: 'sobre o véu', cor: cinza(113), camadas: [[0, 0, 0, 0.35], branco], grande: false },
    ],
    superficies: [
      { classe: 'papel', camadas: [[0, 0, 0, 0.35], branco] },
      { classe: 'preta', camadas: [cinza(9)] },
    ],
  })
  assert.deepEqual(achados.map((achado) => achado.texto ?? achado.superficieEscura), ['apagado', 'sobre o véu', 'preta'])
})
