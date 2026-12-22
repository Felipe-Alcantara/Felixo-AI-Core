'use strict'

/**
 * Sessão N do smoke do canvas: o que nos terminais e nos diálogos de agente só
 * aparece num app rodando. Perfil novo, com a CLI roteirizada no processo
 * principal (o mesmo ambiente da sessão C, de onde vêm os passos e ajudantes):
 * o Histórico arquivado com o xterm de verdade, a passagem de responsabilidade
 * até o PTY novo, a prévia da cadeia descartada, o segundo horário da espera, o
 * cancelamento da continuação automática e a faixa de limite ambíguo.
 *
 * Fica de fora "Configurar cadeia": o botão só existe no diálogo sem conta apta,
 * e o processo principal só abre diálogo de proposta com ao menos uma.
 */

const fs = require('node:fs')
const path = require('node:path')
const { criarSessaoDaCadeia } = require('./canvas-smoke-contas.cjs')

const GATILHO_VOLUME = '__felixo_smoke_volume__'
const GATILHO_CONTINUA = '__felixo_smoke_continua_sozinho__'
const CONTA_CLAUDE = 'Conta Claude'
const CADEIA = 'Automática (cadeia)'
const GAVETA = '[data-canvas-terminal-drawer]'
const JANELA_DE_SILENCIO_MS = 1_500

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:dialogos] ${passo}: ${mensagem}${extra}`)
}

function exigir(condicao, passo, mensagem, detalhe) {
  if (!condicao) falhar(passo, mensagem, detalhe)
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   timeoutMs: number,
 *   log?: (message: string) => void,
 * }} deps
 */
function criarSessaoDosDialogos(deps) {
  const { page, checarMontagem } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:dialogos] ${message}`))
  const c = criarSessaoDaCadeia(deps).ferramentas
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function esperar(passo, descricao, predicate, arg) {
    try {
      await page.waitForFunction(predicate, arg, { timeout })
    } catch (error) {
      falhar(passo, `${descricao} não aconteceu em ${timeout} ms (${error.message.split('\n')[0]})`)
    }
  }

  /** Pelo começo do nome: a descrição de "Automática (cadeia)" diz "conta apta", que casaria com "Conta A". */
  const opcaoDaConta = (rotulo) => new RegExp(`^${rotulo}`)

  // --- gaveta e blocos ------------------------------------------------------

  async function abrirGaveta(node) {
    await node.getByRole('button', { name: 'Expandir terminal' }).focus()
    await page.keyboard.press('Enter')
    await page.locator(GAVETA).waitFor({ state: 'visible', timeout })
  }

  async function fecharGaveta(passo) {
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    await esperar(passo, 'a gaveta fechar', (seletor) => document.querySelector(seletor) === null, GAVETA)
  }

  async function escolherNoMenuDoPainel(papel, nome) {
    await page.locator(`${GAVETA} [data-felixo-header-menu="painel"]`).first().click()
    await page.getByRole(papel, { name: nome }).click()
  }

  /** Espera `trecho` nas linhas do xterm dentro de `dentroDe` (o renderer DOM escreve espaço como nbsp). */
  const esperarNaTela = (passo, dentroDe, trecho) =>
    esperar(passo, `"${trecho}" aparecer em ${dentroDe}`, ({ seletor, texto }) =>
      [...document.querySelectorAll(`${seletor} .xterm-rows`)]
        .some((rows) => rows.textContent.replace(/\u00a0/g, ' ').includes(texto)),
    { seletor: dentroDe, texto: trecho })

  async function abrirBlocoFixo(passo, conta, agente) {
    await c.abrirConfiguracaoDoAgente()
    await c.escolherNoSelect('Agente', agente)
    await c.escolherNoSelect('Conta', opcaoDaConta(conta))
    const antes = await c.contadores()
    await page.getByRole('button', { name: 'Abrir agente' }).click()
    await c.esperarBloco(passo, `${conta} · fixa`)
    await c.exigirSpawns(passo, 'abrir o bloco fixo', antes.spawn + 1)
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    // Pelo id: o selo muda quando o bloco passa para a cadeia.
    return c.nodePorId((await c.idsDosBlocos(`${conta} · fixa`)).at(-1))
  }

  // --- prévias da cadeia ----------------------------------------------------

  const previas = async () =>
    (await c.estadoDaCadeia()).pendingProposals.filter((proposal) => proposal.kind === 'launch').map((proposal) => proposal.id)

  async function esperarPrevias(passo, descricao, aceita) {
    const limite = Date.now() + timeout
    let abertas = await previas()
    while (!aceita(abertas) && Date.now() < limite) {
      await pausa(200)
      abertas = await previas()
    }
    exigir(aceita(abertas), passo, descricao, abertas)
    return abertas
  }

  /** A abertura só vale com a conta escolhida já escrita no menu Agente. */
  const esperarPreviaNoMenu = (passo) =>
    esperar(passo, 'o menu Agente mostrar a conta da cadeia', () =>
      [...document.querySelectorAll('[role="group"][aria-label="Configurar novo agente"] [role="status"]')]
        .some((el) => el.textContent?.includes('Abrir confirma essa conta.')))

  // --- passos ---------------------------------------------------------------

  async function checarHistoricoArquivado(node) {
    const passo = 'N1 Histórico arquivado'
    const arquivo = '[data-felixo-terminal-archive]'
    await c.digitarNoBloco(passo, node, GATILHO_VOLUME)
    await abrirGaveta(node)
    await esperarNaTela(passo, GAVETA, 'volume-fim')
    await escolherNoMenuDoPainel('menuitemcheckbox', 'Histórico arquivado')
    const painel = page.getByRole('region', { name: 'Histórico arquivado do terminal' })
    await painel.waitFor({ state: 'visible', timeout })
    const carregar = painel.getByRole('button', { name: /^Carreg/ })
    const estado = painel.getByRole('status')
    await esperar(passo, 'a primeira página chegar, com "Carregar mais" habilitado', (seletor) => {
      const raiz = document.querySelector(seletor)
      return /^Mostrando .+ de .+ guardados\.$/.test(raiz?.querySelector('[role="status"]')?.textContent ?? '') &&
        [...raiz.querySelectorAll('button')].some((botao) => botao.textContent === 'Carregar mais' && !botao.disabled)
    }, arquivo)
    let cliques = 0
    while (await carregar.isEnabled()) {
      exigir(cliques < 10, passo, '"Carregar mais" não desabilitou em 10 cliques', await estado.textContent())
      const anterior = await estado.textContent()
      await carregar.click()
      cliques += 1
      await esperar(passo, `a ${cliques + 1}ª página chegar`, ({ seletor, texto }) => {
        const raiz = document.querySelector(seletor)
        return raiz?.querySelector('[role="status"]')?.textContent !== texto &&
          ![...raiz.querySelectorAll('button')].some((botao) => botao.textContent === 'Carregando…')
      }, { seletor: arquivo, texto: anterior })
    }
    const final = await estado.textContent()
    exigir(cliques >= 2, passo, 'menos de duas cargas para uma saída de mais de 512 KB', { cliques, final })
    exigir(final.endsWith('guardados, desde o começo.'), passo, 'o fim da carga não chegou ao começo', final)
    // O trecho mais antigo vai para o topo do visualizador.
    await esperarNaTela(passo, arquivo, 'CLI roteirizada')

    await painel.getByRole('button', { name: 'Voltar ao terminal' }).click()
    await painel.waitFor({ state: 'detached', timeout })
    await esperar(passo, 'o foco voltar ao xterm vivo', () =>
      document.activeElement?.classList.contains('xterm-helper-textarea') === true &&
      document.activeElement.closest('[data-felixo-terminal-mount]') !== null)
    await page.keyboard.type('foco-vivo')
    await esperarNaTela(passo, GAVETA, 'foco-vivo')
    log(`N1 saída acima de 512 KB num PTY real: "Carregar mais" ${cliques} vezes até desabilitar e, de volta, a digitação cai no xterm vivo: ok`)
  }

  async function checarPassagemPontaAPonta(contas) {
    const passo = 'N2 passagem de responsabilidade'
    // A gaveta do bloco de origem continua aberta desde o N1.
    await escolherNoMenuDoPainel('menuitem', 'Passar responsabilidade')
    const dialogo = page.getByRole('dialog', { name: 'Passar responsabilidade' })
    await dialogo.waitFor({ state: 'visible', timeout })
    // O Codex já vem escolhido: escolhê-lo de novo não pode esvaziar a lista de contas.
    for (const [campo, opcao] of [['Agente', 'Codex'], ['Conta', opcaoDaConta(contas.segunda)]]) {
      await dialogo.getByRole('combobox', { name: campo, exact: true }).click()
      await page.getByRole('option', { name: opcao }).first().click()
    }
    const antes = await c.contadores()
    await dialogo.getByRole('button', { name: 'Passar responsabilidade' }).click()
    await dialogo.waitFor({ state: 'detached', timeout })
    await c.esperarBloco(passo, `${contas.segunda} · fixa`)
    const depois = await c.exigirSpawns(passo, 'passar a responsabilidade', antes.spawn + 1)
    const [id] = await c.idsDosBlocos(`${contas.segunda} · fixa`)
    const novo = c.nodePorId(id)
    await c.esperarEscritaParada()
    const escrito = await c.contadores()
    exigir(escrito.write > antes.write, passo, 'o contexto não foi entregue ao PTY novo', { antes, depois, escrito })
    if ((await page.locator(GAVETA).count()) > 0) await fecharGaveta(passo)
    await abrirGaveta(novo)
    // O nome no bloco é um campo editável; o título da gaveta é texto.
    exigir((await page.locator(GAVETA).textContent()).includes('· continuação'), passo, 'o bloco novo não se chama continuação')
    await esperarNaTela(passo, GAVETA, 'CLI roteirizada')
    await fecharGaveta(passo)
    log('N2 passagem confirmada no diálogo: bloco "· continuação" novo, +1 pty:spawn e o contexto escrito no PTY novo: ok')
    return id
  }

  /** `origem`: o bloco de onde o Handoff abre, com o selo para trazê-lo à tela. */
  async function checarDescarteDasPrevias(origem, contas) {
    const passo = 'N3 prévia da cadeia descartada'
    await esperarPrevias(passo, 'sobrou prévia antes de começar', (ids) => ids.length === 0)

    // Handoff fechado.
    await c.esperarBloco(passo, origem.selo)
    await abrirGaveta(origem.node)
    await escolherNoMenuDoPainel('menuitem', 'Passar responsabilidade')
    const dialogo = page.getByRole('dialog', { name: 'Passar responsabilidade' })
    await dialogo.getByRole('combobox', { name: 'Conta', exact: true }).click()
    await page.getByRole('option', { name: CADEIA }).first().click()
    await esperarPrevias(passo, 'o Handoff em "Automática (cadeia)" não abriu uma prévia', (ids) => ids.length === 1)
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    await esperarPrevias(passo, 'fechar o Handoff deixou a prévia aberta', (ids) => ids.length === 0)
    exigir((await page.locator(GAVETA).count()) === 1, passo, 'mexer no Handoff fechou a gaveta de onde ele saiu')
    await fecharGaveta(passo)

    // Outro agente.
    await c.abrirConfiguracaoDoAgente()
    await c.escolherNoSelect('Agente', 'Codex')
    await c.escolherNoSelect('Conta', CADEIA)
    await esperarPrevias(passo, 'o menu Agente não abriu uma prévia', (ids) => ids.length === 1)
    await c.escolherNoSelect('Agente', 'Claude')
    await esperarPrevias(passo, 'trocar de agente deixou a prévia aberta', (ids) => ids.length === 0)

    // Itens da fila: cada um leva a própria prévia, e o configurador pede outra.
    await c.escolherNoSelect('Agente', 'Codex')
    await c.escolherNoSelect('Conta', CADEIA)
    const enfileiradas = []
    for (const total of [2, 3]) {
      await esperarPreviaNoMenu(passo)
      const [atual] = await esperarPrevias(passo, 'sem prévia na tela para enfileirar', (ids) => ids.length === total - 1)
        .then((ids) => ids.filter((id) => !enfileiradas.includes(id)))
      enfileiradas.push(atual)
      await page.getByRole('button', { name: 'Adicionar à fila de terminais' }).click()
      await esperarPrevias(passo, `a fila não chegou a ${total} prévias`, (ids) => ids.length === total)
    }
    await page.getByRole('button', { name: /^Remover ".*" da fila$/ }).first().click()
    await esperarPrevias(passo, '"Remover da fila" não descartou só a prévia do item', (ids) =>
      ids.length === 2 && !ids.includes(enfileiradas[0]) && ids.includes(enfileiradas[1]))
    await page.getByRole('button', { name: 'Esvaziar fila de terminais' }).click()
    await esperarPrevias(passo, '"Esvaziar fila" não descartou a prévia do item', (ids) =>
      ids.length === 1 && !ids.includes(enfileiradas[1]))

    // "Iniciar" confirma a conta mostrada no item e abre o bloco pela cadeia.
    await esperarPreviaNoMenu(passo)
    await page.getByRole('button', { name: 'Adicionar à fila de terminais' }).click()
    await esperarPrevias(passo, 'a fila não pediu outra prévia', (ids) => ids.length === 2)
    const antes = await c.contadores()
    await page.getByRole('button', { name: /^Iniciar 1 / }).click()
    await c.esperarBloco(passo, `${contas.primeira} · cadeia`)
    await c.exigirSpawns(passo, 'iniciar a fila com um item da cadeia', antes.spawn + 1)
    const [daFila] = await c.idsDosBlocos(`${contas.primeira} · cadeia`)
    await c.abrirConfiguracaoDoAgente()
    await c.escolherNoSelect('Conta', 'Login do sistema')
    await esperarPrevias(passo, 'voltar ao Login do sistema deixou a prévia aberta', (ids) => ids.length === 0)
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    log('N3 a prévia some com o Handoff fechado, com a troca de agente, em "Remover da fila" e em "Esvaziar fila", e "Iniciar" abre o item pela cadeia: ok')
    return daFila
  }

  /** Uma leitura do Codex como a CLI a grava: a janela esgotada, com o reinício daqui a 3 dias. */
  async function medirContaEsgotada(passo, accountId) {
    const userData = await c.mainEval("app.getPath('userData')")
    const agora = new Date()
    const reinicio = Math.floor(agora.getTime() / 1000) + 3 * 24 * 60 * 60
    const pasta = path.join(userData, 'cli-profiles', 'codex', accountId, 'sessions', String(agora.getFullYear()), '01', '01')
    fs.mkdirSync(pasta, { recursive: true })
    const evento = {
      timestamp: agora.toISOString(),
      type: 'event_msg',
      payload: { type: 'token_count', rate_limits: { primary: { used_percent: 100, window_minutes: 300, resets_at: reinicio } } },
    }
    fs.writeFileSync(path.join(pasta, 'rollout-smoke.jsonl'), `${JSON.stringify(evento)}\n`)
    await page.evaluate(() => window.felixo.agentUsage.refresh())
    const limite = Date.now() + timeout
    let membro = null
    while (Date.now() < limite && membro?.reason !== 'esgotada-pela-medicao') {
      await pausa(300)
      membro = (await c.estadoDaCadeia()).members.find((item) => item.accountId === accountId)
    }
    exigir(membro?.reason === 'esgotada-pela-medicao', passo, 'a medição falsa não chegou à cadeia', membro)
    return reinicio * 1000
  }

  async function checarSegundoHorario(blocoId, selo, accountId) {
    const passo = 'N4 segundo horário da espera'
    const reinicioMs = await medirContaEsgotada(passo, accountId)
    await c.esperarBloco(passo, selo)
    const bloco = await c.dispararLimiteNaCadeia(passo, blocoId)
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    await dialogo.waitFor({ state: 'visible', timeout })
    // A CLI disse "try again at 8:04 PM"; a medição, mais tarde, é a que vale.
    const medido = await page.evaluate((ms) =>
      new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(ms), reinicioMs)
    const esperado = `em espera até ${medido} · fonte: medido (horário impresso pela CLI, no fuso local: 20:04)`
    const texto = await dialogo.textContent()
    exigir(texto.includes(esperado), passo, `o diálogo não mostra "${esperado}"`, texto.slice(0, 600))
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    log(`N4 medição falsa divergente do texto da CLI: o diálogo mostra "${esperado}": ok`)
  }

  async function checarCancelarContinuacao() {
    const passo = 'N5 cancelar a continuação automática'
    const criada = await page.evaluate((params) => window.felixo.cliAccounts.create(params), { providerId: 'claude', label: CONTA_CLAUDE })
    exigir(criada?.ok === true, passo, 'criar a conta Claude falhou', criada)
    const bloco = await abrirBlocoFixo(passo, CONTA_CLAUDE, 'Claude')
    await bloco.getByRole('button', { name: 'Ver detalhes do terminal' }).focus()
    await page.keyboard.press('Enter')
    const detalhes = page.getByRole('region', { name: 'Detalhes do terminal' })
    await detalhes.getByRole('button', { name: 'Voltar para a cadeia' }).focus()
    await page.keyboard.press('Enter')
    await detalhes.getByRole('button', { name: 'Fixar nesta conta' }).waitFor({ state: 'visible', timeout })
    await detalhes.getByRole('button', { name: 'Fechar painel Detalhes do terminal' }).click()

    await c.digitarNoBloco(passo, bloco, GATILHO_CONTINUA)
    await bloco.getByRole('button', { name: 'Ver opções' }).waitFor({ state: 'visible', timeout })
    await c.esperarEscritaParada()
    const antes = await c.contadores()
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    const cancelar = dialogo.getByRole('button', { name: 'Cancelar a continuação automática' })
    await cancelar.waitFor({ state: 'visible', timeout })
    await pausa(JANELA_DE_SILENCIO_MS)
    exigir((await c.contadores()).write === antes.write, passo, 'algo foi escrito no terminal antigo sem o clique')
    await cancelar.click()
    await dialogo.getByRole('status')
      .filter({ hasText: 'Continuação automática cancelada: o Claude do terminal antigo não vai continuar sozinho.' })
      .waitFor({ state: 'visible', timeout })
    // Um segundo clique não manda outro Esc.
    await cancelar.click({ force: true })
    await pausa(JANELA_DE_SILENCIO_MS)
    const depois = await c.contadores()
    exigir(depois.write === antes.write + 1, passo, 'o clique não escreveu exatamente uma vez', { antes, depois })
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    await abrirGaveta(bloco)
    await esperarNaTela(passo, GAVETA, 'recebido: "\\u001b"')
    const recebidos = await page.locator(`${GAVETA} .xterm-rows`).first().evaluate((rows) => rows.textContent.match(/recebido:/g).length)
    exigir(recebidos === 1, passo, 'o PTY não recebeu exatamente um Esc', recebidos)
    await fecharGaveta(passo)
    log('N5 Claude programado para continuar: nada escrito sem o clique, um "\\x1b" só no PTY e o status de cancelado: ok')
  }

  /**
   * Nenhuma frase de CLI no terminal é ambígua hoje (403 e "forbidden" só valem na saída do orquestrador e do chat),
   * então a detecção entra pela porta da vigia, no processo principal. O resto do caminho é o do app.
   */
  async function checarLimiteAmbiguo(nodeId, accountId, contaRotulo) {
    const passo = 'N6 faixa de limite ambíguo'
    const node = c.nodePorId(nodeId)
    const entregar = async (hash) => {
      const deteccao = {
        sessionId: `canvas:${nodeId}`,
        accountId,
        providerId: 'codex',
        accountMode: 'pinned',
        failure: { failureClass: 'auth', scope: 'account', ambiguous: true, evidence: '403 Forbidden', evidenceHash: hash },
      }
      const resultado = await c.mainEval(`accountChainDetect(${JSON.stringify(deteccao)})`)
      exigir(resultado?.action === 'ambiguous', passo, 'a detecção não entrou como ambígua', resultado)
    }
    const faixa = node.locator('[data-terminal-chain-banner]', { hasText: 'Tratar como limite?' })
    const espera = async () => (await c.estadoDaCadeia()).members.find((item) => item.accountId === accountId)?.cooldown ?? null

    await c.esperarBloco(passo, `${contaRotulo} · fixa`)
    await entregar('smoke-403-a')
    await faixa.waitFor({ state: 'visible', timeout })
    exigir(/Possível limite da conta .+ às \d{2}:\d{2}\. Tratar como limite\?/.test(await faixa.textContent()), passo,
      'a faixa não diz o que houve', await faixa.textContent())

    await page.reload()
    await checarMontagem(page)
    await c.esperarBloco(passo, `${contaRotulo} · fixa`)
    await faixa.waitFor({ state: 'visible', timeout })
    // O reload reanexa cada terminal com um pty:spawn; a contagem começa depois deles.
    await pausa(JANELA_DE_SILENCIO_MS * 2)
    const antes = await c.contadores()

    await faixa.getByRole('button', { name: 'Ignorar' }).focus()
    await page.keyboard.press('Enter')
    await faixa.waitFor({ state: 'detached', timeout })
    exigir((await espera()) === null, passo, '"Ignorar" pôs a conta em espera', await espera())

    await entregar('smoke-403-b')
    await faixa.getByRole('button', { name: 'Sim, tratar como limite' }).focus()
    await page.keyboard.press('Enter')
    await faixa.waitFor({ state: 'detached', timeout })
    const aviso = node.locator('[data-terminal-chain-banner]', { hasText: 'bloco fixo: nada troca sozinho' })
    await aviso.waitFor({ state: 'visible', timeout })
    // O aviso chega antes da resposta do clique, e ela não pode levá-lo junto.
    await pausa(JANELA_DE_SILENCIO_MS)
    exigir(await aviso.isVisible(), passo, 'o aviso do limite sumiu depois da resposta do clique')
    exigir((await espera())?.failureClass === 'limit', passo, '"Sim, tratar como limite" não pôs a conta em espera por limite', await espera())
    exigir(await page.locator('[role="dialog"]').count() === 0, passo, 'um diálogo abriu sozinho')
    exigir((await c.contadores()).spawn === antes.spawn, passo, 'a faixa ambígua gerou pty:spawn')
    log('N6 "Possível limite… Tratar como limite?" volta depois do reload; "Ignorar" não põe em espera e "Sim, tratar como limite" põe: ok')
  }

  return {
    async executar() {
      page.setDefaultTimeout(timeout)
      await page.setViewportSize({ width: 1280, height: 800 })
      await checarMontagem(page)
      const criadas = await c.criarContas()
      const contas = await c.ligarEOrdenarCadeia()
      const idDaConta = (rotulo) => criadas.find((conta) => conta.label === rotulo).id
      const origem = await abrirBlocoFixo('N0 bloco de origem', contas.primeira, 'Codex')
      await checarHistoricoArquivado(origem)
      const continuacao = await checarPassagemPontaAPonta(contas)
      const daFila = await checarDescarteDasPrevias({ node: origem, selo: `${contas.primeira} · fixa` }, contas)
      await checarSegundoHorario(daFila, `${contas.primeira} · cadeia`, idDaConta(contas.primeira))
      await checarCancelarContinuacao()
      await checarLimiteAmbiguo(continuacao, idDaConta(contas.segunda), contas.segunda)
    },
  }
}

module.exports = { criarSessaoDosDialogos }
