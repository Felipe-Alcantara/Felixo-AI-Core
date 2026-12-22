'use strict'

/**
 * Sessão C do smoke do canvas: a cadeia de contas de ponta a ponta, com a CLI
 * roteirizada do processo principal (`electron/services/devtools-fake-cli-pty.cjs`).
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo, com
 * `FELIXO_DEVTOOLS_MOCK_PTY=0` (o renderer usa o store real e fala com o main
 * pelo `pty:spawn`) e `FELIXO_DEVTOOLS_FAKE_CLI_PTY=1` (o main troca o
 * `node-pty` pelo PTY roteirizado e a checagem de login por um executor falso).
 * Nenhuma CLI real roda; o saldo da conta Openia (C6d, C7 e C11b) vem de um
 * OpenRouter falso em 127.0.0.1, com uma chave inventada. A saída do terminal passa pelo `onData` do main, que
 * é onde a cadeia escuta as falhas: o smoke prova o caminho inteiro (onData →
 * vigia → serviço → IPC → tela) e conta os `pty:spawn`/`pty:write` pelo
 * `ipcProbe` do main.
 *
 * O roteiro segue o §13.6 do plano da cadeia, com os textos e canais do código.
 */

const { randomUUID } = require('node:crypto')
const fs = require('node:fs')
const http = require('node:http')
const { conferirTemaClaro } = require('./canvas-smoke-tema-claro.cjs')
const path = require('node:path')
const { getProfileDir } = require('../electron/services/cli-account-profiles.cjs')
const { statuslineFileId } = require('../electron/services/agent-usage-session-capture.cjs')

const CONTA_A = 'Conta A'
const CONTA_B = 'Conta B'
const CONTA_CLAUDE = 'Conta Claude'
const CONTA_OPENIA = 'Openia sem saldo'
/** Sessão N (troca antecipada): a primeira é a conta do bloco; a segunda fica acima do limiar. */
const CONTAS_DO_LIMIAR = ['Limiar A', 'Limiar B', 'Limiar C']
const CONTA_CLAUDE_DO_LIMIAR = 'Limiar Claude'
const CHAVE_INVENTADA = 'sk-or-v1-inventada-pelo-smoke'
const SEM_CREDITO = 'A medição atual mostra a conta sem créditos.'
const GATILHO_LIMITE = '__felixo_smoke_limite__'
const GATILHO_REDE = '__felixo_smoke_rede__'
const GATILHO_USO_EXTRA = '__felixo_smoke_extra_usage__'
const VIEWPORT_MINIMO = { width: 375, height: 667 }
/** Viewport fixo da sessão, o mesmo das checagens de layout da sessão A. */
const VIEWPORT_PADRAO = { width: 1280, height: 800 }
/** Tempo para um IPC que NÃO deveria acontecer ter chance de aparecer. */
const JANELA_DE_SILENCIO_MS = 1_500

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:contas] ${passo}: ${mensagem}${extra}`)
}

function exigir(condicao, passo, mensagem, detalhe) {
  if (!condicao) falhar(passo, mensagem, detalhe)
}

/** OpenRouter falso da sessão: o saldo que a conta Openia do smoke vê. */
const openRouter = { servidor: null, saldo: { total_credits: 5, total_usage: 5 }, chaves: [] }

/** Sobe o OpenRouter falso (uma vez) e devolve o ambiente da sessão que aponta o Openia roteirizado para ele. */
async function ambienteDasContas() {
  if (!openRouter.servidor) {
    openRouter.servidor = http.createServer((request, response) => {
      if (request.url !== '/api/v1/credits') return void response.writeHead(404).end()
      openRouter.chaves.push(request.headers.authorization)
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: openRouter.saldo }))
    })
    await new Promise((resolve) => openRouter.servidor.listen(0, '127.0.0.1', resolve))
    openRouter.servidor.unref()
  }
  return { FELIXO_DEVTOOLS_OPENROUTER_URL: `http://127.0.0.1:${openRouter.servidor.address().port}` }
}

/**
 * @param {{
 *   page: import('playwright').Page,
 *   checarMontagem: (page: import('playwright').Page) => Promise<void>,
 *   timeoutMs: number,
 *   log?: (message: string) => void,
 *   estadoDaSessao?: () => { userData: string },
 * }} deps - `estadoDaSessao` só na sessão Q, que grava medições no perfil isolado.
 */
function criarSessaoDaCadeia(deps) {
  const { page, checarMontagem } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:contas] ${message}`))

  const mainEval = (expression) => page.evaluate((source) => window.felixo.devtools.mainEval(source), expression)
  const contadores = async () => {
    const snapshot = await mainEval('ipcProbe.snapshot()')
    return { spawn: snapshot['pty:spawn'] ?? 0, write: snapshot['pty:write'] ?? 0 }
  }
  /**
   * Espera o contador de `pty:spawn` chegar a `alvo` e confere, depois de uma
   * janela de silêncio, que ele não passou disso (o spawn sai depois de o
   * bloco montar, então o bloco na tela ainda não prova o IPC).
   */
  async function exigirSpawns(passo, descricao, alvo) {
    const limite = Date.now() + timeout
    let atual = await contadores()
    while (atual.spawn < alvo && Date.now() < limite) {
      await pausa(100)
      atual = await contadores()
    }
    await pausa(JANELA_DE_SILENCIO_MS)
    atual = await contadores()
    exigir(atual.spawn === alvo, passo, `${descricao}: esperado pty:spawn = ${alvo}`, atual)
    return atual
  }
  const estadoDaCadeia = () => page.evaluate(() => window.felixo.accountChain.getState())
  // A prévia de "Automática (cadeia)" abre uma proposta `launch`; a troca de
  // um bloco que bateu o limite é `continuation`, a única que vira faixa/item.
  const propostasDeTroca = async () =>
    (await estadoDaCadeia()).pendingProposals.filter((proposal) => proposal.kind === 'continuation')
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function esperar(passo, descricao, predicate, arg) {
    try {
      await page.waitForFunction(predicate, arg, { timeout })
    } catch (error) {
      falhar(passo, `${descricao} não aconteceu em ${timeout} ms (${error.message.split('\n')[0]})`)
    }
  }

  // --- canvas e painéis ----------------------------------------------------

  const nodeDaConta = (texto) =>
    page.locator('.react-flow__node').filter({ has: page.locator('.felixo-node-account', { hasText: texto }) })

  const nodePorId = (id) => page.locator(`.react-flow__node[data-id="${id}"]`)
  const idsDosBlocos = (texto) => nodeDaConta(texto).evaluateAll((nodes) => nodes.map((node) => node.getAttribute('data-id')))
  const selosNaTela = () => page.$$eval('.react-flow__node .felixo-node-account', (els) => els.map((el) => el.textContent?.trim()))

  /** Espera o bloco com o selo `texto`; na falha, lista os selos que existem. */
  async function esperarBloco(passo, texto) {
    // Abrir um bloco dá zoom nele; os outros podem sair da tela (e do DOM).
    // dispatchEvent: com a gaveta e o inspector abertos a faixa livre é estreita e o painel Elementos cobre o botão da pílula (um
    // clique por coordenada nunca o alcança); o evento chega ao botão mesmo assim, como nos outros checks.
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    const node = nodeDaConta(texto).first()
    try {
      await node.waitFor({ state: 'attached', timeout })
    } catch {
      falhar(passo, `nenhum bloco com o selo "${texto}"`, { selos: await selosNaTela() })
    }
    return node
  }

  async function abrirLimitesEUso(passo) {
    const ferramentas = page.getByRole('group', { name: 'Ferramentas auxiliares' })
    // "Ferramentas" alterna o menu: só clica se ele estiver fechado.
    if (!(await ferramentas.isVisible())) await page.getByRole('button', { name: 'Ferramentas' }).click()
    await ferramentas.getByRole('button', { name: 'Limites e uso' }).click()
    await esperar(passo, 'o painel Limites e uso abrir', () =>
      document.querySelector('[role="tablist"][aria-label="Seções de limites e uso"]') !== null)
  }

  async function fecharPainel() {
    await page.keyboard.press('Escape')
    await page.waitForFunction(
      () => document.querySelector('[role="tablist"][aria-label="Seções de limites e uso"]') === null,
      null,
      { timeout },
    ).catch(() => {})
  }

  /** A cadeia de contas fica em Configurações → Contas e limites. */
  async function abrirCadeia(passo) {
    await page.locator('nav.felixo-activity-rail').getByRole('button', { name: 'Configurações', exact: true }).click()
    await page.locator('[data-felixo-settings-dialog] nav[aria-label="Tópicos de configurações"]')
      .getByRole('button', { name: 'Contas e limites', exact: true }).click()
    await esperar(passo, 'a cadeia carregar nas Configurações', () =>
      document.querySelector('[role="switch"][aria-label="Cadeia de contas"]') !== null)
  }

  async function fecharConfiguracoes() {
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.querySelector('[data-felixo-settings-dialog]') === null, null, { timeout })
  }

  /** Vai para a aba só com o teclado (setas no tablist). */
  async function irParaAba(passo, nome) {
    const tabs = page.locator('[role="tablist"][aria-label="Seções de limites e uso"] [role="tab"]')
    await tabs.locator('[aria-selected="true"]').or(page.locator('[role="tab"][aria-selected="true"]')).first().focus()
    for (let tentativa = 0; tentativa < 4; tentativa += 1) {
      const atual = await page.evaluate(() => document.activeElement?.textContent?.trim() ?? '')
      if (atual === nome) break
      await page.keyboard.press('ArrowRight')
    }
    await esperar(passo, `a aba ${nome} ficar selecionada pelo teclado`, (alvo) => {
      const ativa = document.querySelector('[role="tab"][aria-selected="true"]')
      return ativa?.textContent?.trim() === alvo && document.activeElement === ativa
    }, nome)
  }

  async function escolherNoSelect(nomeDoSelect, opcao) {
    const grupo = page.locator('[role="group"][aria-label="Configurar novo agente"]')
    await grupo.getByRole('combobox', { name: nomeDoSelect, exact: true }).click()
    // Ancorado no começo: o nome acessível leva a descrição, e "a conta apta" (da cadeia) casava com "Conta A".
    const nome = opcao instanceof RegExp ? opcao : new RegExp(`^${opcao.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`)
    await page.getByRole('option', { name: nome }).first().click()
  }

  async function abrirConfiguracaoDoAgente() {
    const gatilho = page.getByRole('button', { name: 'Configurar novo agente' })
    if ((await gatilho.getAttribute('aria-expanded')) !== 'true') await gatilho.click()
    await page.locator('[role="group"][aria-label="Configurar novo agente"]').waitFor({ state: 'visible', timeout })
  }

  /** Espera o app parar de escrever no terminal (o contexto inicial do agente sai sem Enter). */
  async function esperarEscritaParada() {
    const limite = Date.now() + timeout
    let anterior = (await contadores()).write
    while (Date.now() < limite) {
      await pausa(800)
      const atual = (await contadores()).write
      if (atual === anterior) return
      anterior = atual
    }
  }

  /**
   * Digita uma linha no terminal expandido do bloco e fecha o terminal. O PTY
   * roteirizado só dispara com a linha exata: o Ctrl+C antes limpa o contexto
   * inicial que o app deixou no prompt sem Enter.
   */
  async function digitarNoBloco(passo, node, linha) {
    await esperarEscritaParada()
    // Pelo teclado: com vários blocos, a doca de terminais cobre parte do canvas.
    await node.getByRole('button', { name: 'Expandir terminal' }).focus()
    await page.keyboard.press('Enter')
    const xterm = page.locator('.xterm-helper-textarea').last()
    await xterm.waitFor({ state: 'attached', timeout })
    await xterm.focus()
    await page.keyboard.press('Control+C')
    await page.keyboard.type(linha)
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: 'Fechar terminal' }).click()
    await esperar(passo, 'o terminal expandido fechar', () =>
      document.querySelector('.xterm-helper-textarea') === null ||
      !document.querySelector('.xterm-helper-textarea')?.closest('[role="dialog"], [data-felixo-terminal-drawer]'))
  }

  // --- passos --------------------------------------------------------------

  async function criarContas() {
    const passo = 'C1 contas'
    const criadas = []
    for (const label of [CONTA_A, CONTA_B]) {
      const resultado = await page.evaluate((params) => window.felixo.cliAccounts.create(params), { providerId: 'codex', label })
      exigir(resultado?.ok === true, passo, `criar ${label} falhou`, resultado)
      criadas.push(resultado.account)
    }
    log(`C1 duas contas Codex falsas criadas pelo IPC: ok`)
    return criadas
  }

  async function ligarChave(passo, nome) {
    await page.getByRole('switch', { name: nome, exact: true }).focus()
    await page.keyboard.press('Space')
    await esperar(passo, `"${nome}" ligar pelo Espaço`, (rotulo) =>
      document.querySelector(`[role="switch"][aria-label="${rotulo}"]`)?.getAttribute('aria-checked') === 'true', nome)
  }

  async function habilitarNaCadeia(passo, total) {
    for (let indice = 0; indice < total; indice += 1) {
      const caixa = page.locator('ol[aria-label="Ordem da cadeia de contas"] > li').nth(indice).getByRole('checkbox', { name: 'Habilitada na cadeia' })
      await caixa.focus()
      await page.keyboard.press('Space')
      await esperar(passo, `a ${indice + 1}ª conta ficar habilitada`, (i) =>
        document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li input[type="checkbox"]')[i]?.checked === true, indice)
    }
  }

  async function ligarEOrdenarCadeia() {
    const passo = 'C2 cadeia'
    await abrirCadeia(passo)
    const toggle = page.getByRole('switch', { name: 'Cadeia de contas' })
    exigir((await toggle.getAttribute('aria-checked')) === 'false', passo, 'a cadeia não começou desligada')
    await ligarChave(passo, 'Cadeia de contas')
    const estrategia = (await page.getByRole('combobox', { name: 'Estratégia da cadeia' }).textContent())?.trim()
    exigir(estrategia?.includes('Ordem manual'), passo, 'a cadeia ligada não começou em Ordem manual', estrategia)

    await esperar(passo, 'as duas contas aparecerem na ordem da cadeia', () =>
      document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li').length === 2)
    await habilitarNaCadeia(passo, 2)

    const ordem = () => page.$$eval('ol[aria-label="Ordem da cadeia de contas"] > li', (items) =>
      items.map((item) => item.querySelector('.truncate')?.textContent?.trim() ?? ''))
    const antes = await ordem()
    const primeiraLinha = page.locator('ol[aria-label="Ordem da cadeia de contas"] > li').first()
    await primeiraLinha.focus()
    await page.keyboard.press('Alt+ArrowDown')
    const anuncio = `${antes[0]} agora é a 2ª`
    await esperar(passo, `o aria-live anunciar "${anuncio}"`, (texto) =>
      [...document.querySelectorAll('[aria-live="polite"]')].some((el) => el.textContent?.trim() === texto), anuncio)
    const depois = await ordem()
    exigir(depois[0] === antes[1] && depois[1] === antes[0], passo, 'Alt+↓ não trocou a ordem', { antes, depois })
    const foco = await page.evaluate(() => document.activeElement?.getAttribute('data-chain-member') !== null &&
      document.activeElement?.closest('li')?.querySelector('.truncate')?.textContent?.trim())
    exigir(foco === antes[0], passo, 'o foco não acompanhou a conta movida', { foco })
    await fecharConfiguracoes()

    await page.reload()
    await checarMontagem(page)
    await abrirCadeia(passo)
    await esperar(passo, 'a ordem aparecer depois do reload', () =>
      document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li').length === 2)
    const recarregada = await ordem()
    exigir(JSON.stringify(recarregada) === JSON.stringify(depois), passo, 'a ordem não sobreviveu ao reload', { depois, recarregada })
    await fecharConfiguracoes()
    log(`C2 cadeia começa desligada, liga em Ordem manual pelo teclado, Alt+↓ reordena com aria-live e a ordem sobrevive ao reload: ok (${depois.join(' → ')})`)
    return { primeira: depois[0], segunda: depois[1] }
  }

  async function abrirBlocoDaCadeia(contas) {
    const passo = 'C3 bloco Automática (cadeia)'
    await abrirConfiguracaoDoAgente()
    await escolherNoSelect('Agente', 'Codex')
    await escolherNoSelect('Conta', 'Automática (cadeia)')
    const esperado = `${contas.primeira}`
    await esperar(passo, `a prévia mostrar ${esperado} antes de abrir`, (conta) => {
      const grupo = document.querySelector('[role="group"][aria-label="Configurar novo agente"]')
      const status = [...(grupo?.querySelectorAll('[role="status"]') ?? [])].map((el) => el.textContent ?? '')
      return status.some((texto) => texto.includes(conta) && texto.includes('Abrir confirma essa conta.'))
    }, esperado)
    const selo = `${contas.primeira} · cadeia`
    const ids = []
    // Dois blocos da cadeia: cada sessão tem uma proposta por incidente (P9),
    // então o primeiro serve à recusa e o segundo à confirmação.
    for (let ordem = 1; ordem <= 2; ordem += 1) {
      if (ordem > 1) {
        await abrirConfiguracaoDoAgente()
        await escolherNoSelect('Conta', 'Automática (cadeia)')
        await esperar(passo, `a prévia do ${ordem}º bloco mostrar ${esperado}`, (conta) => {
          const grupo = document.querySelector('[role="group"][aria-label="Configurar novo agente"]')
          return [...(grupo?.querySelectorAll('[role="status"]') ?? [])]
            .some((el) => el.textContent?.includes(conta) && el.textContent.includes('Abrir confirma essa conta.'))
        }, esperado)
      }
      const antes = await contadores()
      await page.getByRole('button', { name: 'Abrir agente' }).click()
      await esperarBloco(passo, selo)
      await esperar(passo, `o ${ordem}º bloco da cadeia aparecer`, ({ texto, total }) =>
        [...document.querySelectorAll('.react-flow__node .felixo-node-account')].filter((el) => el.textContent?.trim() === texto).length === total,
      { texto: selo, total: ordem })
      await exigirSpawns(passo, `abrir o ${ordem}º bloco da cadeia`, antes.spawn + 1)
      ids.push((await idsDosBlocos(selo)).find((id) => !ids.includes(id)))
    }
    log(`C3 "Automática (cadeia)" mostra ${contas.primeira} antes de abrir e os blocos nascem com o selo cadeia: ok`)
    return { recusa: ids[0], confirmacao: ids[1] }
  }

  async function abrirBlocoFixo(contas) {
    const passo = 'C4 bloco fixo'
    await abrirConfiguracaoDoAgente()
    await escolherNoSelect('Conta', contas.primeira)
    const antes = await contadores()
    await page.getByRole('button', { name: 'Abrir agente' }).click()
    const fixo = await esperarBloco(passo, `${contas.primeira} · fixa`)
    await exigirSpawns(passo, 'abrir o bloco fixo', antes.spawn + 1)
    // Trocar "Automática (cadeia)" pela conta fixa tira a prévia da tela: o main apaga a proposta
    // launch dela, em vez de deixá-la aberta 30 min.
    const previasAbertas = async () => (await estadoDaCadeia()).pendingProposals.filter((proposal) => proposal.kind === 'launch')
    const limiteDaPrevia = Date.now() + timeout
    let previas = await previasAbertas()
    while (previas.length > 0 && Date.now() < limiteDaPrevia) {
      await pausa(200)
      previas = await previasAbertas()
    }
    exigir(previas.length === 0, passo, 'a prévia da cadeia continuou aberta depois de escolher a conta fixa', previas.map((proposal) => proposal.id))
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()

    // Se a faixa não vier, a falha diz onde parou: `detectadas` vazio com a frase em `terminais` é a vigia; sem a frase, o
    // gatilho não chegou inteiro à CLI (automação) ou ela ainda ecoa o que veio antes; com `detectadas`, o main viu e a tela não mostrou.
    await page.evaluate(() => {
      window.__saidaDosTerminais = {}
      window.felixo.pty.onData(({ sessionId, data }) => {
        window.__saidaDosTerminais[sessionId] = `${window.__saidaDosTerminais[sessionId] ?? ''}${data}`.slice(-400)
      })
    })
    await digitarNoBloco(passo, fixo, GATILHO_LIMITE)
    try {
      await fixo.locator('[data-terminal-chain-banner]', { hasText: 'bloco fixo: nada troca sozinho' }).waitFor({ state: 'visible', timeout })
    } catch {
      falhar(passo, `a faixa "bloco fixo" não apareceu em ${timeout} ms`, {
        detectadas: (await estadoDaCadeia()).detections,
        blocoMontado: await fixo.count(),
        faixas: await page.locator('[data-terminal-chain-banner]').allTextContents(),
        terminais: await page.evaluate(() => window.__saidaDosTerminais),
      })
    }
    await pausa(JANELA_DE_SILENCIO_MS)
    const propostas = await propostasDeTroca()
    exigir(propostas.length === 0, passo, 'o bloco fixo gerou proposta de troca', propostas)
    exigir(await page.locator('[role="dialog"]').count() === 0, passo, 'um diálogo abriu sozinho')
    exigir(await fixo.getByRole('button', { name: 'Ver opções' }).count() === 0, passo, 'o bloco fixo ganhou [Ver opções]')
    log('C4 a prévia da cadeia some ao escolher a conta fixa; gatilho de limite no bloco fixo: faixa "bloco fixo", sem proposta e sem diálogo: ok')
  }

  async function dispararLimiteNaCadeia(passo, nodeId) {
    const bloco = nodePorId(nodeId)
    await digitarNoBloco(passo, bloco, GATILHO_LIMITE)
    await bloco.getByRole('button', { name: 'Ver opções' }).waitFor({ state: 'visible', timeout })
    return bloco
  }

  async function checarPropostaENotificacao(blocos) {
    const passo = 'C5 proposta na cadeia'
    await dispararLimiteNaCadeia(passo, blocos.recusa)
    await page.getByRole('button', { name: /^Notificações/ }).click()
    const item = page.locator('[role="status"]', { hasText: 'A cadeia tem uma proposta de troca.' })
    await item.first().waitFor({ state: 'visible', timeout })
    await page.getByRole('button', { name: /^Notificações/ }).click()
    log('C5 gatilho no bloco da cadeia: faixa com [Ver opções] e item nas notificações: ok')
  }

  async function checarDialogoEAgoraNao(contas, blocos) {
    const passo = 'C6 diálogo pelo teclado'
    const bloco = nodePorId(blocos.recusa)
    const antes = await contadores()
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    await dialogo.waitFor({ state: 'visible', timeout })
    exigir((await dialogo.getAttribute('aria-modal')) === 'true', passo, 'o diálogo não é aria-modal')
    exigir(await dialogo.getByRole('radiogroup', { name: 'Conta de destino' }).count() === 1, passo, 'sem radiogroup "Conta de destino"')
    await esperar(passo, 'o foco inicial cair no rádio recomendado', (segunda) => {
      const ativo = document.activeElement
      const rotulo = ativo?.closest('label')
      return ativo instanceof HTMLInputElement && ativo.type === 'radio' && ativo.checked &&
        rotulo?.textContent?.includes('Recomendada') && rotulo.textContent.includes(segunda)
    }, contas.segunda)
    await conferirTemaClaro(page, '[role="dialog"]', 'troca-de-conta')
    // Esc vale "Agora não": a proposta acaba e a faixa que abriu o diálogo sai
    // com ela, então o foco volta ao bloco de origem (nunca ao <body>).
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    const origem = await bloco.locator('[data-terminal-expand-trigger]').first().getAttribute('data-terminal-expand-trigger')
    await esperar(passo, 'o Esc devolver o foco ao bloco de origem', (nodeId) =>
      document.activeElement?.getAttribute('data-terminal-expand-trigger') === nodeId, origem)
    await pausa(JANELA_DE_SILENCIO_MS)
    exigir(await bloco.getByRole('button', { name: 'Ver opções' }).count() === 0, passo, 'a proposta continuou aberta depois do Esc')
    const depois = await contadores()
    exigir(depois.spawn === antes.spawn, passo, 'Esc ("Agora não") gerou pty:spawn', { antes, depois })
    log('C6 [Ver opções] pelo teclado: foco no rádio recomendado; Esc ("Agora não") fecha, encerra a proposta, devolve o foco ao bloco e não gera pty:spawn: ok')
  }

  async function checarLimiteRecusadoDeNovo(contas, blocos) {
    const passo = 'C6b mesmo limite depois de "Agora não"'
    const bloco = nodePorId(blocos.recusa)
    const antes = await contadores()
    await digitarNoBloco(passo, bloco, GATILHO_LIMITE)
    await bloco.locator('[data-terminal-chain-banner]', { hasText: 'você recusou a troca' }).waitFor({ state: 'visible', timeout })
    await pausa(JANELA_DE_SILENCIO_MS)
    exigir(await page.locator('[role="dialog"]').count() === 0, passo, 'um diálogo abriu sozinho')
    exigir(await bloco.getByRole('button', { name: 'Ver opções' }).count() === 0, passo, 'o limite recusado ganhou proposta automática')
    // A troca sai só a pedido: o botão abre uma proposta nova e o diálogo dela. Pelo teclado,
    // como no C6: este bloco fica em parte fora da área visível, atrás da barra lateral.
    await bloco.getByRole('button', { name: 'Trocar de conta' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    try {
      await dialogo.waitFor({ state: 'visible', timeout })
    } catch (error) {
      const estado = await page.evaluate(() => window.felixo.accountChain.getState())
      falhar(passo, '[Trocar de conta] não abriu o diálogo', {
        erro: error.message.split('\n')[0],
        bloco: (await bloco.textContent())?.slice(0, 400),
        propostas: (estado.pendingProposals ?? []).map((item) => ({ id: item.id, origem: item.sourceSessionId, estado: item.state })),
      })
    }
    exigir(await dialogo.getByRole('button', { name: `Abrir bloco novo em ${contas.segunda}` }).count() === 1, passo, 'o diálogo não oferece a conta de destino')
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    await pausa(JANELA_DE_SILENCIO_MS)
    const depois = await contadores()
    exigir(depois.spawn === antes.spawn, passo, 'pedir a troca e fechar gerou pty:spawn', { antes, depois })
    await page.getByRole('button', { name: /^Notificações/ }).click()
    exigir(await page.locator('[role="status"]', { hasText: 'A cadeia tem uma proposta de troca.' }).count() === 0, passo, 'o limite recusado voltou às notificações')
    await page.getByRole('button', { name: /^Notificações/ }).click()
    // O "Agora não" do diálogo tira a faixa; o limite impresso outra vez a traz de volta, e "Dispensar" a fecha.
    await digitarNoBloco(passo, bloco, GATILHO_LIMITE)
    await bloco.locator('[data-terminal-chain-banner]', { hasText: 'você recusou a troca' }).waitFor({ state: 'visible', timeout })
    await bloco.locator('[data-terminal-chain-banner]').getByRole('button', { name: 'Dispensar' }).focus()
    await page.keyboard.press('Enter')
    await bloco.locator('[data-terminal-chain-banner]').waitFor({ state: 'detached', timeout })
    log('C6b o mesmo limite depois de "Agora não": faixa "você recusou a troca" sem proposta, diálogo nem item nas notificações; [Trocar de conta] abre o diálogo, o Esc fecha sem pty:spawn e [Dispensar] fecha a faixa: ok')
  }

  // Os dois botões de modo eram elementos diferentes, e o focado sumia na troca (o foco caía no body).
  async function checarFocoDoModoNoDetalhe(blocos) {
    const passo = 'C6c foco do modo no painel de detalhes'
    const bloco = nodePorId(blocos.recusa)
    await bloco.getByRole('button', { name: 'Ver detalhes do terminal' }).focus()
    await page.keyboard.press('Enter')
    const painel = page.getByRole('region', { name: 'Detalhes do terminal' })
    await painel.waitFor({ state: 'visible', timeout })
    const focoEm = (texto) =>
      esperar(passo, `o foco ficar em "${texto}"`, (alvo) => document.activeElement?.textContent?.trim() === alvo, texto)
    await painel.getByRole('button', { name: 'Fixar nesta conta' }).focus()
    await page.keyboard.press('Enter')
    await focoEm('Voltar para a cadeia')
    await page.keyboard.press('Enter')
    await focoEm('Fixar nesta conta')
    await painel.getByRole('button', { name: 'Fechar painel Detalhes do terminal' }).click()
    log('C6c "Fixar nesta conta" e "Voltar para a cadeia" pelo teclado: o foco fica no botão nas duas trocas: ok')
  }

  async function checarViewportMinimoDoDialogo(passo, dialogo) {
    await page.setViewportSize(VIEWPORT_MINIMO)
    try {
      await esperar(passo, 'o diálogo caber em 375×667', ({ width, height }) => {
        const painel = document.querySelector('[role="dialog"]')
        if (!painel) return false
        const rect = painel.getBoundingClientRect()
        return rect.left >= 0 && rect.top >= 0 && rect.right <= width + 0.5 && rect.bottom <= height + 0.5 &&
          document.documentElement.scrollWidth <= width + 0.5
      }, VIEWPORT_MINIMO)
      const sobrepostos = await dialogo.evaluate((painel) => {
        const botoes = [...painel.querySelectorAll('button')].map((botao) => ({ nome: botao.textContent?.trim() || botao.getAttribute('aria-label'), rect: botao.getBoundingClientRect() }))
        const pares = []
        for (let i = 0; i < botoes.length; i += 1) {
          for (let j = i + 1; j < botoes.length; j += 1) {
            const a = botoes[i].rect
            const b = botoes[j].rect
            const sobrepoe = a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5
            if (sobrepoe) pares.push([botoes[i].nome, botoes[j].nome])
          }
        }
        return pares
      })
      exigir(sobrepostos.length === 0, passo, 'botões do diálogo sobrepostos em 375×667', sobrepostos)
    } finally {
      await page.setViewportSize(VIEWPORT_PADRAO)
    }
  }

  /** Muda o saldo no OpenRouter falso e mede pelo botão Atualizar do painel, como a pessoa faz depois de recarregar. */
  async function medirSaldo(passo, saldo) {
    openRouter.saldo = saldo
    const consultas = openRouter.chaves.length
    await abrirLimitesEUso(passo)
    await page.getByRole('tabpanel').getByRole('button', { name: 'Atualizar', exact: true }).click()
    const dolares = (valor) => `US$ ${valor.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
    const sobra = saldo.total_credits - saldo.total_usage
    const resta = sobra < 0 ? `devendo ${dolares(-sobra)}` : `${dolares(sobra)} de ${dolares(saldo.total_credits)}`
    await esperar(passo, `o painel mostrar "${resta}"`, (texto) =>
      document.querySelector('[role="tabpanel"]')?.textContent?.replace(/\s/g, ' ').includes(texto), resta)
    exigir(openRouter.chaves.length > consultas, passo, 'o saldo não veio do OpenRouter falso')
    exigir(openRouter.chaves.every((chave) => chave === `Bearer ${CHAVE_INVENTADA}`), passo, 'a consulta não usou a chave da conta')
    await fecharPainel()
    exigir(await page.getByRole('tablist', { name: 'Seções de limites e uso' }).count() === 0, passo, 'depois de Atualizar, o Esc não fechou o painel')
  }

  const linhaDaOpenia = () => page.locator('ol[aria-label="Ordem da cadeia de contas"] > li', { hasText: CONTA_OPENIA })

  async function exigirOpeniaSemCredito(passo) {
    await abrirCadeia(passo)
    await linhaDaOpenia().getByText(`Motivo: ${SEM_CREDITO}`).waitFor({ state: 'visible', timeout })
    exigir(await linhaDaOpenia().getByText('fora agora', { exact: true }).count() === 1, passo, 'a conta sem saldo não aparece "fora agora"')
    await fecharConfiguracoes()
  }

  /** Conta Openia sem saldo na cadeia. Devolve `false` quando o sistema não tem chaveiro para guardar a chave (Linux da CI). */
  async function ligarOpeniaSemSaldo() {
    const passo = 'C6d Openia sem saldo'
    const criada = await page.evaluate((params) => window.felixo.cliAccounts.create(params), { providerId: 'openia', label: CONTA_OPENIA })
    exigir(criada?.ok === true, passo, 'criar a conta Openia falhou', criada)
    const guardada = await page.evaluate((params) => window.felixo.cliAccounts.setSecret(params), { accountId: criada.account.id, secret: CHAVE_INVENTADA })
    if (!guardada?.ok && process.platform === 'linux') {
      await page.evaluate((id) => window.felixo.cliAccounts.remove(id, { confirmed: true }), criada.account.id)
      log(`C6d Openia sem saldo: PULADO, este sistema não guarda chave (${guardada?.message})`)
      return false
    }
    exigir(guardada?.ok === true, passo, 'guardar a chave inventada falhou', guardada)
    await abrirCadeia(passo)
    const caixa = linhaDaOpenia().getByRole('checkbox', { name: 'Habilitada na cadeia' })
    await caixa.focus()
    await page.keyboard.press('Space')
    await esperar(passo, 'a conta Openia ficar habilitada', (nome) =>
      [...document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li')]
        .find((li) => li.textContent?.includes(nome))?.querySelector('input[type="checkbox"]')?.checked === true, CONTA_OPENIA)
    await fecharConfiguracoes()
    await medirSaldo(passo, { total_credits: 5, total_usage: 5 })
    await exigirOpeniaSemCredito(passo)
    // Gastou mais do que comprou: o Openia escreve "$-0.52".
    await medirSaldo(passo, { total_credits: 5, total_usage: 5.52 })
    await exigirOpeniaSemCredito(passo)
    log('C6d conta Openia com saldo zero e com saldo devedor: fora da cadeia, com o motivo na lista: ok')
    return true
  }

  async function exigirOpeniaExcluidaNoDialogo(passo, dialogo) {
    await dialogo.getByText(/^Fora agora \(\d+\)$/).click()
    await dialogo.getByRole('listitem').filter({ hasText: CONTA_OPENIA }).filter({ hasText: SEM_CREDITO }).waitFor({ state: 'visible', timeout })
    exigir(await dialogo.getByRole('radio', { name: new RegExp(CONTA_OPENIA) }).count() === 0, passo, 'a conta sem saldo foi oferecida como destino')
    log('C7 a conta Openia sem saldo aparece em "Fora agora" no diálogo, com o motivo, e não é destino: ok')
  }

  async function checarOpeniaRecarregada(contas) {
    const passo = 'C11b Openia recarregada'
    await medirSaldo(passo, { total_credits: 15, total_usage: 5.52 })
    await abrirCadeia(passo)
    await linhaDaOpenia().getByRole('button', { name: `Conferir agora o login de ${CONTA_OPENIA}` }).click()
    await linhaDaOpenia().getByText('apta', { exact: true }).waitFor({ state: 'visible', timeout })
    exigir(!(await linhaDaOpenia().textContent())?.includes(SEM_CREDITO), passo, 'o motivo continuou na lista depois da recarga')
    await fecharConfiguracoes()
    const bloco = await esperarBloco(passo, `${contas.segunda} · cadeia`)
    await digitarNoBloco(passo, bloco, GATILHO_LIMITE)
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    await dialogo.getByRole('radio', { name: new RegExp(CONTA_OPENIA) }).waitFor({ state: 'visible', timeout })
    exigir(!(await dialogo.textContent())?.includes(SEM_CREDITO), passo, 'o diálogo ainda dá a conta recarregada como sem créditos')
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
    log('C11b depois da recarga medida a conta Openia volta a "apta" e é oferecida como destino no diálogo: ok')
  }

  async function confirmarTroca(contas, blocos, comOpenia) {
    const passo = 'C7 confirmar a troca'
    const bloco = await dispararLimiteNaCadeia(passo, blocos.confirmacao)
    const antes = await contadores()
    // Pelo teclado, como no C6: cada "Abrir agente" abre a gaveta e reenquadra o canvas, e o
    // bloco pode ficar sob a barra lateral, que tomaria o clique.
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    await dialogo.waitFor({ state: 'visible', timeout })
    // Mesmo provedor: o diálogo só diz o modo do bloco antigo (decisão de 12/11/2026), sem caixa de Yolo.
    const textoDoDialogo = (await dialogo.textContent()) ?? ''
    exigir(/Abre (sem|com) Yolo.*como o bloco antigo/.test(textoDoDialogo), passo, 'o diálogo não diz o modo de permissão do bloco novo')
    exigir(!textoDoDialogo.includes('Yolo no bloco novo'), passo, 'o mesmo provedor ganhou a caixa de Yolo')
    if (comOpenia) await exigirOpeniaExcluidaNoDialogo(passo, dialogo)
    await checarViewportMinimoDoDialogo('C12 viewport 375×667', dialogo)
    const confirmar = dialogo.getByRole('button', { name: `Abrir bloco novo em ${contas.segunda}` })
    // Clique duplo: o segundo clique não pode abrir outro bloco.
    await confirmar.dblclick()
    await esperarBloco(passo, `${contas.segunda} · cadeia`)
    const depois = await exigirSpawns(passo, 'confirmar com clique duplo', antes.spawn + 1)
    // Pode ser 0: fora da vista, o canvas desmonta o bloco que `esperarBloco` acabou de ver.
    exigir(await nodeDaConta(`${contas.segunda} · cadeia`).count() <= 1, passo, 'mais de um bloco novo na conta de destino')
    exigir(await bloco.count() === 1, passo, 'o bloco antigo sumiu')
    await bloco.locator('[data-terminal-chain-banner]', { hasText: 'continuado em' }).waitFor({ state: 'visible', timeout })
    const antigoVivo = await bloco.evaluate((node) => !/Encerrado|Erro/.test(node.textContent ?? ''))
    exigir(antigoVivo, passo, 'o bloco antigo não está mais vivo')
    log(`C7 confirmar (com clique duplo) deu exatamente +1 pty:spawn; bloco novo em ${contas.segunda} com selo cadeia, o diálogo dizendo o modo de permissão (mesmo provedor) e o antigo parado com "continuado em": ok`)
    log('C9 clique duplo no confirmar continua +1: ok')
    return depois
  }

  async function checarAbaTrocas(contas) {
    const passo = 'C8 aba Trocas'
    await abrirLimitesEUso(passo)
    await irParaAba(passo, 'Trocas')
    const lista = page.getByRole('list', { name: 'Registro de trocas de conta' })
    await lista.waitFor({ state: 'visible', timeout })
    const linha = lista.locator('li', { hasText: 'bloco aberto' }).first()
    await linha.waitFor({ state: 'visible', timeout })
    const texto = (await linha.textContent()) ?? ''
    exigir(texto.includes(contas.primeira) && texto.includes(contas.segunda), passo, 'a troca não mostra origem e destino', texto)
    exigir(/limite/i.test(texto), passo, 'a troca não mostra o motivo', texto)
    exigir(await linha.locator('time[datetime]').count() === 1, passo, 'a troca não mostra o horário', texto)
    await fecharPainel()
    log('C8 aba Trocas mostra "bloco aberto" com motivo e horário: ok')
  }

  // --- troca antecipada por limiar (sessão Q, perfil novo) -----------------

  /** O `rate_limits` que o Codex grava no rollout da sessão: é dele que o "Atualizar" lê a medição. */
  function gravarRolloutDoCodex(contaId, usado, resetAt) {
    const pasta = path.join(getProfileDir(deps.estadoDaSessao().userData, 'codex', contaId), 'sessions')
    fs.mkdirSync(pasta, { recursive: true })
    const rateLimits = { primary: { used_percent: usado, window_minutes: 300, resets_at: resetAt } }
    const evento = { timestamp: new Date().toISOString(), payload: { type: 'token_count', rate_limits: rateLimits } }
    fs.writeFileSync(path.join(pasta, 'rollout-smoke.jsonl'), `${JSON.stringify(evento)}\n`)
  }

  /** A captura por terminal que o script da status line grava a cada resposta do Claude. */
  function gravarStatuslineDoClaude(nodeId, usado, resetAt) {
    const pasta = path.join(deps.estadoDaSessao().userData, 'claude-statusline', 'sessions')
    fs.mkdirSync(pasta, { recursive: true })
    const captura = { measuredAt: new Date().toISOString(), rateLimits: { five_hour: { used_percentage: usado, resets_at: resetAt } } }
    fs.writeFileSync(path.join(pasta, `${statuslineFileId(`canvas:${nodeId}`)}.json`), JSON.stringify(captura))
  }

  const esperarMedicao = (passo, conta, usado) =>
    esperar(passo, `a medição de ${usado}% da ${conta} ser gravada`, async ([nome, esperado]) => {
      const painel = await window.felixo.agentUsage.list()
      return (painel.accounts ?? []).some((item) => item.label === nome && item.latestSample?.metrics?.some((metric) => metric.used === esperado))
    }, [conta, usado])

  /** "Atualizar" do painel Limites e uso: como a pessoa mede a conta. */
  async function medirPeloPainel(passo, conta, usado) {
    await abrirLimitesEUso(passo)
    await page.getByRole('tabpanel').getByRole('button', { name: 'Atualizar', exact: true }).click()
    await esperarMedicao(passo, conta, usado)
    await fecharPainel()
  }

  async function exigirSemProposta(passo, descricao) {
    await pausa(JANELA_DE_SILENCIO_MS)
    const propostas = await propostasDeTroca()
    exigir(propostas.length === 0, passo, descricao, propostas.map((item) => item.reason))
    const faixas = await page.locator('[data-terminal-chain-banner]', { hasText: 'acima do limiar da conta' }).allTextContents()
    exigir(faixas.length === 0, passo, `${descricao} (faixa na tela)`, faixas)
  }

  /** A faixa da troca antecipada no bloco: texto, horário e só "Ver opções". */
  async function exigirFaixaDoLimiar(passo, bloco, conta) {
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    const faixa = bloco.locator('[data-terminal-chain-banner]', { hasText: `Uso acima do limiar da conta ${conta}` })
    await faixa.waitFor({ state: 'visible', timeout })
    const texto = (await faixa.textContent()) ?? ''
    exigir(new RegExp(`Uso acima do limiar da conta ${conta} às \\d{2}:\\d{2}`).test(texto), passo, 'a faixa não diz o horário', texto)
    const botoes = (await faixa.getByRole('button').allTextContents()).map((nome) => nome.trim())
    exigir(JSON.stringify(botoes) === JSON.stringify(['Ver opções']), passo, 'a faixa devia ter só "Ver opções"', botoes)
  }

  async function abrirDialogoDoBloco(passo, bloco) {
    // Pelo teclado, como no C6: o bloco pode ficar atrás da barra lateral.
    await bloco.getByRole('button', { name: 'Ver opções' }).focus()
    await page.keyboard.press('Enter')
    const dialogo = page.getByRole('dialog')
    await dialogo.waitFor({ state: 'visible', timeout })
    return dialogo
  }

  async function agoraNaoPeloEsc(dialogo) {
    await page.keyboard.press('Escape')
    await dialogo.waitFor({ state: 'detached', timeout })
  }

  async function prepararLimiar() {
    const passo = 'N1 contas e opção'
    const ids = {}
    for (const label of CONTAS_DO_LIMIAR) {
      const criada = await page.evaluate((params) => window.felixo.cliAccounts.create(params), { providerId: 'codex', label })
      exigir(criada?.ok === true, passo, `criar ${label} falhou`, criada)
      ids[label] = criada.account.id
    }
    await abrirCadeia(passo)
    await ligarChave(passo, 'Cadeia de contas')
    await esperar(passo, 'as contas aparecerem na ordem da cadeia', (total) =>
      document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li').length === total, CONTAS_DO_LIMIAR.length)
    await habilitarNaCadeia(passo, CONTAS_DO_LIMIAR.length)
    const limiar = page.getByRole('spinbutton', { name: 'Limiar de uso em porcentagem' })
    exigir(await limiar.isDisabled() && (await limiar.inputValue()) === '90', passo, 'o limiar não começou em 90 e travado')
    await ligarChave(passo, 'Trocar antes do limite')
    await esperar(passo, 'o campo do limiar destravar', () =>
      document.querySelector('[aria-label="Limiar de uso em porcentagem"]')?.disabled === false)
    await fecharConfiguracoes()
    log('N1 cadeia e "Trocar antes do limite" ligadas pelo teclado; limiar começa em 90 e só destrava com a opção: ok')
    return ids
  }

  async function abrirBlocoDoLimiar() {
    const passo = 'N2 bloco Automática (cadeia)'
    const conta = CONTAS_DO_LIMIAR[0]
    await abrirConfiguracaoDoAgente()
    await escolherNoSelect('Agente', 'Codex')
    await escolherNoSelect('Conta', 'Automática (cadeia)')
    await esperar(passo, `a prévia mostrar ${conta}`, (nome) =>
      [...document.querySelectorAll('[role="group"][aria-label="Configurar novo agente"] [role="status"]')]
        .some((el) => el.textContent?.includes(nome) && el.textContent.includes('Abrir confirma essa conta.')), conta)
    const antes = await contadores()
    await page.getByRole('button', { name: 'Abrir agente' }).click()
    await esperarBloco(passo, `${conta} · cadeia`)
    await exigirSpawns(passo, 'abrir o bloco da cadeia', antes.spawn + 1)
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    return (await idsDosBlocos(`${conta} · cadeia`))[0]
  }

  async function checarTrocaAntecipada(ids, nodeId) {
    const [contaA, contaB, contaC] = CONTAS_DO_LIMIAR
    const bloco = nodePorId(nodeId)
    const janela = Math.floor(Date.now() / 1000) + 3 * 3600

    let passo = 'N3 abaixo do limiar'
    gravarRolloutDoCodex(ids[contaB], 97, janela)
    gravarRolloutDoCodex(ids[contaC], 10, janela)
    gravarRolloutDoCodex(ids[contaA], 80, janela)
    await medirPeloPainel(passo, contaA, 80)
    await exigirSemProposta(passo, '80% com limiar de 90% gerou proposta')
    await abrirCadeia(passo)
    const limiar = page.getByRole('spinbutton', { name: 'Limiar de uso em porcentagem' })
    await limiar.fill('75')
    await limiar.press('Enter')
    await esperar(passo, 'o limiar de 75% ser gravado', async () =>
      (await window.felixo.accountChain.getState()).settings.proactiveThresholdPercent === 75)
    await fecharConfiguracoes()
    log('N3 conta em 80% com limiar de 90% não propõe; o limiar baixa para 75% pelo campo: ok')

    passo = 'N4 faixa'
    gravarRolloutDoCodex(ids[contaA], 81, janela)
    await medirPeloPainel(passo, contaA, 81)
    await exigirFaixaDoLimiar(passo, bloco, contaA)
    const estado = await estadoDaCadeia()
    exigir(estado.cooldowns.length === 0, passo, 'a troca antecipada pôs conta em espera', estado.cooldowns)
    log(`N4 medir pelo painel acima do limiar: faixa "Uso acima do limiar da conta ${contaA} às HH:MM" só com [Ver opções], sem espera: ok`)

    passo = 'N5 diálogo, Agora não e destino'
    const antes = await contadores()
    const dialogo = await abrirDialogoDoBloco(passo, bloco)
    const destinos = await dialogo.getByRole('radiogroup', { name: 'Conta de destino' }).locator('label').allTextContents()
    exigir(destinos.length === 2 && destinos[0].includes(contaC) && destinos[0].includes('Recomendada') && destinos[1].includes(contaB),
      passo, 'a conta acima do limiar não ficou por último', destinos)
    const antigo = (await dialogo.getByRole('region', { name: 'Terminal antigo' }).textContent()) ?? ''
    exigir(antigo.includes('não será encerrado'), passo, 'o diálogo não fala do terminal antigo', antigo)
    exigir(await dialogo.getByRole('button', { name: 'Não era limite' }).count() === 0, passo, 'a troca antecipada ofereceu "Não era limite"')
    await agoraNaoPeloEsc(dialogo)
    await exigirSemProposta(passo, 'a proposta continuou depois do "Agora não"')
    gravarRolloutDoCodex(ids[contaA], 82, janela)
    await medirPeloPainel(passo, contaA, 82)
    await exigirSemProposta(passo, 'medir de novo na mesma janela trouxe outra proposta')
    exigir((await contadores()).spawn === antes.spawn, passo, '"Agora não" abriu um terminal')
    log(`N5 [Ver opções] abre o diálogo com ${contaC} recomendada e ${contaB} (acima do limiar) por último; "Agora não" silencia e medir de novo na mesma janela não propõe: ok`)

    passo = 'N6 janela nova e terminal antigo trabalhando'
    gravarRolloutDoCodex(ids[contaA], 83, janela + 5 * 3600)
    await medirPeloPainel(passo, contaA, 83)
    await exigirFaixaDoLimiar(passo, bloco, contaA)
    const sessionId = (await propostasDeTroca())[0].sourceSessionId
    // A CLI roteirizada ecoa o que recebe: é o terminal antigo imprimindo, como um agente no meio do trabalho.
    await page.evaluate((id) => {
      window.__felixoSmokeOcupado = setInterval(() => void window.felixo.pty.write({ sessionId: id, data: '.' }), 700)
    }, sessionId)
    try {
      await pausa(6_000)
      const aberto = await abrirDialogoDoBloco(passo, bloco)
      // Mais que a janela de 5 s: o aviso tem de continuar enquanto a saída continua.
      await pausa(11_000)
      const secao = (await aberto.getByRole('region', { name: 'Terminal antigo' }).textContent()) ?? ''
      exigir(secao.includes('ainda está produzindo saída'), passo, 'o terminal antigo trabalha e o diálogo não avisa', secao)
      const confirmar = aberto.getByRole('button', { name: `Abrir bloco novo em ${contaC}` })
      exigir(await confirmar.isDisabled(), passo, 'o diálogo deixa abrir sem reconhecer o terminal trabalhando')
      await aberto.getByRole('checkbox', { name: /Entendo; abrir mesmo assim/ }).check()
      const spawns = (await contadores()).spawn
      await confirmar.click()
      await esperarBloco(passo, `${contaC} · cadeia`)
      await exigirSpawns(passo, 'confirmar a troca antecipada', spawns + 1)
    } finally {
      await page.evaluate(() => clearInterval(window.__felixoSmokeOcupado))
    }
    await page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    // O terminal antigo segue rodando: a faixa não pode dizer que ele parou.
    await bloco.locator('[data-terminal-chain-banner]', { hasText: 'Uso acima do limiar · continuado em' }).waitFor({ state: 'visible', timeout })
    log(`N6 a janela renovada propõe de novo; com o terminal antigo imprimindo, o diálogo avisa, exige o aceite e abre o bloco novo em ${contaC} sem fechar o antigo: ok`)
  }

  async function checarTrocaAntecipadaPelaStatusline() {
    const passo = 'N7 status line do Claude'
    const nodeId = await abrirBlocoClaudeNaCadeia(passo, CONTA_CLAUDE_DO_LIMIAR)
    const bloco = nodePorId(nodeId)
    const janela = Math.floor(Date.now() / 1000) + 3 * 3600
    gravarStatuslineDoClaude(nodeId, 96, janela)
    await esperarMedicao(passo, CONTA_CLAUDE_DO_LIMIAR, 96)
    await exigirFaixaDoLimiar(passo, bloco, CONTA_CLAUDE_DO_LIMIAR)
    await agoraNaoPeloEsc(await abrirDialogoDoBloco(passo, bloco))
    gravarStatuslineDoClaude(nodeId, 97, janela)
    await esperarMedicao(passo, CONTA_CLAUDE_DO_LIMIAR, 97)
    await exigirSemProposta(passo, 'a resposta seguinte do Claude trouxe outra proposta na mesma janela')
    log('N7 resposta no Claude (captura da status line) acima do limiar traz a faixa; depois de "Agora não" a resposta seguinte não propõe: ok')
  }

  async function checarReloadSemReenvio(contas) {
    const passo = 'C10 reload'
    // A faixa do C4 só chegava por push: tem de voltar pelo get-state depois do reload.
    const faixaDoFixo = () => nodeDaConta(`${contas.primeira} · fixa`).locator('[data-terminal-chain-banner]', { hasText: 'bloco fixo: nada troca sozinho' })
    exigir(await faixaDoFixo().count() === 1, passo, 'a faixa do bloco fixo (C4) não estava à mostra antes do reload')
    await pausa(JANELA_DE_SILENCIO_MS)
    const antes = await contadores()
    const aviso = await faixaDoFixo().textContent()
    await page.reload()
    await checarMontagem(page)
    await faixaDoFixo().waitFor({ state: 'visible', timeout })
    exigir(await faixaDoFixo().textContent() === aviso, passo, 'o aviso mudou (texto ou horário) com o reload', aviso)
    await pausa(JANELA_DE_SILENCIO_MS * 2)
    const depois = await contadores()
    exigir(depois.write === antes.write, passo, 'o reload reenviou algo ao terminal (pty:write subiu)', { antes, depois })
    await faixaDoFixo().getByRole('button', { name: 'Dispensar' }).focus()
    await page.keyboard.press('Enter')
    await faixaDoFixo().waitFor({ state: 'detached', timeout })
    await page.reload()
    await checarMontagem(page)
    await esperarBloco(passo, `${contas.primeira} · fixa`)
    await pausa(JANELA_DE_SILENCIO_MS * 2)
    exigir(await faixaDoFixo().count() === 0, passo, 'o aviso dispensado voltou com o reload')
    log(`C10 reload sem reenvio (pty:write ${antes.write} → ${depois.write}), a faixa do bloco fixo continua com o mesmo horário e, dispensada, não volta: ok`)
  }

  async function checarRedeSemItem(contas) {
    const passo = 'C11 rede'
    const novo = await esperarBloco(passo, `${contas.segunda} · cadeia`)
    await digitarNoBloco(passo, novo, GATILHO_REDE)
    await pausa(JANELA_DE_SILENCIO_MS * 2)
    const propostas = await propostasDeTroca()
    exigir(propostas.length === 0, passo, 'a queda de rede gerou proposta de troca', propostas)
    exigir(await novo.getByRole('button', { name: 'Ver opções' }).count() === 0, passo, 'a queda de rede ganhou [Ver opções]')
    await page.getByRole('button', { name: /^Notificações/ }).click()
    await pausa(300)
    const itens = await page.locator('[role="status"]', { hasText: 'A cadeia tem uma proposta de troca.' }).count()
    await page.getByRole('button', { name: /^Notificações/ }).click()
    exigir(itens === 0, passo, 'a queda de rede gerou item nas notificações', { itens })
    log('C11 queda de rede não gera proposta nem item: ok')
  }

  /**
   * Bloco Claude em "Automática (cadeia)": o login do Claude não é roteirizado, então o bloco nasce fixo
   * na conta e é devolvido à cadeia. Devolve o id do bloco (o selo muda de "fixa" para "cadeia").
   */
  async function abrirBlocoClaudeNaCadeia(passo, conta) {
    const criada = await page.evaluate((params) => window.felixo.cliAccounts.create(params), { providerId: 'claude', label: conta })
    exigir(criada?.ok === true, passo, `criar ${conta} falhou`, criada)
    await abrirConfiguracaoDoAgente()
    await escolherNoSelect('Agente', 'Claude')
    await escolherNoSelect('Conta', conta)
    const antes = await contadores()
    await page.getByRole('button', { name: 'Abrir agente' }).click()
    await esperarBloco(passo, `${conta} · fixa`)
    await exigirSpawns(passo, 'abrir o bloco Claude', antes.spawn + 1)
    await page.getByRole('button', { name: 'Configurar novo agente' }).click()
    const nodeId = (await idsDosBlocos(`${conta} · fixa`))[0]
    await nodePorId(nodeId).getByRole('button', { name: 'Ver detalhes do terminal' }).focus()
    await page.keyboard.press('Enter')
    const painel = page.getByRole('region', { name: 'Detalhes do terminal' })
    await painel.getByRole('button', { name: 'Voltar para a cadeia' }).focus()
    await page.keyboard.press('Enter')
    await painel.getByRole('button', { name: 'Fixar nesta conta' }).waitFor({ state: 'visible', timeout })
    await painel.getByRole('button', { name: 'Fechar painel Detalhes do terminal' }).click()
    return nodeId
  }

  /**
   * "You're out of extra usage · resets …" é limite, não cobrança. A faixa com [Ver opções] sai nas
   * duas classes, então o passo confere a classe da proposta. A frase é do Claude e a vigia é por
   * provedor: precisa de um bloco Claude, fixo ao abrir e devolvido à cadeia. Roda antes da C11b,
   * que põe a Conta B em espera: aqui ela ainda é o destino.
   */
  async function checarUsoExtraComHorario() {
    const passo = 'C11a uso extra com horário'
    const bloco = nodePorId(await abrirBlocoClaudeNaCadeia(passo, CONTA_CLAUDE))

    await digitarNoBloco(passo, bloco, GATILHO_USO_EXTRA)
    await bloco.getByRole('button', { name: 'Ver opções' }).waitFor({ state: 'visible', timeout })
    const proposta = (await propostasDeTroca()).find((item) => item.from.providerId === 'claude')
    exigir(proposta?.failureClass === 'limit', passo, '"out of extra usage · resets" não virou proposta de limite', {
      classe: proposta?.failureClass,
      motivo: proposta?.reason,
    })
    log('C11a "out of extra usage · resets" no bloco Claude: faixa com [Ver opções] e proposta de troca por limite, não por cobrança: ok')
  }

  /**
   * Fila do botão Agente com "Automática (cadeia)": enfileirar só guarda a prévia (nenhum ticket, que
   * vence em 2 min) e "Iniciar" confirma cada item na conta que a fila mostrava. O item cuja conta saiu
   * da cadeia fica na fila com o motivo e a conta nova, e os outros abrem.
   */
  async function checarFilaDaCadeia(contas) {
    const passo = 'C11c fila da cadeia'
    const grupo = page.locator('[role="group"][aria-label="Configurar novo agente"]')
    const itens = grupo.locator('li').filter({ has: page.getByRole('button', { name: /^Remover ".+" da fila$/ }) })
    const { accounts } = await page.evaluate(() => window.felixo.cliAccounts.list('codex'))
    const idDe = (label) => accounts.find((conta) => conta.label === label)?.id
    const previas = async () => (await estadoDaCadeia()).pendingProposals.filter((proposal) => proposal.kind === 'launch')
    const anteriores = new Set((await previas()).map((proposal) => proposal.id))
    const previasDaFila = async (total) => {
      const limite = Date.now() + timeout
      let novas = []
      do {
        novas = (await previas()).filter((proposal) => !anteriores.has(proposal.id))
        if (novas.length === total) return novas
        await pausa(100)
      } while (Date.now() < limite)
      return falhar(passo, `esperadas ${total} prévias abertas pela fila`, novas)
    }
    const trocas = async () => (await page.evaluate(() => window.felixo.accountChain.history({ limit: 50 }))).entries

    /** Enfileira um agente Codex: na conta da cadeia mostrada em `mostrada`, ou na conta fixa `fixa`. */
    async function enfileirar(nome, { mostrada, fixa }) {
      await abrirConfiguracaoDoAgente()
      const total = await itens.count()
      await escolherNoSelect('Conta', fixa ?? 'Automática (cadeia)')
      if (mostrada) {
        await esperar(passo, `a prévia mostrar ${mostrada} antes de enfileirar ${nome}`, (conta) => {
          const caixa = document.querySelector('[role="group"][aria-label="Configurar novo agente"]')
          return [...(caixa?.querySelectorAll('[role="status"]') ?? [])]
            .some((el) => el.textContent?.includes(`vai usar: ${conta}`) && el.textContent.includes('Abrir confirma essa conta.'))
        }, mostrada)
      }
      await grupo.getByLabel('Nome (opcional)').fill(nome)
      await grupo.getByRole('button', { name: 'Adicionar à fila de terminais' }).click()
      await itens.nth(total).waitFor({ state: 'visible', timeout })
    }

    /** Troca as duas contas Codex de lugar na ordem, o que muda a conta que a próxima prévia mostra. */
    async function inverterOrdem() {
      // Sai de "Automática (cadeia)": na volta o configurador pede uma prévia nova, já na ordem nova.
      await abrirConfiguracaoDoAgente()
      await escolherNoSelect('Conta', contas.primeira)
      await abrirCadeia(passo)
      const primeiraLinha = page.locator('ol[aria-label="Ordem da cadeia de contas"] > li').first()
      const nome = (await primeiraLinha.locator('.truncate').first().textContent())?.trim()
      await primeiraLinha.focus()
      await page.keyboard.press('Alt+ArrowDown')
      await esperar(passo, `${nome} descer na ordem`, (texto) =>
        document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li')[1]?.querySelector('.truncate')?.textContent?.trim() === texto, nome)
      await fecharConfiguracoes()
    }

    async function marcarNaCadeia(conta, marcada) {
      await abrirCadeia(passo)
      const caixa = page.locator('ol[aria-label="Ordem da cadeia de contas"] > li', { hasText: conta })
        .getByRole('checkbox', { name: 'Habilitada na cadeia' })
      await caixa.focus()
      await page.keyboard.press('Space')
      await esperar(passo, `${conta} ficar ${marcada ? 'habilitada' : 'fora'} na cadeia`, ({ texto, valor }) =>
        [...document.querySelectorAll('ol[aria-label="Ordem da cadeia de contas"] > li')]
          .find((li) => li.textContent?.includes(texto))?.querySelector('input[type="checkbox"]')?.checked === valor,
      { texto: conta, valor: marcada })
      await fecharConfiguracoes()
    }

    async function iniciar(total, abrem) {
      await abrirConfiguracaoDoAgente()
      const antes = await contadores()
      await grupo.getByRole('button', { name: `Iniciar ${total} ${total === 1 ? 'terminal' : 'terminais'}` }).click()
      await exigirSpawns(passo, `iniciar a fila de ${total}`, antes.spawn + abrem)
    }

    /** Cada prévia da fila virou um bloco aberto (ticket aceito pelo pty:spawn) na conta que a fila mostrava. */
    async function exigirAbertosNasContas(esperados) {
      const limite = Date.now() + timeout
      let linhas = []
      do {
        const registro = await trocas()
        linhas = esperados.map(([id, conta]) => ({ conta, linha: registro.find((item) => item.id === id) }))
        if (linhas.every(({ conta, linha }) => linha?.state === 'spawned' && linha.to?.accountId === idDe(conta))) {
          return linhas.map(({ conta, linha }) => `${conta}: prévia ${linha.proposedAt}, confirmada ${linha.decidedAt}`).join('; ')
        }
        await pausa(100)
      } while (Date.now() < limite)
      return falhar(passo, 'o bloco da cadeia não abriu na conta que a fila mostrava (ou o ticket falhou)', linhas)
    }

    // Os limites do C7 e do C11b deixam contas em espera: solta para haver duas contas aptas.
    for (const conta of [contas.primeira, contas.segunda]) {
      const solta = await page.evaluate((params) => window.felixo.accountChain.releaseCooldown(params), { accountId: idDe(conta), reason: 'manual' })
      exigir(solta?.ok === true, passo, `soltar a espera de ${conta} falhou`, solta)
    }
    await abrirConfiguracaoDoAgente()
    await escolherNoSelect('Agente', 'Codex')

    await enfileirar('Fila A', { mostrada: contas.primeira })
    await inverterOrdem()
    await enfileirar('Fila B', { mostrada: contas.segunda })
    await enfileirar('Fila fora', { mostrada: contas.segunda })
    await enfileirar('Fila fixa', { fixa: contas.primeira })
    const comSobra = await previasDaFila(3)
    await grupo.getByRole('button', { name: 'Remover "Fila fora" da fila' }).click()
    const guardadas = await previasDaFila(2)
    const removida = comSobra.find((item) => !guardadas.some((outra) => outra.id === item.id))
    const previaDe = (lista, conta) => lista.find((item) => item.recommendedAccountId === idDe(conta))?.id
    const idsA = previaDe(guardadas, contas.primeira)
    const idsB = previaDe(guardadas, contas.segunda)
    exigir(idsA && idsB, passo, 'a fila não guardou uma prévia de cada conta', guardadas)
    exigir(!(await trocas()).some((item) => guardadas.some((previa) => previa.id === item.id)), passo, 'a prévia enfileirada já aparece em Trocas')
    await iniciar(3, 3)
    const horarios = await exigirAbertosNasContas([[idsA, contas.primeira], [idsB, contas.segunda]])
    exigir(!(await trocas()).some((item) => item.id === removida.id), passo, 'o item removido deixou linha em Trocas', removida)
    log(`C11c fila com dois itens da cadeia e um fixo abre os três nas contas mostradas, sem erro de ticket; o item removido não deixa rastro: ok (${horarios})`)

    await enfileirar('Fica B', { mostrada: contas.segunda })
    await inverterOrdem()
    await enfileirar('Sai A', { mostrada: contas.primeira })
    await enfileirar('Fixa 2', { fixa: contas.segunda })
    const segundaRodada = await previasDaFila(2)
    await marcarNaCadeia(contas.primeira, false)
    await iniciar(3, 2)
    await exigirAbertosNasContas([[previaDe(segundaRodada, contas.segunda), contas.segunda]])
    await itens.getByRole('alert').filter({ hasText: 'Não abriu:' }).waitFor({ state: 'visible', timeout })
    exigir(await itens.count() === 1, passo, 'só o item da conta que saiu devia ficar na fila', await itens.allTextContents())
    const ficou = (await itens.first().textContent()) ?? ''
    exigir(await itens.first().locator('input').inputValue() === 'Sai A' && ficou.includes(`vai usar: ${contas.segunda}`),
      passo, 'o item que ficou não mostra a conta nova', ficou)
    const [nova] = await previasDaFila(1)
    log(`C11c com ${contas.primeira} fora da cadeia, os outros abrem e o item fica na fila: ok (${ficou.trim()})`)

    await iniciar(1, 1)
    await exigirAbertosNasContas([[nova.id, contas.segunda]])
    await marcarNaCadeia(contas.primeira, true)
    log(`C11c o segundo "Iniciar" abre o item que ficou na conta nova sugerida (${contas.segunda}): ok`)
  }

  async function checarNomesAcessiveis() {
    const passo = 'C12 nomes acessíveis'
    await abrirCadeia(passo)
    const semNome = await page.evaluate(() => {
      const nome = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim() ||
        (el.id && document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim()) ||
        el.closest('label')?.textContent?.trim() || ''
      const alvos = document.querySelectorAll(
        'button, [role="tab"], [role="switch"], [role="combobox"], [role="radio"], input, select, textarea, [role="dialog"], [role="radiogroup"], [role="tablist"], ol[aria-label], ul[aria-label]',
      )
      return [...alvos]
        .filter((el) => el.getClientRects().length > 0 && !el.closest('[aria-hidden="true"]'))
        .filter((el) => !(el.getAttribute('aria-labelledby') && document.getElementById(el.getAttribute('aria-labelledby'))?.textContent?.trim()))
        .filter((el) => !nome(el))
        .map((el) => el.outerHTML.slice(0, 120))
    })
    await fecharConfiguracoes()
    exigir(semNome.length === 0, passo, 'controles sem nome acessível', semNome)
    log('C12 nomes acessíveis (canvas, tópico Contas e limites, diálogo com role=dialog, aria-modal e radiogroup) e diálogo em 375×667: ok')
  }

  async function checarCardDoOrquestrador() {
    const passo = 'C13 card do orquestrador'
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    // O card junta o stream com a lista que o main devolve ao montar (a lista
    // do main manda): o evento só entra depois de a lista inicial chegar.
    await page.locator('[role="region"][aria-label="Trocas de provedor esperando sua confirmação"]').waitFor({ state: 'attached', timeout })
    await pausa(JANELA_DE_SILENCIO_MS)
    const agora = Date.now()
    const evento = {
      type: 'provider_switch_request',
      // Id bem formado que o main não conhece: o [Não trocar] chega ao main
      // e volta DECISION_NOT_PENDING (id malformado voltaria INVALID_PARAMS).
      decisionId: randomUUID(),
      kind: 'mid-task',
      runId: 'smoke-run',
      agentId: 'smoke-agente',
      parentThreadId: 'smoke-thread',
      sessionId: 'smoke-sessao',
      fromCliType: 'claude',
      toCliType: 'codex',
      toModelId: null,
      toModelName: null,
      rule: null,
      reason: 'Smoke: limite do provedor',
      requestedAt: new Date(agora).toISOString(),
      expiresAt: new Date(agora + 600_000).toISOString(),
    }
    await mainEval(`mainWindow.webContents.send('cli:stream', ${JSON.stringify(evento)})`)
    const regiao = page.getByRole('region', { name: 'Trocas de provedor esperando sua confirmação' })
    // A região já existe vazia (invisível na tela): espera o card, não ela.
    await regiao.getByRole('heading', { name: /Trocar de provedor\?/ }).waitFor({ state: 'visible', timeout })
    await regiao.getByRole('button', { name: 'Não trocar' }).click()
    await regiao.getByRole('alert').filter({ hasText: 'Essa troca já foi respondida ou expirou.' }).waitFor({ state: 'visible', timeout })
    log('C13 card do orquestrador no chat: [Não trocar] chama o main e mostra DECISION_NOT_PENDING: ok')
  }

  return {
    // Os mesmos passos e ajudantes, para a sessão P (canvas-smoke-dialogos.cjs).
    ferramentas: {
      mainEval, contadores, exigirSpawns, estadoDaCadeia, esperarBloco, nodePorId, idsDosBlocos,
      abrirConfiguracaoDoAgente, escolherNoSelect, digitarNoBloco, esperarEscritaParada,
      dispararLimiteNaCadeia, criarContas, ligarEOrdenarCadeia,
    },
    async executar() {
      // Página dedicada a esta sessão: toda espera do Playwright usa o teto dela.
      page.setDefaultTimeout(timeout)
      await page.setViewportSize(VIEWPORT_PADRAO)
      await checarMontagem(page)
      await criarContas()
      const contas = await ligarEOrdenarCadeia()
      const blocos = await abrirBlocoDaCadeia(contas)
      await abrirBlocoFixo(contas)
      await checarPropostaENotificacao(blocos)
      await checarDialogoEAgoraNao(contas, blocos)
      await checarLimiteRecusadoDeNovo(contas, blocos)
      await checarFocoDoModoNoDetalhe(blocos)
      const comOpenia = await ligarOpeniaSemSaldo()
      await confirmarTroca(contas, blocos, comOpenia)
      await checarAbaTrocas(contas)
      await checarReloadSemReenvio(contas)
      await checarRedeSemItem(contas)
      await checarUsoExtraComHorario()
      if (comOpenia) await checarOpeniaRecarregada(contas)
      await checarFilaDaCadeia(contas)
      await checarNomesAcessiveis()
      await checarCardDoOrquestrador()
    },
    /** Sessão N: a troca antecipada por limiar, num perfil novo. */
    async executarLimiar() {
      page.setDefaultTimeout(timeout)
      await page.setViewportSize(VIEWPORT_PADRAO)
      await checarMontagem(page)
      const ids = await prepararLimiar()
      await checarTrocaAntecipada(ids, await abrirBlocoDoLimiar())
      await checarTrocaAntecipadaPelaStatusline()
    },
  }
}

module.exports = { ambienteDasContas, criarSessaoDaCadeia }
