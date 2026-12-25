'use strict'

/**
 * Sessão G do smoke do canvas: o editor de visualização do painel "Tarefas
 * Notion", clicado no app de verdade, sem rede e sem token do Notion.
 *
 * Os handlers IPC do Notion são trocados por falsos no processo principal
 * (`canvas-smoke-notion-fixture.cjs`), e o painel carrega uma conexão, uma
 * database e seis tarefas, três delas sem repositório. Passos:
 *
 * - N1 "Uma por repositório": o botão aparece; recusar o `confirm` não muda
 *   nada; aceitar cria uma visão salva por repositório e a das tarefas sem
 *   ele, com a mensagem em tela; repetir diz que já existe uma para cada;
 * - N2 editor: o chip "Sem Repositório" vem primeiro, e a aba criada com ele
 *   lista só as tarefas sem repositório (a concluída só entra depois de editar
 *   a aba para "Todos os estados");
 * - N3 com o Painel agrupando por uma ligação, o botão não aparece;
 * - N4 (roda antes do N3, que regrava o canvas): o lápis troca o filtro da aba
 *   do N2 para um repositório; a lixeira mantém a aba se o `confirm` for
 *   recusado e a tira se for aceito; o seletor "Repositório das tarefas"
 *   filtra a tabela e volta para todos;
 * - N5 "Exportar": com a coluna "Repositório" escolhida, o CSV gravado pelo
 *   "Salvar como" de automação (`FELIXO_DEVTOOLS_SAVE_FILE`) traz o que está na
 *   tabela, e o Excel grava um zip. Perfil e canvas novos;
 * - N6 sair da vista e voltar: o canvas desmonta o bloco, e a volta mostra a
 *   mesma lista e a mesma busca sem nenhum pedido novo ao Notion.
 *
 * O `canvas-smoke.cjs` sobe esta sessão num perfil isolado novo. O
 * `window.confirm` é trocado por um gravador dentro da página.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { removeTreeSync } = require('./build-output.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')
const {
  CONEXAO_ID,
  DATABASE_ID,
  REPO_A,
  REPO_B,
  TAREFAS,
  scriptDosHandlers,
  titulos,
} = require('./canvas-smoke-notion-fixture.cjs')

const NODE_ID = 'notion-smoke'
const NODE_TITLE = 'Tarefas do smoke'
const SEM_REPO = 'Sem Repositório'
const BOTAO_POR_REPO = 'Criar uma visualização para cada repositório'
const ABAS = '[role="tablist"][aria-label="Visualizações de tarefas"]'
const TABELA = 'table[aria-label="Tarefas do Notion"]'

let exportacao = null
/** O arquivo que o "Salvar como" desta sessão escolhe, qualquer que seja o formato. */
function arquivoDaExportacao() {
  if (!exportacao) exportacao = path.join(apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-notion-'))), 'tabela-do-smoke')
  return exportacao
}
const ambienteDoNotion = () => ({ FELIXO_DEVTOOLS_SAVE_FILE: arquivoDaExportacao() })

function falhar(passo, mensagem, detalhe) {
  const extra = detalhe === undefined ? '' : ` ${JSON.stringify(detalhe)}`
  throw new Error(`[canvas-smoke:notion] ${passo}: ${mensagem}${extra}`)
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
function criarSessaoDoNotion(deps) {
  const { page, checarMontagem } = deps
  const timeout = deps.timeoutMs
  const log = deps.log ?? ((message) => console.log(`[canvas-smoke:notion] ${message}`))
  const pausa = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const painel = () => page.locator(`.react-flow__node[data-id="${NODE_ID}"]`)
  const botaoPorRepo = () => painel().getByRole('button', { name: BOTAO_POR_REPO })

  async function esperar(passo, descricao, predicate, arg) {
    try {
      await page.waitForFunction(predicate, arg, { timeout })
    } catch (error) {
      falhar(passo, `${descricao} não aconteceu em ${timeout} ms (${error.message.split('\n')[0]})`)
    }
  }

  /** `window.confirm` vira um gravador: guarda o texto e responde `resposta`. */
  async function instalarConfirm() {
    await page.evaluate(() => {
      window.__notionSmoke = { confirms: [], resposta: true }
      window.confirm = (texto) => {
        window.__notionSmoke.confirms.push(String(texto))
        return window.__notionSmoke.resposta
      }
    })
  }
  const responderConfirm = (resposta) => page.evaluate((valor) => { window.__notionSmoke.resposta = valor }, resposta)
  const confirmacoes = () => page.evaluate(() => [...window.__notionSmoke.confirms])

  const visoesSalvas = () => painel().getByRole('combobox', { name: 'Visões salvas' })

  /** Os nomes das visões salvas, na ordem: abre a lista, lê e fecha. */
  async function nomesDasViews() {
    if ((await visoesSalvas().count()) === 0) return []
    await visoesSalvas().click()
    const nomes = await page.getByRole('option').evaluateAll((opcoes) => opcoes.map((opcao) => (opcao.textContent ?? '').trim()))
    await page.keyboard.press('Escape')
    return nomes
  }

  /** As tarefas da fixture que aparecem na tabela agora. */
  const tarefasNaTabela = (todos) =>
    painel().locator(`${TABELA} tbody`).evaluate(
      (corpo, titulosDaFixture) => titulosDaFixture.filter((titulo) => (corpo.textContent ?? '').includes(titulo)),
      todos,
    )

  async function esperarTabela(passo, descricao, esperadas) {
    const todos = TAREFAS.map((tarefa) => tarefa.title)
    const ordenar = (lista) => [...lista].sort()
    let lidas = []
    for (let i = 0; i < 40; i += 1) {
      lidas = await tarefasNaTabela(todos)
      if (JSON.stringify(ordenar(lidas)) === JSON.stringify(ordenar(esperadas))) return
      await pausa(150)
    }
    falhar(passo, `${descricao}: a tabela não lista as tarefas esperadas`, { esperadas, lidas })
  }

  /** Abre uma opção de um FelixoSelect pelo rótulo. */
  async function escolherNoSelect(rotuloDoSelect, opcao) {
    // A lista anterior sai com animação e, até sair do DOM, ainda conta como opção na busca.
    await page.locator('[data-felixo-closing] [role="option"], [data-felixo-closing][role="option"]').first().waitFor({ state: 'detached' })
    await painel().getByRole('combobox', { name: rotuloDoSelect }).click()
    await page.getByRole('option', { name: opcao, exact: true }).click()
  }

  /** Grava o canvas só com o bloco do painel, instala os handlers falsos e remonta. */
  async function prepararCanvas(passo, preferencias) {
    const node = {
      id: NODE_ID,
      type: 'notionTasks',
      position: { x: 0, y: 0 },
      width: 720,
      height: 600,
      data: { label: NODE_TITLE, notionConnectionId: CONEXAO_ID, notionDataSourceId: DATABASE_ID },
    }
    const resultado = await page.evaluate(async ({ bloco, fonte, chave, valor }) => {
      const bridge = window.felixo.canvas
      const limpo = await bridge.clear()
      if (!limpo?.ok) return { ok: false, message: limpo?.message }
      const salvo = await bridge.save(bloco)
      if (!salvo?.ok) return { ok: false, message: salvo?.message }
      window.localStorage.clear()
      // Idioma já respondido: limpar o perfil não pode trazer de volta a pergunta da primeira abertura.
      window.localStorage.setItem('felixo-ai-core.locale', 'pt-BR')
      if (chave) window.localStorage.setItem(chave, valor)
      return { ok: true, handlers: await window.felixo.devtools.mainEval(fonte) }
    }, {
      bloco: node,
      fonte: scriptDosHandlers({ relacao: Boolean(preferencias) }),
      chave: preferencias ? `felixo:notion-repo-board:${CONEXAO_ID}:${DATABASE_ID}` : '',
      valor: JSON.stringify(preferencias ?? {}),
    })
    exigir(resultado.ok, passo, 'o canvas do Notion não foi gravado', resultado)
    // Janela da CI (1008×655): a lista Elementos, aberta por padrão, cobre o bloco e intercepta os cliques. As outras sessões fixam 1280×800.
    await page.setViewportSize({ width: 1280, height: 800 })
    // O Vite compila sob demanda: a primeira carga de um perfil novo passa dos 30 s do padrão numa máquina carregada.
    await page.reload({ timeout: Math.max(timeout * 4, 60_000) })
    await checarMontagem(page)
    await instalarConfirm()
    await esperar(passo, 'o bloco montar', (id) => document.querySelector(`.react-flow__node[data-id="${id}"]`), NODE_ID)
    await focar()
    await painel().locator(ABAS).waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'o painel de tarefas não carregou as abas (os handlers falsos não responderam?)'))
  }

  /** Centraliza o bloco pela Busca, que usa a área segura do canvas. */
  async function focar() {
    // A lista Elementos só seleciona (não move a vista): quem centraliza é a
    // Busca, que leva até o bloco pela área segura do canvas.
    const busca = page.locator('[data-felixo-canvas-panel="search"]')
    // O botão do trilho alterna: só clica se a Busca ainda não estiver aberta.
    if (!(await busca.isVisible())) await page.locator('[data-canvas-tool-trigger="search"]').first().click()
    const campo = busca.getByPlaceholder('Buscar blocos por título, arquivo, nota ou comando…')
    await campo.fill(NODE_TITLE)
    await busca.locator('li button', { hasText: NODE_TITLE }).first().click()
    // A câmera anda em 240 ms.
    await pausa(450)
    await busca.locator('button[aria-label^="Fechar painel"]').click()
    await busca.waitFor({ state: 'detached', timeout }).catch(() => {})
  }

  async function umaPorRepositorio() {
    const passo = 'N1 uma por repositório'
    const antes = await nomesDasViews()
    await botaoPorRepo().waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'o botão "Uma por repositório" não apareceu', antes))

    await responderConfirm(false)
    await botaoPorRepo().click()
    await esperar(passo, 'o confirm abrir', () => window.__notionSmoke.confirms.length === 1)
    exigir(JSON.stringify(await nomesDasViews()) === JSON.stringify(antes), passo, 'recusar o confirm mudou as visões', await nomesDasViews())

    await responderConfirm(true)
    await botaoPorRepo().click()
    await painel().getByText('Criei 3 visualizações').waitFor({ state: 'visible', timeout })
      .catch(async () => falhar(passo, 'a mensagem "Criei 3 visualizações" não apareceu', {
        visoes: await nomesDasViews(),
        confirms: await confirmacoes(),
      }))
    const depois = await nomesDasViews()
    exigir(
      depois.length === antes.length + 3 && [REPO_A, REPO_B, SEM_REPO].every((nome) => depois.includes(nome)),
      passo, 'faltou uma visão por repositório e a das tarefas sem ele', { antes, depois },
    )
    exigir((await confirmacoes()).length === 2, passo, 'o confirm não perguntou uma vez por clique', await confirmacoes())

    await botaoPorRepo().click()
    await painel().getByText('Já existe uma visualização para cada repositório da lista').waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'o segundo clique não avisou que já existe uma para cada'))
    exigir(
      JSON.stringify(await nomesDasViews()) === JSON.stringify(depois) && (await confirmacoes()).length === 2,
      passo, 'o segundo clique criou aba ou perguntou de novo', { visoes: await nomesDasViews() },
    )
    // A visão "Sem Repositório" criada pelo botão lista as sem repositório abertas.
    await escolherNoSelect('Visões salvas', SEM_REPO)
    await esperarTabela(passo, 'a visão "Sem Repositório"', titulos((tarefa) => !tarefa.fields['Repositório'] && !tarefa.completed))
  }

  async function editorComSemRepositorio() {
    const passo = 'N2 editor'
    await painel().getByRole('button', { name: 'Criar nova visualização' }).click()
    await escolherNoSelect('Propriedade para filtrar', 'Repositório')
    const chips = painel().locator('[role="group"][aria-label="Valores de Repositório"] button')
    await chips.first().waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'os chips de valores de Repositório não apareceram'))
    const rotulos = await chips.evaluateAll((botoes) => botoes.map((botao) => (botao.textContent ?? '').trim()))
    exigir(
      JSON.stringify(rotulos) === JSON.stringify([SEM_REPO, REPO_A, REPO_B]),
      passo, 'os chips não são "Sem Repositório" seguido dos valores', rotulos,
    )
    await chips.first().click()
    exigir(await chips.first().getAttribute('aria-pressed') === 'true', passo, 'o chip "Sem Repositório" não ficou marcado')
    await painel().getByRole('textbox', { name: 'Nome da visualização' }).fill('Sem repo (editor)')
    await painel().getByRole('button', { name: 'Criar visualização', exact: true }).click()
    await visoesSalvas().filter({ hasText: 'Sem repo (editor)' }).waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'a visão criada pelo editor não ficou selecionada', null))
    // A visão nova nasce "Só para fazer"; o estado é dela, não há botão à parte para as concluídas.
    await esperarTabela(passo, 'a aba "Sem repo (editor)"', titulos((tarefa) => !tarefa.fields['Repositório'] && !tarefa.completed))
    await painel().getByRole('button', { name: 'Editar visualização Sem repo (editor)' }).click()
    await escolherNoSelect('Estado incluído na visualização', 'Todos os estados')
    await painel().getByRole('button', { name: 'Salvar alterações' }).click()
    await esperarTabela(passo, 'a aba "Sem repo (editor)" com todos os estados', titulos((tarefa) => !tarefa.fields['Repositório']))
  }

  async function editarExcluirESeletor() {
    const passo = 'N4 editar, excluir e seletor'
    const aba = 'Sem repo (editor)'
    const doRepo = (repo) => (tarefa) => tarefa.fields['Repositório'] === repo
    const abertas = (vale = () => true) => titulos((tarefa) => !tarefa.completed && vale(tarefa))

    const antes = await nomesDasViews()
    await painel().getByRole('button', { name: `Editar visualização ${aba}` }).click()
    const chips = painel().locator('[role="group"][aria-label="Valores de Repositório"]')
    await chips.getByRole('button', { name: SEM_REPO, exact: true }).click()
    await chips.getByRole('button', { name: REPO_A, exact: true }).click()
    await painel().getByRole('button', { name: 'Salvar alterações' }).click()
    // A aba ficou em "Todos os estados" no N2: a concluída do repositório entra.
    await esperarTabela(passo, `a aba editada para ${REPO_A}`, titulos(doRepo(REPO_A)))
    exigir(JSON.stringify(await nomesDasViews()) === JSON.stringify(antes), passo, 'editar mudou a lista de abas', await nomesDasViews())

    const excluir = () => painel().getByRole('button', { name: `Excluir visualização ${aba}` }).click()
    const perguntas = (await confirmacoes()).length
    await responderConfirm(false)
    await excluir()
    await esperar(passo, 'o confirm de excluir abrir', (total) => window.__notionSmoke.confirms.length === total, perguntas + 1)
    exigir((await confirmacoes()).at(-1).includes(aba), passo, 'o confirm não diz qual aba sai', await confirmacoes())
    exigir(JSON.stringify(await nomesDasViews()) === JSON.stringify(antes), passo, 'recusar o confirm excluiu a aba', await nomesDasViews())
    await responderConfirm(true)
    await excluir()
    // Sem a aba, a tabela volta para "Para fazer".
    await esperarTabela(passo, 'a tabela depois de excluir a aba', abertas())
    const depois = await nomesDasViews()
    exigir(
      JSON.stringify(depois) === JSON.stringify(antes.filter((nome) => nome !== aba && nome !== 'Todas as tarefas')),
      passo, 'aceitar o confirm não tirou só a aba', { antes, depois },
    )

    // Cada opção do seletor traz a contagem junto do nome: casa pelo começo.
    const escolherRepo = (nome) => escolherNoSelect('Repositório das tarefas', new RegExp(`^${nome}`))
    await escolherRepo(REPO_A)
    await esperarTabela(passo, `o seletor em ${REPO_A}`, abertas(doRepo(REPO_A)))
    await escolherRepo(SEM_REPO)
    await esperarTabela(passo, 'o seletor em "Sem Repositório"', abertas((tarefa) => !tarefa.fields['Repositório']))
    await escolherRepo('Todos os repositórios')
    await esperarTabela(passo, 'o seletor em "Todos os repositórios"', abertas())
  }

  async function relacaoEscondeOBotao() {
    const passo = 'N3 ligação'
    // Painel agrupando por uma ligação: a visualização não teria o que filtrar.
    await prepararCanvas(passo, { groupBy: 'Projeto', open: false })
    await painel().getByRole('button', { name: 'Criar nova visualização' }).waitFor({ state: 'visible', timeout })
      .catch(() => falhar(passo, 'o painel não carregou com a ligação'))
    exigir((await botaoPorRepo().count()) === 0, passo, 'o botão "Uma por repositório" apareceu agrupando por uma ligação')
  }

  async function exportar() {
    const passo = 'N5 exportar'
    await prepararCanvas(passo)
    const colunas = painel().getByRole('button', { name: 'Escolher colunas da tabela' })
    await colunas.click()
    await painel().getByRole('checkbox', { name: 'Repositório', exact: true }).check()
    await colunas.click()
    const abertas = TAREFAS.filter((tarefa) => !tarefa.completed)
    await esperarTabela(passo, 'a tabela antes de exportar', abertas.map((tarefa) => tarefa.title))

    const arquivo = arquivoDaExportacao()
    const exportarComo = async (formato) => {
      removeTreeSync(arquivo)
      await painel().getByRole('button', { name: 'Exportar', exact: true }).click()
      await painel().getByRole('menuitem', { name: formato }).click()
      // O clique apaga o aviso anterior; este só aparece depois de o arquivo gravado.
      await painel().getByText(`${abertas.length} linhas exportadas.`).waitFor({ state: 'visible', timeout })
        .catch(() => falhar(passo, `${formato}: a mensagem de sucesso não apareceu`))
      return fs.readFileSync(arquivo)
    }

    const csv = (await exportarComo('CSV (.csv)')).toString('utf8')
    const linhas = [
      ['Concluída', 'Tarefa', 'Estado', 'Prioridade', 'Prazo', 'Repositório'],
      ...abertas.map((tarefa) => ['Não', tarefa.title, tarefa.status, '', '', tarefa.fields['Repositório']]),
    ]
    const esperado = String.fromCharCode(0xfeff) + linhas.map((linha) => `${linha.join(',')}\r\n`).join('')
    exigir(csv === esperado, passo, 'o CSV gravado não é a tabela da tela', { csv, esperado })
    const planilha = await exportarComo('Excel (.xlsx)')
    exigir(planilha.subarray(0, 2).toString() === 'PK', passo, 'o Excel gravado não é um zip', planilha.length)
  }

  async function sairDaVistaEVoltar() {
    const passo = 'N6 volta'
    await prepararCanvas(passo)
    const abertas = TAREFAS.filter((tarefa) => !tarefa.completed).map((tarefa) => tarefa.title)
    await esperarTabela(passo, 'a tabela antes de sair', abertas)
    const [procurada] = abertas
    await painel().getByRole('textbox', { name: 'Buscar tarefas Notion' }).fill(procurada)
    await esperarTabela(passo, 'a busca antes de sair', [procurada])
    const pedidos = async () => {
      const contagem = await page.evaluate(() => window.felixo.devtools.mainEval('ipcProbe.snapshot()'))
      return ['notion:tasks:list', 'notion:tasks:cached', 'notion:databases:list'].map((canal) => contagem[canal] ?? 0)
    }
    const antes = await pedidos()

    // Arrasta o fundo do canvas até o bloco sair da vista.
    for (let i = 0; i < 6 && (await painel().count()) > 0; i += 1) {
      const fundo = await page.evaluate(() => {
        for (let y = innerHeight - 90; y > 90; y -= 20) {
          for (let x = innerWidth - 20; x > 60; x -= 20) if (document.elementFromPoint(x, y)?.classList.contains('react-flow__pane')) return { x, y }
        }
        return null
      })
      exigir(fundo, passo, 'nenhum pedaço do fundo do canvas à vista para arrastar')
      await page.mouse.move(fundo.x, fundo.y)
      await page.mouse.down()
      await page.mouse.move(fundo.x, fundo.y - 2_000, { steps: 8 })
      await page.mouse.up()
      await pausa(200)
    }
    exigir((await painel().count()) === 0, passo, 'o bloco não saiu da vista')

    await page.evaluate(() => document.querySelector('.felixo-zoom-pill button[aria-label^="Enquadrar"], .felixo-zoom-pill button[title^="Enquadrar"]').click())
    await painel().waitFor({ state: 'attached', timeout }).catch(() => falhar(passo, 'o bloco não voltou à vista'))
    await esperarTabela(passo, 'a busca depois de voltar', [procurada])
    await pausa(500)
    const depois = await pedidos()
    exigir(JSON.stringify(depois) === JSON.stringify(antes), passo, 'voltar à vista pediu tudo de novo ao Notion', { antes, depois })
  }

  async function executar() {
    await prepararCanvas('N0 canvas')
    await umaPorRepositorio()
    await editorComSemRepositorio()
    await editarExcluirESeletor()
    await relacaoEscondeOBotao()
    await exportar()
    await sairDaVistaEVoltar()
    log('N1–N6 ok: "Uma por repositório" (confirm, mensagem, repetição), chip "Sem Repositório" e a aba criada, edição, exclusão, seletor de repositório, ligação sem o botão, exportação em CSV e Excel, e a volta à vista sem recarregar')
  }

  return { executar }
}

module.exports = { ambienteDoNotion, criarSessaoDoNotion }
