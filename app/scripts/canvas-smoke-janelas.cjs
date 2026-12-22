'use strict'

/**
 * Sessão L do smoke do canvas: as janelas destacadas no app de verdade. Os
 * testes unitários usam janelas falsas, e os quatro defeitos de 27/11/2026 só
 * apareceram assim:
 *
 * - saída atrasada com a principal minimizada (o xterm seguia desenhando pelo
 *   quadro de animação dela);
 * - queda do app ao fechar uma janela com o xterm dentro;
 * - menu de link do terminal destacado abrindo na principal;
 * - janela vazia depois de recarregar a interface.
 *
 * O terminal sai para uma janela, recebe digitação lá e volta pelo X, pelo
 * botão da gaveta, pelo botão da janela e com a gaveta fechada; depois a
 * interface recarrega com o terminal e uma Página Web destacados. Por fim a
 * Página Web vai para uma janela e volta levando o histórico, a rolagem e o
 * que foi preenchido.
 *
 * Que o `pty:kill` não é chamado sai de cada digitação: o eco tem de chegar com
 * todas as marcas anteriores na tela. Um PTY encerrado não responde, e um novo
 * não teria o histórico.
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo, com a CLI
 * roteirizada no processo principal (`FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`).
 */

const http = require('node:http')
const { esperarAte } = require('./canvas-smoke-wait.cjs')

const TERMINAL_ID = 'janelas-terminal'
const WEBPAGE_ID = 'janelas-webpage'
const PTY_ID = `canvas:${TERMINAL_ID}`
const DRAWER = '[data-canvas-terminal-drawer]'
const MENU = '[data-felixo-link-chooser]'
const LINK = 'https://example.com/janela-destacada'

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:janelas] ${passo}: ${mensagem}${extra}`)
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   timeoutMs: number,
 *   log?: (message: string) => void,
 * }} deps
 */
function criarSessaoDeJanelas(deps) {
  const { page, checarMontagem } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:janelas] ${message}`))
  const contexto = page.context()
  /** Tudo o que foi digitado: tem de continuar na tela até o fim. */
  const marcas = []

  const auxiliares = () => contexto.pages().filter((item) => item !== page && !item.isClosed() && item.url() === 'about:blank')
  const telaDe = (alvo) => alvo.evaluate(() =>
    [...document.querySelectorAll('.xterm-rows')].map((rows) => rows.textContent).join('\n').replace(/\u00a0/g, ' '))
  const quantos = (alvo, seletor) => alvo.locator(seletor).count()

  async function esperar(passo, descricao, check) {
    if (!(await esperarAte(check, { timeoutMs: timeout }))) falhar(passo, `${descricao} não aconteceu em ${timeout} ms`)
  }

  /** A janela auxiliar que tem `seletor`. */
  async function janelaCom(passo, seletor) {
    let achada
    await esperar(passo, `a janela com ${seletor}`, async () => {
      for (const item of auxiliares()) {
        if (await quantos(item, seletor)) achada = item
      }
      return Boolean(achada)
    })
    return achada
  }

  async function exigirHistorico(passo, alvo) {
    let tela = ''
    const completo = await esperarAte(async () => {
      tela = await telaDe(alvo)
      return marcas.every((marca) => tela.includes(marca))
    }, { timeoutMs: timeout })
    if (completo) return
    // Sem quadros o xterm não redesenha: o número separa "a janela não desenhou" de "o app perdeu a saída".
    const desenho = await alvo.evaluate(() => new Promise((resolve) => {
      let quadrosEm1s = 0
      const fim = performance.now() + 1000
      const contar = () => {
        quadrosEm1s += 1
        if (performance.now() < fim) requestAnimationFrame(contar)
      }
      requestAnimationFrame(contar)
      setTimeout(() => resolve({ visibilidade: document.visibilityState, quadrosEm1s }), 1100)
    }))
    // Linha a linha: o texto corrido esconde onde a tela quebrou.
    const linhas = await alvo.evaluate(() => [...document.querySelectorAll('.xterm-rows > div')]
      .map((linha) => linha.textContent.replace(/\u00a0/g, ' ').trimEnd()))
    while (linhas.length && !linhas.at(-1)) linhas.pop()
    falhar(passo, 'o terminal não tem o eco com o histórico inteiro', { marcas, ...desenho, linhas: linhas.slice(-20) })
  }

  async function digitar(passo, alvo, texto) {
    await alvo.locator('.xterm-helper-textarea').focus()
    await alvo.keyboard.type(texto)
    await alvo.keyboard.press('Enter')
    marcas.push(texto)
    await exigirHistorico(passo, alvo)
  }

  async function abrirGaveta(passo) {
    await page.locator(`[data-terminal-expand-trigger="${TERMINAL_ID}"]`).first().focus()
    await page.keyboard.press('Enter')
    await esperar(passo, 'a gaveta abrir com o terminal', async () => (await quantos(page, `${DRAWER} .xterm`)) === 1)
  }

  async function destacar(passo) {
    await page.locator('[data-felixo-header-menu="painel"]').click()
    await page.getByRole('menuitem', { name: /Abrir em outra janela/ }).click()
    const janela = await janelaCom(passo, '.xterm')
    await esperar(passo, 'a gaveta avisar que o terminal saiu', () => page.getByText('Este terminal está em outra janela.').isVisible())
    return janela
  }

  /** O mesmo caminho do X: a janela fecha por ela, sem passar pelo botão de voltar. */
  const fecharPeloX = (janela) => janela.evaluate(() => void setTimeout(() => window.close(), 0))

  async function esperarFechar(passo, janela) {
    await esperar(passo, 'a janela fechar', () => janela.isClosed())
  }

  async function voltou(passo, janela) {
    await esperarFechar(passo, janela)
    await esperar(passo, 'o terminal voltar à gaveta', async () => (await quantos(page, `${DRAWER} .xterm`)) === 1)
  }

  /**
   * Principal minimizada não gera quadro de animação. Prender o rAF dela imita
   * isso sem depender de janela na tela (o runner não tem): se o xterm destacado
   * ainda desenhar pelo relógio da principal, o eco não aparece.
   */
  async function semQuadrosNaPrincipal(acao) {
    await page.evaluate(() => {
      const original = window.requestAnimationFrame.bind(window)
      const presos = []
      window.requestAnimationFrame = (callback) => presos.push(callback)
      window.__soltarQuadros = () => {
        window.requestAnimationFrame = original
        presos.splice(0).forEach((callback) => original(callback))
      }
    })
    try {
      await acao()
    } finally {
      await page.evaluate(() => window.__soltarQuadros())
    }
  }

  async function menuDeLinkNaJanela(passo, janela) {
    await digitar(passo, janela, LINK)
    const linha = await janela.locator('.xterm-rows > div', { hasText: LINK }).first().boundingBox()
    if (!linha) falhar(passo, 'a linha do link não tem posição na janela')
    const ponto = { x: linha.x + 60, y: linha.y + linha.height / 2 }
    // O xterm só procura link quando o ponteiro muda de célula.
    await janela.mouse.move(ponto.x - 20, ponto.y)
    await janela.mouse.move(ponto.x, ponto.y)
    await esperar(passo, 'a dica do link na janela', async () =>
      (await janela.locator('.xterm').getAttribute('title'))?.includes('escolher onde abrir'))
    await janela.mouse.click(ponto.x, ponto.y, { button: 'right' })
    await esperar(passo, 'o menu do link abrir na janela do terminal', async () => (await quantos(janela, MENU)) === 1)
    if (await quantos(page, MENU)) falhar(passo, 'o menu do link também abriu na principal')
    // O menu só recebe o foco um quadro depois de abrir: antes disso o Esc vai para o terminal.
    await esperar(passo, 'o foco entrar no menu', () =>
      janela.evaluate((seletor) => Boolean(document.querySelector(seletor)?.contains(document.activeElement)), MENU))
    await janela.keyboard.press('Escape')
    await esperar(passo, 'o menu fechar', async () => (await quantos(janela, MENU)) === 0)
  }

  async function prepararCanvas(passo, url) {
    const result = await page.evaluate(async (nodes) => {
      const cleared = await window.felixo.canvas.clear()
      if (!cleared?.ok) return { ok: false, message: cleared?.message }
      for (const node of nodes) {
        const saved = await window.felixo.canvas.save(node)
        if (!saved?.ok) return { ok: false, message: saved?.message }
      }
      return { ok: true }
    }, [
      {
        id: TERMINAL_ID,
        type: 'terminal',
        position: { x: 0, y: 0 },
        width: 520,
        height: 360,
        // `launcher`: um agente relido do disco receberia `/resume`, e o app reenvia o Enter enquanto
        // vê "❯ /resume" na tela (a CLI roteirizada deixa no histórico), no meio do que se digita aqui.
        data: { label: 'Terminal das janelas', command: 'claude', args: [], cwd: '', launchMode: 'launcher' },
      },
      {
        id: WEBPAGE_ID,
        type: 'webpage',
        position: { x: 600, y: 0 },
        width: 560,
        height: 420,
        data: { label: 'Página das janelas', url },
      },
    ])
    if (!result.ok) falhar(passo, 'o canvas não foi gravado', result)
    await page.reload()
    await checarMontagem(page)
    await esperar(passo, 'os dois blocos montarem', async () => (await quantos(page, '.react-flow__node')) === 2)
  }

  async function destacarEVoltar() {
    let passo = 'L1 destacar e digitar'
    await abrirGaveta(passo)
    // O que se digita antes de a CLI abrir se perde.
    await esperar(passo, 'a CLI roteirizada abrir', async () => (await telaDe(page)).includes('Nenhum processo externo'))
    await digitar(passo, page, 'na-gaveta')
    let janela = await destacar(passo)
    await digitar(passo, janela, 'na-janela')

    passo = 'L2 principal sem quadros (minimizada)'
    await semQuadrosNaPrincipal(() => digitar(passo, janela, 'principal-parada'))

    passo = 'L3 menu de link na janela'
    await menuDeLinkNaJanela(passo, janela)

    passo = 'L4 voltar pelo X'
    await fecharPeloX(janela)
    await voltou(passo, janela)
    await digitar(passo, page, 'depois-do-x')

    passo = 'L5 voltar pelo botão da gaveta'
    janela = await destacar(passo)
    await page.getByRole('button', { name: 'Trazer o terminal de volta' }).click()
    await voltou(passo, janela)
    await digitar(passo, page, 'depois-do-botao-da-gaveta')

    passo = 'L6 voltar pelo botão da janela'
    janela = await destacar(passo)
    // A janela fecha no próprio clique: o Playwright não pode esperar nada dela depois.
    await janela.getByRole('button', { name: 'Voltar ao canvas' }).dispatchEvent('click').catch(() => {})
    await voltou(passo, janela)
    await digitar(passo, page, 'depois-do-botao-da-janela')

    passo = 'L7 fechar a gaveta'
    janela = await destacar(passo)
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    await esperar(passo, 'a gaveta fechar', async () => (await quantos(page, DRAWER)) === 0)
    await digitar(passo, janela, 'com-a-gaveta-fechada')
    // Sem painel esperando, o xterm precisa sair da janela antes de ela morrer; a saída que chega
    // depois, com ele solto, é o que derrubava o app. Só dá para ver agora, porque reabrir a gaveta o
    // traz de qualquer jeito: a principal guarda o elemento enquanto ele ainda está na janela.
    const achou = await page.evaluate((nome) => {
      window.__xtermSolto = window.open('', nome).document.querySelector('.xterm')
      return Boolean(window.__xtermSolto)
    }, `felixo-aux-t-${TERMINAL_ID}`)
    if (!achou) falhar(passo, 'o xterm não está na janela do terminal')
    await fecharPeloX(janela)
    await esperarFechar(passo, janela)
    if (!(await page.evaluate(() => window.__xtermSolto.ownerDocument === document))) {
      falhar(passo, 'o xterm ficou no documento da janela que fechou')
    }
    const escrito = await page.evaluate((sessionId) =>
      window.felixo.pty.write({ sessionId, data: 'com-o-terminal-solto\r' }), PTY_ID)
    if (escrito?.delivered !== true) falhar(passo, 'o PTY não recebeu a escrita com o terminal solto', escrito)
    marcas.push('com-o-terminal-solto')
    await abrirGaveta(passo)
    await exigirHistorico(passo, page)
  }

  async function recarregarComJanelas(url) {
    const passo = 'L8 recarregar com as janelas abertas'
    let terminal = await destacar(passo)
    // Mudar a Página Web de janela pergunta antes; o "tem certeza?" pode sair em qualquer janela.
    contexto.once('dialog', (dialog) => void dialog.accept())
    // Pelo conteúdo, e não por um pedido ao servidor: a página que volta com o histórico pode vir do cache.
    const paginaCarregada = async (janela) =>
      (await naPagina(janela, 'location.href + document.body.innerText'))?.startsWith(`${url}local`) === true
    await page.locator(`.react-flow__node[data-id="${WEBPAGE_ID}"] [data-felixo-abrir-em-janela]`).dispatchEvent('click')
    let pagina = await janelaCom(passo, 'webview')
    await esperar(passo, 'a Página Web carregar na janela', () => paginaCarregada(pagina))

    const antigas = [terminal, pagina]
    await page.reload()
    await checarMontagem(page)
    await esperar(passo, 'as janelas antigas fecharem', () => antigas.every((janela) => janela.isClosed()))
    await esperar(passo, 'a gaveta voltar aberta', async () => (await quantos(page, DRAWER)) === 1)
    terminal = await janelaCom(passo, '.xterm')
    pagina = await janelaCom(passo, 'webview')
    await esperar(passo, 'só as duas janelas reabrirem', () => auxiliares().length === 2)
    await exigirHistorico(passo, terminal)
    await digitar(passo, terminal, 'depois-de-recarregar')
    await esperar(passo, 'a Página Web carregar na janela reaberta', () => paginaCarregada(pagina))

    await fecharPeloX(pagina)
    await esperarFechar(passo, pagina)
    await esperar(passo, 'a Página Web voltar ao bloco', async () =>
      (await quantos(page, `.react-flow__node[data-id="${WEBPAGE_ID}"] webview`)) === 1)
    await fecharPeloX(terminal)
    await voltou(passo, terminal)
    await digitar(passo, page, 'no-fim')
  }

  /** O que a pessoa vê na Página Web de `alvo`; `null` enquanto o guest não responde. */
  const naPagina = (alvo, codigo) => alvo.locator('webview').first()
    .evaluate((guest, script) => guest.executeJavaScript(script), codigo)
    .catch(() => null)

  async function exigirPagina(passo, alvo, campo) {
    let visto
    const mantida = await esperarAte(async () => {
      visto = await naPagina(alvo, '({ caminho: location.pathname, rolagem: Math.round(scrollY), campo: document.getElementById("campo")?.value })')
      const voltar = await alvo.locator('webview').first().evaluate((guest) => guest.canGoBack()).catch(() => false)
      return visto?.caminho === '/segunda' && visto.rolagem === 800 && visto.campo === campo && voltar
    }, { timeoutMs: timeout })
    if (!mantida) falhar(passo, 'a página não veio como estava (histórico, rolagem e campo)', visto)
  }

  async function preencher(alvo, texto) {
    await naPagina(alvo, 'document.getElementById("campo").focus({ preventScroll: true }); document.getElementById("campo").select()')
    await alvo.locator('webview').first().evaluate((guest, valor) => guest.insertText(valor), texto)
    // Depois de digitar, porque digitar rola até o campo.
    await naPagina(alvo, 'scrollTo(0, 800)')
    // O Chromium grava o estado no histórico com até 1 s de atraso na página visível e 5 s na escondida,
    // que é como as janelas do smoke estão.
    await page.waitForTimeout(6_000)
  }

  async function moverComAPagina(url) {
    const passo = 'L9 mover a Página Web como estava'
    const bloco = page.locator(`.react-flow__node[data-id="${WEBPAGE_ID}"]`)
    await esperar(passo, 'a Página Web carregar no bloco', async () => (await naPagina(bloco, 'document.readyState')) === 'complete')
    await bloco.locator('webview').evaluate((guest, destino) => guest.loadURL(destino), `${url}segunda`)
    await preencher(bloco, 'no-bloco')
    if ((await naPagina(bloco, 'document.getElementById("campo").value')) !== 'no-bloco') falhar(passo, 'o campo não recebeu o texto antes de mover')

    contexto.once('dialog', (dialog) => void dialog.accept())
    await bloco.locator('[data-felixo-abrir-em-janela]').dispatchEvent('click')
    const janela = await janelaCom(passo, 'webview')
    await exigirPagina(passo, janela, 'no-bloco')

    await preencher(janela, 'na-janela')
    await fecharPeloX(janela)
    await esperarFechar(passo, janela)
    await exigirPagina(passo, bloco, 'na-janela')
  }

  async function executar() {
    const servidor = http.createServer((request, response) => {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end('<!doctype html><meta charset="utf-8"><title>Página das janelas</title><p>local</p><input id="campo"><div style="height:3000px"></div>')
    })
    await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve))
    const url = `http://127.0.0.1:${servidor.address().port}/`
    try {
      await prepararCanvas('L0 preparar', url)
      await destacarEVoltar()
      await recarregarComJanelas(url)
      await moverComAPagina(url)
      log(`terminal destacado, devolvido por quatro caminhos e recarregado (${marcas.length} ecos no mesmo PTY); Página Web movida como estava`)
    } finally {
      servidor.close()
      servidor.closeAllConnections()
    }
  }

  return { executar }
}

module.exports = { criarSessaoDeJanelas }
