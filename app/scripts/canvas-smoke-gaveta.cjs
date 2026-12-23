'use strict'

/**
 * Sessão N do smoke do canvas: a gaveta dividida no app de verdade, com 2 e 4
 * agentes abertos por Ctrl/Cmd+clique. O redutor tem testes; a tela não tinha.
 *
 * Quem prova o foco é o eco: cada PTY roteirizado devolve só o que foi escrito
 * nele, então um texto digitado só pode aparecer na saída do PTY em foco. Vale
 * com o foco por clique, por atalho, no painel recém-aberto e com zoom. Fechar
 * um painel não encerra o agente: nenhum `pty:exit`, e o que ele imprimiu fora
 * da gaveta está na tela quando volta. Por último, a vista é arrastada até o
 * cartão sair dela: ele é desmontado com a gaveta aberta e, ao fechar, o foco
 * volta ao botão dele.
 *
 * Antes da gaveta, os mesmos quatro agentes provam o envio em massa: a mesma
 * mensagem com dois marcados só pode chegar a esses dois.
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo, com a CLI
 * roteirizada no processo principal (`FELIXO_DEVTOOLS_FAKE_CLI_PTY=1`).
 */

const fs = require('node:fs')
const path = require('node:path')
const { definirViewport, esperarAte } = require('./canvas-smoke-wait.cjs')

const [A, B, C, D] = ['gaveta-a', 'gaveta-b', 'gaveta-c', 'gaveta-d']
const AGENTES = [A, B, C, D]
const DRAWER = '[data-canvas-terminal-drawer]'
// A tela do Xvfb do CI, igual nos três sistemas.
const VIEWPORT = { width: 1280, height: 800 }

const pty = (id) => `canvas:${id}`
const painel = (id) => `${DRAWER} [data-felixo-terminal-pane="${id}"]`

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:gaveta] ${passo}: ${mensagem}${extra}`)
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   timeoutMs: number,
 *   estadoDaSessao: () => { userData?: string } | null,
 *   log?: (message: string) => void,
 * }} deps
 */
function criarSessaoDaGaveta(deps) {
  const { page, checarMontagem, timeoutMs, estadoDaSessao } = deps
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:gaveta] ${message}`))
  /** Texto digitado → agente que tinha de recebê-lo. Nenhum outro PTY pode tê-lo. */
  const marcas = new Map()

  async function esperar(passo, descricao, check, estado) {
    if (await esperarAte(check, { timeoutMs })) return
    falhar(passo, `${descricao} não aconteceu em ${timeoutMs} ms`, await estado?.().catch(() => null))
  }

  const eco = () => page.evaluate(() => window.__felixoEco)
  const encerrados = () => page.evaluate(() => window.__felixoEncerrados)
  const telaDe = (id) => page.evaluate((seletor) =>
    (document.querySelector(`${seletor} .xterm-rows`)?.textContent ?? '').replace(/\u00a0/g, ' '), painel(id))
  const emFoco = () => page.evaluate((drawer) => ({
    marcado: [...document.querySelectorAll(`${drawer} [data-felixo-pane-focused="true"]`)].map((item) => item.dataset.felixoTerminalPane),
    teclado: document.activeElement?.closest('[data-felixo-terminal-pane]')?.dataset.felixoTerminalPane ?? null,
  }), DRAWER)
  /** O mosaico como está desenhado: um retângulo por painel. */
  const arranjo = () => page.evaluate((drawer) =>
    [...document.querySelectorAll(`${drawer} [data-felixo-mosaic-pane]`)]
      .map((item) => {
        const { x, y, width, height } = item.getBoundingClientRect()
        return { id: item.dataset.felixoMosaicPane, x: Math.round(x), y: Math.round(y), w: Math.round(width), h: Math.round(height) }
      })
      .sort((a, b) => a.id.localeCompare(b.id)), DRAWER)

  async function prepararCanvas(passo) {
    await definirViewport(page, VIEWPORT, { timeoutMs })
    const result = await page.evaluate(async (ids) => {
      const cleared = await window.felixo.canvas.clear()
      if (!cleared?.ok) return { ok: false, message: cleared?.message }
      for (const [indice, id] of ids.entries()) {
        const saved = await window.felixo.canvas.save({
          id,
          type: 'terminal',
          position: { x: (indice % 2) * 460, y: Math.floor(indice / 2) * 320 },
          width: 420,
          height: 280,
          data: { label: `Agente ${id}`, command: 'claude', args: [], cwd: '', launchMode: 'agent' },
        })
        if (!saved?.ok) return { ok: false, message: saved?.message }
      }
      return { ok: true }
    }, AGENTES)
    if (!result.ok) falhar(passo, 'o canvas não foi gravado', result)
    await page.reload()
    await checarMontagem(page)
    await page.evaluate(() => {
      window.__felixoEco = {}
      window.__felixoEncerrados = []
      window.felixo.pty.onData(({ sessionId, data }) => {
        window.__felixoEco[sessionId] = (window.__felixoEco[sessionId] ?? '') + data
      })
      window.felixo.pty.onExit(({ sessionId }) => window.__felixoEncerrados.push(sessionId))
    })
    await enquadrar()
    const atividades = () => page.evaluate((ids) => ids.map((id) =>
      document.querySelector(`.react-flow__node[data-id="${id}"] [data-activity]`)?.getAttribute('data-activity') ?? null), AGENTES)
    // O que se digita antes de a CLI abrir se perde.
    await esperar(passo, 'os quatro agentes ficarem ociosos', async () =>
      (await atividades()).every((atividade) => atividade === 'idle'), atividades)
  }

  // `dispatchEvent` não gera mousedown fora da gaveta, que fecharia a de um painel só.
  const enquadrar = () => page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')

  /** Clique de verdade no botão do bloco; `ControlOrMeta` é o Ctrl/Cmd+clique. */
  async function clicarNoBloco(passo, id, modifiers = []) {
    const seletor = `.react-flow__node[data-id="${id}"] [data-terminal-expand-trigger="${id}"]`
    // A gaveta estreita o canvas: reenquadra até o botão estar à vista, sem nada por cima.
    await esperar(passo, `o botão do bloco ${id} ficar à vista`, async () => {
      await enquadrar()
      return page.evaluate((alvo) => {
        const botao = document.querySelector(alvo)
        if (!botao) return false
        const { x, y, width, height } = botao.getBoundingClientRect()
        return botao.contains(document.elementFromPoint(x + width / 2, y + height / 2))
      }, seletor)
    })
    await page.locator(seletor).first().click({ modifiers, timeout: timeoutMs })
  }

  async function exigirFoco(passo, id) {
    await esperar(passo, `o foco (destaque e teclado) no painel ${id}`, async () => {
      const foco = await emFoco()
      return foco.marcado.join() === id && foco.teclado === id
    }, emFoco)
  }

  /** Espera o painel desenhar o terminal com o prompt da CLI. */
  async function exigirTerminal(passo, id, texto = '❯') {
    await esperar(passo, `o painel ${id} mostrar "${texto}"`, async () => (await telaDe(id)).includes(texto), () => telaDe(id))
  }

  async function conferirIsolamento(passo) {
    const saidas = await eco()
    for (const [texto, dono] of marcas) {
      const onde = Object.keys(saidas).filter((sessao) => saidas[sessao].includes(texto))
      if (onde.join() !== pty(dono)) falhar(passo, `"${texto}" devia chegar só ao PTY de ${dono}`, onde)
    }
  }

  /** Digita onde o teclado estiver e exige que só o PTY de `id` tenha recebido. */
  async function digitar(passo, id, texto) {
    await exigirFoco(passo, id)
    await page.keyboard.type(texto)
    await page.keyboard.press('Enter')
    marcas.set(texto, id)
    await esperar(passo, `o PTY de ${id} ecoar "${texto}"`, async () => (await eco())[pty(id)]?.includes(texto), eco)
    await exigirTerminal(passo, id, texto)
    await conferirIsolamento(passo)
  }

  async function clicarEDigitar(passo, id, texto) {
    await page.locator(`${painel(id)} .xterm`).click({ timeout: timeoutMs })
    await digitar(passo, id, texto)
  }

  /** O mosaico com `ids`, sem sobreposição e sem painel espremido, parado. */
  async function exigirMosaico(passo, ids) {
    let anterior = ''
    let atual = []
    await esperar(passo, `o mosaico assentar com ${ids.join(', ')}`, async () => {
      atual = await arranjo()
      const lido = JSON.stringify(atual)
      const parado = lido === anterior
      anterior = lido
      return parado && atual.map((item) => item.id).join() === [...ids].sort().join()
    }, arranjo)
    // Piso do mosaico (240×120), com folga para o arredondamento.
    if (atual.some((item) => item.w < 230 || item.h < 110)) falhar(passo, 'painel abaixo do tamanho mínimo', atual)
    const sobrepostos = atual.filter((um, indice) => atual.slice(indice + 1).some((outro) =>
      um.x < outro.x + outro.w - 1 && outro.x < um.x + um.w - 1 && um.y < outro.y + outro.h - 1 && outro.y < um.y + um.h - 1))
    if (sobrepostos.length > 0) falhar(passo, 'painéis sobrepostos', atual)
    return atual
  }

  /** Com zoom só o painel `id` desenha, ocupando o mosaico inteiro. */
  async function exigirZoom(passo, id) {
    await esperar(passo, `o zoom no painel ${id}`, async () => {
      const [unico, ...outros] = await arranjo()
      const area = await page.locator(`${DRAWER} [data-felixo-mosaic]`).boundingBox()
      return outros.length === 0 && unico?.id === id &&
        Math.abs(unico.w - area.width) <= 2 && Math.abs(unico.h - area.height) <= 2
    }, arranjo)
  }

  async function exigirMesmoArranjo(passo, antes) {
    await esperar(passo, 'a volta ao mesmo arranjo', async () =>
      JSON.stringify(await arranjo()) === JSON.stringify(antes), async () => ({ antes, agora: await arranjo() }))
  }

  /** Fecha o painel de `id` e exige o agente vivo: responde sem estar na gaveta. */
  async function fecharPainel(passo, id, texto) {
    await page.locator(`${painel(id)} button[aria-label="Fechar painel"]`).click({ timeout: timeoutMs })
    await esperar(passo, `o painel ${id} sair`, async () => (await page.locator(painel(id)).count()) === 0)
    await page.evaluate(({ sessionId, data }) => window.felixo.pty.write({ sessionId, data }), { sessionId: pty(id), data: `${texto}\r` })
    marcas.set(texto, id)
    await esperar(passo, `o agente ${id} responder com o painel fechado`, async () => (await eco())[pty(id)]?.includes(texto), eco)
    const saidas = await encerrados()
    if (saidas.length > 0) falhar(passo, 'fechar o painel encerrou um agente', saidas)
  }

  /**
   * O PTY roteirizado só emite em resposta ao que recebe: quem ficou de fora não pode ter saída nenhuma.
   * Quem foi marcado recebe a referência de um arquivo de contexto, e a mensagem está dentro dele.
   */
  async function mesmaMensagem() {
    const passo = 'N0 mesma mensagem aos marcados'
    const texto = 'mesma mensagem só para os marcados'
    const marcados = [A, C]
    const escritas = () => page.evaluate(async () =>
      (await window.felixo.devtools.mainEval('ipcProbe.snapshot()'))['pty:write'] ?? 0)
    const modo = page.getByRole('button', { name: 'Alternar modo de enviar mensagens em massa' })
    await modo.click({ timeout: timeoutMs })
    for (const id of marcados) {
      await page.getByRole('checkbox', { name: `Incluir "Agente ${id}" na mesma mensagem` }).check({ timeout: timeoutMs })
    }
    const campo = page.getByRole('textbox', { name: 'Mesma mensagem para os selecionados' })
    await campo.fill(texto, { timeout: timeoutMs })

    // Cada PTY passa a mostrar as escritas uma a uma: o texto e o Enter têm de chegar separados, nessa ordem.
    const mostrarEscritas = async (estado) => {
      for (const id of AGENTES) {
        await page.evaluate((sessionId) => window.felixo.pty.write({ sessionId, data: '__felixo_smoke_escritas__\r' }), pty(id))
        await esperar(passo, `as escritas de ${id} ficarem ${estado}`, async () => (await eco())[pty(id)]?.includes(`[Felixo] escritas ${estado}`), eco)
      }
      await page.waitForTimeout(300)
    }
    await mostrarEscritas('à vista')

    const antes = await eco()
    const escritasDe = (saida) => [...saida.matchAll(/\[Felixo\] recebido: ("(?:[^"\\]|\\.)*")\r\n/g)].map(([, json]) => JSON.parse(json))
    const novo = async (id) => ((await eco())[pty(id)] ?? '').slice((antes[pty(id)] ?? '').length)
    const escritasAntes = await escritas()
    await page.getByRole('button', { name: `Enviar para ${marcados.length} selecionados` }).click({ timeout: timeoutMs })
    // O campo só esvazia quando todos os destinatários confirmam a entrega; o eco chega depois.
    await esperar(passo, 'a entrega a todos os marcados', async () => (await campo.inputValue()) === '', eco)
    for (const id of marcados) {
      await esperar(passo, `o PTY de ${id} receber a mensagem e o Enter`, async () => escritasDe(await novo(id)).includes('\r'), eco)
    }
    await page.waitForTimeout(500)

    for (const id of AGENTES) {
      const recebido = await novo(id)
      if (!marcados.includes(id)) {
        if (recebido !== '') falhar(passo, `o agente ${id}, não marcado, recebeu algo`, recebido)
        continue
      }
      // Um texto grande chega fatiado ao PTY: os pedaços, juntos, são a escrita do texto. O Enter vem sozinho, uma vez, no fim.
      const partes = escritasDe(recebido)
      const referencia = partes.slice(0, -1).join('')
      if (partes.at(-1) !== '\r' || referencia.includes('\r') || !referencia.includes('context read')) {
        falhar(passo, `o agente ${id} devia receber o texto e, à parte, um só Enter`, partes)
      }
      const arquivos = [...new Set(recebido.match(/felixo-context-[\w-]+\.txt/g))]
      if (arquivos.length !== 1) falhar(passo, `o agente ${id} devia receber uma mensagem`, recebido)
      const conteudo = fs.readFileSync(path.join(estadoDaSessao().userData, 'context-deliveries', arquivos[0]), 'utf8')
      if (!conteudo.includes(texto)) falhar(passo, `o agente ${id} recebeu outra mensagem`, conteudo)
    }
    const feitas = (await escritas()) - escritasAntes
    if (feitas !== marcados.length * 2) falhar(passo, `esperadas duas escritas por marcado, o texto e o Enter (${marcados.length * 2})`, feitas)
    await mostrarEscritas('escondidas')
    await modo.click({ timeout: timeoutMs })
    log('envio em massa: a mensagem chegou só aos dois marcados')
  }

  async function doisPaineis() {
    let passo = 'N1 dois agentes por Ctrl+clique'
    await clicarNoBloco(passo, A)
    await exigirTerminal(passo, A)
    await clicarNoBloco(passo, B, ['ControlOrMeta'])
    const lado = await exigirMosaico(passo, [A, B])
    await exigirTerminal(passo, B)
    await digitar(passo, B, 'recem-aberto-b')
    await clicarEDigitar(passo, A, 'clique-a')
    await clicarEDigitar(passo, B, 'clique-b')

    passo = 'N2 foco pelo atalho'
    const [a, b] = lado
    await page.keyboard.press(`Alt+Shift+${b.x > a.x ? 'ArrowLeft' : 'ArrowUp'}`)
    await digitar(passo, A, 'atalho-a')

    passo = 'N3 zoom e volta'
    await page.keyboard.press('Alt+Shift+KeyZ')
    await exigirZoom(passo, A)
    await digitar(passo, A, 'zoom-a')
    await page.locator(`${painel(A)} button[aria-label="Voltar do zoom do painel"]`).click({ timeout: timeoutMs })
    await exigirMesmoArranjo(passo, lado)

    passo = 'N4 fechar painel'
    await fecharPainel(passo, B, 'fechado-b')
    await clicarNoBloco(passo, B, ['ControlOrMeta'])
    await exigirMosaico(passo, [A, B])
    await exigirTerminal(passo, B, 'fechado-b')
    await digitar(passo, B, 'reaberto-b')
    log('2 painéis: foco por clique, atalho e abertura, zoom e fechar painel')
  }

  async function quatroPaineis() {
    let passo = 'N5 quatro agentes por Ctrl+clique'
    await clicarNoBloco(passo, C, ['ControlOrMeta'])
    await exigirTerminal(passo, C)
    await digitar(passo, C, 'recem-aberto-c')
    await clicarNoBloco(passo, D, ['ControlOrMeta'])
    await exigirTerminal(passo, D)
    await digitar(passo, D, 'recem-aberto-d')
    await exigirMosaico(passo, AGENTES)

    // Nesta tela a gaveta não comporta duas colunas (240 px cada) e empilha: a grade só aparece maximizada.
    await page.getByRole('button', { name: 'Maximizar terminal' }).click({ timeout: timeoutMs })
    await page.getByRole('button', { name: 'Mais opções da gaveta' }).click({ timeout: timeoutMs })
    await page.locator('[data-felixo-drawer-layout="grade"]').click({ timeout: timeoutMs })
    const grade = await exigirMosaico(passo, AGENTES)
    const colunas = new Set(grade.map((item) => item.x)).size
    const linhas = new Set(grade.map((item) => item.y)).size
    if (colunas !== 2 || linhas !== 2) falhar(passo, 'a grade de quatro não ficou 2×2', grade)
    for (const [indice, id] of AGENTES.entries()) await clicarEDigitar(passo, id, `grade-${indice + 1}`)

    passo = 'N6 zoom pelo menu e volta'
    await page.locator(`${painel(C)} .xterm`).click({ timeout: timeoutMs })
    await page.locator(`${painel(C)} [data-felixo-header-menu="painel"]`).click({ timeout: timeoutMs })
    await page.getByRole('menuitem', { name: /Zoom do painel/ }).click({ timeout: timeoutMs })
    await exigirZoom(passo, C)
    await clicarEDigitar(passo, C, 'zoom-c')
    await page.keyboard.press('Alt+Shift+KeyZ')
    await exigirMesmoArranjo(passo, grade)

    passo = 'N7 fechar um dos quatro'
    await fecharPainel(passo, D, 'fechado-d')
    await exigirMosaico(passo, [A, B, C])
    await clicarEDigitar(passo, A, 'depois-a')
    log('4 painéis: grade 2×2, foco em cada um, zoom e fechar painel')
  }

  /**
   * Com a gaveta aberta a virtualização segue ligada: o cartão fora da vista é desmontado, o terminal
   * dele continua na gaveta e, ao fechar, o foco volta ao botão do cartão.
   */
  async function cartaoForaDaVista() {
    const passo = 'N8 cartão fora da vista com a gaveta aberta'
    const cartao = page.locator(`.react-flow__node[data-id="${A}"]`)
    // Espera a gaveta sair: um clique em outro cartão durante a animação de saída cancela o fechamento.
    const fechar = async () => {
      await page.locator(`${DRAWER} button[aria-label="Fechar terminal"]`).click({ timeout: timeoutMs })
      await page.locator(DRAWER).waitFor({ state: 'detached', timeout: timeoutMs })
    }
    /** Arrasta a vista para a esquerda, pelo botão do meio no fundo do canvas, até o cartão ser desmontado. */
    const afastar = () => esperar(passo, `o cartão ${A} ser desmontado fora da vista`, async () => {
      if (await cartao.count() === 0) return true
      const trecho = await page.evaluate(() => {
        const area = document.querySelector('.react-flow').getBoundingClientRect()
        const y = area.top + area.height * 0.75
        const livres = []
        for (let x = area.left + 8; x < area.right - 8; x += 24) {
          if (document.elementFromPoint(x, y)?.matches('.react-flow__pane')) livres.push(x)
        }
        return { de: livres.at(-1), ate: livres[0], y }
      })
      if (trecho.de === undefined) return false
      await page.mouse.move(trecho.de, trecho.y)
      await page.mouse.down({ button: 'middle' })
      await page.mouse.move(trecho.ate, trecho.y, { steps: 8 })
      await page.mouse.up({ button: 'middle' })
      return false
    }, async () => ({ montados: await page.locator('.react-flow__node').count() }))

    const restaurar = page.getByRole('button', { name: 'Restaurar largura' })
    if (await restaurar.count()) await restaurar.click({ timeout: timeoutMs })
    await fechar()
    // Dois painéis: com um só, o mousedown do arrasto fecharia a gaveta.
    await clicarNoBloco(passo, B)
    await clicarNoBloco(passo, A, ['ControlOrMeta'])
    await exigirMosaico(passo, [A, B])
    await afastar()
    await clicarEDigitar(passo, A, 'sem-cartao-a')
    await fechar()
    await esperar(passo, `o foco voltar ao botão do cartão ${A}`,
      () => page.evaluate((id) => document.activeElement?.getAttribute('data-terminal-expand-trigger') === id, A),
      () => page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200)))
    // Fora do cartão, a virtualização volta a valer.
    await page.evaluate(() => document.activeElement.blur())
    await afastar()
    log('cartão fora da vista: desmontado com a gaveta aberta e foco de volta nele ao fechar')
  }

  /** Segurar no nome, na lista Elementos, e arrastar: abre na gaveta, divide pela borda e ocupa o lugar pelo meio. */
  async function arrastarDaLista() {
    const passo = 'N arrasto da lista'
    await prepararCanvas(passo)
    // Tela larga como a de uso real: em 1280 a gaveta é estreita demais para duas colunas e empilha.
    await definirViewport(page, { width: 1920, height: 1000 }, { timeoutMs })
    const nome = (id) => page.locator(`[data-element-row] > div > button[title="Agente ${id}"]`)
    const painelDe = (id) => page.locator(`${DRAWER} [data-felixo-mosaic-pane="${id}"]`)
    const soltarEm = async (id, alvo, ponto) => {
      const caixa = await alvo.boundingBox()
      await nome(id).dragTo(alvo, { targetPosition: ponto(caixa), timeout: timeoutMs })
    }

    // Com a gaveta fechada, soltar num pedaço livre do canvas abre o agente nela.
    const livre = await page.evaluate(() => {
      const area = document.querySelector('.react-flow__pane').getBoundingClientRect()
      for (let y = area.bottom - 120; y > area.top + 120; y -= 20) {
        for (let x = area.left + area.width / 2; x < area.right - 8; x += 20) {
          if (document.elementFromPoint(x, y)?.classList.contains('react-flow__pane')) return { x: x - area.left, y: y - area.top }
        }
      }
      return null
    })
    if (!livre) falhar(passo, 'nenhum pedaço livre do canvas para soltar')
    await soltarEm(A, page.locator('.react-flow__pane'), () => livre)
    await exigirMosaico(passo, [A])

    await soltarEm(B, painelDe(A), (caixa) => ({ x: caixa.width - 24, y: caixa.height / 2 }))
    await exigirMosaico(passo, [A, B])
    const [a, b] = await arranjo()
    if (!(b.x > a.x)) falhar(passo, 'solto na borda direita, o agente não entrou à direita', [a, b])

    await soltarEm(C, painelDe(A), (caixa) => ({ x: caixa.width / 2, y: caixa.height / 2 }))
    await exigirMosaico(passo, [B, C])
    await clicarEDigitar(passo, C, 'arrastado-da-lista')
    if (process.env.FELIXO_SMOKE_CAPTURAS) {
      await page.screenshot({ path: path.join(process.env.FELIXO_SMOKE_CAPTURAS, 'gaveta-arrasto-da-lista.png') })
    }
    await page.locator(`${DRAWER} button[aria-label="Fechar terminal"]`).click({ timeout: timeoutMs })
    await page.locator(DRAWER).waitFor({ state: 'detached', timeout: timeoutMs })
    await definirViewport(page, VIEWPORT, { timeoutMs })
    log('arrasto da lista: abriu pelo canvas, dividiu pela borda e ocupou o lugar pelo meio')
  }

  return {
    async executar() {
      await prepararCanvas('N0 preparar')
      await mesmaMensagem()
      await doisPaineis()
      await quatroPaineis()
      await cartaoForaDaVista()
      await arrastarDaLista()
    },
  }
}

module.exports = { criarSessaoDaGaveta }
