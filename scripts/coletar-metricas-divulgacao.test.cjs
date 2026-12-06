'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { baixados, tipoDoArquivo } = require('./coletar-metricas-divulgacao.cjs')

test('separa instalação nova de atualização automática', () => {
  assert.equal(tipoDoArquivo('latest-mac.yml'), 'atualizacao-latest-yml')
  assert.equal(tipoDoArquivo('Felixo-0.1.dmg'), 'instalador-dmg')
  assert.equal(tipoDoArquivo('Felixo-0.1.exe.blockmap'), 'ignorado')
})

test('soma downloads por tipo e por arquivo', () => {
  const total = baixados([
    { assets: [{ name: 'latest.yml', download_count: 5 }, { name: 'a.dmg', download_count: 2 }] },
    { assets: [{ name: 'latest.yml', download_count: 1 }] },
  ])
  assert.deepEqual(total.porTipo, { 'atualizacao-latest-yml': 6, 'instalador-dmg': 2 })
  assert.equal(total.maioresArquivos['latest.yml'], 6)
  assert.equal(total.releases, 2)
})
