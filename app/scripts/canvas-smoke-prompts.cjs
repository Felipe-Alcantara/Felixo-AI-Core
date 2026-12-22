'use strict'

/**
 * Sessão E do smoke do canvas: os caminhos por onde um pedido chega ao
 * terminal de um agente, clicados no app de verdade.
 *
 * O E2E do store (`src/features/canvas/terminal/prompt-origins-e2e.test.ts`)
 * prova o conteúdo de cada origem byte a byte; aqui o que se prova é o que a
 * pessoa vê: o retorno de cada painel, o nome no cartão do bloco, o aviso do
 * fallback e o que o canvas grava. Passos:
 *
 * - P1 catálogo: um prompt digitado no terminal aberto, sem Enter (quem
 *   envia é a pessoa);
 * - P2 combinação: dois prompts marcados e digitados juntos, na ordem;
 * - P3 fallback: a pasta dos arquivos de contexto some e o texto vai direto,
 *   com retorno próprio no painel e o aviso no cartão;
 * - P4 skill da biblioteca, ativada pelo painel de skills;
 * - P5 sem terminal aberto: o prompt vai para a área de transferência;
 * - P6 o que o canvas gravou: só a metadata da última inserção, sem o corpo;
 * - P7 com barra, painel, gaveta e Elementos abertos, em 1008×655, 1280×720 e
 *   1920×1080: nada se cobre, todo controle do painel recebe o clique, o
 *   layout não fica se mexendo e "Enquadrar todos os blocos" não esconde bloco;
 * - P8 com Novo bloco, Organizar ou Gerar imagem aberto, um clique no terminal
 *   fecha o popover e o que se digita chega à CLI.
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo, com a CLI
 * roteirizada no processo principal (`FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`), que
 * ecoa o que recebe: nenhuma CLI real roda, e a área de transferência é
 * trocada por um gravador dentro da página.
 */

const fs = require('node:fs')
const path = require('node:path')
const { definirViewport } = require('./canvas-smoke-wait.cjs')
const { removeTreeSync } = require('./build-output.cjs')

const TERMINAL_ID = 'prompts-terminal'
const TERMINAL_TITLE = 'Terminal de prompts'
const CARD = `.react-flow__node[data-id="${TERMINAL_ID}"]`

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:prompts] ${passo}: ${mensagem}${extra}`)
}

function exigir(condicao, passo, mensagem, detalhe) {
  if (!condicao) falhar(passo, mensagem, detalhe)
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   estadoDaSessao: () => { userData?: string } | null,
 *   timeoutMs: number,
 *   log?: (message: string) => void,
 * }} deps
 */
function criarSessaoDePrompts(deps) {
  const { page, checarMontagem, estadoDaSessao } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:prompts] ${message}`))
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function esperar(passo, descricao, predicate, arg) {
    try {
      await page.waitForFunction(predicate, arg, { timeout })
    } catch (error) {
      const tela = await page.evaluate(() => [...document.querySelectorAll('.xterm-rows')].map((rows) => (rows.textContent ?? '').slice(-400)))
      falhar(passo, `${descricao} não aconteceu em ${timeout} ms (${error.message.split('\n')[0]})`, { fimDoTerminal: tela })
    }
  }

  async function prepararCanvas(passo) {
    const result = await page.evaluate(async (node) => {
      const bridge = window.felixo.canvas
      const cleared = await bridge.clear()
      if (!cleared?.ok) return { ok: false, message: cleared?.message }
      const saved = await bridge.save(node)
      return saved?.ok ? { ok: true } : { ok: false, message: saved?.message }
    }, {
      id: TERMINAL_ID,
      type: 'terminal',
      position: { x: 0, y: 0 },
      width: 520,
      height: 360,
      data: { label: TERMINAL_TITLE, command: 'claude', args: [], cwd: '', launchMode: 'agent' },
    })
    exigir(result.ok, passo, 'o canvas de prompts não foi gravado', result)
    await page.reload()
    await checarMontagem(page)
    // Nada sai da máquina: a área de transferência vira um gravador.
    await page.evaluate(() => {
      window.__promptsSmoke = { copied: [] }
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: {
          writeText: async (text) => {
            window.__promptsSmoke.copied.push(String(text))
          },
        },
      })
    })
    await esperar(passo, 'o bloco de terminal montar', (card) => Boolean(document.querySelector(card)), CARD)
  }

  /**
   * Clique de mouse real no centro do controle: antes de clicar, confere com
   * `elementFromPoint` que nenhuma outra superfície está por cima dele.
   */
  async function acionar(locator) {
    await locator.scrollIntoViewIfNeeded()
    await locator.click({ trial: true, timeout }) // espera o controle parar de se mover
    const alvo = await locator.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect()
      const x = left + width / 2
      const y = top + height / 2
      const topo = document.elementFromPoint(x, y)
      return { x, y, recebe: Boolean(topo) && (element === topo || element.contains(topo)), topo: topo?.outerHTML.slice(0, 160) }
    })
    exigir(alvo.recebe, 'clique', 'outra superfície cobre o controle', alvo)
    await page.mouse.click(alvo.x, alvo.y)
  }

  function terminalContem(procurado) {
    return [...document.querySelectorAll('.xterm-rows')].some((rows) =>
      (rows.textContent ?? '').replace(/ /g, ' ').includes(procurado))
  }

  /**
   * O texto longo sai da CLI roteirizada de uma vez, e o começo dele já está no histórico quando o eco termina: sobe a
   * rolagem, como a pessoa faria, até achar o que procura, e volta ao fim.
   */
  async function esperarNoHistorico(passo, descricao, procurado) {
    await esperarEcoTerminar(passo)
    const tela = page.locator('.xterm-screen').last()
    await tela.hover()
    for (let volta = 0; volta < 60; volta += 1) {
      if (await page.evaluate(terminalContem, procurado)) {
        await page.mouse.wheel(0, 100_000)
        return
      }
      await page.mouse.wheel(0, -240)
      await pausa(60)
    }
    falhar(passo, `${descricao}: o texto não está na tela nem no histórico do terminal`)
  }

  /** Espera a CLI roteirizada terminar de ecoar os prompts anteriores, para o prazo do passo seguinte não contar a fila. */
  async function esperarEcoTerminar(passo) {
    const lerTerminal = () => page.evaluate(() => [...document.querySelectorAll('.xterm-rows')].map((rows) => rows.textContent).join('\n'))
    const limite = Date.now() + 180_000
    let anterior = await lerTerminal()
    while (Date.now() < limite) {
      await pausa(1_500)
      const atual = await lerTerminal()
      if (atual === anterior) return
      anterior = atual
    }
    falhar(passo, 'o eco dos prompts anteriores não terminou')
  }

  /** O item de um terminal na lista "Elementos" seleciona o bloco e abre a gaveta (a vista do canvas não muda). */
  async function abrirTerminal(passo, { comTextoPendente = false } = {}) {
    const item = page.locator(`button[title="${TERMINAL_TITLE}"]`).first()
    if (!(await item.isVisible())) {
      const abrir = page.getByRole('button', { name: 'Abrir elementos' })
      if (await abrir.isVisible()) await abrir.click()
    }
    await item.click()
    await pausa(450)
    await page.locator('.xterm-helper-textarea').last().waitFor({ state: 'attached', timeout })
      .catch(() => falhar(passo, 'a gaveta do terminal não abriu'))
    if (comTextoPendente) {
      // O texto à espera do Enter ocupa várias linhas, como nas CLIs de verdade, e empurra o prompt para o histórico.
      await esperar(passo, 'o texto pendente na CLI roteirizada', terminalContem, 'context read')
      await esperarNoHistorico(passo, 'o prompt da CLI roteirizada', '❯')
    } else {
      await esperar(passo, 'o prompt da CLI roteirizada', terminalContem, '❯')
    }
    // Como a pessoa faz para usar os painéis com o terminal aberto: sem fixar,
    // o clique na barra lateral fecha a gaveta, e o prompt iria para a área de
    // transferência em vez do terminal.
    // "Fixar terminal" mora no menu "⋯" do cabeçalho, com a marca de ligado.
    const menu = page.getByRole('button', { name: 'Mais opções do terminal' })
    const fixar = page.getByRole('menuitemcheckbox', { name: 'Fixar terminal' })
    await acionar(menu)
    if ((await fixar.getAttribute('aria-checked')) === 'true') await page.keyboard.press('Escape')
    else await acionar(fixar)
    await acionar(menu)
    await page.locator('[role="menuitemcheckbox"][aria-label="Fixar terminal"][aria-checked="true"]').waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'a gaveta do terminal não ficou fixada'))
    await page.keyboard.press('Escape')
  }

  /**
   * Abre um painel do menu de ferramentas (ou só confirma que já está aberto).
   * A seção "Ferramentas" da barra lateral nasce recolhida.
   */
  async function abrirPainel(passo, nome, panelId) {
    const panel = page.locator(`[data-felixo-canvas-panel="${panelId}"]`)
    if (!(await panel.isVisible())) {
      const secao = page.locator('button[data-felixo-tour-anchor="secao-ferramentas"]')
      // Janela pequena (CI: 1008×655) com a gaveta fixada: a barra lateral recolhe sozinha, só o trilho, e a pessoa a reabre por ele.
      const abrirMenu = page.getByRole('button', { name: 'Abrir menu do canvas' })
      // O rótulo "Abrir menu do canvas" só existe com a barra recolhida (o conteúdo recolhido segue com caixa, então isVisible da seção engana).
      if (await abrirMenu.isVisible()) {
        await acionar(abrirMenu)
        await page.getByRole('button', { name: 'Fechar menu do canvas' }).waitFor({ state: 'visible', timeout })
      }
      if ((await secao.getAttribute('aria-expanded')) !== 'true') await acionar(secao)
      await acionar(page.getByRole('group', { name: 'Ferramentas auxiliares' })
        .getByRole('button', { name: nome, exact: true }))
    }
    await panel.waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, `o painel ${nome} não abriu`))
    return panel
  }

  /** O nome mostrado no cartão do bloco, e se veio da origem ou do texto. */
  function ultimoPromptNoCartao(card) {
    const element = document.querySelector(`${card} [data-felixo-last-prompt]`)
    return element ? { tipo: element.getAttribute('data-felixo-last-prompt'), texto: element.textContent ?? '' } : null
  }

  async function esperarCartao(passo, nome) {
    await esperar(passo, `o cartão mostrar "${nome}"`, ({ card, nome }) => {
      const element = document.querySelector(`${card} [data-felixo-last-prompt="nome"]`)
      return Boolean(element) && (element.textContent ?? '').includes(nome)
    }, { card: CARD, nome })
  }

  async function esperarRetorno(passo, escopo, resultado, texto) {
    await esperar(passo, `o retorno "${resultado}" aparecer`, ({ escopo, resultado, texto }) => {
      const element = document.querySelector(`${escopo} [data-felixo-delivery-feedback="${resultado}"]`)
      return Boolean(element) && (element.textContent ?? '').includes(texto)
    }, { escopo, resultado, texto })
  }

  /** Os dois primeiros prompts da lista, com o nome lido do rótulo da caixa de seleção. */
  async function doisPrompts(passo, panel) {
    const itens = await panel.locator('[data-felixo-prompt-id]').evaluateAll((elements) =>
      elements.slice(0, 2).map((element) => ({
        id: element.getAttribute('data-felixo-prompt-id'),
        nome: (element.querySelector('input[type="checkbox"]')?.getAttribute('aria-label') ?? '').replace(/^Selecionar /, ''),
      })))
    exigir(itens.length === 2 && itens.every((item) => item.id && item.nome), passo, 'o catálogo não tem dois prompts', itens)
    return itens
  }

  async function catalogo(prompts) {
    const passo = 'P1 catálogo'
    const panel = await abrirPainel(passo, 'Prompts', 'prompts')
    const [primeiro] = prompts ?? (await doisPrompts(passo, panel))
    const item = `[data-felixo-prompt-id="${primeiro.id}"]`
    await acionar(page.locator(`${item} [data-felixo-prompt-insert]`))
    await esperarRetorno(passo, item, 'sent', 'Digitado no terminal aberto.')
    await esperarCartao(passo, primeiro.nome)
    // A CLI roteirizada ecoa o que recebe: a referência do arquivo, com o comando entre aspas.
    await esperar(passo, 'o terminal receber a referência do arquivo de contexto', terminalContem, 'context read "felixo-context-')
  }

  async function combinacao(prompts) {
    const passo = 'P2 combinação'
    const panel = await abrirPainel(passo, 'Prompts', 'prompts')
    for (const prompt of prompts) {
      await acionar(panel.getByRole('checkbox', { name: `Selecionar ${prompt.nome}` }))
    }
    await acionar(panel.getByRole('button', { name: /Enviar conjunto/ }))
    await esperarRetorno(passo, '[data-felixo-canvas-panel="prompts"]', 'sent', '2 prompts combinados e digitados')
    await esperarCartao(passo, `${prompts[0].nome}, ${prompts[1].nome}`)
    for (const prompt of prompts) {
      await acionar(panel.getByRole('checkbox', { name: `Selecionar ${prompt.nome}` }))
    }
  }

  /**
   * A pasta dos arquivos de contexto vira um arquivo comum: a gravação falha
   * nos três sistemas, e o app usa o fallback inline de verdade.
   */
  async function fallback(prompts) {
    const passo = 'P3 fallback'
    await esperarEcoTerminar(passo)
    const userData = estadoDaSessao()?.userData
    exigir(Boolean(userData), passo, 'a sessão não informou a pasta do perfil')
    const deliveries = path.join(userData, 'context-deliveries')
    removeTreeSync(deliveries)
    fs.writeFileSync(deliveries, 'o smoke trocou a pasta por um arquivo para forçar o fallback')
    try {
      const panel = await abrirPainel(passo, 'Prompts', 'prompts')
      const segundo = prompts[1]
      const item = `[data-felixo-prompt-id="${segundo.id}"]`
      await acionar(panel.locator(`${item} [data-felixo-prompt-insert]`))
      await esperarRetorno(passo, item, 'sent-inline', 'arquivo temporário do contexto falhou')
      await esperarCartao(passo, segundo.nome)
      await esperar(passo, 'o aviso de fallback no cartão', (card) =>
        Boolean(document.querySelector(`${card} [data-felixo-context-warning]`)), CARD)
      await esperarNoHistorico(passo, 'o terminal receber o texto com o aviso', 'AVISO DO FELIXO AI CORE')
    } finally {
      removeTreeSync(deliveries)
      fs.mkdirSync(deliveries, { recursive: true })
    }
  }

  async function skill() {
    const passo = 'P4 skill'
    const panel = await abrirPainel(passo, 'Skills', 'skills')
    const item = panel.locator('[data-felixo-skill-id]').first()
    await item.waitFor({ state: 'visible', timeout }).catch(() => falhar(passo, 'a biblioteca de skills está vazia'))
    const nome = ((await item.locator('span').first().textContent()) ?? '').trim()
    exigir(Boolean(nome), passo, 'a skill não tem nome visível')
    await acionar(item.locator('[data-felixo-skill-activate]'))
    await esperarRetorno(passo, '[data-felixo-canvas-panel="skills"]', 'sent', 'Digitada no terminal aberto.')
    await esperarCartao(passo, nome)
    return nome
  }

  async function semTerminalAberto(prompts, skillNome) {
    const passo = 'P5 sem terminal aberto'
    await acionar(page.getByRole('button', { name: 'Fechar terminal' }))
    await page.locator('.xterm-helper-textarea').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
    const panel = await abrirPainel(passo, 'Prompts', 'prompts')
    const item = `[data-felixo-prompt-id="${prompts[0].id}"]`
    await acionar(panel.locator(`${item} [data-felixo-prompt-insert]`))
    await esperarRetorno(passo, item, 'copied', 'copiado para a área de transferência')
    const copiado = await page.evaluate(() => window.__promptsSmoke.copied)
    exigir(copiado.length === 1 && copiado[0].trim().length > 0, passo, 'o prompt não foi para a área de transferência', copiado)
    // Nada foi enviado ao terminal: o cartão continua na skill.
    const cartao = await page.evaluate(ultimoPromptNoCartao, CARD)
    exigir(cartao?.texto.includes(skillNome), passo, 'copiar mudou o último prompt do cartão', cartao)
  }

  async function gravado(skillNome) {
    const passo = 'P6 gravado'
    await esperar(passo, 'o canvas gravar a última inserção', async ({ id, nome }) => {
      const listed = await window.felixo.canvas.list()
      const nodes = listed?.nodes ?? listed ?? []
      const node = nodes.find((candidate) => candidate.id === id)
      return node?.data?.lastPromptInsertion?.name === nome
    }, { id: TERMINAL_ID, nome: skillNome })
    const insertion = await page.evaluate(async (id) => {
      const listed = await window.felixo.canvas.list()
      const nodes = listed?.nodes ?? listed ?? []
      return nodes.find((candidate) => candidate.id === id)?.data?.lastPromptInsertion ?? null
    }, TERMINAL_ID)
    exigir(insertion?.source === 'skill', passo, 'a origem gravada não é skill', insertion)
    exigir(!('content' in insertion), passo, 'o corpo do prompt foi gravado no canvas', Object.keys(insertion))
  }

  /** Retângulos visíveis das superfícies e dos blocos, arredondados. */
  function lerLayout() {
    const caixa = (element) => {
      if (!element || element.closest('[aria-hidden="true"]')) return null
      const { left, top, right, bottom } = element.getBoundingClientRect()
      return right > left ? [left, top, right, bottom].map(Math.round) : null
    }
    const um = (selector) => caixa(document.querySelector(selector))
    return {
      superficies: {
        barra: um('.felixo-workbench-sidebar'),
        painel: um('[data-felixo-canvas-panel]'),
        gaveta: um('[data-canvas-terminal-drawer]'),
        elementos: um('.felixo-elements-inspector'),
        zoom: um('.felixo-zoom-pill-panel'),
      },
      barraRecolhida: Boolean(document.querySelector('.felixo-workbench-sidebar.is-collapsed')),
      blocos: [...document.querySelectorAll('.react-flow__node')].map(caixa),
    }
  }

  /** Espera a transição acabar e exige 1 s inteiro sem mudança nenhuma: laço de redimensionar aparece aqui. */
  async function layoutParado(passo) {
    let anterior = ''
    let iguais = 0
    for (let leitura = 0; leitura < 60; leitura += 1) {
      const atual = JSON.stringify(await page.evaluate(lerLayout))
      iguais = atual === anterior ? iguais + 1 : 0
      if (iguais === 10) return JSON.parse(atual)
      anterior = atual
      await pausa(100)
    }
    return falhar(passo, 'o layout não parou de se mexer', JSON.parse(anterior))
  }

  const cruzam = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 1 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 1

  function exigirSemSobreposicao(passo, { superficies }) {
    const visiveis = Object.entries(superficies).filter(([, caixa]) => caixa)
    for (const [i, [nomeA, a]] of visiveis.entries()) {
      for (const [nomeB, b] of visiveis.slice(i + 1)) {
        exigir(!cruzam(a, b), passo, `${nomeA} e ${nomeB} se sobrepõem`, superficies)
      }
    }
  }

  async function exigirPainelClicavel(passo, panel) {
    const cobertos = await panel.evaluate((root) => {
      const controles = [...root.querySelectorAll('button, input, select, textarea, a[href], [role="separator"]')]
        .filter((element) => element.getClientRects().length > 0)
      const falhas = controles.flatMap((element) => {
        element.scrollIntoView({ block: 'center' })
        const { left, top, width, height } = element.getBoundingClientRect()
        const topo = document.elementFromPoint(left + width / 2, top + height / 2)
        // O seletor de arquivo é invisível: quem recebe o clique por ele é o rótulo.
        const alvo = element.type === 'file' ? element.closest('label') : element
        return topo && alvo.contains(topo) ? [] : [{ controle: element.outerHTML.slice(0, 140), topo: topo?.outerHTML.slice(0, 140) }]
      })
      return { total: controles.length, falhas }
    })
    exigir(cobertos.total > 5 && cobertos.falhas.length === 0, passo, 'controle do painel não recebe o clique', cobertos)
    return cobertos.total
  }

  async function exigirVerTudo(passo) {
    await acionar(page.getByRole('button', { name: 'Enquadrar todos os blocos' }))
    const layout = await layoutParado(passo)
    exigir(layout.blocos.length === 2, passo, 'faltou bloco no canvas', layout)
    for (const bloco of layout.blocos) {
      for (const [nome, caixa] of Object.entries(layout.superficies)) {
        // A pílula de zoom flutua no rodapé do canvas; as colunas é que não podem cobrir bloco.
        exigir(nome === 'zoom' || !caixa || !cruzam(bloco, caixa), passo, `"ver tudo" deixou bloco sob ${nome}`, layout)
      }
      exigir(bloco[0] >= 0 && bloco[1] >= 0, passo, '"ver tudo" deixou bloco fora da tela', layout)
    }
  }

  async function layoutSemSobreposicao() {
    const original = await page.evaluate(() => ({ width: window.innerWidth, height: window.innerHeight }))
    await page.evaluate(() => window.felixo.canvas.save({
      id: 'prompts-nota', type: 'note', position: { x: 900, y: 500 }, width: 240, height: 180, data: { text: 'canto' },
    }))
    await page.reload()
    await checarMontagem(page)

    for (const viewport of [{ width: 1920, height: 1080 }, { width: 1280, height: 720 }, { width: 1008, height: 655 }]) {
      const passo = `P7 ${viewport.width}x${viewport.height}`
      await definirViewport(page, viewport, { timeoutMs: timeout })
      if (viewport.width === 1920) await abrirTerminal(passo, { comTextoPendente: true })
      const panel = await abrirPainel(passo, 'Prompts', 'prompts')
      const abrirMenu = page.getByRole('button', { name: 'Abrir menu do canvas' })
      if (await abrirMenu.isVisible()) await acionar(abrirMenu)
      const aberto = await layoutParado(passo)
      exigir(!aberto.barraRecolhida, passo, 'a barra aberta à mão recolheu sozinha', aberto)
      exigir(Boolean(aberto.superficies.elementos) === (viewport.width === 1920), passo, 'Elementos no estado errado', aberto)
      exigirSemSobreposicao(passo, aberto)
      exigir(!(await page.locator('[data-canvas-layout-warning]').isVisible()), passo, 'aviso de pouco espaço com tudo cabendo', aberto)
      const controles = await exigirPainelClicavel(passo, panel)
      await exigirVerTudo(passo)

      if (viewport.width < 1920) {
        await acionar(page.getByRole('button', { name: 'Abrir elementos' }))
        const comLista = await layoutParado(passo)
        exigir(Boolean(comLista.superficies.elementos), passo, 'Elementos aberto à mão recolheu sozinho', comLista)
        exigir(comLista.barraRecolhida, passo, 'a barra devia ceder ao Elementos aberto à mão', comLista)
        exigirSemSobreposicao(passo, { superficies: { ...comLista.superficies, zoom: null } })
        await exigirPainelClicavel(passo, panel)
      }

      const alca = await page.locator('[data-felixo-terminal-drawer-resize-handle]').boundingBox()
      await page.mouse.move(alca.x + alca.width / 2, alca.y + alca.height / 2)
      await page.mouse.down()
      await page.mouse.move(alca.x - 120, alca.y + alca.height / 2, { steps: 8 })
      await page.mouse.up()
      exigirSemSobreposicao(passo, { superficies: { ...(await layoutParado(passo)).superficies, zoom: null } })
      log(`${passo} ok: ${controles} controles do painel recebem o clique`)
    }

    await definirViewport(page, { width: 1920, height: 1080 }, { timeoutMs: timeout })
    const devolvido = await layoutParado('P7 volta')
    exigir(!devolvido.barraRecolhida && Boolean(devolvido.superficies.elementos), 'P7 volta', 'a janela larga não devolveu o que estava aberto', devolvido)
    await definirViewport(page, original, { timeoutMs: timeout })
  }

  async function popoversDaBarra() {
    await definirViewport(page, { width: 1920, height: 1080 }, { timeoutMs: timeout })
    const barra = page.locator('.felixo-sidebar-content')
    for (const [caso, abridor, nome] of [
      ['novo-bloco', barra.getByRole('button', { name: /^Novo bloco/ }), 'Criar bloco Novo bloco'],
      ['organizar', barra.getByRole('button', { name: 'Modos de organização' }), 'Modos de organização do canvas'],
      ['gerar-imagem', barra.getByRole('button', { name: /^Gerar imagem/ }), 'Gerar imagem com o Openia'],
    ]) {
      const passo = `P8 ${caso}`
      const popover = `[role="group"][aria-label="${nome}"]`
      await acionar(abridor)
      await esperar(passo, 'o popover abrir com o foco dentro', (seletor) => document.querySelector(seletor)?.contains(document.activeElement), popover)
      // Última linha, à direita: no meio da tela o clique pode cair num link. Os 40 px desviam da barra de rolagem do
      // xterm, que cancela o pointerdown (não sai mousedown, e o popover não fecha).
      const tela = await page.locator('.xterm-screen').last().boundingBox()
      await page.mouse.click(tela.x + tela.width - 40, tela.y + tela.height - 8)
      await esperar(passo, 'o popover fechar', (seletor) => !document.querySelector(seletor), popover)
      // O popover que devolve o foco ao botão faz isso um quadro depois de fechar; na janela escondida o quadro demora.
      await page.evaluate(() => new Promise((pronto) => requestAnimationFrame(() => requestAnimationFrame(pronto))))
      await page.keyboard.press('Control+C') // limpa a linha que os passos anteriores deixaram sem Enter
      const digitado = `digitado-apos-${caso}`
      await page.keyboard.type(digitado)
      await esperar(passo, 'o texto digitado chegar ao terminal', terminalContem, digitado)
    }
  }

  async function executar() {
    // O tamanho da janela da CI do Windows, também em quem roda à mão numa tela maior.
    await definirViewport(page, { width: 1008, height: 655 }, { timeoutMs: timeout })
    await prepararCanvas('P0 canvas')
    await abrirTerminal('P0 terminal')
    const prompts = await doisPrompts('P0 catálogo', await abrirPainel('P0 catálogo', 'Prompts', 'prompts'))
    await catalogo(prompts)
    await combinacao(prompts)
    await fallback(prompts)
    const skillNome = await skill()
    await semTerminalAberto(prompts, skillNome)
    await gravado(skillNome)
    await layoutSemSobreposicao()
    await popoversDaBarra()
    log('P0–P8 ok: catálogo, combinação, fallback, skill, área de transferência, gravação, layout sem sobreposição e digitação depois dos popovers da barra')
  }

  return { executar }
}

module.exports = { criarSessaoDePrompts }
