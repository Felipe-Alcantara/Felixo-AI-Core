'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { baixados, gravar, montarColeta, tipoDoArquivo } = require('./coletar-metricas-divulgacao.cjs')

test('sem acesso ao tráfego o resto é coletado, sem apagar a coleta completa do dia', (t) => {
  const gh = (rota) => {
    if (rota.includes('/traffic/')) throw new Error('HTTP 403')
    return { stargazers_count: 3 }
  }
  const parcial = montarColeta(gh, () => [])
  assert.equal(parcial.trafego14Dias, null)
  assert.equal(parcial.interesse.estrelas, 3)

  const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'metricas-'))
  t.after(() => fs.rmSync(pasta, { recursive: true, force: true }))
  const arquivo = gravar({ ...parcial, trafego14Dias: { visitas: 1 } }, pasta)
  assert.equal(gravar(parcial, pasta), null)
  assert.deepEqual(JSON.parse(fs.readFileSync(arquivo, 'utf8')).trafego14Dias, { visitas: 1 })
})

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
