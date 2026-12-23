'use strict'

/**
 * Peças da vitrine pública (prévia do GitHub, OG, README, redes, thumbnail e kit de imprensa), de HTML para imagem.
 * Precisa do ffmpeg no PATH: ele reduz a paleta do PNG e grava o WebP.
 *
 *   node scripts/midia/marca.cjs [saida] [--so nome,nome] [--titulo "Texto da thumbnail"]
 *     [--cenas <pasta>] [--idioma en]
 *
 * O mascote vem do PNG que os SVG oficiais embrulham (`app/public/brand/`), a letra é a Space Grotesk embarcada e a
 * tela é uma captura do app real (`docs/divulgacao/pecas/capturas/`; com `--cenas`, refeita a partir do que o
 * `gravar.cjs` gravou). Frase e tagline são as aprovadas em `docs/design/BRAND-SYSTEM.md`: não troque aqui.
 */

const fs = require('node:fs')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')

const APP_DIR = path.resolve(__dirname, '..', '..')
const PECAS = path.resolve(APP_DIR, '..', 'docs', 'divulgacao', 'pecas')
const arquivo = (...partes) => pathToFileURL(path.join(...partes)).href
const ffmpeg = (...args) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...args])
/** `bgra` deixa a conversão de cor com a libwebp, que preserva a borda da letra colorida. */
const WEBP = ['-c:v', 'libwebp', '-pix_fmt', 'bgra', '-quality', '90', '-compression_level', '6']
const MASCOTE = arquivo(APP_DIR, 'public', 'brand', 'logos', 'png', 'felixo-symbol-white-1024.png')
const FONTE = arquivo(APP_DIR, 'src', 'features', 'shared', 'brand', 'fonts', 'space-grotesk-latin.woff2')
const captura = (nome) => arquivo(PECAS, 'capturas', `${nome}.webp`)

/** Capturas oficiais: a foto da cena, ou o segundo do vídeo dela. */
const CAPTURAS = {
  canvas: 'canvas.png',
  'canvas-claro': 'canvas-claro.png',
  'canvas-preto-e-branco': 'canvas-preto-e-branco.png',
  'canvas-discreto': 'canvas-discreto.png',
  'canvas-classico': 'canvas-classico.png',
  'pedido-de-pagina': ['pagina.mp4', 2.6],
  'pedido-de-escrita': ['escrita.mp4', 2.6],
  'gerar-imagem': ['imagem.mp4', 14.8],
  leitura: ['leitura.mp4', 6],
  'tarefas-do-notion': ['notion.mp4', 1.5],
  aparencia: ['aparencia.mp4', 2.6],
}

/** Em inglês só a do canvas entra no repositório: é a que as peças `-en` usam. */
function capturar(cenas, idioma) {
  fs.mkdirSync(path.join(PECAS, 'capturas'), { recursive: true })
  const capturas = idioma === 'en' ? { 'canvas-en': CAPTURAS.canvas } : CAPTURAS
  for (const [nome, fonte] of Object.entries(capturas)) {
    const [origem, segundo = 0] = [fonte].flat()
    if (!fs.existsSync(path.join(cenas, origem))) continue
    ffmpeg('-ss', String(segundo), '-i', path.join(cenas, origem), '-frames:v', '1', '-vf', 'scale=1920:-1:flags=lanczos', ...WEBP, path.join(PECAS, 'capturas', `${nome}.webp`))
  }
}

const TEXTOS = {
  pt: { antes: 'Pare de trocar de IA.', depois: 'Comece a orquestrar.', pe: 'Grátis e de código aberto · Windows, macOS e Linux' },
  en: { antes: 'Stop switching AIs.', depois: 'Start orchestrating.', pe: 'Free and open source · Windows, macOS and Linux' },
}

// Fundo, malha de pontos e cores: os do estilo Colorido (`estilos/ilhas.css`).
const CSS = `
@font-face{font-family:'Space Grotesk';src:url('${FONTE}') format('woff2');font-weight:300 700}
*{box-sizing:border-box;margin:0}
body{position:relative;overflow:hidden;color:#fff;font-family:'Space Grotesk',sans-serif;font-kerning:normal;-webkit-font-smoothing:antialiased;
  background:radial-gradient(62% 90% at 4% -12%,rgb(126 34 206/.46),transparent 70%),radial-gradient(56% 86% at 102% 110%,rgb(37 99 235/.32),transparent 72%),#09090b}
body::before{content:'';position:absolute;inset:0;background:radial-gradient(circle,rgb(226 214 255/.2) 1.1px,transparent 1.5px) 0 0/26px 26px;mask-image:linear-gradient(100deg,transparent 26%,#000 78%)}
.marca{display:flex;align-items:center;font-weight:600;letter-spacing:-.02em}
.marca img{display:block}
h1{font-weight:600;letter-spacing:-.042em;line-height:1.02;text-wrap:balance}
h1 span{display:block;white-space:nowrap}
h1 .antes{color:#a1a1ad}
.pe{color:#b9b9c4;font-weight:500;letter-spacing:-.005em}
.tela{position:absolute;overflow:hidden;border:1px solid rgb(255 255 255/.16);background:#0b0b0e;box-shadow:0 30px 80px rgb(0 0 0/.55)}
.tela img{position:absolute;display:block}
`

const marca = (px) => `<div class="marca" style="font-size:${px * 0.52}px;gap:${px * 0.24}px"><img src="${MASCOTE}" width="${px}" height="${px}" alt="">Felixo AI Core</div>`
const chamada = (lingua, px) => `<h1 style="font-size:${px}px"><span class="antes">${TEXTOS[lingua].antes}</span><span>${TEXTOS[lingua].depois}</span></h1>`
/** Janela com a captura: `escala` é px da peça por px do app (1600 de largura) e `x`/`y` o canto do recorte. */
const tela = ({ nome = 'canvas', left, top, width, height, escala, x = 0, y = 0, raio = 16 }) =>
  `<div class="tela" style="left:${left}px;top:${top}px;width:${width}px;height:${height}px;border-radius:${raio}px"><img src="${captura(nome)}" style="width:${1600 * escala}px;left:${-x * escala}px;top:${-y * escala}px" alt=""></div>`

/** Texto à esquerda e o app saindo pela borda direita. */
const cartao = ({ altura, lingua, margem, simbolo, titulo, pe, janela }) =>
  `${tela({ nome: lingua === 'en' ? 'canvas-en' : 'canvas', ...janela })}<div style="position:absolute;left:${margem}px;top:0;height:${altura}px;display:flex;flex-direction:column;justify-content:center">
  ${marca(simbolo)}<div style="height:${titulo * 0.62}px"></div>${chamada(lingua, titulo)}${pe ? `<p class="pe" style="font-size:${pe}px;margin-top:${titulo * 0.5}px">${TEXTOS[lingua].pe}</p>` : ''}</div>`

/** Faixa larga e baixa: marca e tagline numa linha de leitura, dentro da área que nenhuma rede corta. */
const faixa = ({ left, top, width, height, simbolo, titulo, lingua = 'pt', centro = false }) =>
  `<div style="position:absolute;left:${left}px;top:${top}px;width:${width}px;height:${height}px;display:flex;align-items:center;justify-content:${centro ? 'center' : 'flex-end'};gap:${simbolo * 0.42}px">
  <img src="${MASCOTE}" width="${simbolo}" height="${simbolo}" alt=""><div>${chamada(lingua, titulo)}</div></div>`

const social = (lingua, largura, altura) => ({
  largura, altura,
  html: cartao({ altura, lingua, margem: 56, simbolo: 72, titulo: largura / 24.6, pe: 19, janela: { left: largura - 652, top: altura / 2 - 228, width: largura, height: 456, escala: 0.76, x: 652, y: 108 } }),
})
const banner = (lingua) => ({
  largura: 1600, altura: 500, formato: 'webp',
  html: cartao({ altura: 500, lingua, margem: 64, simbolo: 78, titulo: 64, pe: 21, janela: { left: 770, top: 40, width: 1600, height: 420, escala: 0.71, x: 342, y: 112 } }),
})

function pecas({ titulo = 'Três IAs, um canvas' } = {}) {
  return {
    'previa-social-github': social('pt', 1280, 640),
    'previa-social-github-en': social('en', 1280, 640),
    'og-site': social('pt', 1200, 630),
    'og-site-en': social('en', 1200, 630),
    'banner-readme': banner('pt'),
    'banner-readme-en': banner('en'),
    // O círculo das redes corta os cantos: o mascote fica com folga.
    avatar: { largura: 1024, altura: 1024, html: `<style>body::before{display:none}</style><img src="${MASCOTE}" style="position:absolute;left:162px;top:162px;width:700px" alt="">` },
    // O avatar cobre o canto de baixo à esquerda no X e no Bluesky.
    'capa-x': { largura: 1500, altura: 500, html: faixa({ left: 420, top: 0, width: 1000, height: 500, simbolo: 190, titulo: 72 }) },
    'capa-bluesky': { largura: 1500, altura: 500, escala: 2, html: faixa({ left: 420, top: 0, width: 1000, height: 500, simbolo: 190, titulo: 72 }) },
    'capa-linkedin-pessoal': { largura: 1584, altura: 396, html: faixa({ left: 520, top: 0, width: 984, height: 396, simbolo: 160, titulo: 66 }) },
    'capa-linkedin-pagina': { largura: 1128, altura: 191, escala: 2, html: faixa({ left: 300, top: 0, width: 778, height: 191, simbolo: 92, titulo: 40 }) },
    // Só o miolo de 1546x423 aparece em todas as telas do YouTube.
    'capa-youtube': { largura: 2560, altura: 1440, html: faixa({ left: 507, top: 508, width: 1546, height: 423, simbolo: 290, titulo: 104, centro: true }) },
    'thumbnail-modelo': {
      largura: 1280, altura: 720,
      html: `${tela({ left: 500, top: 84, width: 1280, height: 552, escala: 0.92, x: 652, y: 108, raio: 20 })}
        <div style="position:absolute;inset:0;background:linear-gradient(90deg,#0b0712 34%,rgb(11 7 18/.86) 50%,transparent 76%)"></div>
        <div style="position:absolute;left:56px;top:56px">${marca(72)}</div>
        <h1 style="position:absolute;left:56px;bottom:56px;width:660px;font-size:112px;line-height:.95">${titulo.replace(/</g, '&lt;')}</h1>`,
    },
    'moldura-windows': moldura('windows'),
    'moldura-macos': moldura('macos'),
    'moldura-linux': moldura('linux'),
  }
}

/** A mesma captura com uma barra de título no jeito de cada sistema (a barra de verdade é desenhada pelo sistema). */
function moldura(sistema) {
  const luz = (c) => `<i style="width:13px;height:13px;border-radius:50%;background:${c}"></i>`
  const traco = (d) => `<svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="#d4d4d8" stroke-width="1.2"><path d="${d}"/></svg>`
  const controles = [traco('M1 6h10'), traco('M1.5 1.5h9v9h-9z'), traco('M1.5 1.5l9 9m0-9l-9 9')]
  const direita = (itens, extra = '') => `<div style="position:absolute;right:16px;display:flex;gap:${sistema === 'windows' ? 34 : 12}px;align-items:center">${itens.map((i) => `<span style="display:grid;place-items:center;${extra}">${i}</span>`).join('')}</div>`
  const titulo = '<span style="font:500 14px \'Space Grotesk\';color:#c9c9d1">Felixo AI Core</span>'
  const barra = {
    windows: `<div style="position:absolute;left:14px;display:flex;gap:10px;align-items:center"><img src="${MASCOTE}" width="20" height="20" style="position:static" alt="">${titulo}</div>${direita(controles)}`,
    macos: `<div style="position:absolute;left:18px;display:flex;gap:9px">${luz('#ff5f57')}${luz('#febc2e')}${luz('#28c840')}</div>${titulo}`,
    linux: `${titulo}${direita(controles, 'width:26px;height:26px;border-radius:50%;background:#3a3a40')}`,
  }[sistema]
  return {
    largura: 1600, altura: 1000, formato: 'webp',
    html: `<div class="tela" style="left:80px;top:52px;width:1440px;height:${40 + 810}px;border-radius:${sistema === 'windows' ? 9 : 13}px">
      <div style="position:relative;height:40px;background:#1f1f23;display:flex;align-items:center;justify-content:center">${barra}</div>
      <img src="${captura('canvas')}" style="top:40px;left:0;width:1440px" alt=""></div>`,
  }
}

/** PNG com paleta de 256 cores onde a rede exige PNG; WebP no que só o README e o kit de imprensa usam. */
function gravar(original, destino) {
  if (destino.endsWith('.webp')) ffmpeg('-i', original, ...WEBP, destino)
  else {
    const paleta = 'split[a][b];[a]palettegen=max_colors=256:reserve_transparent=0:stats_mode=full[p];[b][p]paletteuse=dither=sierra2_4a'
    ffmpeg('-i', original, '-filter_complex', paleta, '-compression_level', '100', '-pred', 'mixed', destino)
  }
}

async function gerar({ saida = PECAS, so = null, titulo } = {}) {
  const { chromium } = require('playwright-core')
  const canal = process.env.FELIXO_MIDIA_NAVEGADOR || (process.platform === 'win32' ? 'msedge' : 'chrome')
  const navegador = await chromium.launch({ channel: canal })
  const rascunho = path.join(saida, '.peca.html')
  const original = path.join(saida, '.peca.png')
  fs.mkdirSync(saida, { recursive: true })
  const feitas = []
  try {
    for (const [nome, { largura, altura, escala = 1, formato = 'png', html }] of Object.entries(pecas({ titulo }))) {
      if (so && !so.includes(nome)) continue
      const pagina = await navegador.newPage({ viewport: { width: largura, height: altura }, deviceScaleFactor: escala })
      // Por arquivo, e não por setContent: uma página about:blank não carrega imagem de file://.
      fs.writeFileSync(rascunho, `<!doctype html><meta charset="utf-8"><style>${CSS}body{width:${largura}px;height:${altura}px}</style>${html}`)
      await pagina.goto(pathToFileURL(rascunho).href)
      const quebradas = await pagina.evaluate(async () => {
        await document.fonts.ready
        return [...document.images].filter((imagem) => !imagem.naturalWidth).map((imagem) => imagem.src)
      })
      if (quebradas.length) throw new Error(`${nome}: imagem que não carregou: ${quebradas.join(', ')}`)
      const destino = path.join(saida, `${nome}.${formato}`)
      await pagina.screenshot({ path: original })
      gravar(original, destino)
      await pagina.close()
      feitas.push({ nome, largura: largura * escala, altura: altura * escala, kb: Math.round(fs.statSync(destino).size / 1024) })
    }
  } finally {
    for (const sobra of [rascunho, original]) await fs.promises.rm(sobra, { force: true })
    await navegador.close()
  }
  return feitas
}

module.exports = { TEXTOS, gerar, pecas }

if (require.main === module) {
  const args = process.argv.slice(2)
  const valor = (nome) => (args.includes(nome) ? args[args.indexOf(nome) + 1] : undefined)
  const saida = args[0] && !args[0].startsWith('--') ? path.resolve(args[0]) : undefined
  if (valor('--cenas')) capturar(path.resolve(valor('--cenas')), valor('--idioma'))
  // Cenas em inglês não refazem as peças em português.
  const so = valor('--so')?.split(',') ?? (valor('--idioma') === 'en' ? Object.keys(pecas()).filter((nome) => nome.endsWith('-en')) : undefined)
  gerar({ saida, so, titulo: valor('--titulo') }).then(console.table, (erro) => {
    console.error(erro)
    process.exitCode = 1
  })
}
