'use strict'

/**
 * Sessão D do smoke do canvas: a escolha de destino dos links, de ponta a
 * ponta, no app de verdade.
 *
 * Nenhum link abre direto. O gesto de cada superfície abre o menu único
 * (`[data-felixo-link-chooser]`), que mostra o destino e pergunta: navegador,
 * Página Web ou copiar. A sessão prova isso com mouse, teclado, clique
 * direito, toque e streaming em cada superfície:
 *
 * - nota em Markdown;
 * - terminal com a CLI roteirizada do processo principal, com URL em texto,
 *   hyperlink OSC 8 e saída em streaming;
 * - bloco Página Web, com uma página servida por este processo em 127.0.0.1;
 * - pedido de agente (`abrir-pagina`) com o cartão de confirmação, no canvas e
 *   na tela do chat;
 * - pergunta de agente (`perguntar`) que chega com o menu aberto: o menu fecha
 *   e o foco e o Esc ficam com a pergunta;
 * - `felixo browser capture`/`read` de verdade sobre o bloco Página Web;
 * - `felixo browser click`/`type`/`key` num formulário: sessão curta e campo sensível.
 *
 * Nada sai da máquina: `window.open` e a área de transferência são trocados
 * por gravadores dentro da página, e o botão do cartão que abriria o
 * navegador do sistema não é clicado (o processo principal tem teste
 * unitário próprio). Todo endereço que vira bloco Página Web no teste é da
 * página local; os de `example.com` só aparecem no menu, que fecha sem abrir.
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo, com
 * `FELIXO_DEVTOOLS_MOCK_PTY=0` (xterm e store reais) e
 * `FELIXO_DEVTOOLS_FAKE_CLI_PTY=1` (nenhuma CLI real roda).
 */

const { execFile } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

const NOTE_ID = 'links-note'
const NOTE_TITLE = 'Nota de links'
const TERMINAL_ID = 'links-terminal'
const TERMINAL_TITLE = 'Terminal de links'
const WEBPAGE_ID = 'links-webpage'
/** O mesmo texto do `<title>` da página local: o bloco adota o título da página. */
const WEBPAGE_TITLE = 'Página do smoke'
const MENU = '[data-felixo-link-chooser]'
const TERMINAL_URL = 'https://example.com/terminal'
const OSC8_DESTINATION = 'https://example.com/destino-real'
const INSIDE_PAGE_URL = 'https://example.com/de-dentro'
/** Modificador do "clique para abrir link" de cada sistema. */
const LINK_MODIFIER = process.platform === 'darwin' ? 'Meta' : 'Control'
// Sem emulação de viewport, ao contrário da sessão C: o `<webview>` é outro
// processo, e com a página emulada num tamanho diferente da janela de verdade
// o clique direito dentro dele caía no bloco (menu de cor) em vez da página.

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:links] ${passo}: ${mensagem}${extra}`)
}

function exigir(condicao, passo, mensagem, detalhe) {
  if (!condicao) falhar(passo, mensagem, detalhe)
}

const PAGE_MAILTO = 'mailto:contato@example.com?cc=copia@example.com'

/**
 * A página que o bloco Página Web carrega: três faixas, cada uma um link que
 * ocupa um terço da tela. Web em cima, `javascript:` no meio (o Chromium o
 * entrega ao menu como `about:blank#blocked`) e e-mail com cópia embaixo.
 */
function paginaLocal() {
  return `<!doctype html><meta charset="utf-8"><title>${WEBPAGE_TITLE}</title>
<style>html,body{margin:0;height:100%}a{position:fixed;left:0;right:0;display:grid;place-items:center;font:20px sans-serif}
#web{top:0;height:33%;background:#f00}#script{top:33%;height:34%}#email{top:67%;bottom:0;background:#00f}
input{position:fixed;right:0;bottom:0;width:60px}
#listras{position:fixed;left:40px;top:4px;width:40px;height:12px;pointer-events:none;background:repeating-linear-gradient(90deg,#000 0 2px,#fff 2px 4px)}</style>
<a id="web" href="${INSIDE_PAGE_URL}">link de dentro da página</a>
<a id="script" href="javascript:void(0)">link de script</a>
<a id="email" href="${PAGE_MAILTO}">e-mail com cópia</a>
<input type="password" name="senha" value="valor-que-nao-sai">
<div id="listras"></div>`
}

/**
 * O formulário em que o agente clica e digita: um campo no topo, um no meio e um no canto de baixo (se a
 * página encolher ou o clique vier em outra escala, ele erra). O cartão só é reconhecido pelo <label>.
 * Mesmo <title> da outra página: a Busca acha o bloco por ele.
 */
function paginaDoFormulario() {
  return `<!doctype html><meta charset="utf-8"><title>${WEBPAGE_TITLE}</title>
<style>html,body{margin:0;height:100%}input{position:fixed;box-sizing:border-box;width:120px;height:22px;margin:0}
#nome{left:12px;top:12px}#senha{left:calc(50% - 60px);top:calc(50% - 11px)}#cartao{right:4px;bottom:4px}
label{position:fixed;left:-999px}</style>
<input id="nome" aria-label="Nome">
<input id="senha" type="password" aria-label="Senha">
<label for="cartao">Número do cartão</label><input id="cartao">
<script>window.toques=[];addEventListener('mousedown',(e)=>window.toques.push([e.target.id,e.clientX,e.clientY]),true)</script>`
}

/** Sobe o servidor da página local numa porta livre de 127.0.0.1. */
async function subirPaginaLocal() {
  const server = http.createServer((request, response) => {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
    response.end(request.url === '/formulario' ? paginaDoFormulario() : paginaLocal())
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    url: `http://127.0.0.1:${port}/`,
    fechar: () =>
      new Promise((resolve) => {
        server.close(resolve)
        // O webview do app ainda segura conexões com a página (keep-alive,
        // pré-conexão do Chromium). Sem derrubá-las, o `close` espera o app
        // fechar, e o app só fecha depois disto: a sessão travava no fim.
        server.closeAllConnections()
      }),
  }
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   estadoDaSessao: () => { userData?: string, realProfile?: boolean } | null,
 *   timeoutMs: number,
 *   log?: (message: string) => void,
 * }} deps
 */
function criarSessaoDeLinks(deps) {
  const { page, checarMontagem, estadoDaSessao } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:links] ${message}`))
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  // Definidos quando a página local sobe (porta livre): é o que pode virar bloco.
  let DOCS_URL = ''
  let REQUEST_URL = ''

  async function esperar(passo, descricao, predicate, arg) {
    try {
      await page.waitForFunction(predicate, arg, { timeout })
    } catch (error) {
      falhar(passo, `${descricao} não aconteceu em ${timeout} ms (${error.message.split('\n')[0]})`)
    }
  }

  // --- gravadores: nada sai da máquina -------------------------------------

  /** Troca `window.open` e a área de transferência por gravadores na página. */
  async function instalarGravadores() {
    await page.evaluate(() => {
      // O `window.open` de verdade fica guardado para o único passo que o usa
      // (o aviso de falha): a instância abre links por um shell que sempre falha.
      window.__linksSmokeRealOpen = window.__linksSmokeRealOpen ?? window.open
      window.__linksSmoke = { opened: [], copied: [] }
      window.open = (url) => {
        window.__linksSmoke.opened.push(String(url))
        return null
      }
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__linksSmoke.copied.push(String(text))
          },
        },
      })
    })
  }

  const gravado = () => page.evaluate(() => ({ ...window.__linksSmoke }))
  async function limparGravadores() {
    await page.evaluate(() => {
      window.__linksSmoke.opened = []
      window.__linksSmoke.copied = []
    })
  }

  // --- menu ----------------------------------------------------------------

  /** O que o menu mostra: o resumo do destino e as escolhas, na ordem. */
  function lerMenu() {
    return page.evaluate((selector) => {
      const menu = document.querySelector(selector)
      if (!menu) return null
      const items = [...menu.querySelectorAll('[data-link-choice]')]
      const rect = menu.getBoundingClientRect()
      const list = menu.querySelector('[role="menu"]')
      const describedBy = list?.getAttribute('aria-describedby')
      return {
        summary: menu.querySelector('[id]')?.textContent ?? '',
        // O leitor de tela ouve o destino pelo aria-describedby da lista, e
        // cada escolha é um menuitem.
        described: describedBy ? document.getElementById(describedBy)?.textContent ?? '' : '',
        allMenuItems: items.every((item) => item.getAttribute('role') === 'menuitem'),
        choices: items.map((item) => item.getAttribute('data-link-choice')),
        labels: items.map((item) => item.textContent?.trim()),
        focusedChoice: document.activeElement?.getAttribute('data-link-choice') ?? null,
        rect: { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom },
        inViewport:
          rect.left >= 0 && rect.top >= 0 && rect.right <= window.innerWidth && rect.bottom <= window.innerHeight,
      }
    }, MENU)
  }

  async function esperarMenu(passo, descricao) {
    await esperar(passo, `${descricao}: o menu de destino abrir`, (selector) => {
      const menu = document.querySelector(selector)
      // Visível e com o primeiro item focado: o foco sai de quem abriu.
      return Boolean(menu) && getComputedStyle(menu).visibility !== 'hidden' &&
        menu.contains(document.activeElement)
    }, MENU)
    return lerMenu()
  }

  async function esperarMenuFechado(passo, descricao) {
    await esperar(passo, `${descricao}: o menu fechar`, (selector) => document.querySelector(selector) === null, MENU)
  }

  async function escolher(choice) {
    await page.locator(`${MENU} [data-link-choice="${choice}"]`).click()
  }

  /**
   * Blocos Página Web gravados. Pelo canvas persistido, não pelo DOM: o React
   * Flow tira da árvore o bloco que sai da tela quando a câmera centraliza o
   * novo, e a contagem pelo DOM não mudaria.
   */
  const contarPaginasWeb = () =>
    page.evaluate(async () => {
      const listed = await window.felixo.canvas.list()
      return (listed?.nodes ?? []).filter((node) => node.type === 'webpage').length
    })

  async function esperarPaginasWeb(passo, descricao, esperado) {
    const limite = Date.now() + timeout
    let atual = await contarPaginasWeb()
    while (atual !== esperado && Date.now() < limite) {
      await pausa(200)
      atual = await contarPaginasWeb()
    }
    exigir(atual === esperado, passo, `${descricao}: esperado ${esperado} blocos Página Web gravados`, { atual })
  }

  const idsPaginasWeb = () =>
    page.evaluate(async () => {
      const listed = await window.felixo.canvas.list()
      return (listed?.nodes ?? []).filter((node) => node.type === 'webpage').map((node) => node.id)
    })

  /** Posição do bloco no canvas gravado: coordenadas do canvas, não de tela. */
  const posicaoGravada = (id) =>
    page.evaluate(async (alvo) => {
      const listed = await window.felixo.canvas.list()
      return (listed?.nodes ?? []).find((node) => node.id === alvo)?.position
    }, id)

  // --- canvas --------------------------------------------------------------

  async function prepararCanvas(passo, paginaUrl) {
    const nodes = [
      {
        id: NOTE_ID,
        type: 'note',
        // Longe do terminal e da Página Web: o primeiro lugar livre ao lado da
        // nota é o da direita, e é onde o L3 faz o bloco novo nascer.
        position: { x: -600, y: -400 },
        width: 420,
        height: 220,
        data: {
          label: 'Nota de links',
          text: [
            `Docs: [documentação](${DOCS_URL})`,
            '',
            'Arquivo: [hosts](file:///etc/hosts)',
            '',
            'E-mail: [time](mailto:time@example.com?cc=copia@example.com)',
          ].join('\n'),
        },
      },
      {
        id: TERMINAL_ID,
        type: 'terminal',
        position: { x: 0, y: 300 },
        width: 520,
        height: 360,
        data: { label: 'Terminal de links', command: 'codex', args: [], cwd: '', launchMode: 'agent' },
      },
      {
        id: WEBPAGE_ID,
        type: 'webpage',
        position: { x: 600, y: 0 },
        width: 560,
        height: 420,
        data: { label: 'Página do smoke', url: paginaUrl },
      },
    ]
    const result = await page.evaluate(async (fixture) => {
      const bridge = window.felixo.canvas
      const cleared = await bridge.clear()
      if (!cleared?.ok) return { ok: false, message: cleared?.message }
      for (const node of fixture) {
        const saved = await bridge.save(node)
        if (!saved?.ok) return { ok: false, message: saved?.message ?? node.id }
      }
      return { ok: true }
    }, nodes)
    exigir(result.ok, passo, 'o canvas de links não foi gravado', result)
    await page.reload()
    await checarMontagem(page)
    await instalarGravadores()
    await esperar(passo, 'os três blocos montarem', (ids) => ids.every((id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"]`)), [NOTE_ID, TERMINAL_ID, WEBPAGE_ID])
  }

  /**
   * Centraliza o bloco pela Busca, que usa a área segura do canvas
   * ("Enquadrar" deixa blocos embaixo da barra lateral numa janela de
   * 1280×800), e depois clica no item da lista "Elementos": ele seleciona o
   * bloco e, num terminal, abre a gaveta.
   */
  async function focar(titulo) {
    // A lista Elementos só seleciona (não move a vista): quem centraliza é a
    // Busca, que leva até o bloco pela área segura do canvas.
    const busca = page.locator('[data-felixo-canvas-panel="search"]')
    // O botão do trilho alterna: só clica se a Busca ainda não estiver aberta.
    if (!(await busca.isVisible())) await page.locator('[data-canvas-tool-trigger="search"]').first().click()
    const campo = busca.getByPlaceholder('Buscar blocos por título, arquivo, nota ou comando…')
    await campo.fill(titulo)
    await busca.locator('li button', { hasText: titulo }).first().click()
    // A câmera anda em 240 ms.
    await pausa(450)
    await busca.locator('button[aria-label^="Fechar painel"]').click()
    await busca.waitFor({ state: 'detached', timeout }).catch(() => {})
    const item = page.locator(`button[title="${titulo}"]`).first()
    if (!(await item.isVisible())) {
      const abrir = page.getByRole('button', { name: 'Abrir elementos' })
      if (await abrir.isVisible()) await abrir.click()
    }
    const vista = () => page.evaluate(() => document.querySelector('.react-flow__viewport')?.style.transform ?? '')
    // A câmera da Busca pode ainda estar no fim da animação sob carga.
    let antes = await vista()
    for (let anterior = ''; antes !== anterior; antes = await vista()) {
      anterior = antes
      await pausa(120)
    }
    await item.click()
    await pausa(450)
    // Clicar no Elementos não pode mover nem dar zoom na vista que a pessoa
    // organizou. No terminal a gaveta abre e muda a largura do quadro, por isso
    // a conferência fica nos outros blocos.
    if (titulo !== TERMINAL_TITLE) {
      const depois = await vista()
      exigir(depois === antes, 'Elementos não move o canvas', `o clique em "${titulo}" mudou a vista`, { antes, depois })
    }
  }

  /**
   * Um ponto do fundo do canvas perto da nota, onde um clique não aciona nada
   * além de fechar o menu. Conferido com `elementFromPoint`: numa janela
   * pequena (a do Windows na CI tem 1008×655), a nota centralizada fica em
   * parte embaixo da barra lateral, e um ponto tirado só da borda dela caía no
   * botão "Novo bloco", que abria o popover dele.
   */
  async function pontoNoFundoDoCanvas(passo) {
    const nota = await page.locator(`.react-flow__node[data-id="${NOTE_ID}"]`).boundingBox()
    const ponto = await page.evaluate((box) => {
      // O próprio fundo: um bloco, uma aresta, o minimapa ou a barra lateral
      // por cima do ponto são outro alvo.
      const livre = (x, y) => document.elementFromPoint(x, y)?.classList.contains('react-flow__pane') === true
      // Acima da nota, do centro para as bordas; depois abaixo dela.
      const xs = [0.5, 0.35, 0.65, 0.2, 0.8].map((fracao) => box.x + box.width * fracao)
      const ys = [box.y - 24, box.y - 56, box.y + box.height + 24]
      const vistos = []
      for (const y of ys) {
        for (const x of xs) {
          if (y <= 0 || y >= window.innerHeight) continue
          if (livre(x, y)) return { ponto: { x, y } }
          const alvo = document.elementFromPoint(x, y)
          const papel = alvo?.closest('[role]')
          vistos.push(`${Math.round(x)},${Math.round(y)}: ${alvo?.tagName}.${String(alvo?.className?.baseVal ?? alvo?.className ?? '').slice(0, 60)}${papel ? ` [role=${papel.getAttribute('role')}]` : ''}`)
        }
      }
      return { vistos }
    }, nota)
    exigir(ponto.ponto, passo, 'nenhum ponto livre do canvas perto da nota para o clique fora', { nota, vistos: ponto.vistos })
    return ponto.ponto
  }

  /** Distância que o React Flow põe entre um bloco novo e o vizinho (`NODE_PLACEMENT_GAP`). */
  const FOLGA_DO_BLOCO_NOVO = 32

  /** A câmera: o deslocamento do viewport e a escala, com a caixa do canvas em px de tela. */
  const lerCamera = () =>
    page.evaluate(() => {
      const root = document.querySelector('.react-flow').getBoundingClientRect()
      const transform = getComputedStyle(document.querySelector('.react-flow__viewport')).transform
      const matriz = transform === 'none' ? new DOMMatrixReadOnly() : new DOMMatrixReadOnly(transform)
      return { root: { left: root.left, right: root.right }, x: matriz.e, zoom: matriz.a }
    })

  /**
   * Pan com o botão do meio: no modo Selecionar, o esquerdo faz seleção. A
   * partida é um ponto do pano à esquerda da nota.
   */
  async function arrastarComBotaoDoMeio(dx, passo) {
    const origem = await page.evaluate((id) => {
      const nota = document.querySelector(`.react-flow__node[data-id="${id}"]`).getBoundingClientRect()
      const root = document.querySelector('.react-flow').getBoundingClientRect()
      const y = nota.top + nota.height / 2
      for (let x = nota.left - 40; x > root.left; x -= 20) {
        if (document.elementFromPoint(x, y)?.classList.contains('react-flow__pane')) return { x, y }
      }
      return null
    }, NOTE_ID)
    exigir(origem, passo, 'nenhum ponto livre do canvas à esquerda da nota para arrastar a câmera')
    await page.mouse.move(origem.x, origem.y)
    await page.mouse.down({ button: 'middle' })
    await page.mouse.move(origem.x + dx, origem.y, { steps: 12 })
    await page.mouse.up({ button: 'middle' })
    // O React Flow aplica o novo transform no quadro seguinte; medir antes leria o antigo.
    await pausa(150)
  }

  /**
   * Leva a nota até a borda direita do canvas. O bloco novo nasce à direita
   * dela (o primeiro lugar livre, `findFreeNodePositionNearNode`), então sai
   * inteiro da tela; o link da nota continua dentro do canvas para o clique.
   */
  async function notaNaBordaDireita(passo) {
    for (let arrasto = 0; ; arrasto += 1) {
      const camera = await lerCamera()
      const nota = await page.locator(`.react-flow__node[data-id="${NOTE_ID}"]`).boundingBox()
      // A borda esquerda do bloco novo: com 1 px para fora dá para o teste. O
      // arrasto mira 8 px, porque o pan anda em pixels inteiros.
      const bordaDoNovo = nota.x + nota.width + FOLGA_DO_BLOCO_NOVO * camera.zoom
      if (bordaDoNovo >= camera.root.right + 1) break
      exigir(arrasto < 3, passo, 'a nota não chegou à borda direita depois de três arrastos', { bordaDoNovo, direita: camera.root.right })
      await arrastarComBotaoDoMeio(Math.round(camera.root.right + 8 - bordaDoNovo), passo)
    }
    const camera = await lerCamera()
    const link = await linkDaNota().boundingBox()
    exigir(
      link && link.x >= camera.root.left && link.x + link.width <= camera.root.right,
      passo,
      'o link da nota saiu do canvas com a câmera afastada',
      { link, root: camera.root },
    )
  }

  /** `CAMERA_SETTLE_TIMEOUT_MS` do app: quando ele desiste de esperar a câmera. */
  const PRAZO_DA_CAMERA_MS = 450

  /**
   * Segura a câmera (ela anda pelo `performance.now`, do d3-timer) e o prazo do
   * app até o React Flow tirar da árvore o bloco novo, que nasce fora da tela.
   * Sem isto quem decide é o ritmo dos quadros: se o primeiro já traz a câmera
   * para perto, o bloco nunca sai, e um foco dado cedo demais passa por certo.
   */
  async function segurarCameraAteODescarte(idsAntes) {
    await page.evaluate(({ antigos, prazoDaCamera }) => {
      const parado = performance.now()
      performance.now = () => parado
      const temporizar = window.setTimeout
      const adiados = []
      window.setTimeout = (fn, ms, ...resto) =>
        ms === prazoDaCamera ? (adiados.push(fn), 0) : temporizar.call(window, fn, ms, ...resto)
      window.__linksSmokeBlocoDescartado = false
      const soltar = () => {
        delete performance.now
        window.setTimeout = temporizar
        adiados.splice(0).forEach((fn) => temporizar.call(window, fn, prazoDaCamera))
        observador.disconnect()
      }
      const observador = new MutationObserver((mudancas) => {
        const saiu = mudancas.some((mudanca) => [...mudanca.removedNodes].some((node) =>
          node.matches?.('.react-flow__node-webpage') && !antigos.includes(node.getAttribute('data-id'))))
        if (!saiu) return
        window.__linksSmokeBlocoDescartado = true
        soltar()
      })
      observador.observe(document.querySelector('.react-flow'), { childList: true, subtree: true })
      // Se o bloco nunca sair, tudo volta e o passo reprova logo adiante.
      temporizar.call(window, soltar, 5000)
    }, { antigos: idsAntes, prazoDaCamera: PRAZO_DA_CAMERA_MS })
  }

  // --- passos: Markdown ----------------------------------------------------

  const linkDaNota = () => page.locator(`.react-flow__node[data-id="${NOTE_ID}"] a[href="${DOCS_URL}"]`)

  async function mostrarNotaRenderizada(passo) {
    await focar(NOTE_TITLE)
    await page.locator(`.react-flow__node[data-id="${NOTE_ID}"]`).getByRole('button', { name: 'Visualizar nota' }).click()
    await linkDaNota().waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, 'o link da nota não apareceu'))
  }

  async function markdownComMouse() {
    const passo = 'L1 Markdown: clique'
    await mostrarNotaRenderizada(passo)
    await limparGravadores()

    await linkDaNota().click()
    const menu = await esperarMenu(passo, 'clique no link')
    exigir(menu.summary.includes('127.0.0.1') && menu.summary.includes(DOCS_URL), passo, 'o menu não mostra o destino', menu)
    exigir(
      JSON.stringify(menu.choices) === JSON.stringify(['abrir-no-navegador', 'abrir-como-pagina-web', 'copiar-link']),
      passo,
      'escolhas fora da ordem esperada',
      menu,
    )
    exigir(menu.focusedChoice === 'abrir-no-navegador', passo, 'o foco não foi para o primeiro item', menu)
    exigir(menu.inViewport, passo, 'o menu saiu da janela', menu.rect)
    exigir(menu.described.includes(DOCS_URL) && menu.allMenuItems, passo, 'o menu não anuncia o destino ou as escolhas não são menuitem', menu)

    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')
    const focoVoltou = await page.evaluate((url) => document.activeElement?.getAttribute('href') === url, DOCS_URL)
    exigir(focoVoltou, passo, 'Esc não devolveu o foco ao link')

    // Clique fora do menu também fecha, sem abrir nada.
    await linkDaNota().click()
    await esperarMenu(passo, 'de novo, para o clique fora')
    const fora = await pontoNoFundoDoCanvas(passo)
    await page.mouse.click(fora.x, fora.y)
    await esperarMenuFechado(passo, 'clique fora')
    exigir((await gravado()).opened.length === 0, passo, 'o clique abriu uma janela sem escolha', await gravado())
  }

  async function markdownComTeclado() {
    const passo = 'L2 Markdown: teclado'
    await linkDaNota().focus()
    await page.keyboard.press('Enter')
    const menu = await esperarMenu(passo, 'Enter no link')
    const link = await linkDaNota().boundingBox()
    // Pelo teclado, o menu nasce embaixo do link (ou em cima, sem espaço), não num canto.
    exigir(menu.rect.top >= link.y + link.height - 1 || menu.rect.bottom <= link.y + 1, passo, 'o menu cobriu o link', { menu: menu.rect, link })

    const focoApos = async (tecla) => {
      await page.keyboard.press(tecla)
      return page.evaluate(() => document.activeElement?.getAttribute('data-link-choice'))
    }
    exigir((await focoApos('ArrowDown')) === 'abrir-como-pagina-web', passo, 'ArrowDown não foi ao segundo item')
    exigir((await focoApos('End')) === 'copiar-link', passo, 'End não foi ao último item')
    exigir((await focoApos('ArrowDown')) === 'abrir-no-navegador', passo, 'ArrowDown no fim não voltou ao começo')
    exigir((await focoApos('ArrowUp')) === 'copiar-link', passo, 'ArrowUp no começo não foi ao fim')
    exigir((await focoApos('Home')) === 'abrir-no-navegador', passo, 'Home não foi ao primeiro item')

    await page.keyboard.press('Tab')
    await esperarMenuFechado(passo, 'Tab')
    exigir(
      await page.evaluate((url) => document.activeElement?.getAttribute('href') === url, DOCS_URL),
      passo,
      'Tab não devolveu o foco ao link',
    )

    // Clicar no endereço (texto, não botão) não solta o teclado: o Esc ainda
    // é do menu, e não vaza para o que está atrás (um modal, o React Flow).
    await page.keyboard.press('Enter')
    await esperarMenu(passo, 'Enter de novo')
    await page.locator(`${MENU} [id]`).first().click()
    exigir(
      await page.evaluate((selector) => document.querySelector(selector)?.contains(document.activeElement) === true, MENU),
      passo,
      'clicar no resumo tirou o foco do menu',
    )
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc depois de clicar no resumo')
    exigir(
      await page.evaluate((url) => document.activeElement?.getAttribute('href') === url, DOCS_URL),
      passo,
      'o Esc depois de clicar no resumo não devolveu o foco ao link',
    )
  }

  async function markdownEscolhas() {
    const passo = 'L3 Markdown: escolhas'
    await mostrarNotaRenderizadaSeFechada()
    await limparGravadores()

    await linkDaNota().click()
    await esperarMenu(passo, 'copiar')
    await escolher('copiar-link')
    await esperarMenuFechado(passo, 'copiar')
    await esperar(passo, 'o aviso "Link copiado"', () =>
      [...document.querySelectorAll('[role="status"]')].some((node) => node.textContent === 'Link copiado'))
    let registro = await gravado()
    exigir(JSON.stringify(registro.copied) === JSON.stringify([DOCS_URL]), passo, 'copiar não copiou o destino', registro)
    exigir(registro.opened.length === 0, passo, 'copiar abriu uma janela', registro)

    await linkDaNota().click()
    await esperarMenu(passo, 'navegador')
    await escolher('abrir-no-navegador')
    await esperarMenuFechado(passo, 'navegador')
    registro = await gravado()
    exigir(JSON.stringify(registro.opened) === JSON.stringify([DOCS_URL]), passo, 'o navegador não recebeu o destino', registro)

    // O sistema não entrega o endereço a um navegador: o app avisa e oferece
    // copiar. Aqui o pedido vai ao processo principal de verdade, cujo shell
    // falha sempre nesta instância (FELIXO_DEVTOOLS_SHELL_OPEN=falha).
    await limparGravadores()
    await page.evaluate(() => {
      window.open = window.__linksSmokeRealOpen
    })
    const aviso = page.locator('[data-felixo-link-open-failure]')
    const focoNoLink = () => page.evaluate((url) => document.activeElement?.getAttribute('href') === url, DOCS_URL)
    const provocarFalha = async (descricao) => {
      await mostrarNotaRenderizadaSeFechada()
      await linkDaNota().click()
      await esperarMenu(passo, descricao)
      await escolher('abrir-no-navegador')
      await esperarMenuFechado(passo, descricao)
      await aviso.waitFor({ state: 'visible', timeout }).catch(() =>
        falhar(passo, `${descricao}: o aviso de que o navegador não abriu não apareceu`))
    }
    try {
      await provocarFalha('navegador que falha')
      exigir((await aviso.getAttribute('role')) === 'alert', passo, 'o aviso não é anunciado (role=alert)')
      const textoDoAviso = (await aviso.textContent()) ?? ''
      exigir(textoDoAviso.includes('Não foi possível abrir no navegador') && textoDoAviso.includes(DOCS_URL), passo, 'o aviso não diz o que falhou nem mostra o endereço', textoDoAviso)
      // Chegar ao aviso não tira o foco de quem o tinha (o link da nota).
      exigir(await focoNoLink(), passo, 'o aviso roubou o foco')

      // Outra falha com o aviso na tela: o nó é outro (o leitor de tela anuncia
      // de novo, mesmo com o texto igual).
      await aviso.evaluate((node) => {
        node.dataset.smokeAvisoAntigo = '1'
      })
      await provocarFalha('segunda falha com o aviso na tela')
      await esperar(passo, 'o aviso novo ser outro nó', () =>
        document.querySelectorAll('[data-felixo-link-open-failure]').length === 1 &&
        !document.querySelector('[data-felixo-link-open-failure]')?.hasAttribute('data-smoke-aviso-antigo'))

      // Com o foco no aviso, as teclas não chegam ao canvas (Backspace apagaria
      // o bloco selecionado), e o Esc fecha e devolve o foco ao link.
      const blocosAntes = await page.locator('.react-flow__node').count()
      await aviso.getByRole('button', { name: 'Fechar aviso' }).focus()
      await page.keyboard.press('Backspace')
      await pausa(300)
      exigir(await page.locator('.react-flow__node').count() === blocosAntes, passo, 'o Backspace no aviso apagou um bloco do canvas')
      await page.keyboard.press('Escape')
      await aviso.waitFor({ state: 'detached', timeout }).catch(() => falhar(passo, 'o Esc não fechou o aviso'))
      exigir(await focoNoLink(), passo, 'o Esc no aviso não devolveu o foco ao link')

      // "Copiar link" copia o endereço, fecha e devolve o foco.
      await provocarFalha('falha para copiar')
      await aviso.getByRole('button', { name: 'Copiar link' }).click()
      await aviso.waitFor({ state: 'detached', timeout }).catch(() => falhar(passo, 'copiar não fechou o aviso'))
      registro = await gravado()
      exigir(JSON.stringify(registro.copied) === JSON.stringify([DOCS_URL]), passo, 'o aviso não copiou o endereço', registro)
      exigir(await focoNoLink(), passo, 'copiar no aviso não devolveu o foco ao link')

      // O × fecha sem copiar nada, e o foco volta.
      await limparGravadores()
      await page.evaluate(() => {
        window.open = window.__linksSmokeRealOpen
      })
      await provocarFalha('falha para fechar no x')
      await aviso.getByRole('button', { name: 'Fechar aviso' }).click()
      await aviso.waitFor({ state: 'detached', timeout }).catch(() => falhar(passo, 'o × não fechou o aviso'))
      exigir((await gravado()).copied.length === 0, passo, 'fechar o aviso copiou algo', await gravado())
      exigir(await focoNoLink(), passo, 'fechar o aviso não devolveu o foco ao link')
    } finally {
      await instalarGravadores()
    }

    const antes = await contarPaginasWeb()
    const idsAntes = await idsPaginasWeb()
    await mostrarNotaRenderizadaSeFechada()
    await notaNaBordaDireita(passo)
    await linkDaNota().click()
    await esperarMenu(passo, 'Página Web')
    // A câmera de antes da escolha: é ela que vale no instante em que o bloco nasce.
    const camera = await lerCamera()
    await segurarCameraAteODescarte(idsAntes)
    await escolher('abrir-como-pagina-web')
    await esperarMenuFechado(passo, 'Página Web')
    await esperar(passo, 'o React Flow tirar da árvore o bloco novo, ainda fora da tela', () => window.__linksSmokeBlocoDescartado)
    await esperarPaginasWeb(passo, 'o bloco Página Web do link', antes + 1)
    const novo = (await idsPaginasWeb()).find((id) => !idsAntes.includes(id))
    exigir(novo, passo, 'o bloco Página Web novo não está no canvas gravado')
    const posicao = await posicaoGravada(novo)
    exigir(posicao, passo, 'o bloco novo não tem posição gravada', { novo })
    const borda = camera.root.left + camera.x + posicao.x * camera.zoom
    exigir(borda >= camera.root.right, passo, 'o bloco novo nasceu dentro da área do canvas', { borda, camera, posicao })
    // Fora da tela ele não tem elemento no DOM: o foco só pode estar nele depois
    // que a câmera o traz de volta, com ele dentro do canvas.
    await esperar(passo, 'o foco ir para o bloco novo, já na tela', (id) => {
      const node = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`)
      if (!node || document.activeElement !== node) return false
      const root = document.querySelector('.react-flow').getBoundingClientRect()
      const r = node.getBoundingClientRect()
      return r.right > root.left && r.left < root.right && r.bottom > root.top && r.top < root.bottom
    }, novo)
  }

  async function markdownRecusadoEEmail() {
    const passo = 'L4 Markdown: recusado e e-mail'
    await mostrarNotaRenderizadaSeFechada()
    const recusado = page.locator(`.react-flow__node[data-id="${NOTE_ID}"] [data-refused-link]`)
    exigir((await recusado.getAttribute('title'))?.startsWith('Link recusado: endereços file:'), passo, 'a dica do link recusado não diz o motivo')
    // O rótulo é texto; o botão ao lado pergunta por que não abre (e copia).
    await page.locator(`.react-flow__node[data-id="${NOTE_ID}"] [data-refused-link] + button[aria-label="Por que este link não abre"]`).click()
    let menu = await esperarMenu(passo, 'link recusado')
    exigir(menu.summary.includes('Link recusado'), passo, 'o menu não diz que recusou', menu)
    // No menu a frase começa a linha, com maiúscula; na dica, vem depois de "Link recusado:".
    exigir(menu.summary.includes('Endereços file: não abrem pelo app, só http, https e mailto.'), passo, 'o menu não diz o motivo', menu)
    exigir(JSON.stringify(menu.choices) === JSON.stringify(['copiar-link']), passo, 'link recusado ofereceu abrir', menu)
    // Copiar o recusado escreve o texto cru, e nada abre: quem cola decide.
    await limparGravadores()
    await escolher('copiar-link')
    await esperarMenuFechado(passo, 'copiar o recusado')
    const registro = await gravado()
    exigir(
      JSON.stringify(registro.copied) === JSON.stringify(['file:///etc/hosts']) && registro.opened.length === 0,
      passo,
      'copiar o recusado não escreveu o texto cru, ou abriu algo',
      registro,
    )

    await page.locator(`.react-flow__node[data-id="${NOTE_ID}"] a[href^="mailto:"]`).click()
    menu = await esperarMenu(passo, 'e-mail')
    exigir(JSON.stringify(menu.labels) === JSON.stringify(['Abrir no app de e-mail', 'Copiar endereço']), passo, 'o e-mail ofereceu Página Web ou rótulo errado', menu)
    exigir(menu.summary.includes('copia@example.com'), passo, 'o menu escondeu a cópia (cc) do e-mail', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc no e-mail')
  }

  async function mostrarNotaRenderizadaSeFechada() {
    await focar(NOTE_TITLE)
    if (!(await linkDaNota().isVisible())) {
      await page.locator(`.react-flow__node[data-id="${NOTE_ID}"]`).getByRole('button', { name: 'Visualizar nota' }).click()
      await linkDaNota().waitFor({ state: 'visible', timeout })
    }
  }

  async function markdownCliqueDireitoEToque() {
    const passo = 'L5 Markdown: clique direito e toque'
    await mostrarNotaRenderizadaSeFechada()
    await linkDaNota().click({ button: 'right' })
    await esperarMenu(passo, 'clique direito')
    // Só o menu do link: o do bloco (cor, etc.) não abre junto.
    const menus = await page.evaluate(() => document.querySelectorAll('[role="menu"]').length)
    exigir(menus === 1, passo, 'o clique direito abriu outro menu junto', { menus })
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')

    const box = await linkDaNota().boundingBox()
    await tocar(box.x + box.width / 2, box.y + box.height / 2)
    const menu = await esperarMenu(passo, 'toque no link')
    exigir(menu.choices.length === 3, passo, 'o toque abriu um menu incompleto', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc depois do toque')
  }

  /**
   * Toque de um dedo, pelo CDP: o Chromium sintetiza o clique a partir dele.
   * O mouse de mentira sai de cima do terminal antes, para não se misturar ao
   * toque. Com `visitado`, ele passa primeiro pelo próprio ponto do toque: o
   * Linkifier do xterm só procura link quando o ponteiro muda de célula e o
   * `mouseleave` não esquece a última, então o app precisa forçar a consulta
   * (`pointerdown` em `bindMouseSelection`) — é o que este caso exercita.
   */
  async function tocar(x, y, { visitado = false } = {}) {
    if (visitado) await page.mouse.move(x, y)
    await page.mouse.move(2, 2)
    const cdp = await page.context().newCDPSession(page)
    try {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } finally {
      await cdp.detach().catch(() => {})
    }
  }

  // --- passos: terminal ----------------------------------------------------

  /**
   * O texto visível do terminal. O renderizador DOM do xterm desenha espaço
   * como NBSP em alguns trechos (o de um hyperlink OSC 8, por exemplo), e a
   * busca compara com espaço comum.
   */
  function terminalContem(procurado) {
    return [...document.querySelectorAll('.xterm-rows')].some((rows) =>
      (rows.textContent ?? '').replace(/\u00a0/g, ' ').includes(procurado))
  }

  async function abrirTerminal(passo) {
    // O item de um terminal na lista abre a gaveta com o xterm de verdade.
    await focar(TERMINAL_TITLE)
    const xterm = page.locator('.xterm-helper-textarea').last()
    await xterm.waitFor({ state: 'attached', timeout }).catch(() => falhar(passo, 'o terminal não abriu'))
    await esperar(passo, 'o prompt da CLI roteirizada', terminalContem, 'Nenhum processo externo')
    return xterm
  }

  async function digitar(xterm, linha) {
    await xterm.focus()
    await page.keyboard.press('Control+C')
    await page.keyboard.type(linha)
    await page.keyboard.press('Enter')
  }

  /**
   * Centro do trecho `texto` na tela do xterm (renderizador DOM), ou `null`.
   * Com `ultima`, a ocorrência mais recente (a linha recém-impressa).
   */
  function posicaoNoTerminal(texto, { ultima = false } = {}) {
    return page.evaluate(({ procurado, ultima }) => {
      const rows = [...document.querySelectorAll('.xterm-rows')].at(-1)
      if (!rows) return null
      const linhas = ultima ? [...rows.children].reverse() : [...rows.children]
      for (const row of linhas) {
        const nodes = []
        const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT)
        let full = ''
        while (walker.nextNode()) {
          nodes.push({ node: walker.currentNode, start: full.length })
          // NBSP vira espaço: um para um, os deslocamentos continuam valendo.
          full += walker.currentNode.textContent.replace(/\u00a0/g, ' ')
        }
        const at = full.indexOf(procurado)
        if (at < 0) continue
        const locate = (offset) => {
          const entry = nodes.findLast((item) => item.start <= offset)
          return [entry.node, offset - entry.start]
        }
        const range = document.createRange()
        range.setStart(...locate(at))
        range.setEnd(...locate(at + procurado.length - 1))
        const rect = range.getBoundingClientRect()
        return { x: rect.left + Math.min(rect.width / 2, 40), y: rect.top + rect.height / 2 }
      }
      return null
    }, { procurado: texto, ultima })
  }

  /**
   * `posicaoNoTerminal` depois que a tela parou de andar: duas leituras
   * seguidas, com 200 ms entre elas, iguais (inclusive as duas `null`). O
   * texto aparece no eco da digitação, antes do Enter, e o prompt seguinte
   * ainda rola a tela uma linha quando o terminal está cheio (depois do
   * streaming): um ponto lido cedo cai na linha de baixo, e a dica nunca
   * aparece.
   */
  async function posicaoEstavel(passo, texto, opcoes) {
    const limite = Date.now() + timeout
    let antes = await posicaoNoTerminal(texto, opcoes)
    while (Date.now() < limite) {
      await pausa(200)
      const depois = await posicaoNoTerminal(texto, opcoes)
      if (JSON.stringify(antes) === JSON.stringify(depois)) return depois
      antes = depois
    }
    falhar(passo, `a posição de "${texto}" no terminal não parou de mudar em ${timeout} ms`)
  }

  async function esperarNoTerminal(passo, texto, opcoes) {
    await esperar(passo, `"${texto}" aparecer no terminal`, terminalContem, texto)
    const ponto = await posicaoEstavel(passo, texto, opcoes)
    exigir(ponto, passo, `"${texto}" não tem posição na tela`)
    return ponto
  }

  /**
   * Imprime a URL numa linha nova e devolve o ponto dela com a tela já final.
   * "O texto está na tela e parado" não basta: a linha de um passo anterior
   * continua à vista e o xterm desenha atrasado sob carga (janela escondida tem
   * poucos quadros), então o ponto saía da linha velha, que rola quando a nova
   * chega. A linha nova com o prompt vazio logo abaixo só existe depois de tudo
   * — desde que `url` ainda não tenha aparecido assim.
   */
  async function imprimirUrl(passo, xterm, url) {
    await digitar(xterm, url)
    await esperar(passo, `o prompt voltar abaixo de "${url}"`, (procurada) => {
      const linhas = [...([...document.querySelectorAll('.xterm-rows')].at(-1)?.children ?? [])]
        .map((linha) => linha.textContent.trim())
        .filter(Boolean)
      return linhas.at(-2)?.endsWith(procurada) === true && linhas.at(-1).length === 1
    }, url)
    return esperarNoTerminal(passo, url, { ultima: true })
  }

  const dicaDoTerminal = () =>
    page.evaluate(() => [...document.querySelectorAll('.xterm')].at(-1)?.getAttribute('title') ?? '')

  async function passarPorCima(passo, ponto, esperado) {
    await page.mouse.move(ponto.x - 3, ponto.y)
    await page.mouse.move(ponto.x, ponto.y)
    await esperar(passo, `a dica do link (${esperado})`, (trecho) =>
      ([...document.querySelectorAll('.xterm')].at(-1)?.getAttribute('title') ?? '').includes(trecho), esperado)
  }

  async function modificadorClique(ponto) {
    await page.keyboard.down(LINK_MODIFIER)
    await page.mouse.click(ponto.x, ponto.y)
    await page.keyboard.up(LINK_MODIFIER)
  }

  async function terminalTexto() {
    const passo = 'L6 terminal: URL em texto'
    const xterm = await abrirTerminal(passo)
    await limparGravadores()
    await digitar(xterm, TERMINAL_URL)
    const ponto = await esperarNoTerminal(passo, TERMINAL_URL)

    await passarPorCima(passo, ponto, 'escolher onde abrir')
    await page.mouse.click(ponto.x, ponto.y)
    await pausa(300)
    exigir((await lerMenu()) === null, passo, 'clique simples abriu o menu (é do terminal)')

    await modificadorClique(ponto)
    let menu = await esperarMenu(passo, `${LINK_MODIFIER}+clique`)
    exigir(menu.summary.includes(TERMINAL_URL), passo, 'o menu não mostra o destino', menu)
    exigir(menu.choices.includes('abrir-como-pagina-web'), passo, 'o terminal no canvas não ofereceu Página Web', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')
    exigir(
      await page.evaluate(() => document.activeElement?.classList.contains('xterm-helper-textarea') === true),
      passo,
      'Esc não devolveu o foco à entrada do terminal',
    )

    await passarPorCima(passo, ponto, 'escolher onde abrir')
    await page.mouse.click(ponto.x, ponto.y, { button: 'right' })
    menu = await esperarMenu(passo, 'clique direito')
    exigir(menu.summary.includes(TERMINAL_URL), passo, 'o clique direito mostrou outro destino', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc do clique direito')

    // Pela tecla de menu: o link sob o ponteiro, sem clique nenhum. Shift+F10
    // não serve aqui: no terminal o F10 é da CLI, e o xterm o entrega a ela.
    // O macOS não tem tecla de menu, e o Chromium de lá não abre menu de
    // contexto pelo teclado: o passo vale no Windows e no Linux.
    if (process.platform !== 'darwin') {
      await passarPorCima(passo, ponto, 'escolher onde abrir')
      await xterm.focus()
      await page.keyboard.press('ContextMenu')
      menu = await esperarMenu(passo, 'tecla de menu')
      exigir(menu.summary.includes(TERMINAL_URL), passo, 'a tecla de menu mostrou outro destino', menu)
      await page.keyboard.press('Escape')
      await esperarMenuFechado(passo, 'Esc da tecla de menu')
    }

    exigir((await gravado()).opened.length === 0, passo, 'algum gesto abriu o navegador sem escolha', await gravado())
    return { xterm, ponto }
  }

  async function terminalOsc8(xterm) {
    const passo = 'L7 terminal: hyperlink OSC 8'
    await digitar(xterm, '__felixo_smoke_osc8__')
    const disfarce = await esperarNoTerminal(passo, 'banco.example')

    // A dica e o menu mostram o destino, não o texto da tela.
    await passarPorCima(passo, disfarce, OSC8_DESTINATION)
    await modificadorClique(disfarce)
    let menu = await esperarMenu(passo, 'OSC 8')
    exigir(menu.summary.includes(OSC8_DESTINATION), passo, 'o menu mostrou o texto em vez do destino', menu)
    exigir(!menu.summary.includes('banco.example'), passo, 'o menu repetiu o disfarce', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')

    const arquivo = await esperarNoTerminal(passo, 'hosts do sistema')
    await passarPorCima(passo, arquivo, 'Link recusado: endereços file:')
    await modificadorClique(arquivo)
    menu = await esperarMenu(passo, 'OSC 8 file:')
    exigir(menu.summary.includes('Endereços file: não abrem pelo app, só http e https.'), passo, 'o menu não explicou a recusa', menu)
    exigir(JSON.stringify(menu.choices) === JSON.stringify(['copiar-link']), passo, 'o file: ofereceu abrir', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc do file:')
  }

  async function terminalStreaming(xterm, ponto) {
    const passo = 'L8 terminal: streaming com o menu aberto'
    await limparGravadores()
    // O link pode ter rolado com a saída do OSC 8: acha de novo.
    const atual = (await posicaoEstavel(passo, TERMINAL_URL)) ?? ponto
    await passarPorCima(passo, atual, 'escolher onde abrir')
    await modificadorClique(atual)
    await esperarMenu(passo, 'antes do streaming')

    // A saída chega com o menu aberto (e o foco nele): a tela rola por baixo.
    await page.evaluate((sessionId) =>
      window.felixo.pty.write({ sessionId, data: '__felixo_smoke_stream__\r' }), `canvas:${TERMINAL_ID}`)
    await esperar(passo, 'o fim do streaming', terminalContem, 'linha 60 de 60')

    const menu = await lerMenu()
    exigir(menu !== null, passo, 'o streaming fechou o menu')
    exigir(menu.summary.includes(TERMINAL_URL), passo, 'o destino do menu mudou com a saída', menu)
    await escolher('copiar-link')
    await esperarMenuFechado(passo, 'copiar')
    const registro = await gravado()
    exigir(JSON.stringify(registro.copied) === JSON.stringify([`${TERMINAL_URL}`]), passo, 'copiou outro endereço depois do streaming', registro)
    // Clicar no menu (um portal fora da gaveta) não é clicar fora: a gaveta
    // fica aberta e o foco volta à entrada do terminal.
    await esperar(passo, 'o foco voltar à entrada do terminal, com a gaveta aberta', () =>
      document.activeElement?.classList.contains('xterm-helper-textarea') === true)

    // Rolar a saída com o menu aberto fecha o menu e devolve o foco ao
    // terminal, em vez de deixá-lo no body (onde o que se digita se perde).
    // O streaming empurrou a URL para fora da tela: ela é impressa de novo.
    const agora = await imprimirUrl(passo, xterm, TERMINAL_URL)
    await passarPorCima(passo, agora, 'escolher onde abrir')
    await modificadorClique(agora)
    await esperarMenu(passo, 'antes da roda')
    await page.mouse.wheel(0, -120)
    await esperarMenuFechado(passo, 'roda')
    await esperar(passo, 'a roda devolver o foco à entrada do terminal', () =>
      document.activeElement?.classList.contains('xterm-helper-textarea') === true)
    await xterm.focus()
  }

  /**
   * Na gaveta, a última coluna não passa por baixo da barra de rolagem nem a
   * última linha sai do encaixe: o FitAddon lê a largura e a altura do contêiner,
   * e com a margem dentro delas sobravam 8 px de tela sob a barra.
   */
  async function terminalCabeNaGaveta() {
    const passo = 'L8 terminal: a tela cabe na gaveta, sem passar sob a barra'
    const sobra = await page.evaluate(() => {
      const encaixe = document.querySelector('[data-felixo-terminal-mount]')
      const tela = encaixe.querySelector('.xterm-screen').getBoundingClientRect()
      const barra = encaixe.querySelector('.xterm-scrollable-element > .scrollbar.vertical').getBoundingClientRect()
      const fundo = encaixe.getBoundingClientRect().bottom - parseFloat(getComputedStyle(encaixe).paddingBottom)
      return { aDireita: barra.left - tela.right, embaixo: fundo - tela.bottom }
    })
    // 1,5 px: o FitAddon arredonda para baixo os 5,6 px de margem do `.xterm` de cada lado.
    exigir(sobra.aDireita >= -1.5 && sobra.embaixo >= -1.5, passo, 'o terminal passa do encaixe', sobra)
  }

  /**
   * URL longa quebrada como a Claude Code real quebra (captura de 05/10/2026):
   * a primeira quebra é dura e as linhas seguintes começam com dois espaços de
   * recuo, inclusive as que o xterm marca como continuação. Sem o provedor de
   * `terminal-spanning-url-links.ts`, o clique na primeira linha mostrava só o
   * pedaço dela e o clique nas outras não achava link nenhum.
   */
  async function terminalUrlQuebrada(xterm) {
    const passo = 'L13 terminal: URL quebrada pela TUI'
    await limparGravadores()
    await digitar(xterm, '__felixo_smoke_url_quebrada__')
    const inicio = 'https://example.com/felixo/url-quebrada/segmento01'
    const fim = '?origem=agente#fim'
    // Um ponto em cada tipo de linha: a primeira (com https), a da quebra dura
    // com recuo e a última (continuação marcada, com o recuo dentro do texto).
    const primeira = await esperarNoTerminal(passo, 'url-quebrada', { ultima: true })
    await esperarNoTerminal(passo, 'fim', { ultima: true })
    // A linha logo abaixo da primeira, pelo DOM do xterm: um trecho fixo como
    // "segmento10" pode cair partido entre duas linhas conforme a largura do
    // bloco, e aí a busca por texto falharia sem o link estar errado.
    const abaixo = await page.evaluate(() => {
      const rows = [...[...document.querySelectorAll('.xterm-rows')].at(-1).children]
      const index = rows.findLastIndex((row) => row.textContent.includes('url-quebrada'))
      const rect = rows[index + 1]?.getBoundingClientRect()
      return rect ? { x: rect.left + Math.min(rect.width / 2, 200), y: rect.top + rect.height / 2 } : null
    })
    exigir(abaixo, passo, 'a linha com recuo abaixo da URL não tem posição na tela')
    const pontos = [
      ['primeira linha', primeira],
      ['linha com recuo', abaixo],
      ['última linha', await posicaoEstavel(passo, 'fim', { ultima: true })],
    ]
    for (const [onde, ponto] of pontos) {
      await passarPorCima(passo, ponto, 'escolher onde abrir')
      await modificadorClique(ponto)
      const menu = await esperarMenu(passo, `${LINK_MODIFIER}+clique na ${onde}`)
      exigir(menu.summary.includes(inicio) && menu.summary.includes(fim), passo, `o menu da ${onde} não mostra a URL inteira`, menu)
      exigir(!/\s/.test(menu.summary.slice(menu.summary.indexOf(inicio), menu.summary.indexOf(fim))), passo, `a URL da ${onde} veio com o recuo da TUI no meio`, menu)
      await page.keyboard.press('Escape')
      await esperarMenuFechado(passo, `Esc na ${onde}`)
    }
    exigir((await gravado()).opened.length === 0, passo, 'algum gesto abriu o navegador sem escolha', await gravado())
  }

  /** O menu do toque; se não abrir, a falha diz onde o dedo caiu e o que a tela mostrava. */
  async function esperarMenuDoToque(passo, descricao, ponto) {
    try {
      return await esperarMenu(passo, descricao)
    } catch (error) {
      const tela = await page.evaluate(({ x, y }) => {
        const linhas = [...([...document.querySelectorAll('.xterm-rows')].at(-1)?.children ?? [])]
        const noPonto = linhas.find((linha) => {
          const { top, bottom } = linha.getBoundingClientRect()
          return y >= top && y < bottom
        })
        const alvo = document.elementFromPoint(x, y)
        return {
          alvo: alvo ? `${alvo.tagName}.${alvo.className}` : null,
          linhaNoPonto: noPonto?.textContent.trim() ?? null,
          fimDaTela: linhas.map((linha) => linha.textContent.trim()).filter(Boolean).slice(-5),
        }
      }, ponto).catch(() => null)
      throw new Error(`${error.message} ${JSON.stringify({ ponto, ...tela })}`)
    }
  }

  /** Aberto, o menu (z-70) ficaria desenhado por cima da pergunta (z-65). */
  async function terminalPerguntaComMenuAberto(xterm) {
    const passo = 'L16 terminal: pergunta do agente com o menu aberto'
    const pedidos = pedidosDoPerfil()
    await imprimirUrl(passo, xterm, TERMINAL_URL)
    const ponto = await esperarNoTerminal(passo, TERMINAL_URL, { ultima: true })
    await passarPorCima(passo, ponto, 'escolher onde abrir')
    await modificadorClique(ponto)
    await esperarMenu(passo, `${LINK_MODIFIER}+clique`)

    const { id } = pedidos.registrar('perguntar', { pergunta: 'Chegou com o menu aberto?', opcoes: ['Sim', 'Não'], origem: 'canvas-smoke' })
    await esperar(passo, 'a pergunta aparecer', () => document.getElementById('agent-question-title') !== null)
    await esperarMenuFechado(passo, 'a pergunta chegar')
    await esperar(passo, 'o foco ir para a pergunta', () =>
      document.activeElement?.getAttribute('aria-labelledby') === 'agent-question-title')

    await page.keyboard.press('Escape')
    await esperar(passo, 'o Esc fechar a pergunta', () => document.getElementById('agent-question-title') === null)
    exigir(pedidos.ler(id).estado === 'recusado', passo, 'o Esc não dispensou a pergunta', pedidos.ler(id))
    exigir((await lerMenu()) === null, passo, 'o menu voltou depois do Esc')
    exigir(
      await page.evaluate(() => {
        const drawer = document.querySelector('[data-canvas-terminal-drawer]')
        return Boolean(drawer) && !drawer.classList.contains('felixo-anim-drawer-out')
      }),
      passo,
      'o Esc da pergunta fechou também a gaveta do terminal',
    )
  }

  async function terminalToque(xterm) {
    const passo = 'L9 terminal: toque'
    // Uma URL por toque: assim o menu também prova que o dedo caiu na linha nova.
    const primeira = `${TERMINAL_URL}?toque=1`
    let ponto = await imprimirUrl(passo, xterm, primeira)
    await tocar(ponto.x, ponto.y, { visitado: true })
    let menu = await esperarMenuDoToque(passo, 'toque no link do terminal', ponto)
    exigir(menu.summary.includes(primeira), passo, 'o toque abriu o menu de outro link', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc depois do toque')

    // Com o mouse tracking ligado (Claude Code e Codex ligam), o app retém o
    // mousedown e redispara o par: o toque precisa sobreviver a esse replay.
    await digitar(xterm, '__felixo_smoke_mouse_on__')
    await esperar(passo, 'a CLI ligar o mouse tracking', () =>
      [...document.querySelectorAll('.xterm')].at(-1)?.classList.contains('enable-mouse-events') === true)
    // Linha nova, que nem o mouse nem o toque anterior visitaram.
    const segunda = `${TERMINAL_URL}?toque=2`
    ponto = await imprimirUrl(passo, xterm, segunda)
    await tocar(ponto.x, ponto.y, { visitado: true })
    menu = await esperarMenuDoToque(passo, 'toque no link com o mouse tracking ligado', ponto)
    exigir(menu.summary.includes(segunda), passo, 'com o mouse tracking, o toque abriu o menu de outro link', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc com o mouse tracking')
    await digitar(xterm, '__felixo_smoke_mouse_off__')
    await esperar(passo, 'a CLI desligar o mouse tracking', () =>
      [...document.querySelectorAll('.xterm')].at(-1)?.classList.contains('enable-mouse-events') === false)
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
  }

  // --- passos: Página Web ---------------------------------------------------

  const blocoWeb = () => page.locator(`.react-flow__node[data-id="${WEBPAGE_ID}"]`)

  /** Espera a caixa do elemento parar de mudar (a mesma medida em três leituras, 120 ms entre elas). */
  async function esperarCaixaParada(passo, locator) {
    const inicio = Date.now()
    let anterior = null
    let iguais = 0
    while (Date.now() - inicio < timeout) {
      const atual = JSON.stringify(await locator.boundingBox())
      iguais = atual === anterior ? iguais + 1 : 0
      if (iguais >= 2) return
      anterior = atual
      await pausa(120)
    }
    falhar(passo, `a caixa do elemento não parou de mudar em ${timeout} ms`)
  }

  /** A página local inteira no webview do bloco, com a caixa dele parada: pronta para o clique direito. */
  async function esperarPaginaPronta(passo, paginaUrl) {
    await esperar(passo, 'a página local carregar no webview', (params) => {
      const webview = document.querySelector(`.react-flow__node[data-id="${params.id}"] webview`)
      try {
        return webview?.getURL?.() === params.url
      } catch {
        return false
      }
    }, { id: WEBPAGE_ID, url: paginaUrl })
    // `getURL()` só responde depois do `dom-ready`; o clique direito precisa da página inteira montada (os links
    // existem e o documento terminou de carregar). Sob carga a janela entre os dois já foi vista (L10 no pacote, 01/10/2026).
    await esperar(passo, 'o documento da página terminar de carregar', async (params) => {
      const webview = document.querySelector(`.react-flow__node[data-id="${params.id}"] webview`)
      try {
        return (await webview?.executeJavaScript?.("document.readyState === 'complete' && document.querySelectorAll('a[href]').length >= 3")) === true
      } catch {
        return false
      }
    }, { id: WEBPAGE_ID })
    // A câmera anda em 240 ms (mais sob carga): medir o webview no meio da animação aponta o clique para fora do link.
    await esperarCaixaParada(passo, blocoWeb().locator('webview'))
  }

  /**
   * Um ponto da faixa do link em que o próprio webview está por cima. Cada link
   * da página ocupa uma faixa da largura toda: numa janela pequena (a do
   * Windows na CI tem 1008×655), a Busca centraliza o bloco com zoom 1,2 mesmo
   * que ele não caiba, e o centro fica embaixo da barra lateral.
   */
  async function pontoNaFaixa(passo, fracao) {
    const box = await blocoWeb().locator('webview').boundingBox()
    const ponto = await page.evaluate(({ box, fracao }) => {
      const y = box.y + box.height * fracao
      const x = [0.5, 0.65, 0.8, 0.35, 0.2, 0.9, 0.1]
        .map((f) => box.x + box.width * f)
        .find((cx) => document.elementFromPoint(cx, y)?.tagName === 'WEBVIEW')
      return x === undefined ? null : { x, y }
    }, { box, fracao })
    exigir(ponto, passo, `nenhum ponto visível na faixa ${fracao} do webview`, box)
    return ponto
  }

  async function paginaWebMenuDeLink(paginaUrl) {
    const passo = 'L10 Página Web: link dentro da página'
    await focar(WEBPAGE_TITLE)
    await esperarPaginaPronta(passo, paginaUrl)

    const noLinkWeb = await pontoNaFaixa(passo, 1 / 6)
    await page.mouse.click(noLinkWeb.x, noLinkWeb.y, { button: 'right' })
    let menu = await esperarMenu(passo, 'clique direito num link da página')
    exigir(menu.summary.includes(INSIDE_PAGE_URL), passo, 'o menu não mostra o link da página', menu)
    exigir(
      JSON.stringify(menu.choices) === JSON.stringify(['abrir-no-navegador', 'abrir-como-pagina-web', 'copiar-link']),
      passo,
      'escolhas erradas para um link da página',
      menu,
    )
    // O menu nasce no ponto do clique (ou virado para caber, com a borda nele):
    // o ponto do evento já vem no espaço da janela.
    exigir(menuNoPonto(menu.rect, noLinkWeb), passo, 'o menu nasceu longe do clique', { menu: menu.rect, clique: noLinkWeb })
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')

    // `javascript:` chega como `about:blank#blocked`: não é um link que o app
    // possa mostrar nem copiar, e o menu não abre.
    const noScript = await pontoNaFaixa(passo, 1 / 2)
    await page.mouse.click(noScript.x, noScript.y, { button: 'right' })
    await pausa(600)
    exigir((await lerMenu()) === null, passo, 'o link javascript: abriu o menu')

    const noEmail = await pontoNaFaixa(passo, 5 / 6)
    await page.mouse.click(noEmail.x, noEmail.y, { button: 'right' })
    menu = await esperarMenu(passo, 'clique direito num e-mail da página')
    exigir(
      JSON.stringify(menu.labels) === JSON.stringify(['Abrir no app de e-mail', 'Copiar endereço']),
      passo,
      'o e-mail da página não ofereceu o app de e-mail (o clique simples já abre)',
      menu,
    )
    exigir(menu.summary.includes('copia@example.com'), passo, 'o menu escondeu a cópia (cc) do e-mail', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc do e-mail')
  }

  // No limite de 40 caracteres e sem espaço onde quebrar: o pior caso para a largura do menu.
  const PERFIL_LONGO = 'ATENDIMENTO_COMERCIAL_DA_FILIAL_DE_TESTE'

  /** O rótulo diz o perfil da Página Web de origem, e no Padrão fica curto. */
  async function paginaWebRotuloDoPerfil(paginaUrl) {
    const passo = 'L18 Página Web: perfil no menu de link'
    // Canvas de novo: L11 a L14 navegaram o bloco e criaram outros.
    await prepararCanvas(passo, paginaUrl)
    await focar(WEBPAGE_TITLE)
    const abrirMenu = async () => {
      await esperarPaginaPronta(passo, paginaUrl)
      const ponto = await pontoNaFaixa(passo, 1 / 6)
      await page.mouse.click(ponto.x, ponto.y, { button: 'right' })
      return esperarMenu(passo, 'clique direito num link da página')
    }

    let menu = await abrirMenu()
    exigir(menu.labels[1] === 'Abrir como Página Web', passo, 'no Padrão o rótulo não é o curto', menu)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc')

    // Sem mouse: na janela pequena do Windows na CI o cabeçalho do bloco fica coberto.
    await blocoWeb().locator('button[title="Perfil do navegador: Padrão"]').dispatchEvent('click')
    const nome = page.getByRole('textbox', { name: 'Nome do novo perfil' })
    await nome.fill(PERFIL_LONGO)
    await nome.press('Enter')
    // Trocar de perfil recria o webview, em outra partição: medir só o novo.
    await esperar(passo, 'o bloco passar para o perfil novo', (id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"] webview`)
        ?.getAttribute('partition')?.startsWith('persist:felixo-webview-') === true, WEBPAGE_ID)

    menu = await abrirMenu()
    exigir(menu.labels[1] === `Abrir como Página Web (perfil ${PERFIL_LONGO})`, passo, 'o rótulo não diz o perfil da origem', menu)
    const medida = await page.evaluate((selector) => {
      const menu = document.querySelector(selector)
      const item = (choice) => menu.querySelector(`[data-link-choice="${choice}"]`)
      const longo = item('abrir-como-pagina-web')
      const icone = (elemento) => elemento.querySelector('svg').getBoundingClientRect().width
      return {
        altura: longo.getBoundingClientRect().height,
        alturaCurta: item('abrir-no-navegador').getBoundingClientRect().height,
        sobraItem: longo.scrollWidth - longo.clientWidth,
        sobraMenu: menu.scrollWidth - menu.clientWidth,
        icone: icone(longo),
        iconeCurto: icone(item('abrir-no-navegador')),
      }
    }, MENU)
    exigir(medida.sobraItem <= 0 && medida.sobraMenu <= 0, passo, 'o nome do perfil passou da largura do menu', medida)
    exigir(medida.altura > medida.alturaCurta, passo, 'o rótulo não quebrou em linhas', medida)
    exigir(medida.icone === medida.iconeCurto, passo, 'o nome do perfil espremeu o ícone', medida)
    exigir(menu.inViewport, passo, 'o menu saiu da janela', menu.rect)
    log(`${passo}: rótulo com ${medida.altura} px de altura (item de uma linha: ${medida.alturaCurta} px)`)
    await page.keyboard.press('Escape')
    await esperarMenuFechado(passo, 'Esc com o perfil')
  }

  /** O menu está no ponto, ou virado para caber com a borda no ponto (2 px de folga). */
  function menuNoPonto(rect, ponto) {
    const perto = (a, b) => Math.abs(a - b) <= 2
    return (perto(rect.left, ponto.x) || perto(rect.right, ponto.x)) &&
      (perto(rect.top, ponto.y) || perto(rect.bottom, ponto.y))
  }

  async function paginaWebBarraEBotao(paginaUrl) {
    const passo = 'L11 Página Web: barra e botão do navegador'
    // O bloco centralizado de novo: os cliques de L10 dentro da página podem ter
    // tirado a câmera do lugar.
    await focar(WEBPAGE_TITLE)
    const barra = blocoWeb().getByRole('textbox', { name: 'Endereço da página' })
    await barra.fill('file:///etc/passwd')
    await barra.press('Enter')
    await esperar(passo, 'a barra explicar a recusa', (id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"] [role="alert"]`)?.textContent ===
        'Endereço não aberto: endereços file: não abrem pelo app, só http e https.', WEBPAGE_ID)
    exigir((await barra.getAttribute('aria-invalid')) === 'true', passo, 'a barra não ficou marcada como inválida')
    // A recusa deixa o foco na barra: um Backspace para corrigir apaga texto,
    // não o bloco selecionado.
    exigir(
      await barra.evaluate((input) => document.activeElement === input),
      passo,
      'a recusa tirou o foco da barra',
    )
    await barra.press('Backspace')
    exigir(await blocoWeb().count() === 1, passo, 'o Backspace na barra apagou o bloco')

    // Uma navegação (Recarregar) troca o texto da barra, e o aviso sai junto.
    // Pelo teclado: numa janela pequena, o botão fica embaixo da barra lateral
    // (ver `faixa`), e o foco sem `preventScroll` rolaria o canvas.
    await blocoWeb().getByRole('button', { name: 'Recarregar' }).evaluate((button) => button.focus({ preventScroll: true }))
    await page.keyboard.press('Enter')
    await esperar(passo, 'o aviso sumir quando a página navega', (id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"] [role="alert"]`) === null, WEBPAGE_ID)
    exigir((await barra.getAttribute('aria-invalid')) === null, passo, 'a barra continuou marcada como inválida')
    await barra.fill(paginaUrl)

    await limparGravadores()
    // Pelo teclado também: a Busca centraliza o bloco com o Elementos fechado e o
    // Elementos reaberto tapa a ponta direita do cabeçalho, onde fica o botão.
    await blocoWeb().getByRole('button', { name: 'Abrir esta página no navegador' }).evaluate((button) => button.focus({ preventScroll: true }))
    await page.keyboard.press('Enter')
    const registro = await gravado()
    exigir(JSON.stringify(registro.opened) === JSON.stringify([paginaUrl]), passo, 'o botão não mandou a página atual', registro)
  }

  // --- passos: pedido de agente --------------------------------------------

  function pedidosDoPerfil() {
    const estado = estadoDaSessao()
    if (!estado?.userData || estado.realProfile) {
      throw new Error('[canvas-smoke:links] gravar pedidos de agente só é permitido num perfil isolado do felixo devtools.')
    }
    const { criarRepositorioDePedidos } = require('../electron/services/fetch-all/agent-requests.cjs')
    return criarRepositorioDePedidos({ pasta: path.join(estado.userData, 'agent-requests') })
  }

  const cartao = () => page.locator('[data-felixo-agent-browser-request]')

  async function pedidoDeAgente() {
    const passo = 'L12 pedido de agente'
    const pedidos = pedidosDoPerfil()
    await limparGravadores()
    await mostrarNotaRenderizadaSeFechada()
    await linkDaNota().focus()

    const primeiro = pedidos.registrar('abrir-pagina', { url: REQUEST_URL, modo: 'embutido', origem: 'canvas-smoke' })
    await cartao().waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, 'o cartão do pedido não apareceu'))
    const texto = (await cartao().textContent()) ?? ''
    exigir(texto.includes('127.0.0.1') && texto.includes(REQUEST_URL), passo, 'o cartão não mostra o destino', { texto })
    exigir(texto.includes('O agente sugeriu a Página Web.'), passo, 'o cartão não mostra a sugestão', { texto })
    // Chegar não é abrir, nem roubar o foco de quem está digitando.
    exigir(
      await page.evaluate((url) => document.activeElement?.getAttribute('href') === url, DOCS_URL),
      passo,
      'o cartão roubou o foco',
    )
    exigir(pedidos.ler(primeiro.id).estado === 'pendente', passo, 'o pedido abriu sozinho', pedidos.ler(primeiro.id))

    await cartao().getByRole('button', { name: 'Recusar', exact: true }).click()
    await esperar(passo, 'o cartão sumir depois de recusar', () =>
      document.querySelector('[data-felixo-agent-browser-request]') === null)
    exigir(pedidos.ler(primeiro.id).estado === 'recusado', passo, 'recusar não resolveu o pedido', pedidos.ler(primeiro.id))

    const antes = await contarPaginasWeb()
    const segundo = pedidos.registrar('abrir-pagina', { url: REQUEST_URL, origem: 'canvas-smoke' })
    // Um de cada vez: a fila anda pela hora do pedido, e dois gravados no
    // mesmo milissegundo empatam.
    await esperar(passo, 'o segundo pedido no cartão', (id) =>
      document.querySelector('[data-felixo-agent-browser-request]')?.getAttribute('data-felixo-agent-browser-request') === id, segundo.id)
    await pausa(20)
    const terceiro = pedidos.registrar('abrir-pagina', { url: `${REQUEST_URL}-2`, origem: 'canvas-smoke' })
    await esperar(passo, 'o cartão com fila', () =>
      document.querySelector('[data-felixo-agent-browser-request]')?.textContent?.includes('+1 na fila') === true)
    await cartao().getByRole('button', { name: 'Abrir como Página Web' }).click()
    await esperarPaginasWeb(passo, 'o bloco do pedido', antes + 1)
    const aceito = pedidos.ler(segundo.id)
    exigir(aceito.estado === 'aceito' && aceito.resultado?.modo === 'embutido' && aceito.resultado?.modoPedido === 'externo',
      passo, 'a escolha da pessoa não ficou gravada', aceito)

    await esperar(passo, 'o próximo pedido no cartão', (id) =>
      document.querySelector('[data-felixo-agent-browser-request]')?.getAttribute('data-felixo-agent-browser-request') === id, terceiro.id)
    await cartao().getByRole('button', { name: 'Recusar', exact: true }).click()
    await esperar(passo, 'a fila esvaziar', () => document.querySelector('[data-felixo-agent-browser-request]') === null)
    exigir(pedidos.ler(terceiro.id).estado === 'recusado', passo, 'o último pedido não foi recusado', pedidos.ler(terceiro.id))

    // Com a gaveta do terminal aberta: responder no cartão não a fecha, e um
    // duplo clique decide só o pedido que a pessoa viu, não o próximo.
    await focar(TERMINAL_TITLE)
    await page.locator('.xterm-helper-textarea').last().waitFor({ state: 'attached', timeout })
    const quarto = pedidos.registrar('abrir-pagina', { url: `${REQUEST_URL}-3`, origem: 'canvas-smoke' })
    await esperar(passo, 'o quarto pedido no cartão', (id) =>
      document.querySelector('[data-felixo-agent-browser-request]')?.getAttribute('data-felixo-agent-browser-request') === id, quarto.id)
    await pausa(20)
    const quinto = pedidos.registrar('abrir-pagina', { url: `${REQUEST_URL}-4`, origem: 'canvas-smoke' })
    await esperar(passo, 'o cartão com fila (gaveta aberta)', () =>
      document.querySelector('[data-felixo-agent-browser-request]')?.textContent?.includes('+1 na fila') === true)
    await cartao().getByRole('button', { name: 'Recusar', exact: true }).dblclick()
    await esperar(passo, 'o quinto pedido no cartão depois do duplo clique', (id) =>
      document.querySelector('[data-felixo-agent-browser-request]')?.getAttribute('data-felixo-agent-browser-request') === id, quinto.id)
    exigir(pedidos.ler(quarto.id).estado === 'recusado', passo, 'o duplo clique não recusou o pedido visto', pedidos.ler(quarto.id))
    exigir(pedidos.ler(quinto.id).estado === 'pendente', passo, 'o duplo clique decidiu também o pedido seguinte', pedidos.ler(quinto.id))
    exigir(
      await page.evaluate(() => {
        const drawer = document.querySelector('[data-canvas-terminal-drawer]')
        return Boolean(drawer) && !drawer.classList.contains('felixo-anim-drawer-out')
      }),
      passo,
      'responder no cartão fechou a gaveta do terminal',
    )
    await cartao().getByRole('button', { name: 'Recusar', exact: true }).click()
    await esperar(passo, 'a fila esvaziar de novo', () => document.querySelector('[data-felixo-agent-browser-request]') === null)
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    exigir((await gravado()).opened.length === 0, passo, 'o cartão abriu o navegador sem clique', await gravado())
  }

  /**
   * Na tela do chat o canvas está desmontado: o cartão é o mesmo, montado no
   * `App`, mas "Abrir como Página Web" vira "Ir para o canvas", que só troca de
   * tela e deixa o pedido esperando.
   */
  async function pedidoDeAgenteNoChat() {
    const passo = 'L15 pedido de agente no chat'
    const pedidos = pedidosDoPerfil()
    const esperarSemCartao = (descricao) =>
      esperar(passo, descricao, () => document.querySelector('[data-felixo-agent-browser-request]') === null)
    const clicar = (nome, descricao) =>
      cartao().getByRole('button', { name: nome, exact: true }).click({ timeout }).catch(() => falhar(passo, descricao))
    await limparGravadores()
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await esperar(passo, 'o canvas sair da tela', () => document.querySelector('.react-flow') === null)

    const primeiro = pedidos.registrar('abrir-pagina', { url: `${REQUEST_URL}-chat`, origem: 'canvas-smoke' })
    await cartao().waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, 'o cartão do pedido não apareceu no chat'))
    await clicar('Recusar', 'o cartão do chat não tem "Recusar"')
    await esperarSemCartao('o cartão sumir depois de recusar no chat')
    exigir(pedidos.ler(primeiro.id).estado === 'recusado', passo, 'recusar no chat não resolveu o pedido', pedidos.ler(primeiro.id))

    const segundo = pedidos.registrar('abrir-pagina', { url: `${REQUEST_URL}-chat-2`, origem: 'canvas-smoke' })
    await clicar('Ir para o canvas', 'o cartão do chat não tem "Ir para o canvas"')
    await checarMontagem(page)
    await cartao().getByRole('button', { name: 'Abrir como Página Web' }).waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'o canvas não mostrou o cartão completo do pedido que esperava'))
    exigir(pedidos.ler(segundo.id).estado === 'pendente', passo, '"Ir para o canvas" decidiu o pedido', pedidos.ler(segundo.id))
    await clicar('Recusar', 'o cartão do canvas não tem "Recusar"')
    await esperarSemCartao('o cartão sumir depois de recusar no canvas')
    exigir((await gravado()).opened.length === 0, passo, 'o cartão abriu o navegador sem clique', await gravado())
  }

  // --- passos: o agente olha a Página Web -------------------------------------

  /** O `felixo` de verdade contra o perfil isolado desta sessão; só responde depois da decisão no cartão. */
  function felixo(argumentos) {
    const cli = path.join(__dirname, '..', 'electron', 'cli', 'felixo.cjs')
    const env = { ...process.env, FELIXO_USER_DATA_DIR: estadoDaSessao().userData }
    return new Promise((resolve) => {
      execFile(process.execPath, [cli, ...argumentos], { env, timeout }, (erro, stdout) =>
        resolve({ codigo: erro ? erro.code : 0, stdout }))
    })
  }

  /**
   * `capturePage()` e a leitura em mundo isolado num guest de verdade, que os
   * testes com fakes não alcançam, e o cartão acompanhando a página que navega.
   */
  async function agenteOlhaAPagina(paginaUrl) {
    const passo = 'L17 Página Web: o agente captura e lê'
    pedidosDoPerfil() // recusa o perfil real
    await focar(WEBPAGE_TITLE)
    await esperar(passo, 'a página local carregar no webview', async (id) => {
      const webview = document.querySelector(`.react-flow__node[data-id="${id}"] webview`)
      try {
        return (await webview.executeJavaScript("document.readyState === 'complete' && document.querySelectorAll('a[href]').length >= 3")) === true
      } catch {
        return false
      }
    }, WEBPAGE_ID)
    // Canvas afastado: é quando o guest é desenhado pequeno e a captura saía borrada.
    for (let vez = 0; vez < 3; vez += 1) {
      await page.locator('.felixo-zoom-pill button[aria-label="Reduzir zoom"]').click()
      await pausa(300)
    }
    const cartaoDeOlhar = page.locator('[data-felixo-agent-webpage-inspect]')

    async function pedir(verbo, botao, antesDeDecidir) {
      const resposta = felixo(['browser', verbo, WEBPAGE_ID, '--json'])
      await cartaoDeOlhar.waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, `o cartão do "${verbo}" não apareceu`))
      await antesDeDecidir?.()
      await cartaoDeOlhar.getByRole('button', { name: botao }).click({ timeout })
      const { codigo, stdout } = await resposta
      await cartaoDeOlhar.waitFor({ state: 'detached', timeout })
      try {
        return { codigo, ...JSON.parse(stdout) }
      } catch {
        return falhar(passo, `o "${verbo}" não devolveu JSON`, { codigo, stdout })
      }
    }

    const captura = await pedir('capture', 'Permitir')
    exigir(captura.codigo === 0 && captura.arquivo, passo, 'a captura falhou', captura)
    const leitura = await pedir('read', 'Permitir')
    exigir(leitura.codigo === 0, passo, 'a leitura falhou', leitura)
    const link = leitura.elementos.find((item) => item.href === INSIDE_PAGE_URL)
    exigir(link, passo, 'o link de cima não veio na leitura', leitura.elementos)
    const senha = leitura.elementos.find((item) => item.sensivel)
    exigir(senha?.nome === '' && !JSON.stringify(leitura).includes('valor-que-nao-sai'), passo, 'o campo de senha vazou', senha)

    // O retângulo lido, levado à escala da imagem, cai no vermelho do link; as
    // listras de 2 px continuam preto e branco (borradas, viram cinza).
    const imagem = await page.evaluate(async ({ b64, x, y, larguraCss }) => {
      const bytes = Uint8Array.from(atob(b64), (letra) => letra.charCodeAt(0))
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
      const desenho = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
      desenho.drawImage(bitmap, 0, 0)
      const escala = bitmap.width / larguraCss
      const pixel = (px, py) => [...desenho.getImageData(Math.round(px * escala), Math.round(py * escala), 1, 1).data]
      return { largura: bitmap.width, altura: bitmap.height, cor: pixel(x, y), preto: pixel(41, 8)[0], branco: pixel(43, 8)[0] }
    }, {
      b64: fs.readFileSync(captura.arquivo).toString('base64'),
      x: link.retangulo.x + 4,
      y: link.retangulo.y + 4,
      larguraCss: captura.viewport.largura,
    })
    exigir(imagem.largura === captura.imagem.largura && imagem.altura === captura.imagem.altura, passo, 'o PNG não tem o tamanho informado', { imagem, captura })
    exigir(imagem.cor[0] > 200 && imagem.cor[1] < 60 && imagem.cor[2] < 60, passo, 'o retângulo lido não bate com a captura', { imagem, link })
    exigir(imagem.preto < 60 && imagem.branco > 195, passo, 'a captura saiu borrada com o canvas afastado', imagem)

    const outra = `${paginaUrl}outra`
    const recusa = await pedir('read', 'Recusar', async () => {
      await page.evaluate(({ id, url }) => {
        void document.querySelector(`.react-flow__node[data-id="${id}"] webview`).executeJavaScript(`location.href = ${JSON.stringify(url)}`)
      }, { id: WEBPAGE_ID, url: outra })
      await esperar(passo, 'o cartão mostrar o endereço novo', (url) =>
        document.querySelector('[data-felixo-agent-webpage-inspect]')?.textContent?.includes(url) === true, outra)
    })
    exigir(recusa.codigo === 3 && recusa.ok === false, passo, 'recusar não devolveu código 3', recusa)
  }

  // --- passos: o agente clica e digita na Página Web --------------------------

  /** Todo arquivo do perfil que contém algum dos textos (UTF-8 ou UTF-16, como o Chromium grava). */
  function arquivosComTexto(pasta, textos) {
    return fs.readdirSync(pasta, { withFileTypes: true }).flatMap((entrada) => {
      const caminho = path.join(pasta, entrada.name)
      if (entrada.isDirectory()) return arquivosComTexto(caminho, textos)
      let bytes
      try {
        bytes = fs.readFileSync(caminho)
      } catch {
        return [] // arquivo travado pelo Chromium, ou apagado no meio da volta
      }
      return textos.some((t) => bytes.includes(t) || bytes.includes(Buffer.from(t, 'utf16le')))
        ? [path.relative(estadoDaSessao().userData, caminho)]
        : []
    })
  }

  /**
   * `felixo browser click`/`type`/`key` num guest de verdade, que os testes com fakes não alcançam: onde o clique
   * cai (também com o canvas afastado e aproximado), a sessão curta, a confirmação de senha
   * e cartão e o texto digitado fora do disco, da tela e da saída do comando.
   */
  async function agenteAgeNaPagina(paginaUrl) {
    const passo = 'L19 Página Web: o agente clica e digita'
    // Trechos que não aparecem em mais nada: a busca no fim é por eles.
    const TEXTOS = { nome: 'texto-comum-7431', senha: 'SenhaCanario-9182', cartao: '4111222233334444' }
    const url = `${paginaUrl}formulario`
    // Junta tudo antes de falhar: uma rodada mostra o conjunto.
    const achados = []
    const conferir = (condicao, mensagem, detalhe) => {
      if (!condicao) achados.push(`${mensagem} ${detalhe === undefined ? '' : JSON.stringify(detalhe)}`)
    }
    const errosDoRenderer = []
    const anotarConsole = (msg) => { if (msg.type() === 'error') errosDoRenderer.push(msg.text()) }
    const anotarErro = (error) => errosDoRenderer.push(String(error.message ?? error))
    page.on('console', anotarConsole)
    page.on('pageerror', anotarErro)

    const cartaoDeAcao = page.locator('[data-felixo-agent-webpage-act]')
    const cartaoDeOlhar = page.locator('[data-felixo-agent-webpage-inspect]')
    const faixaDaSessao = blocoWeb().locator('[data-felixo-agent-act-session]')
    const naPagina = (codigo) => page.evaluate(({ id, codigo }) =>
      document.querySelector(`.react-flow__node[data-id="${id}"] webview`).executeJavaScript(codigo), { id: WEBPAGE_ID, codigo })
    const valorDe = (campo) => naPagina(`document.getElementById('${campo}').value`)
    const saidas = []

    async function ate(ler, pronto) {
      const limite = Date.now() + 5000
      let valor = await ler()
      while (!pronto(valor) && Date.now() < limite) {
        await pausa(100)
        valor = await ler()
      }
      return valor
    }

    /** Um `felixo browser`; `botao` é o que a pessoa clica no cartão (sem ele, a sessão atende sozinha). */
    async function agir(verbo, argumentos, botao, cartao = cartaoDeAcao, antesDeDecidir = undefined) {
      const resposta = felixo(['browser', verbo, WEBPAGE_ID, ...argumentos, '--json'])
      let textoDoCartao = null
      if (botao) {
        await cartao.waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, `o cartão do "${verbo}" não apareceu`, achados))
        textoDoCartao = await cartao.textContent()
        await antesDeDecidir?.()
        await cartao.getByRole('button', { name: botao }).click({ timeout })
      }
      const { codigo, stdout } = await resposta
      saidas.push(stdout)
      if (botao) await cartao.waitFor({ state: 'detached', timeout })
      try {
        return { codigo, textoDoCartao, ...JSON.parse(stdout) }
      } catch {
        return falhar(passo, `o "${verbo}" não devolveu JSON`, { codigo, stdout, achados })
      }
    }

    const centros = {}
    /** Clica no centro que o "read" indicou e confere onde a página recebeu o clique. */
    async function clicar(campo, momento, botao) {
      await naPagina('window.toques.length = 0; document.activeElement?.blur()')
      const { x, y } = centros[campo]
      const resultado = await agir('click', [String(x), String(y)], botao)
      const toques = await ate(() => naPagina('window.toques'), (lista) => lista.length > 0)
      const [id, px, py] = toques[0] ?? []
      const zoom = await page.locator('.felixo-zoom-pill-value').textContent()
      conferir(
        resultado.codigo === 0 && id === campo && Math.abs(px - x) <= 1 && Math.abs(py - y) <= 1,
        `o clique em ${campo} (${momento}, zoom ${zoom}) não caiu onde o read indica`,
        { pedido: [x, y], recebido: toques[0] ?? null, codigo: resultado.codigo },
      )
    }

    async function zoom(botao, vezes) {
      for (let vez = 0; vez < vezes; vez += 1) {
        await page.locator(`.felixo-zoom-pill button[aria-label="${botao}"]`).click()
        await pausa(300)
      }
    }

    try {
      await focar(WEBPAGE_TITLE)
      const barra = blocoWeb().getByRole('textbox', { name: 'Endereço da página' })
      await barra.fill(url)
      await barra.press('Enter')
      await esperar(passo, 'o formulário carregar no webview', async ({ id, url }) => {
        const webview = document.querySelector(`.react-flow__node[data-id="${id}"] webview`)
        try {
          return webview.getURL() === url && (await webview.executeJavaScript('Array.isArray(window.toques)')) === true
        } catch {
          return false
        }
      }, { id: WEBPAGE_ID, url })

      const leitura = await agir('read', [], 'Permitir', cartaoDeOlhar)
      const achar = (teste) => {
        const retangulo = leitura.elementos?.find(teste)?.retangulo
        if (!retangulo) falhar(passo, 'o read não trouxe os três campos', leitura)
        return { x: Math.round(retangulo.x + retangulo.largura / 2), y: Math.round(retangulo.y + retangulo.altura / 2) }
      }
      centros.nome = achar((item) => item.nome === 'Nome')
      centros.senha = achar((item) => item.tipo === 'password')
      centros.cartao = achar((item) => item.sensivel && item.tipo !== 'password')

      // A sessão começa no cartão; antes disso não há faixa.
      conferir(await faixaDaSessao.count() === 0, 'a faixa apareceu antes de a pessoa permitir')
      const altura = await naPagina('window.innerHeight')
      await clicar('nome', 'abrindo a sessão', 'Permitir por 5 min')
      await faixaDaSessao.waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, 'a faixa da sessão não apareceu', achados))
      const contagem = await faixaDaSessao.textContent()
      conferir(/por [45]:\d\d/.test(contagem), 'a faixa não mostra a contagem', contagem)
      conferir((await ate(() => faixaDaSessao.textContent(), (texto) => texto !== contagem)) !== contagem, 'a contagem não anda', contagem)
      const alturaNaSessao = await naPagina('window.innerHeight')
      conferir(alturaNaSessao === altura, 'a faixa mudou o tamanho da página: o read feito antes deixa de valer', { antes: altura, depois: alturaNaSessao })

      // Campo comum: dentro da sessão não há cartão.
      await clicar('nome', 'na sessão')
      const comum = await agir('type', [TEXTOS.nome])
      conferir(comum.codigo === 0 && comum.caracteres === TEXTOS.nome.length, 'digitar no campo comum falhou', comum)
      conferir((await ate(() => valorDe('nome'), Boolean)) === TEXTOS.nome, 'o texto não chegou ao campo comum')

      // Senha: cada digitação pede a sua confirmação, também dentro da sessão.
      await clicar('senha', 'na sessão')
      const recusada = await agir('type', [TEXTOS.senha], 'Recusar')
      conferir(recusada.codigo === 3 && (await valorDe('senha')) === '', 'a senha recusada foi digitada', recusada)
      const confirmada = await agir('type', [TEXTOS.senha], 'Confirmar neste campo', cartaoDeAcao, async () => {
        conferir((await valorDe('senha')) === '', 'a senha foi digitada antes da confirmação')
      })
      conferir(!confirmada.textoDoCartao?.includes(TEXTOS.senha), 'o cartão mostrou a senha', confirmada.textoDoCartao)
      conferir(confirmada.codigo === 0 && confirmada.campoSensivel === 'senha', 'a confirmação da senha falhou', confirmada)
      conferir((await ate(() => valorDe('senha'), Boolean)) === TEXTOS.senha, 'o texto não chegou ao campo de senha')
      const outraVez = await agir('type', ['x'], 'Recusar')
      conferir(outraVez.codigo === 3, 'a segunda digitação na senha não pediu confirmação', outraVez)
      const enter = await agir('key', ['Enter'], 'Recusar')
      conferir(enter.codigo === 3, 'Enter no campo de senha não pediu confirmação', enter)

      // Canvas afastado: o guest é desenhado pequeno, e o clique continua em pixels da página.
      await zoom('Reduzir zoom', 3)
      await clicar('cartao', 'canvas afastado')
      const semCartao = await agir('type', [TEXTOS.cartao], 'Recusar')
      conferir(semCartao.codigo === 3 && (await valorDe('cartao')) === '', 'o cartão recusado foi digitado', semCartao)
      const comCartao = await agir('type', [TEXTOS.cartao], 'Confirmar neste campo')
      conferir(comCartao.codigo === 0 && comCartao.campoSensivel === 'pagamento', 'a confirmação do cartão falhou', comCartao)
      conferir((await ate(() => valorDe('cartao'), Boolean)) === TEXTOS.cartao, 'o texto não chegou ao campo de cartão')
      await zoom('Reduzir zoom', 5)
      await clicar('nome', 'canvas bem afastado')
      await clicar('cartao', 'canvas bem afastado')
      await zoom('Aumentar zoom', 10)
      await clicar('senha', 'canvas aproximado')
      // Sem passo com o bloco fora da vista: o canvas o desmonta (onlyRenderVisibleElements) e a página recarrega.

      // Pelo teclado: com o canvas aproximado, a lista Elementos pode cobrir o rodapé do bloco.
      await faixaDaSessao.getByRole('button', { name: 'Encerrar agora' }).evaluate((botao) => botao.focus({ preventScroll: true }))
      await page.keyboard.press('Enter')
      await faixaDaSessao.waitFor({ state: 'detached', timeout }).catch(() => conferir(false, 'a faixa não saiu ao encerrar'))
      await naPagina('window.toques.length = 0')
      const depois = await agir('click', [String(centros.nome.x), String(centros.nome.y)], 'Recusar')
      conferir(depois.codigo === 3 && (await naPagina('window.toques.length')) === 0, 'depois de encerrar, o clique não pediu o cartão', depois)

      // O texto digitado não sobra em lugar nenhum: saída do comando, tela do app e disco do perfil.
      const textos = Object.values(TEXTOS)
      conferir(!textos.some((t) => saidas.join('').includes(t)), 'o texto digitado voltou na saída do felixo')
      conferir(!textos.some((t) => errosDoRenderer.join('').includes(t)), 'o texto digitado foi ao console')
      const naTela = await page.content()
      conferir(!textos.some((t) => naTela.includes(t)), 'o texto digitado está na tela do app')
      const noDisco = arquivosComTexto(estadoDaSessao().userData, textos)
      conferir(noDisco.length === 0, 'o texto digitado está no disco do perfil', noDisco)
      conferir(errosDoRenderer.length === 0, 'erro no console do renderer', errosDoRenderer.slice(0, 5))
    } finally {
      page.off('console', anotarConsole)
      page.off('pageerror', anotarErro)
    }
    exigir(achados.length === 0, passo, achados.join(' | '))
  }

  // --- passos: "Centralizar ao clicar" da lista Elementos --------------------

  /** Distância (px de tela) entre o centro do bloco e o da área livre, que exclui sidebar, Elementos e gaveta. */
  const desvioDoCentro = (id) =>
    page.evaluate((alvo) => {
      const caixa = (seletor) => document.querySelector(seletor)?.getBoundingClientRect()
      const bloco = caixa(`.react-flow__node[data-id="${alvo}"]`)
      if (!bloco) return null
      const root = caixa('.react-flow')
      const livre = {
        left: caixa('.felixo-workbench-sidebar').right,
        right: document.querySelector('.felixo-elements-inspector.felixo-anim-corner-dock-expanded') ? caixa('.felixo-elements-inspector').left : root.right,
        top: caixa('.felixo-canvas-topbar').bottom,
        bottom: caixa('.felixo-canvas-statusbar').top,
      }
      // Sem área útil (menos de 120 px), o app centraliza na janela inteira do canvas.
      const area = livre.right - livre.left < 120 ? root : livre
      return {
        x: Math.round((bloco.left + bloco.right) / 2 - (area.left + area.right) / 2),
        y: Math.round((bloco.top + bloco.bottom) / 2 - (area.top + area.bottom) / 2),
        bloco: { left: bloco.left, right: bloco.right },
        area: { left: area.left, right: area.right },
      }
    }, id)

  async function elementosCentraliza() {
    const passo = 'L14 Elementos: centralizar ao clicar'
    await focar(NOTE_TITLE)
    const botao = page.getByRole('button', { name: 'Centralizar ao clicar' })
    exigir((await botao.getAttribute('aria-pressed')) === 'false', passo, 'o interruptor não nasceu desligado')
    await botao.click()
    exigir((await botao.getAttribute('aria-pressed')) === 'true', passo, 'o interruptor não ligou')
    // O terminal por último: ele abre a gaveta, e o bloco vai para a área que sobra.
    for (const [id, titulo] of [[WEBPAGE_ID, WEBPAGE_TITLE], [NOTE_ID, NOTE_TITLE], [TERMINAL_ID, TERMINAL_TITLE]]) {
      await page.locator(`button[title="${titulo}"]`).first().click()
      // A gaveta entra em 180 ms e a câmera anda em 240 ms.
      await pausa(900)
      const desvio = await desvioDoCentro(id)
      exigir(desvio && Math.abs(desvio.x) <= 4 && Math.abs(desvio.y) <= 4, passo, `"${titulo}" não ficou no centro da área livre`, desvio)
    }
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    await botao.click()
    await focar(NOTE_TITLE)
  }

  async function executar() {
    const pagina = await subirPaginaLocal()
    DOCS_URL = `${pagina.url}docs`
    REQUEST_URL = `${pagina.url}pedido`
    try {
      await prepararCanvas('L0 canvas', pagina.url)
      await markdownComMouse()
      await markdownComTeclado()
      await markdownEscolhas()
      await markdownRecusadoEEmail()
      await markdownCliqueDireitoEToque()
      const { xterm, ponto } = await terminalTexto()
      await terminalOsc8(xterm)
      await terminalStreaming(xterm, ponto)
      await terminalCabeNaGaveta()
      await terminalUrlQuebrada(xterm)
      await terminalPerguntaComMenuAberto(xterm)
      await terminalToque(xterm)
      await paginaWebMenuDeLink(pagina.url)
      await paginaWebBarraEBotao(pagina.url)
      await pedidoDeAgente()
      await pedidoDeAgenteNoChat()
      await elementosCentraliza()
      await agenteOlhaAPagina(pagina.url)
      await paginaWebRotuloDoPerfil(pagina.url)
      await agenteAgeNaPagina(pagina.url)
      log('L0–L19 ok: Markdown, terminal (texto, OSC 8, streaming, URL quebrada, pergunta com o menu aberto, toque), Página Web, pedido de agente (canvas e chat), centralizar pela lista, captura e leitura pelo agente, perfil no menu, clique e digitação do agente')
    } finally {
      await pagina.fechar()
    }
  }

  return { executar }
}

module.exports = { criarSessaoDeLinks }
