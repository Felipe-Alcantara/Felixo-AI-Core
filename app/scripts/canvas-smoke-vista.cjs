'use strict'

/**
 * Sessão N, depois da gaveta: a vista que a pessoa ajustou não se reposiciona sozinha (task
 * 3e291f95-497e-815a-9863-d4b9f8f15e8f). Com pan e zoom feitos pelo mouse, o `transform` de `.react-flow__viewport` tem de
 * continuar o mesmo ao abrir e fechar painel de ferramenta, sidebar, lista Elementos e gaveta, com saída nova e aviso
 * chegando, e na ida e volta ao Chat.
 *
 * Os dois movimentos de propósito são registrados como tais: com "Centralizar ao clicar" ligado (desligado por padrão) o
 * clique na lista leva a câmera ao bloco, e o clique numa notificação também. Expandir o terminal e abrir um agente pela
 * lista sem essa opção não movem nada.
 */

const { SMOKE_PERMISSION_TRIGGER } = require('../electron/services/devtools-fake-cli-pty.cjs')
const { garantirSidebarAberta } = require('./canvas-smoke-sobreposicoes.cjs')
const { definirViewport, esperarAte } = require('./canvas-smoke-wait.cjs')

const VIEWPORT = { width: 1280, height: 800 }
const HISTORICO = 'felixo:notification-history'
const BLOCOS = [
  { id: 'vista-a', nome: 'Vista A', x: 0 },
  { id: 'vista-b', nome: 'Vista B', x: 620 },
]

async function checarVisaoDaPessoa({ page, checarMontagem, timeoutMs, log = (mensagem) => console.log(`[canvas-smoke:vista] ${mensagem}`) }) {
  const falhar = (mensagem, detalhe) => {
    throw new Error(`[canvas-smoke:vista] ${mensagem}${detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`}`)
  }
  const esperar = async (descricao, check) => {
    if (!(await esperarAte(check, { timeoutMs }))) falhar(`${descricao} não aconteceu em ${timeoutMs} ms`)
  }
  const vista = () => page.evaluate(() => document.querySelector('.react-flow__viewport')?.style.transform ?? '')
  const clicar = (seletor) => page.locator(seletor).first().dispatchEvent('click')
  const clicarNome = (nome) => page.getByRole('button', { name: nome, exact: true }).first().dispatchEvent('click')
  const naTela = (seletor, visivel = true) => esperar(`${seletor} ${visivel ? 'aparecer' : 'sumir'}`, async () => (await page.locator(seletor).count() > 0) === visivel)
  const naoLidos = () => page.evaluate((chave) => JSON.parse(localStorage.getItem(chave) ?? '[]')
    .filter((aviso) => aviso.readAt === null)
    .map((aviso) => `${aviso.nodeId}:${aviso.snapshot.activity}`), HISTORICO)

  /** A vista parada: três leituras iguais, depois do tempo de um reenquadramento (RAF) acontecer. */
  async function assentada() {
    await page.waitForTimeout(600)
    let anterior = await vista()
    let iguais = 0
    await esperar('a vista parar', async () => {
      const atual = await vista()
      iguais = atual === anterior ? iguais + 1 : 0
      anterior = atual
      return iguais >= 2
    })
    return anterior
  }

  let escolhida = ''
  async function intacta(passo) {
    const agora = await assentada()
    if (agora !== escolhida) falhar(`${passo}: a vista da pessoa mudou sozinha`, { escolhida, agora })
  }
  async function moveuDeProposito(passo) {
    const agora = await assentada()
    if (agora === escolhida) falhar(`${passo}: a câmera deveria ter ido até o bloco`, { escolhida })
    escolhida = agora
  }
  const gaveta = '[data-canvas-terminal-drawer]'
  const fecharGaveta = async () => {
    await clicarNome('Fechar terminal')
    await naTela(gaveta, false)
  }
  const painelAvisos = '[data-felixo-canvas-panel="notifications"]'
  const abrirAvisos = async () => {
    await page.locator('nav.felixo-activity-rail').getByRole('button', { name: /Notificações/ }).first().dispatchEvent('click')
    await naTela(painelAvisos)
  }
  const fecharPainel = async (painel) => {
    await clicar(`${painel} button[aria-label^="Fechar painel"]`)
    await naTela(painel, false)
  }

  // Canvas próprio, do zero.
  await definirViewport(page, VIEWPORT, { timeoutMs })
  await page.evaluate(async ([blocos, chave]) => {
    const ponte = window.felixo.canvas
    await ponte.clear()
    for (const bloco of blocos) {
      await ponte.save({ id: bloco.id, type: 'terminal', position: { x: bloco.x, y: 0 }, width: 520, height: 360, data: { label: bloco.nome, command: 'claude', args: [], cwd: '', launchMode: 'agent' } })
    }
    for (const item of ['felixo.canvas.mosaico', 'felixo.canvas.janelas-destacadas', 'felixo.canvas.superficies-destacadas', chave]) localStorage.removeItem(item)
  }, [BLOCOS, HISTORICO])
  await page.reload()
  await checarMontagem(page)
  await esperar('os dois agentes montados e parados', () => page.evaluate((ids) => ids.every((id) => document.querySelector(`[data-id="${id}"] [data-activity]`)?.getAttribute('data-activity') === 'idle'), BLOCOS.map((bloco) => bloco.id)))
  await garantirSidebarAberta(page)

  // A pessoa dá zoom com a roda e arrasta com o botão do meio, num ponto vazio do canvas.
  const enquadrada = await assentada()
  const ponto = await page.evaluate(() => {
    const pane = document.querySelector('.react-flow__pane')
    const area = pane.getBoundingClientRect()
    for (let y = area.top + 120; y < area.bottom - 120; y += 40) {
      for (let x = area.left + 420; x < area.right - 420; x += 40) {
        if (document.elementFromPoint(x, y) === pane && document.elementFromPoint(x + 60, y + 40) === pane) return { x, y }
      }
    }
    return null
  })
  if (!ponto) falhar('não achei um ponto vazio do canvas para arrastar')
  await page.mouse.move(ponto.x, ponto.y)
  await page.mouse.wheel(0, 120)
  await assentada()
  await page.mouse.down({ button: 'middle' })
  await page.mouse.move(ponto.x + 60, ponto.y + 40, { steps: 5 })
  await page.mouse.up({ button: 'middle' })
  escolhida = await assentada()
  if (escolhida === enquadrada) falhar('a roda e o arrasto não mudaram a vista', { escolhida })

  await clicar('[data-canvas-tool-trigger="search"]')
  await naTela('[data-felixo-canvas-panel="search"]')
  await intacta('abrir o painel de Busca')
  await fecharPainel('[data-felixo-canvas-panel="search"]')
  await intacta('fechar o painel de Busca')

  for (const nome of [/Recolher sidebar/, /Expandir sidebar/]) {
    await page.locator('nav.felixo-activity-rail').getByRole('button', { name: nome }).dispatchEvent('click')
    await intacta(String(nome))
  }

  const recolher = 'button[aria-label="Recolher elementos"]'
  const aberta = () => page.evaluate(() => document.querySelector('.felixo-elements-inspector')?.getAttribute('aria-hidden') === 'false')
  for (let vez = 0; vez < 2; vez += 1) {
    const antes = await aberta()
    await clicar(antes ? recolher : 'button[aria-label="Abrir elementos"]')
    await esperar('a lista Elementos abrir ou recolher', async () => (await aberta()) !== antes)
    await intacta(antes ? 'recolher a lista Elementos' : 'abrir a lista Elementos')
  }

  await clicar('[data-terminal-expand-trigger="vista-a"]')
  await naTela(gaveta)
  await intacta('expandir o terminal')
  // Saída nova: digitada no terminal da gaveta, a CLI de mentira a devolve.
  await page.locator(`${gaveta} .xterm-helper-textarea`).first().focus()
  await page.keyboard.type('saida-nova-da-vista')
  await page.keyboard.press('Enter')
  await esperar('o eco na gaveta', () => page.evaluate((seletor) => (document.querySelector(`${seletor} .xterm-rows`)?.textContent ?? '').includes('saida-nova-da-vista'), gaveta))
  await intacta('saída nova no terminal aberto')
  await fecharGaveta()
  await intacta('fechar a gaveta')

  if (!(await aberta())) await clicar('button[aria-label="Abrir elementos"]')
  const centralizar = 'button[aria-label="Centralizar ao clicar"]'
  if ((await page.locator(centralizar).getAttribute('aria-pressed')) === 'true') await clicar(centralizar)
  const linha = (nome) => page.locator(`[data-terminals-dock] [data-element-row] button[title="${nome}"]`).first().dispatchEvent('click')
  await linha('Vista B')
  await naTela(gaveta)
  await intacta('abrir um agente pela lista, sem "Centralizar ao clicar"')
  await fecharGaveta()

  // Aviso chegando com a pessoa olhando o canvas: tudo lido, o pedido digitado no Vista B e a gaveta fechada antes de a
  // permissão chegar.
  await abrirAvisos()
  await intacta('abrir o painel de Notificações')
  const marcarTodas = page.locator(`${painelAvisos} button[aria-label="Marcar todas como lidas"]`)
  if (await marcarTodas.isEnabled()) await marcarTodas.dispatchEvent('click')
  await esperar('nenhum aviso por ler', async () => (await naoLidos()).length === 0)
  await fecharPainel(painelAvisos)
  await intacta('fechar o painel de Notificações')
  await linha('Vista B')
  await naTela(gaveta)
  await page.locator(`${gaveta} .xterm-helper-textarea`).first().focus()
  await page.keyboard.type(SMOKE_PERMISSION_TRIGGER)
  await page.keyboard.press('Enter')
  await fecharGaveta()
  await esperar('o aviso de permissão do Vista B', async () => (await naoLidos()).includes('vista-b:waiting_approval'))
  await intacta('notificação chegando')

  // De propósito 1: com "Centralizar ao clicar" ligado, a lista leva a câmera ao bloco, e a vista nova se mantém.
  await clicar(centralizar)
  await linha('Vista A')
  await naTela(gaveta)
  await moveuDeProposito('lista com "Centralizar ao clicar"')
  await fecharGaveta()
  await intacta('fechar a gaveta depois de centralizar')
  await clicar(centralizar)

  // De propósito 2: clicar na notificação leva ao bloco e abre o terminal.
  await abrirAvisos()
  await page.locator(`${painelAvisos} button`).filter({ hasText: 'Vista B' }).first().dispatchEvent('click')
  await naTela(gaveta)
  await moveuDeProposito('clique na notificação')
  await fecharGaveta()
  await intacta('fechar a gaveta depois da notificação')

  // Ida e volta ao Chat: o canvas desmonta e remonta.
  const zoom = () => page.evaluate(() => document.querySelector('.felixo-zoom-pill')?.textContent ?? '')
  const zoomAntes = await zoom()
  await clicarNome('Chat')
  await naTela('button[title="Voltar para o canvas"]')
  await clicar('button[title="Voltar para o canvas"]')
  await checarMontagem(page)
  await page.waitForTimeout(1_000)
  await intacta('ida e volta ao Chat')
  if ((await zoom()) !== zoomAntes) falhar('o zoom da pílula não é o da vista restaurada', { antes: zoomAntes, depois: await zoom() })
  log('a vista da pessoa não se move com painéis, sidebar, lista, gaveta, saída, aviso e volta do Chat; lista centralizando e clique na notificação movem de propósito: ok')
}

module.exports = { checarVisaoDaPessoa }
