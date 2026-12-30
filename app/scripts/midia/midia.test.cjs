'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const test = require('node:test')

const { TELA } = require('./palco.cjs')
const { camadas, camera, duracao, enquadrar, falas, instanteDaCena, roteiro, srt } = require('./montagem.cjs')
const { FILMES } = require('./filmes.cjs')
const { CLI_DO_AGENTE, gravacao, projetoDemo } = require('./projeto-demo.cjs')
const { CATALOGOS, comeca, exato, rotulos } = require('./rotulos.cjs')
const { TEXTOS } = require('./textos-demo.cjs')

test('os trechos cortam e aceleram a cena', () => {
  const trechos = [[1, 3], [10, 14, 2]]
  assert.equal(instanteDaCena(trechos, 0), 1)
  assert.equal(instanteDaCena(trechos, 2), 10)
  assert.equal(instanteDaCena(trechos, 3), 12)
  assert.equal(instanteDaCena(trechos, 99), 14)
})

test('a câmera chega em cada passo na hora marcada', () => {
  const passos = [[0, 800, 450, 1], [4, 300, 200, 2]]
  assert.deepEqual(camera(passos, 0), { x: 800, y: 450, zoom: 1 })
  assert.deepEqual(camera(passos, 4), { x: 300, y: 200, zoom: 2 })
  const meio = camera(passos, 3.45)
  assert.ok(meio.zoom > 1 && meio.zoom < 2)
})

test('o recorte nunca mostra fora da tela gravada', () => {
  for (const janela of [{ width: 1920, height: 1080 }, { width: 1000, height: 1100 }]) {
    for (const alvo of [{ x: 0, y: 0, zoom: 1 }, { x: TELA.width, y: TELA.height, zoom: 1.8 }]) {
      const { largura, left, top } = enquadrar(alvo, janela)
      const altura = (largura * TELA.height) / TELA.width
      assert.ok(left <= 1e-6 && left + largura >= janela.width - 1e-6)
      assert.ok(top <= 1e-6 && top + altura >= janela.height - 1e-6)
    }
  }
})

test('todo instante de todo filme tem um plano opaco embaixo, sem buraco', () => {
  for (const filme of FILMES) {
    for (let t = 0; t < duracao(filme) - 1e-9; t += 0.1) {
      const visiveis = camadas(filme.planos, t)
      assert.ok(visiveis.length >= 1, `${filme.nome} em ${t.toFixed(1)} s`)
      assert.ok(visiveis.length === 1 ? visiveis[0].opacidade > 0.5 : true, `${filme.nome} em ${t.toFixed(1)} s`)
    }
  }
})

test('as legendas têm par nas duas línguas, não se atropelam e dão tempo de ler', () => {
  for (const filme of FILMES.filter(({ faixa }) => faixa)) {
    for (const lingua of ['pt', 'en']) {
      const lista = falas(filme, lingua)
      lista.forEach(({ de, ate, texto }, i) => {
        assert.ok(texto?.trim(), `${filme.nome} ${lingua} ${i}`)
        assert.ok(i === 0 || de >= lista[i - 1].ate)
        assert.ok(texto.length / (ate - de) <= 21, `${filme.nome} ${lingua}: rápido demais: ${texto}`)
      })
      assert.match(srt(lista), /^1\n00:00:00,300 --> /)
    }
  }
})

test('cada fala usa um pedaço só dela da narração, na ordem, e cabe entre a anterior e a próxima', () => {
  for (const filme of FILMES.filter(({ faixa }) => faixa)) {
    const lista = falas(filme, 'pt')
    lista.forEach(({ de, voz: [corte, fim], texto }, i) => {
      assert.ok(fim > corte && corte >= (lista[i - 1]?.voz[1] ?? 0), `corte fora de ordem: ${texto}`)
      assert.ok(de + fim - corte <= (lista[i + 1]?.de ?? duracao(filme)), `a voz passa por cima da próxima: ${texto}`)
      assert.ok(texto.length / (fim - corte) <= 20, `corte curto demais para a fala: ${texto}`)
    })
  }
})

test('as gravações do terminal cabem no intervalo do PTY roteirizado e o ritmo as estica', () => {
  for (const [cli, passos] of Object.values(TEXTOS).flatMap(({ roteiros }) => Object.entries(roteiros).map(([nome, passos]) => [CLI_DO_AGENTE[nome], passos]))) {
    const normal = gravacao(cli, passos, 1).chunks
    normal.reduce((antes, { t }) => { assert.ok(t - antes <= 40); return t }, 0)
    assert.ok(Math.abs(gravacao(cli, passos, 6).chunks.at(-1).t / normal.at(-1).t - 6) < 0.01)
    assert.equal(gravacao(cli, passos, 0).chunks.at(-1).t, 0)
  }
})

test('o projeto fictício diz a mesma coisa nos dois idiomas, na mesma ordem', () => {
  const forma = (valor) => {
    if (Array.isArray(valor)) return valor.map(forma)
    if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor).map(([chave, item]) => [chave, forma(item)]))
    return typeof valor
  }
  const passos = (idioma) => Object.values(TEXTOS[idioma].roteiros).map((lista) => lista.map(([tipo, , ms]) => [tipo, ms]))
  assert.deepEqual(forma(TEXTOS.en), forma(TEXTOS['pt-BR']))
  assert.deepEqual(passos('en'), passos('pt-BR'))
  assert.deepEqual(Object.keys(TEXTOS), Object.keys(CATALOGOS))
  assert.doesNotMatch(JSON.stringify(TEXTOS.en), /[ãõçáíóúâê]/i)
  assert.match(projetoDemo('en').blocos('/x').briefing.data.text, /^Three Clouds Café\n/)
})

test('todo rótulo que o roteiro procura existe nos dois catálogos do app', () => {
  const fonte = fs.readFileSync(path.join(__dirname, 'gravar.cjs'), 'utf8')
  const chaves = [...fonte.matchAll(/\bt\('([\w.-]+)'/g)].map(([, chave]) => chave)
  const estilos = ['preto-e-branco', 'discreto', 'classico', 'colorido'].map((estilo) => `aparencia.estilo.${estilo}`)
  assert.ok(chaves.length > 15)
  for (const idioma of Object.keys(CATALOGOS)) for (const chave of [...chaves, ...estilos]) assert.ok(rotulos(idioma)(chave), chave)
  assert.throws(() => rotulos('en')('chave.que.nao.existe'), /rótulo ausente/)
  assert.equal(rotulos('en')('agentes.cartao.abrirNome', { nome: 'Copy' }), 'Open Copy')
  assert.ok(exato('A (b)?').test('A (b)?') && !exato('A').test('Ab') && comeca('A').test('Ab'))
})

test('nada do que aparece na tela carrega e-mail, chave ou pasta pessoal', () => {
  const fontes = ['projeto-demo.cjs', 'textos-demo.cjs', 'filmes.cjs', 'gravar.cjs'].map((nome) => fs.readFileSync(path.join(__dirname, nome), 'utf8')).join('\n')
  assert.doesNotMatch(fontes, /[\w.]+@[\w-]+\.\w+|sk-[\w-]{8}|ntn_|ghp_|C:\\\\Users|\/Users\//)
})

test('as imagens do repositório são leves: o que entra no histórico do git não sai mais', () => {
  const pecas = path.resolve(__dirname, '..', '..', '..', 'docs', 'divulgacao', 'pecas')
  const imagens = fs.readdirSync(pecas, { recursive: true }).filter((nome) => /\.(png|webp|gif|jpg|mp4)$/.test(nome))
  assert.ok(imagens.length > 0)
  for (const nome of imagens) {
    const animada = /animacao-/.test(nome)
    assert.ok(!/\.(gif|mp4)$/.test(nome), `${nome}: use WebP animado`)
    assert.ok(fs.statSync(path.join(pecas, nome)).size <= (animada ? 1_000_000 : 300_000), `${nome}: grande demais`)
  }
})

test('o roteiro escrito nos docs é o do vídeo', () => {
  const doc = fs.readFileSync(path.resolve(__dirname, '..', '..', '..', 'docs', 'divulgacao', 'ROTEIRO-DEMONSTRACAO.md'), 'utf8').replace(/\r\n/g, '\n')
  assert.ok(doc.includes(roteiro(FILMES.find(({ nome }) => nome === 'demonstracao'))), 'rode `node scripts/midia/montagem.cjs --roteiro` e troque a tabela')
})
