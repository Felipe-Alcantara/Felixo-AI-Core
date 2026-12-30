'use strict'

/**
 * Monta os filmes de `filmes.cjs` a partir das cenas gravadas: câmera, transições, moldura e cartelas desenhadas numa
 * página e fotografadas quadro a quadro pelo Playwright que o projeto já usa. Legenda e voz entram depois, por cima,
 * para o mesmo filme sair limpo, em português e em inglês.
 *
 *   node scripts/midia/montagem.cjs <pasta das cenas> <saida> [--so loop-landing,demonstracao] [--idioma en]
 *     [--voz narracao.mp3]   (a tomada de onde `voz` corta cada fala; sem ela, os vídeos saem mudos)
 *   node scripts/midia/montagem.cjs --roteiro   (a tabela de `docs/divulgacao/ROTEIRO-DEMONSTRACAO.md`)
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { spawn, spawnSync, execFileSync } = require('node:child_process')
const { pathToFileURL } = require('node:url')
const { QUADROS, TELA, suave } = require('./palco.cjs')

const TRANSICAO_S = 0.35

const duracaoDoPlano = (plano) => (plano.dura ? plano.dura : plano.trechos.reduce((soma, [de, ate, vel = 1]) => soma + (ate - de) / vel, 0))

/** Segundo da cena que aparece no instante `t` do plano (os trechos cortam e aceleram a gravação). */
function instanteDaCena(trechos, t) {
  let resta = t
  for (const [de, ate, vel = 1] of trechos) {
    const dura = (ate - de) / vel
    if (resta < dura) return de + resta * vel
    resta -= dura
  }
  return trechos.at(-1)[1]
}

/**
 * Câmera no instante `t`: `passos` é `[segundo, x, y, zoom, dura]` em px do app. O movimento chega no passo no segundo
 * dele e leva `dura` segundos (1,1 se não vier). O recorte nunca sai da tela gravada.
 */
function camera(passos, t) {
  let atual = passos[0]
  for (const passo of passos.slice(1)) {
    const dura = passo[4] ?? 1.1
    const f = suave(Math.min(1, Math.max(0, (t - (passo[0] - dura)) / dura)))
    atual = [t, atual[1] + (passo[1] - atual[1]) * f, atual[2] + (passo[2] - atual[2]) * f, atual[3] * (passo[3] / atual[3]) ** f]
  }
  return { x: atual[1], y: atual[2], zoom: atual[3] }
}

/** Posição da imagem dentro da janela: cobre a janela inteira e respeita as bordas da gravação. */
function enquadrar({ x, y, zoom }, janela) {
  const escala = Math.max(janela.width / TELA.width, janela.height / TELA.height) * zoom
  const prende = (centro, visivel, total) => Math.min(Math.max(centro - visivel / 2, 0), total - visivel)
  return {
    largura: TELA.width * escala,
    left: -prende(x, janela.width / escala, TELA.width) * escala,
    top: -prende(y, janela.height / escala, TELA.height) * escala,
  }
}

/** Planos que aparecem no instante `t` do filme, do de baixo para o de cima. */
function camadas(planos, t) {
  const visiveis = []
  let inicio = 0
  for (const [i, plano] of planos.entries()) {
    const dura = duracaoDoPlano(plano)
    const entrada = i === 0 ? 0 : TRANSICAO_S / 2
    const saida = i === planos.length - 1 ? 0 : TRANSICAO_S / 2
    if (t >= inicio - entrada && t < inicio + dura + saida) {
      visiveis.push({ plano, i, t: Math.min(Math.max(t - inicio, 0), dura - 1 / QUADROS), opacidade: i === 0 ? 1 : Math.min(1, (t - (inicio - entrada)) / TRANSICAO_S) })
    }
    inicio += dura
  }
  return visiveis
}

const duracao = (filme) => filme.planos.reduce((soma, plano) => soma + duracaoDoPlano(plano), 0)

function extrairQuadros(cenas, nome, destino) {
  const pasta = path.join(destino, nome)
  if (fs.existsSync(pasta)) return pasta
  fs.mkdirSync(pasta, { recursive: true })
  execFileSync('ffmpeg', ['-v', 'error', '-i', path.join(cenas, `${nome}.mp4`), '-q:v', '2', path.join(pasta, '%05d.jpg')])
  return pasta
}

const CSS_BASE = (fonte) => `@font-face{font-family:'Space Grotesk';src:url('${fonte}') format('woff2');font-weight:300 700}
*{box-sizing:border-box;margin:0}body{overflow:hidden;color:#fff;font-family:'Space Grotesk',sans-serif;-webkit-font-smoothing:antialiased}`

/** Entrega cada quadro ao ffmpeg pela entrada padrão, sem guardar no disco. */
function abrirCodificador(destino, { width, height }) {
  const ffmpeg = spawn('ffmpeg', ['-y', '-v', 'error', '-f', 'image2pipe', '-framerate', String(QUADROS), '-c:v', 'mjpeg', '-i', '-',
    '-vf', `scale=${width}:${height}:in_range=full:out_range=tv,format=yuv420p`, '-c:v', 'libx264', '-preset', 'medium', '-crf', '17', '-movflags', '+faststart', destino], { stdio: ['pipe', 'inherit', 'inherit'] })
  const fim = new Promise((resolve, reject) => ffmpeg.once('exit', (codigo) => (codigo ? reject(new Error(`ffmpeg saiu com ${codigo}`)) : resolve())))
  return {
    escrever: (dados) => new Promise((resolve) => (ffmpeg.stdin.write(dados) ? resolve() : ffmpeg.stdin.once('drain', resolve))),
    fechar: () => { ffmpeg.stdin.end(); return fim },
  }
}

async function montar(filme, { cenas, saida, navegador, quadros, fonte }) {
  const { width, height } = filme.tamanho
  const pagina = await navegador.newPage({ viewport: { width, height } })
  const rascunho = path.join(quadros, `${filme.nome}.html`)
  const j = filme.janela
  const blocos = filme.planos.map((plano, i) => (plano.cartela
    ? `<div class="plano cartela" id="p${i}">${plano.cartela}</div>`
    : `<div class="plano" id="p${i}"><div class="janela"><img alt=""></div>${plano.texto ? `<div class="texto">${plano.texto}</div>` : ''}</div>`)).join('')
  fs.writeFileSync(rascunho, `<!doctype html><meta charset="utf-8"><style>${CSS_BASE(fonte)}
    body{width:${width}px;height:${height}px}.plano{position:absolute;inset:0;visibility:hidden}
    .janela{position:absolute;overflow:hidden;left:${j.x}px;top:${j.y}px;width:${j.width}px;height:${j.height}px;border-radius:${j.raio ?? 0}px;${j.raio ? 'box-shadow:0 0 0 1px rgb(255 255 255/.16),0 30px 80px rgb(0 0 0/.5)' : ''}}
    .janela img{position:absolute;display:block;max-width:none}${filme.css ?? ''}</style>${filme.fixo ? `<div class="fixo">${filme.fixo}</div>` : ''}${blocos}`)
  await pagina.goto(pathToFileURL(rascunho).href)
  await pagina.evaluate(async () => {
    await document.fonts.ready
    window.desenhar = async (planos) => {
      for (const el of document.querySelectorAll('.plano')) el.style.visibility = 'hidden'
      await Promise.all(planos.map(async ({ i, t, opacidade, quadro, pos }, n) => {
        const el = document.getElementById(`p${i}`)
        el.style.visibility = 'visible'
        const img = el.querySelector('.janela img')
        // As animações da cartela ficam pausadas, e `--t` diz em que segundo elas estão.
        if (!img) return void (el.style.opacity = opacidade, el.style.setProperty('--t', t))
        // A imagem funde com a do plano de baixo; o texto corta seco no meio da fusão, para não ficar um sobre o outro.
        img.parentElement.style.opacity = opacidade
        const texto = el.querySelector('.texto')
        if (texto) texto.style.visibility = opacidade >= 0.5 && !(planos[n + 1]?.opacidade >= 0.5) ? 'inherit' : 'hidden'
        if (img.src !== quadro) { img.src = quadro; await img.decode() }
        img.style.cssText = `width:${pos.largura}px;left:${pos.left}px;top:${pos.top}px`
      }))
    }
  })
  const destino = path.join(saida, `${filme.nome}.mp4`)
  const codificador = abrirCodificador(destino, filme.tamanho)
  const total = Math.round(duracao(filme) * QUADROS)
  for (let n = 0; n < total; n += 1) {
    const planos = camadas(filme.planos, n / QUADROS).map(({ plano, i, t, opacidade }) => {
      if (plano.cartela) return { i, t, opacidade }
      if (plano.foto) return { i, opacidade, quadro: pathToFileURL(path.join(cenas, `${plano.foto}.png`)).href, pos: enquadrar(camera(plano.camera, t), j) }
      const pasta = extrairQuadros(cenas, plano.cena, quadros)
      plano.quadros ??= fs.readdirSync(pasta).length
      const numero = Math.min(plano.quadros, Math.floor(instanteDaCena(plano.trechos, t) * QUADROS) + 1)
      return { i, opacidade, quadro: pathToFileURL(path.join(pasta, `${String(numero).padStart(5, '0')}.jpg`)).href, pos: enquadrar(camera(plano.camera, t), j) }
    })
    await pagina.evaluate((p) => window.desenhar(p), planos)
    await codificador.escrever(await pagina.screenshot({ type: 'jpeg', quality: 96 }))
  }
  await codificador.fechar()
  await pagina.close()
  return destino
}

/** A versão que entra no README: metade do tamanho do GIF ou menos, com as cores certas. */
function paraWebp(video, destino, { fps, largura }) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, '-vf', `fps=${fps},scale=${largura}:-1:flags=lanczos`,
    '-c:v', 'libwebp_anim', '-quality', '78', '-preset', 'text', '-compression_level', '6', '-loop', '0', '-an', destino])
}

/** GIF para a rede que não aceita WebP. Não vai para o repositório: pesa de duas a quatro vezes mais. */
function paraGif(video, destino, { fps, largura }) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, '-filter_complex',
    `fps=${fps},scale=${largura}:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=diff:max_colors=200[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, destino])
}

const tempo = (s, virgula) => {
  const ms = Math.round(s * 1000)
  const parte = (valor, casas = 2) => String(valor).padStart(casas, '0')
  return `${parte(Math.floor(ms / 3_600_000))}:${parte(Math.floor(ms / 60_000) % 60)}:${parte(Math.floor(ms / 1000) % 60)}${virgula}${parte(ms % 1000, 3)}`
}

/**
 * Falas do filme com o tempo de cada uma: `em` é o segundo do plano em que a voz começa, e `voz` é de onde até onde ela
 * está na tomada da narração. A legenda fica um instante além da voz, sem encostar na próxima.
 */
function falas(filme, lingua) {
  const lista = []
  let inicio = 0
  for (const plano of filme.planos) {
    for (const { em, voz, naTela, ...textos } of plano.legenda ?? []) {
      const de = inicio + em
      lista.push({ de, ate: de + voz[1] - voz[0], texto: textos[lingua], voz, naTela: naTela === lingua })
    }
    inicio += duracaoDoPlano(plano)
  }
  return lista.map((fala, i) => ({ ...fala, ate: Math.min(fala.ate + 0.35, (lista[i + 1]?.de ?? inicio) - 0.05) }))
}

/**
 * Põe cada fala da tomada no segundo dela e nivela no volume que o YouTube usa (-14 LUFS). Cada corte cai na pausa entre
 * duas frases, com 15 ms de rampa para não estalar.
 */
function narrar(videos, voz, lista, total) {
  const trilha = lista.map(({ de, voz: [corte, fim] }, i) => `[0:a]atrim=${corte}:${fim},asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=mono,afade=t=in:d=0.015,afade=t=out:st=${(fim - corte - 0.015).toFixed(3)}:d=0.015,adelay=${Math.round(de * 1000)}[f${i}]`).join(';')
  const mistura = `${trilha};${lista.map((_, i) => `[f${i}]`).join('')}amix=inputs=${lista.length}:normalize=0,apad=whole_dur=${total.toFixed(3)},atrim=0:${total.toFixed(3)}`
  const nivel = 'loudnorm=I=-14:TP=-1.5:LRA=11'
  const medida = spawnSync('ffmpeg', ['-hide_banner', '-i', voz, '-filter_complex', `${mistura},${nivel}:print_format=json`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  const m = JSON.parse(medida.slice(medida.lastIndexOf('{'), medida.lastIndexOf('}') + 1))
  const exato = `${nivel}:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`
  for (const [mudo, narrado] of videos) {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', voz, '-i', mudo, '-filter_complex', `${mistura},${exato},aresample=48000,aformat=channel_layouts=stereo[a]`,
      '-map', '1:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', narrado])
  }
}

const srt = (lista) => lista.map(({ de, ate, texto }, i) => `${i + 1}\n${tempo(de, ',')} --> ${tempo(ate, ',')}\n${texto}\n`).join('\n')

/** A tabela do roteiro: o tempo, o que está na tela, a narração e a legenda. */
function roteiro(filme) {
  const en = falas(filme, 'en')
  const linhas = falas(filme, 'pt').map(({ de, texto }, i) => `| ${tempo(de, '.').slice(3, 8)} | ${texto} | ${en[i].texto} |`)
  return ['| Tempo | Narração (PT) | Legenda (EN) |', '| --- | --- | --- |', ...linhas].join('\n')
}

/** Queima as falas na faixa de baixo do filme, com a letra da marca. */
async function legendar(video, destino, lista, filme, { navegador, quadros, fonte }) {
  const { width, height } = filme.tamanho
  const pagina = await navegador.newPage({ viewport: { width, height: filme.faixa.height } })
  const entradas = []
  for (const [i, { texto }] of lista.entries()) {
    await pagina.goto('about:blank')
    const arquivo = path.join(quadros, `fala-${path.basename(destino, '.mp4')}-${i}`)
    fs.writeFileSync(`${arquivo}.html`, `<!doctype html><meta charset="utf-8"><style>${CSS_BASE(fonte)}body{height:${filme.faixa.height}px;display:grid;place-items:center;text-align:center;font-weight:500;font-size:${filme.faixa.letra}px;line-height:1.24;letter-spacing:-.012em;text-wrap:balance;padding:0 ${filme.faixa.margem}px}</style><p></p>`)
    await pagina.goto(pathToFileURL(`${arquivo}.html`).href)
    await pagina.evaluate(async (t) => { document.querySelector('p').textContent = t; await document.fonts.ready }, texto)
    const sobra = await pagina.evaluate(() => document.querySelector('p').getBoundingClientRect().height)
    if (sobra > filme.faixa.height) throw new Error(`legenda não cabe na faixa: "${texto}"`)
    await pagina.screenshot({ path: `${arquivo}.png`, omitBackground: true })
    entradas.push(`${arquivo}.png`)
  }
  await pagina.close()
  const filtros = lista.map(({ de, ate }, i) => `[${i ? `v${i}` : '0:v'}][${i + 1}:v]overlay=0:${filme.faixa.y}:enable='between(t,${de.toFixed(3)},${ate.toFixed(3)})'[v${i + 1}]`).join(';')
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, ...entradas.flatMap((arquivo) => ['-i', arquivo]), '-filter_complex', filtros, '-map', `[v${lista.length}]`,
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', destino])
}

async function principal() {
  const { FILMES, FONTE } = require('./filmes.cjs')
  const args = process.argv.slice(2)
  if (args[0] === '--roteiro') return console.log(roteiro(FILMES.find(({ nome }) => nome === 'demonstracao')))
  const { chromium } = require('playwright-core')
  const [cenas, saida] = args.slice(0, 2).map((p) => path.resolve(p))
  const so = args.includes('--so') ? args[args.indexOf('--so') + 1].split(',') : null
  // As cenas em inglês servem às animações, que não têm texto por cima; os outros filmes têm cartela em português.
  const sufixo = args.includes('--idioma') && args[args.indexOf('--idioma') + 1] === 'en' ? '-en' : ''
  fs.mkdirSync(saida, { recursive: true })
  const quadros = fs.mkdtempSync(path.join(os.tmpdir(), 'midia-'))
  const navegador = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : 'chrome' })
  const contexto = { cenas, saida, navegador, quadros, fonte: FONTE }
  try {
    for (const filme of FILMES) {
      if (so && !so.includes(filme.nome)) continue
      const inicio = Date.now()
      const video = await montar(filme, contexto)
      if (filme.animacao) {
        paraWebp(video, path.join(saida, `${filme.nome}${sufixo}.webp`), filme.animacao)
        paraGif(video, path.join(saida, `${filme.nome}${sufixo}.gif`), filme.animacao)
      }
      if (filme.web) {
        // Versão leve para o topo de uma página, com a foto que aparece antes de o vídeo carregar.
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, '-vf', 'scale=1280:-2:flags=lanczos', '-c:v', 'libx264', '-preset', 'slow', '-crf', '25', '-movflags', '+faststart', path.join(saida, `${filme.nome}-720p.mp4`)])
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', video, '-frames:v', '1', '-q:v', '3', path.join(saida, `${filme.nome}-poster.jpg`)])
      }
      if (filme.faixa) {
        for (const lingua of ['pt', 'en']) {
          const lista = falas(filme, lingua)
          fs.writeFileSync(path.join(saida, `${filme.nome}.${lingua}.srt`), srt(lista))
          // O que a cartela já mostra na mesma língua não se repete na faixa de baixo.
          await legendar(video, path.join(saida, `${filme.nome}-legenda-${lingua}.mp4`), lista.filter(({ naTela }) => !naTela), filme, contexto)
        }
        const voz = args.includes('--voz') && args[args.indexOf('--voz') + 1]
        const nomes = ['', '-legenda-pt', '-legenda-en'].map((nome) => path.join(saida, `${filme.nome}${nome}`))
        if (voz) narrar(nomes.map((nome) => [`${nome}.mp4`, `${nome}-narrada.mp4`]), voz, falas(filme, 'pt'), duracao(filme))
      }
      console.log(`[midia] ${filme.nome}: ${duracao(filme).toFixed(1)} s de filme em ${Math.round((Date.now() - inicio) / 1000)} s`)
    }
  } finally {
    await navegador.close()
    await fs.promises.rm(quadros, { recursive: true, force: true })
  }
}

module.exports = { camadas, camera, duracao, enquadrar, falas, instanteDaCena, paraWebp, roteiro, srt }

if (require.main === module) principal().catch((erro) => { console.error(erro); process.exitCode = 1 })
