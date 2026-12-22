'use strict'

/**
 * Palco das gravações de divulgação: sobe o app real num perfil isolado (`felixo devtools`), com a CLI e o Openia
 * roteirizados do smoke, e grava a tela em câmera lenta.
 *
 * O runner desenha a tela em 4K por software, longe dos 30 quadros por segundo. Por isso o relógio da página
 * (rAF, timers e animações CSS) anda `ritmo` vezes mais devagar durante a tomada, e o vídeo é acelerado de volta.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawn, execFileSync } = require('node:child_process')
const { readState, connect } = require('../../electron/cli/felixo-devtools.cjs')

const APP_DIR = path.resolve(__dirname, '..', '..')
const FELIXO_CLI = path.join(APP_DIR, 'electron', 'cli', 'felixo.cjs')
/** Tamanho do app em px de CSS; a tela virtual tem o dobro (GDK_SCALE=2). */
const TELA = { width: 1600, height: 900 }
const ESCALA = 2
const QUADROS = 30

const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const suave = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2)

function felixo(args, opcoes = {}) {
  return execFileSync(process.execPath, [FELIXO_CLI, ...args], { cwd: APP_DIR, encoding: 'utf8', ...opcoes })
}

/** Roda na página antes do app: relógio com ritmo ajustável e a seta do mouse (o xvfb não desenha a do Playwright). */
function prepararPagina(preferencias) {
  // Só na primeira carga de cada chave: a cena pode trocar o estilo pela tela e recarregar.
  for (const [chave, valor] of Object.entries(preferencias)) if (localStorage.getItem(chave) === null) localStorage.setItem(chave, valor)
  const real = performance.now.bind(performance)
  let ritmo = 1
  let marcaReal = real()
  let marcaVirtual = marcaReal
  const virtual = (instante) => marcaVirtual + (instante - marcaReal) / ritmo
  performance.now = () => virtual(real())
  const raf = window.requestAnimationFrame.bind(window)
  window.requestAnimationFrame = (fn) => raf((instante) => fn(virtual(instante)))
  for (const nome of ['setTimeout', 'setInterval']) {
    const original = window[nome].bind(window)
    window[nome] = (fn, ms = 0, ...args) => original(fn, ms * ritmo, ...args)
  }
  // Em câmera lenta o mouse para tempo bastante para toda dica de `title` abrir por cima da cena.
  document.addEventListener('mouseover', (evento) => { for (const el of evento.composedPath()) el.removeAttribute?.('title') }, true)
  window.__palco = {
    ritmo(valor) {
      const agora = real()
      marcaVirtual = virtual(agora)
      marcaReal = agora
      ritmo = valor
    },
    seta(x, y, visivel = true, apertada = false) {
      let seta = document.getElementById('palco-seta')
      if (!seta) {
        seta = document.createElement('div')
        seta.id = 'palco-seta'
        seta.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:26px;height:26px;transform-origin:4px 3px'
        seta.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26"><path d="M4 2.5 19.5 13l-7 1.2L9 20.8Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>'
      }
      // Um <dialog> modal fica acima de tudo: a seta entra dentro do que estiver aberto por último.
      const casa = [...document.querySelectorAll('dialog[open]')].pop() ?? document.body
      if (seta.parentElement !== casa) casa.appendChild(seta)
      seta.style.opacity = visivel ? 1 : 0
      seta.style.transform = `translate(${x - 4}px, ${y - 3}px) scale(${apertada ? 0.84 : 1})`
    },
  }
}

/** Abre o app no perfil isolado e devolve o palco pronto para as cenas. */
async function abrirPalco({ env = {}, preferencias = {}, ritmo = 6, saida }) {
  Object.assign(process.env, {
    FELIXO_DEVTOOLS_MOCK_PTY: '0',
    FELIXO_DEVTOOLS_FAKE_CLI_PTY: '1',
    FELIXO_AUTO_INSTALL_CLIS: '0',
    GDK_SCALE: String(ESCALA),
    ...env,
  })
  fs.mkdirSync(saida, { recursive: true })
  felixo(['devtools', 'launch', '--visible', '--timeout', '90000'])
  const estado = readState()
  const principal = (expressao) => felixo(['devtools', 'main', expressao])
  principal(`mainWindow.setMenuBarVisibility(false), mainWindow.setBounds({ x: 0, y: 0, width: ${TELA.width}, height: ${TELA.height} })`)
  const { browser, page } = await connect(estado)
  await page.addInitScript(prepararPagina, preferencias)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Animation.enable')

  let mouse = { x: TELA.width / 2, y: TELA.height * 0.62 }
  let ritmoAtual = 1
  const seta = (x, y, visivel, apertada) => page.evaluate((args) => window.__palco.seta(...args), [x, y, visivel, apertada])

  const palco = {
    page,
    estado,
    principal,
    /** Pausa em tempo de vídeo. */
    espera: (ms) => pausa(ms * ritmoAtual),
    async mudarRitmo(valor) {
      ritmoAtual = valor
      await page.evaluate((r) => window.__palco.ritmo(r), valor)
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 1 / valor })
    },
    async recarregar() {
      await page.reload()
      await page.waitForFunction(() => document.querySelector('[data-felixo-hydrated="true"]') !== null, null, { timeout: 180_000 })
      await pausa(1500)
    },
    async foto(nome) {
      // Da tela, e não por page.screenshot: ela remede o <webview> e a Página Web sai torta.
      const arquivo = path.join(saida, `${nome}.png`)
      mouse = { x: TELA.width * 0.62, y: TELA.height - 40 }
      await page.mouse.move(mouse.x, mouse.y)
      await palco.esconderSeta()
      await pausa(400)
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0', '-video_size', `${TELA.width * ESCALA}x${TELA.height * ESCALA}`, '-i', process.env.DISPLAY, '-frames:v', '1', arquivo])
      return arquivo
    },
    /** Leva o mouse até o ponto numa curva suave, no tempo do vídeo. */
    async mover(x, y, ms = 700) {
      const origem = mouse
      const passos = Math.max(1, Math.round((ms / 1000) * QUADROS))
      for (let i = 1; i <= passos; i += 1) {
        const inicio = Date.now()
        const t = suave(i / passos)
        mouse = { x: origem.x + (x - origem.x) * t, y: origem.y + (y - origem.y) * t }
        await page.mouse.move(mouse.x, mouse.y)
        await seta(mouse.x, mouse.y, true, false)
        await pausa(Math.max(0, (ritmoAtual * 1000) / QUADROS - (Date.now() - inicio)))
      }
    },
    async esconderSeta() {
      await seta(mouse.x, mouse.y, false, false)
    },
    /** Centro do primeiro elemento visível que casa com o seletor e, se vier, com o texto. */
    async achar(seletor, texto = null, prazo = 30_000) {
      const limite = Date.now() + prazo
      while (Date.now() < limite) {
        const ponto = await page.evaluate(([sel, fonte]) => {
          const regex = fonte && new RegExp(fonte)
          for (const el of document.querySelectorAll(sel)) {
            const nomes = [el.getAttribute('aria-label'), el.textContent?.trim(), el.title]
            const caixa = el.getBoundingClientRect()
            if (caixa.width && caixa.height && !el.disabled && (!regex || nomes.some((nome) => nome && regex.test(nome)))) {
              return { x: caixa.x + caixa.width / 2, y: caixa.y + caixa.height / 2, caixa: { x: caixa.x, y: caixa.y, width: caixa.width, height: caixa.height } }
            }
          }
          return null
        }, [seletor, texto?.source ?? null])
        if (ponto) return ponto
        await pausa(200)
      }
      throw new Error(`[midia] não achei ${seletor} ${texto ?? ''}`)
    },
    /** Clique de preparação, fora de quadro: vale mesmo com o elemento fora da área visível. */
    async acionar(seletor, texto = null) {
      await palco.achar(seletor, texto)
      await page.evaluate(([sel, fonte]) => {
        const regex = fonte && new RegExp(fonte)
        ;[...document.querySelectorAll(sel)].find((el) => !el.disabled && (!regex || [el.getAttribute('aria-label'), el.textContent?.trim(), el.title].some((nome) => nome && regex.test(nome)))).click()
      }, [seletor, texto?.source ?? null])
      await pausa(500)
    },
    /** Vai até o elemento e clica nele como uma pessoa. */
    async clicar(seletor, texto = null, ms = 700) {
      const { x, y } = await palco.achar(seletor, texto)
      await palco.mover(x, y, ms)
      await palco.espera(90)
      await seta(x, y, true, true)
      await page.mouse.down()
      await palco.espera(80)
      await page.mouse.up()
      await seta(x, y, true, false)
      await palco.espera(120)
    },
    async arrastar(de, ate, ms = 700) {
      await palco.mover(de.x, de.y, 500)
      await page.mouse.down()
      await palco.mover(ate.x, ate.y, ms)
      await page.mouse.up()
      await palco.espera(150)
    },
    async digitar(texto, msPorLetra = 38) {
      for (const letra of texto) {
        await page.keyboard.insertText(letra)
        await palco.espera(msPorLetra)
      }
    },
    /** Toca no bloco uma gravação sintética da pasta FELIXO_DEVTOOLS_TERMINAL_RECORDINGS. */
    async tocarNoTerminal(bloco, gravacao) {
      const resposta = await page.evaluate((params) => window.felixo.pty.write(params), { sessionId: `canvas:${bloco}`, data: `__felixo_smoke_gravacao_${gravacao}__\r` })
      if (resposta?.ok === false) throw new Error(`[midia] terminal ${bloco}: ${resposta.message}`)
    },
    /** Grava `acao` em câmera lenta e devolve o vídeo já no tempo certo. */
    async gravar(nome, acao) {
      const arquivo = path.join(saida, `${nome}.mp4`)
      await palco.mudarRitmo(ritmo)
      const ffmpeg = spawn('ffmpeg', [
        '-y', '-loglevel', 'error', '-f', 'x11grab', '-draw_mouse', '0', '-framerate', String(QUADROS / ritmo),
        '-video_size', `${TELA.width * ESCALA}x${TELA.height * ESCALA}`, '-i', process.env.DISPLAY,
        '-vf', `setpts=PTS/${ritmo}`, '-r', String(QUADROS), '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10', '-pix_fmt', 'yuv420p', arquivo,
      ], { stdio: ['pipe', 'inherit', 'inherit'] })
      const fim = new Promise((resolve) => ffmpeg.once('exit', resolve))
      await pausa(600)
      try {
        await acao(palco)
      } finally {
        ffmpeg.stdin.write('q')
        await fim
        await palco.mudarRitmo(1)
      }
      return arquivo
    },
    async fechar() {
      await browser.close().catch(() => {})
      felixo(['devtools', 'quit'])
    },
  }
  await palco.recarregar()
  return palco
}

module.exports = { APP_DIR, ESCALA, QUADROS, TELA, abrirPalco, felixo, pausa, suave }
