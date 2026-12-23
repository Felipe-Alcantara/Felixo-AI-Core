'use strict'

/**
 * Painéis de ferramenta do canvas sem teste de interface (task 3ec91f95-497e-81ca-8319-ee657b0b6492), começando pelo
 * Source Control. Cada `checar…` aciona os controles do painel e confere o efeito (e, quando há, a persistência).
 *
 * Os cliques são `dispatchEvent` (a janela escondida não entrega RAF). O Git usa um repositório de fixture, criado aqui
 * com um remoto local (`--bare`), e entra como projeto pelo mesmo caminho do app: o botão "Adicionar pasta" do painel
 * Projetos, cujo seletor nativo a instância de automação troca pela pasta combinada (FELIXO_DEVTOOLS_PROJECT_FOLDER).
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { prepararCanvas, garantirSidebarAberta, abrirSecaoFerramentas } = require('./canvas-smoke-sobreposicoes.cjs')
const { removeTreeSync } = require('./build-output.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

// O CI (Linux sob xvfb, macOS) é mais lento que a máquina local: o mesmo prazo largo em todo lugar.
const TIMEOUT_MS = 20_000
const POLLING_MS = 100

function falhar(mensagem, detalhe) {
  throw new Error(`[canvas-smoke:paineis] ${mensagem}${detalhe === undefined ? '' : `: ${JSON.stringify(detalhe)}`}`)
}

// ---------------------------------------------------------------------------
// Fixture: um repositório com remoto, uma branch extra, uma alteração e um arquivo novo
// ---------------------------------------------------------------------------

let repositorio = null

/** Cria (uma vez) o repositório de fixture e devolve a pasta. */
function criarRepositorioDeFixture() {
  if (repositorio) return repositorio
  // Desenvolvimento: reaproveita um repositório já criado (o app precisa subir com a pasta no ambiente).
  if (process.env.FELIXO_SMOKE_REPO && fs.existsSync(process.env.FELIXO_SMOKE_REPO)) return (repositorio = process.env.FELIXO_SMOKE_REPO)
  // O nome da pasta é o do projeto na lista (único por rodada); o remoto fica ao lado, fora do repositório.
  const dir = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gitfx-')))
  const remoto = apagarAoSair(`${dir}-remoto.git`)
  fs.mkdirSync(remoto)
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git(remoto, 'init', '-q', '--bare', '-b', 'main')
  git(dir, 'init', '-q', '-b', 'main')
  git(dir, 'config', 'user.email', 'smoke@felixo.test')
  git(dir, 'config', 'user.name', 'Smoke')
  git(dir, 'config', 'core.autocrlf', 'false')
  fs.mkdirSync(path.join(dir, 'src'))
  fs.writeFileSync(path.join(dir, 'src', 'a.txt'), 'um\n')
  fs.writeFileSync(path.join(dir, 'b.txt'), 'dois\n')
  git(dir, 'add', '.')
  git(dir, 'commit', '-qm', 'inicial')
  git(dir, 'remote', 'add', 'origin', remoto)
  git(dir, 'push', '-q', '-u', 'origin', 'main')
  git(dir, 'branch', 'outra')
  fs.writeFileSync(path.join(dir, 'src', 'a.txt'), 'um\nmudou\n')
  fs.writeFileSync(path.join(dir, 'novo.txt'), 'novo\n')
  repositorio = dir
  return dir
}

/** As variáveis de ambiente que a sessão precisa para o seletor de pasta apontar a fixture. */
/** Devolve o repositório ao estado de partida (rodadas repetidas no mesmo app): branch main, uma alteração e um arquivo novo. */
function restaurarFixture(dir) {
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  // O Source Control empurra o "commit do smoke" (com a alteração de a.txt) ao remoto: partir de `origin/main` deixaria a.txt sem
  // alteração e sem o arquivo mudado na lista na tentativa seguinte. O estado de partida é o commit raiz, no local e no remoto.
  const inicial = git('rev-list', '--max-parents=0', 'main').trim()
  git('checkout', '-q', '-f', 'main')
  git('reset', '-q', '--hard', inicial)
  // Só reescreve o remoto que a própria fixture criou ao lado da pasta: com FELIXO_SMOKE_REPO o origin pode ser de verdade.
  if (path.resolve(git('remote', 'get-url', 'origin').trim()) === path.resolve(`${dir}-remoto.git`)) {
    git('push', '-q', '-f', 'origin', 'main')
  }
  git('clean', '-fdq')
  fs.writeFileSync(path.join(dir, 'src', 'a.txt'), 'um\nmudou\n')
  fs.writeFileSync(path.join(dir, 'novo.txt'), 'novo\n')
}

let exportacao = null

/** O arquivo onde o "Salvar como" da automação grava o canvas exportado (a pasta é criada uma vez). */
function arquivoDeExportacao() {
  if (!exportacao) exportacao = path.join(apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-export-'))), 'canvas-do-smoke.fxcanvas')
  return exportacao
}

function ambienteDosPaineis() {
  return { FELIXO_DEVTOOLS_PROJECT_FOLDER: criarRepositorioDeFixture(), FELIXO_DEVTOOLS_SAVE_FILE: arquivoDeExportacao() }
}

// ---------------------------------------------------------------------------
// Helpers do renderer
// ---------------------------------------------------------------------------

async function clicar(page, raiz, padrao) {
  return page.evaluate(
    ([seletor, fonte]) => {
      const regex = new RegExp(fonte)
      const alvo = [...document.querySelectorAll(`${seletor} button, ${seletor} [role="button"], ${seletor} [role="tab"], ${seletor} [role="option"], ${seletor} [role="treeitem"]`)].find((el) =>
        [el.getAttribute('aria-label'), el.textContent?.trim(), el.title].some((nome) => nome && regex.test(nome)),
      )
      if (!alvo || alvo.disabled || alvo.getAttribute('aria-disabled') === 'true') return false
      alvo.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return true
    },
    [raiz, padrao.source],
  )
}

/**
 * Clica o controle quando ele existe e está habilitado: um painel ocupado (git rodando, IPC em voo) desabilita ou troca os botões,
 * e um clique nesse intervalo é ignorado. Tenta até o prazo; depois de clicar, dá um respiro para o painel assentar.
 */
async function exigirClique(page, raiz, padrao, o_que) {
  const limite = Date.now() + TIMEOUT_MS
  while (Date.now() < limite) {
    if (await clicar(page, raiz, padrao)) {
      await page.waitForTimeout(250)
      return
    }
    await page.waitForTimeout(POLLING_MS)
  }
  // O texto do painel na hora da falha vai na mensagem: no CI não há como olhar a tela.
  const visivel = await page.evaluate((sel) => (document.querySelector(sel)?.innerText ?? '').replace(/\s+/g, ' ').slice(0, 900), raiz).catch(() => '')
  falhar(`controle não encontrado (ou desabilitado): ${o_que}`, { raiz, padrao: padrao.source, visivel })
}

async function esperar(page, condicao, argumento, mensagem) {
  const ok = await page.waitForFunction(condicao, argumento, { timeout: TIMEOUT_MS, polling: POLLING_MS }).then(() => true, () => false)
  if (!ok) falhar(mensagem)
}

/** Digita num campo React pelo setter nativo + evento `input` (não depende de o campo estar visível/estável na janela escondida). */
async function preencher(page, seletor, valor) {
  const ok = await page.evaluate(
    ([sel, texto]) => {
      const campo = document.querySelector(sel)
      if (!campo) return false
      const prototipo = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototipo, 'value').set.call(campo, texto)
      campo.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    },
    [seletor, valor],
  )
  if (!ok) falhar('campo não encontrado', { seletor })
}

/** Espera (do lado do Node) um arquivo sumir do disco. */
async function esperarArquivoAusente(arquivo, mensagem) {
  for (let i = 0; i < 60 && fs.existsSync(arquivo); i += 1) await new Promise((resolve) => setTimeout(resolve, 100))
  if (fs.existsSync(arquivo)) falhar(mensagem, arquivo)
}

/** Espera a saída de um comando git no repositório satisfazer o predicado. */
async function esperarGit(dir, args, predicado, mensagem) {
  let saida = ''
  for (let i = 0; i < 60; i += 1) {
    saida = execFileSync('git', args, { cwd: dir, encoding: 'utf8' }).trim()
    if (predicado(saida)) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  falhar(mensagem, saida)
}

const textoDoPainel = (page, painel) => page.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', painel)

async function prepararJanela(page) {
  await prepararCanvas(page)
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForFunction(() => window.innerWidth === 1280, null, { timeout: TIMEOUT_MS, polling: POLLING_MS })
  await page.waitForTimeout(400)
  await garantirSidebarAberta(page)
}

/** Abre uma ferramenta da seção "Ferramentas" da sidebar pelo rótulo e espera o painel. */
async function abrirFerramenta(page, rotulo, painel) {
  await garantirSidebarAberta(page)
  await abrirSecaoFerramentas(page)
  await exigirClique(page, '[aria-label="Ferramentas auxiliares"]', new RegExp(rotulo), rotulo)
  await page.locator(`[data-felixo-canvas-panel="${painel}"]`).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
}

const DIALOGO_DE_CONFIGURACOES = '[data-felixo-settings-dialog]'
/** Rótulo do tópico na lateral -> `data-settings-topic` (settings-registry.ts). */
const TOPICOS_DE_CONFIGURACOES = { Desempenho: 'desempenho', Atalhos: 'atalhos', Voz: 'voz', Agentes: 'agentes', 'Contas e limites': 'contas-e-limites', Aparência: 'aparencia', 'Terminal do Claude': 'terminal-claude' }

/**
 * Vai ao tópico pela lateral do diálogo já aberto (com `avancado`, abre também "Mostrar opções avançadas") e devolve o seletor do
 * tópico ativo. Tópico visitado continua no DOM, escondido: toda busca de campo precisa partir do seletor devolvido.
 */
async function irParaTopicoDeConfiguracoes(page, topico, { avancado = false } = {}) {
  const id = TOPICOS_DE_CONFIGURACOES[topico]
  if (!id) falhar('tópico de Configurações desconhecido no smoke', topico)
  await exigirClique(page, `${DIALOGO_DE_CONFIGURACOES} nav[aria-label="Tópicos de configurações"]`, new RegExp(`^${topico}$`), `tópico ${topico}`)
  const area = `${DIALOGO_DE_CONFIGURACOES} [data-settings-topic="${id}"]`
  await esperar(page, (sel) => { const el = document.querySelector(sel); return Boolean(el) && !el.hidden && el.querySelector('[data-settings-id]') !== null }, area, `o tópico ${topico} não carregou`)
  if (avancado) {
    const alternador = `${area} [data-settings-advanced-toggle]`
    await esperar(page, (sel) => document.querySelector(sel) !== null, alternador, `o tópico ${topico} não tem opções avançadas`)
    // Só abre se estiver fechado: o diálogo pode continuar aberto, com o bloco já aberto, e o clique fecharia.
    if ((await page.evaluate((sel) => document.querySelector(sel).getAttribute('aria-expanded'), alternador)) !== 'true') await clicarSeletor(page, alternador, `opções avançadas de ${topico}`)
    await esperar(page, (sel) => document.querySelector(sel)?.hidden === false, `${area} [data-settings-advanced]`, `as opções avançadas de ${topico} não abriram`)
  }
  return area
}

/** Tema (tópico Aparência): um cartão por tema, com o rádio dentro. */
async function escolherTema(page, opcao) {
  await page.getByRole('radiogroup', { name: 'Tema' }).getByRole('radio', { name: opcao }).check({ timeout: TIMEOUT_MS })
}

/** Abre o diálogo de Configurações pelo trilho e vai ao tópico. */
async function abrirConfiguracoes(page, topico, opcoes) {
  await exigirClique(page, 'nav.felixo-activity-rail', /^Configurações$/, 'Configurações (trilho)')
  await page.locator(DIALOGO_DE_CONFIGURACOES).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  return irParaTopicoDeConfiguracoes(page, topico, opcoes)
}

/** O repositório de fixture entra como projeto pelo botão "Adicionar pasta" do painel Projetos (a primeira vez). */
async function garantirProjetoDeFixture(page) {
  const nome = path.basename(criarRepositorioDeFixture())
  await exigirClique(page, 'nav.felixo-activity-rail', /^Projetos$/, 'Projetos (trilho)')
  const painel = '[data-felixo-canvas-panel="projects"]'
  await page.locator(painel).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  const ja = await page.evaluate(([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome])
  if (!ja) {
    await exigirClique(page, painel, /^Adicionar pasta$/, 'Adicionar pasta')
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'a pasta de fixture não entrou na lista de projetos')
  }
  await exigirClique(page, painel, /^Fechar painel/, 'Fechar Projetos')
  await page.locator(painel).waitFor({ state: 'hidden', timeout: TIMEOUT_MS })
}

// ---------------------------------------------------------------------------
// Source Control
// ---------------------------------------------------------------------------

/**
 * Source Control de ponta a ponta no repositório de fixture: abrir a pasta pelo seletor, o explorador (filtro, "só o que
 * mudou", abrir arquivo limpo e com alteração), as caixas de incluir no commit, descartar (destrutivo, com confirmação),
 * commit com título e descrição, o commit no Histórico (marca "não enviado", arquivos e diff), Enviar, Buscar e Puxar o
 * que outra cópia publicou, criar branch e trocar de branch.
 */
async function checarSourceControl(page) {
  const dir = criarRepositorioDeFixture()
  const nome = path.basename(dir)
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  restaurarFixture(dir)
  await prepararJanela(page)
  await garantirProjetoDeFixture(page)
  await abrirFerramenta(page, 'Source Control', 'git')
  const painel = '[data-felixo-canvas-panel="git"]'
  const marcado = (caminho) => `${painel} input[aria-label="Incluir no commit: ${caminho}"]`
  const aceitar = (dialogo) => void dialogo.accept().catch(() => {})
  page.on('dialog', aceitar)
  try {
    // Abrir a pasta pelo seletor nativo (na automação ele "escolhe" a fixture).
    await exigirClique(page, painel, /^Abrir pasta$/, 'Abrir pasta')
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n) && /Alterações/i.test(document.querySelector(sel)?.innerText ?? ''), [painel, nome], 'o painel não carregou a pasta escolhida')
    await esperar(page, (sel) => /novo\.txt/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'as alterações do repositório não apareceram')

    // Explorador (fechado de início): filtro e "só o que mudou".
    await exigirClique(page, painel, /^Mostrar o explorador$/, 'mostrar o explorador')
    await preencher(page, `${painel} input[aria-label="Filtrar arquivos do repositório"]`, 'b.tx')
    await esperar(page, (sel) => !/novo\.txt/.test(document.querySelector(`${sel} [role="tree"]`)?.innerText ?? '') && /b\.txt/.test(document.querySelector(`${sel} [role="tree"]`)?.innerText ?? ''), painel, 'o filtro do explorador não filtrou')
    await preencher(page, `${painel} input[aria-label="Filtrar arquivos do repositório"]`, '')
    await exigirClique(page, painel, /^Mostrar só o que mudou$/, 'só o que mudou')
    await esperar(page, (sel) => !/b\.txt/.test(document.querySelector(`${sel} [role="tree"]`)?.innerText ?? ''), painel, '"só o que mudou" não escondeu o arquivo limpo')
    await exigirClique(page, painel, /^Mostrar todo o repositório$/, 'só o que mudou (desligar)')
    await esperar(page, (sel) => /b\.txt/.test(document.querySelector(`${sel} [role="tree"]`)?.innerText ?? ''), painel, 'desligar "só o que mudou" não trouxe o arquivo limpo de volta')

    // Abrir arquivo limpo (conteúdo) e com alteração (diff).
    await exigirClique(page, `${painel} [role="tree"]`, /^b\.txt/, 'arquivo limpo b.txt')
    await esperar(page, (sel) => /dois/.test(document.querySelector(`${sel} .felixo-scm-diff`)?.innerText ?? ''), painel, 'abrir o arquivo limpo não mostrou o conteúdo')
    await exigirClique(page, `${painel} [role="tree"]`, /^src\/a\.txt|^a\.txt/, 'arquivo alterado a.txt')
    await esperar(page, (sel) => /mudou/.test(document.querySelector(`${sel} .felixo-scm-diff`)?.innerText ?? ''), painel, 'abrir o arquivo alterado não mostrou o diff')
    await exigirClique(page, painel, /^Esconder o explorador$/, 'esconder o explorador')

    // Descartar (confirmado) e desmarcar o que não entra no commit.
    await exigirClique(page, painel, /^Descartar alterações: novo\.txt$/, 'descartar novo.txt')
    await esperarArquivoAusente(path.join(dir, 'novo.txt'), 'descartar não removeu o arquivo novo do disco')
    fs.writeFileSync(path.join(dir, 'fora.txt'), 'fica de fora\n')
    await exigirClique(page, painel, /^Atualizar$/, 'Atualizar')
    await page.locator(marcado('fora.txt')).waitFor({ state: 'attached', timeout: TIMEOUT_MS })
    await page.locator(marcado('fora.txt')).dispatchEvent('click')
    await esperar(page, (sel) => document.querySelector(sel)?.checked === false, marcado('fora.txt'), 'a caixa não desmarcou')

    // Commit com título e descrição: leva só o marcado.
    await preencher(page, `${painel} input[aria-label="Título do commit"]`, 'commit do smoke')
    await preencher(page, `${painel} textarea[aria-label="Descrição do commit"]`, 'descrição do smoke')
    await exigirClique(page, painel, /^Commit em main$/, 'Commit em main')
    await esperarGit(dir, ['log', '-1', '--format=%s|%b'], (saida) => saida === 'commit do smoke|descrição do smoke', 'o commit não saiu com título e descrição')
    await esperarGit(dir, ['status', '--short'], (saida) => saida === '?? fora.txt', 'o commit não levou só o que estava marcado')

    // Histórico: o commit novo vem escolhido, com os arquivos e o diff dele.
    await exigirClique(page, painel, /^Histórico/, 'aba Histórico')
    // A saída do commit também traz o texto, então vale só a linha da lista. E o painel relê o log e o `ahead` em paralelo:
    // a linha pode aparecer antes da marca, por isso se espera as duas juntas.
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} .felixo-scm-log-item`)].some((item) => /commit do smoke[\s\S]*não enviado/.test(item.textContent ?? '')), painel, 'o commit novo não apareceu no Histórico com a marca "não enviado"')
    await esperar(page, (sel) => { const texto = document.querySelector(`${sel} .felixo-scm-commit-view`)?.innerText ?? ''; return /descrição do smoke/.test(texto) && /src\/a\.txt/.test(texto) && /mudou/.test(texto) }, painel, 'o commit escolhido não mostrou descrição, arquivo e diff')
    const historico = await textoDoPainel(page, painel)
    if (!/inicial/.test(historico)) falhar('o Histórico não trouxe o commit anterior', historico.slice(0, 300))

    // Enviar leva o commit; a marca some.
    await exigirClique(page, painel, /^Enviar/, 'Enviar')
    await esperar(page, (sel) => !/não enviado|nao enviado/i.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o Enviar não limpou a marca "não enviado"')
    const noRemoto = execFileSync('git', ['log', '--oneline', 'origin/main'], { cwd: dir, encoding: 'utf8' })
    if (!/commit do smoke/.test(noRemoto)) falhar('o Enviar não levou o commit ao remoto', noRemoto)

    // Outra cópia publica: Buscar mostra o que há para puxar, e Puxar traz.
    const outra = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-gitfx-outra-')))
    git('clone', '-q', `${dir}-remoto.git`, outra)
    fs.writeFileSync(path.join(outra, 'da-outra.txt'), 'oi\n')
    const naOutra = (...args) => execFileSync('git', ['-c', 'user.name=Outra', '-c', 'user.email=outra@felixo.test', ...args], { cwd: outra, stdio: 'ignore' })
    naOutra('add', '.')
    naOutra('commit', '-qm', 'da outra copia')
    naOutra('push', '-q')
    await exigirClique(page, painel, /^Buscar$/, 'Buscar')
    await exigirClique(page, painel, /^Puxar ↓1$/, 'Puxar')
    for (let i = 0; i < 60 && !fs.existsSync(path.join(dir, 'da-outra.txt')); i += 1) await page.waitForTimeout(100)
    if (!fs.existsSync(path.join(dir, 'da-outra.txt'))) falhar('o Puxar não trouxe o arquivo da outra cópia')

    // Criar branch (nome novo a cada rodada) e trocar para outra.
    const branch = `smoke-${Date.now()}`
    await exigirClique(page, painel, /^Nova branch$/, 'Nova branch')
    await preencher(page, `${painel} input[aria-label="Nome da nova branch"]`, branch)
    await exigirClique(page, painel, /^Criar branch$/, 'Criar branch')
    await esperarGit(dir, ['branch', '--show-current'], (saida) => saida === branch, 'criar a branch pelo painel não a criou nem trocou para ela')
    await exigirClique(page, painel, /^Branch$/, 'seletor de branch')
    await exigirClique(page, 'body', /^outra$/, 'branch "outra"')
    await esperarGit(dir, ['branch', '--show-current'], (saida) => saida === 'outra', 'trocar de branch pelo painel não mudou a branch do repositório')
  } finally {
    page.off('dialog', aceitar)
  }
}

// ---------------------------------------------------------------------------
// Pedidos de escrita dos agentes (a porta de confirmação contra prompt injection)
// ---------------------------------------------------------------------------

/** Registra um pedido de escrita no perfil isolado (o que `felixo canvas escrever` faz) e devolve o pedido. */
function registrarPedidoDeEscrita({ idDoElemento, conteudo, limparAntigos = false }) {
  const { readState } = require('../electron/cli/felixo-devtools.cjs')
  const { criarRepositorioDePedidos } = require('../electron/services/fetch-all/agent-requests.cjs')
  const estado = readState()
  if (!estado?.userData || estado.realProfile) falhar('gravar pedidos só é permitido num perfil isolado do felixo devtools')
  const pedidos = criarRepositorioDePedidos({ pasta: path.join(estado.userData, 'agent-requests') })
  // Pedidos de rodadas anteriores no mesmo perfil ficariam na frente da fila: recusa o que sobrou.
  for (const antigo of limparAntigos ? pedidos.listarPendentes({ acao: 'canvas-escrever' }) : []) {
    pedidos.resolver(antigo.id, { aceito: false, resultado: { ok: false, recusadoPor: 'smoke', message: 'pedido de rodada anterior' } })
  }
  return { pedidos, pedido: pedidos.registrar('canvas-escrever', { idDoElemento, conteudo, origem: 'canvas-smoke' }) }
}

/**
 * Pedidos de escrita: o agente PROPÕE, a pessoa decide. Aceitar escreve no bloco (e o pedido vira `aceito`); recusar não
 * muda nada (e vira `recusado`). O painel só mostra pendentes, e o bloco só muda depois do aceite.
 */
async function checarPedidosDeEscrita(page) {
  await prepararJanela(page)
  // O bloco que o agente pode escrever é a nota (blocos de arquivo ainda não aceitam escrita por agente).
  await page.evaluate(() => window.felixo.canvas.save({ id: 'smk-nota', type: 'note', position: { x: 60, y: 60 }, width: 240, height: 180, data: { text: 'texto antigo', label: 'Nota do smoke' } }))
  // Recarrega para a nota existir na tela: é o bloco já montado que precisa se ressincronizar.
  await page.reload()
  await page.waitForSelector('.felixo-zoom-pill', { timeout: TIMEOUT_MS * 3 })
  const painel = '[data-felixo-canvas-panel="agent-canvas-write-requests"]'
  // O painel mostra o mais antigo primeiro: o primeiro registrado é o que será recusado.
  const recusado = registrarPedidoDeEscrita({ idDoElemento: 'smk-nota', conteudo: 'texto recusado do agente', limparAntigos: true })
  // A fila ordena por `pedidoEm` (precisão de milissegundo): dois pedidos no mesmo instante ficam sem ordem definida.
  await new Promise((resolve) => setTimeout(resolve, 20))
  const aceito = registrarPedidoDeEscrita({ idDoElemento: 'smk-nota', conteudo: 'texto aceito do agente' })
  await abrirFerramenta(page, 'Pedidos de escrita', 'agent-canvas-write-requests')
  await esperar(page, (sel) => /texto aceito do agente|aceito do agente/.test(document.querySelector(sel)?.innerText ?? '') || document.querySelectorAll(`${sel} button`).length > 2, painel, 'os pedidos pendentes não apareceram no painel')

  // O que está gravado no canvas (o DOM só tem os blocos à vista): a fonte da verdade da escrita.
  const textoDoBloco = () =>
    page.evaluate(async () => {
      const lista = await window.felixo.canvas.list()
      return (lista.nodes ?? lista).find((no) => no.id === 'smk-nota')?.data?.text ?? ''
    })
  if (/texto (aceito|recusado) do agente/.test(await textoDoBloco())) falhar('o bloco já tinha o texto do pedido antes de a pessoa decidir')

  // O canvas só monta o que está à vista, e um bloco que monta depois do aceite já nasce com o texto novo: guarda o campo de antes.
  await exigirClique(page, '.felixo-zoom-pill', /^Enquadrar todos os blocos$/, 'Enquadrar todos os blocos')
  const campo = page.locator('[data-id="smk-nota"] textarea[aria-label="Conteúdo da nota"]')
  await campo.waitFor({ state: 'attached', timeout: TIMEOUT_MS })
  const campoDaNota = await campo.elementHandle()

  // Recusar o primeiro da fila: nada muda no bloco e o pedido vira recusado.
  await exigirClique(page, painel, /^Recusar/, 'Recusar')
  await esperarPedido(aceito.pedidos, recusado.pedido.id, 'recusado')
  if (/texto recusado do agente/.test(await textoDoBloco())) falhar('recusar escreveu no bloco')

  // Aceitar o que sobrou (o segundo): o pedido vira aceito e o bloco muda.
  await exigirClique(page, painel, /^Aceitar e escrever/, 'Aceitar e escrever')
  await esperarPedido(aceito.pedidos, aceito.pedido.id, 'aceito')
  for (let i = 0; i < 40 && !/texto aceito do agente/.test(await textoDoBloco()); i += 1) await page.waitForTimeout(100)
  if (!/texto aceito do agente/.test(await textoDoBloco())) falhar('aceitar não escreveu o texto no bloco')

  // Na tela (lastSyncedTextRef, NoteNode.tsx): o mesmo campo mostra o texto aprovado, e a próxima tecla soma a ele em vez de apagá-lo.
  await esperar(page, (el) => el.isConnected && el.value === 'texto aceito do agente', campoDaNota, 'a nota na tela não recebeu o texto aprovado')
  await campoDaNota.evaluate((el) => el.setSelectionRange(el.value.length, el.value.length))
  await campoDaNota.press('!')
  for (let i = 0; i < 40 && (await textoDoBloco()) !== 'texto aceito do agente!'; i += 1) await page.waitForTimeout(100)
  if ((await textoDoBloco()) !== 'texto aceito do agente!') falhar('digitar depois do aceite apagou o texto aprovado', await textoDoBloco())
}

async function esperarPedido(pedidos, id, estadoEsperado) {
  let estado = null
  for (let i = 0; i < 80; i += 1) {
    estado = pedidos.ler(id)?.estado ?? null
    if (estado === estadoEsperado) return
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  falhar(`o pedido ${id} deveria estar "${estadoEsperado}"`, estado)
}

// ---------------------------------------------------------------------------
// Moldura comum dos painéis, Busca, QA Logger e Notas
// ---------------------------------------------------------------------------

const totalDeBlocos = (page) =>
  page.evaluate(() => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]))

/** Moldura do painel (CanvasPanel): Recolher/Expandir, a alça de largura (setas, Home) e Fechar. */
async function checarMolduraDosPaineis(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Notas', 'notes')
  const painel = '[data-felixo-canvas-panel="notes"]'
  const largura = () => page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().width, painel)
  const alturaDoCorpo = () => page.evaluate((sel) => document.querySelector(sel).getBoundingClientRect().height, painel)

  // Recolher esconde o corpo (a altura cai); Expandir devolve.
  const cheia = await alturaDoCorpo()
  await exigirClique(page, painel, /^Recolher painel Notas$/, 'Recolher')
  await esperar(page, ([sel, h]) => document.querySelector(sel).getBoundingClientRect().height < h - 20, [painel, cheia], 'Recolher não diminuiu o painel')
  const recolhida = await alturaDoCorpo()
  await exigirClique(page, painel, /^Expandir painel Notas$/, 'Expandir')
  // O conteúdo ainda pode estar chegando (a altura cresce com a lista): basta ter voltado acima da altura recolhida.
  await esperar(page, ([sel, h]) => document.querySelector(sel).getBoundingClientRect().height > h + 20, [painel, recolhida], 'Expandir não devolveu o corpo do painel')

  // Alça de largura: seta alarga, Home volta.
  const alca = '[role="separator"][aria-label="Redimensionar painel Notas"]'
  const inicial = await largura()
  const tecla = (key) => page.evaluate(([sel, k]) => document.querySelector(sel).dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })), [alca, key])
  await page.evaluate((sel) => document.querySelector(sel).focus(), alca)
  await tecla('ArrowRight')
  await esperar(page, ([sel, w]) => document.querySelector(sel).getBoundingClientRect().width > w, [painel, inicial], 'a seta não alargou o painel')
  await tecla('Home')
  await esperar(page, ([sel, w]) => Math.abs(document.querySelector(sel).getBoundingClientRect().width - w) < 1.5, [painel, inicial], 'Home não devolveu a largura do painel')

  // Fechar tira o painel da tela.
  await exigirClique(page, painel, /^Fechar painel Notas$/, 'Fechar')
  await page.locator(painel).waitFor({ state: 'hidden', timeout: TIMEOUT_MS })
}

/** Busca: digitar acha o bloco, e o clique no resultado o seleciona (e fecha o painel). */
async function checarBuscaDeBlocos(page) {
  await prepararJanela(page)
  await page.evaluate(() => document.querySelector('[data-canvas-tool-trigger="search"]').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })))
  const painel = '[data-felixo-canvas-panel="search"]'
  await page.locator(painel).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  await preencher(page, `${painel} input`, 'Arquivo baixo')
  await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /Arquivo baixo/.test(b.textContent ?? '')), painel, 'a busca não achou o bloco pelo título')
  await preencher(page, `${painel} input`, 'xyz-inexistente-xyz')
  await esperar(page, (sel) => ![...document.querySelectorAll(`${sel} button`)].some((b) => /Arquivo baixo/.test(b.textContent ?? '')), painel, 'um termo sem correspondência continuou mostrando o bloco')
  await preencher(page, `${painel} input`, 'Arquivo baixo')
  await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /Arquivo baixo/.test(b.textContent ?? '')), painel, 'a busca não voltou a achar o bloco')
  await exigirClique(page, painel, /Arquivo baixo/, 'resultado "Arquivo baixo"')
  await esperar(page, () => document.querySelector('[data-id="sob-arquivo"]')?.classList.contains('selected'), null, 'o clique no resultado não selecionou o bloco')
}

/** QA Logger: Limpar esvazia o painel e o histórico em disco; o relatório é gerado sem derrubar o painel. */
async function checarQaLogger(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'QA Logger', 'qa-logger')
  const painel = '[data-felixo-canvas-panel="qa-logger"]'
  await page.evaluate(() => window.felixo.qaLogger.log({ level: 'info', scope: 'smoke', message: 'entrada do smoke para limpar', details: null }))
  await esperar(page, (sel) => /entrada do smoke para limpar/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'a entrada gravada não apareceu no painel')
  await exigirClique(page, painel, /^Limpar$/, 'Limpar')
  await esperar(page, (sel) => !/entrada do smoke para limpar/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'Limpar não esvaziou o painel')
  const restantes = await page.evaluate(async () => (await window.felixo.qaLogger.getEntries()).filter((e) => e.message === 'entrada do smoke para limpar').length)
  if (restantes !== 0) falhar('Limpar não esvaziou o histórico em memória', restantes)
  await exigirClique(page, painel, /^Reportar problema/, 'Reportar problema')
  await esperar(page, (sel) => document.querySelector(sel) !== null && !/Gerando…/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o relatório de QA ficou "Gerando…"')
}

/** Modelos: um modelo gravado aparece na lista e Remover o apaga (conferido no main, que é a fonte). */
async function checarModelos(page) {
  await prepararJanela(page)
  const id = `smoke-modelo-${Date.now() % 100000}`
  const nome = `Modelo do smoke ${id}`
  const existe = () => page.evaluate(async (modeloId) => ((await window.felixo.models.list()).models ?? []).some((m) => m.id === modeloId), id)
  const salvo = await page.evaluate((m) => window.felixo.models.save(m), { id, name: nome, command: 'smoke-cli', source: 'smoke', cliType: 'claude' })
  if (!salvo?.ok) falhar('não foi possível gravar o modelo de fixture', salvo)
  try {
    await abrirFerramenta(page, 'Modelos', 'models')
    const painel = '[data-felixo-canvas-panel="models"]'
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'o modelo gravado não apareceu na lista do painel')
    await exigirClique(page, painel, new RegExp(`^Remover ${nome}$`), 'Remover o modelo')
    await esperar(page, ([sel, n]) => !(document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'Remover não tirou o modelo da lista')
    if (await existe()) falhar('Remover não apagou o modelo no processo principal', id)
  } finally {
    await page.evaluate((modeloId) => window.felixo.models.delete(modeloId), id).catch(() => {})
  }
}

/** Orquestrador: alterar um limite e marcar o modelo como preferido, Salvar, e conferir o que o main gravou (as configurações voltam ao original no fim). */
async function checarOrquestrador(page) {
  await prepararJanela(page)
  const id = `smoke-orq-${Date.now() % 100000}`
  const nome = `Modelo orquestrador ${id}`
  const original = await page.evaluate(() => window.felixo.settings.loadOrchestrator())
  const salvo = await page.evaluate((m) => window.felixo.models.save(m), { id, name: nome, command: 'smoke-cli', source: 'smoke', cliType: 'claude' })
  if (!salvo?.ok) falhar('não foi possível gravar o modelo de fixture', salvo)
  try {
    await abrirFerramenta(page, 'Orquestrador', 'orchestrator')
    const painel = '[data-felixo-canvas-panel="orchestrator"]'
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'o formulário do orquestrador não carregou o modelo')
    const campo = await marcarCampoPorRotulo(page, painel, 'Agentes por rodada')
    await preencher(page, campo, '7')
    await page.evaluate(([sel, n]) => {
      const cartao = [...document.querySelectorAll(`${sel} div`)].filter((el) => (el.textContent ?? '').includes(n) && el.querySelector('input[type="checkbox"]')).pop()
      const preferido = [...(cartao?.querySelectorAll('label') ?? [])].find((l) => /Preferido/.test(l.textContent ?? ''))
      preferido?.querySelector('input')?.click()
    }, [painel, nome])
    await exigirClique(page, painel, /^Salvar$/, 'Salvar o orquestrador')
    await esperar(page, (sel) => /Salvo/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o painel não mostrou "Salvo"')
    const gravado = await page.evaluate(() => window.felixo.settings.loadOrchestrator())
    const dados = gravado?.settings ?? gravado
    if (dados?.maxAgentsPerTurn !== 7) falhar('o limite de agentes por rodada não foi gravado', dados)
    if (!(dados?.preferredModelIds ?? []).includes(id)) falhar('o modelo preferido não foi gravado', dados)
  } finally {
    await page.evaluate((o) => window.felixo.settings.saveOrchestrator(o?.settings ?? o), original).catch(() => {})
    await page.evaluate((modeloId) => window.felixo.models.delete(modeloId), id).catch(() => {})
  }
}

/** Moldura comum: lista → detalhe do Prompts troca o panelId sem remontar; cada vista tem de usar a própria largura gravada. */
async function checarLarguraPorVistaDoPainel(page) {
  await prepararJanela(page)
  const chaves = ['felixo:canvas-panel-width:prompts', 'felixo:canvas-panel-width:prompt-detail']
  await page.evaluate(([lista, detalhe]) => {
    window.localStorage.setItem(lista, '420')
    window.localStorage.setItem(detalhe, '540')
  }, chaves)
  try {
    await abrirFerramenta(page, 'Prompts', 'prompts')
    const largura = (painel) => page.evaluate((sel) => document.querySelector(sel)?.getBoundingClientRect().width ?? 0, `[data-felixo-canvas-panel="${painel}"]`)
    // O painel abre animando a largura (medido: 386 no 1º instante, 420 um segundo depois): espera assentar.
    await esperar(page, (sel) => Math.abs((document.querySelector(sel)?.getBoundingClientRect().width ?? 0) - 420) <= 2, '[data-felixo-canvas-panel="prompts"]', 'a lista de Prompts não chegou à largura gravada').catch(() => {})
    const lista = Math.round(await largura('prompts'))
    if (Math.abs(lista - 420) > 2) falhar('a lista de Prompts não usou a largura gravada', lista)
    await esperar(page, () => [...document.querySelectorAll('[data-felixo-canvas-panel="prompts"] button')].some((b) => /^Ver$/.test((b.textContent ?? '').trim())), null, 'não há prompt com o botão Ver')
    await exigirClique(page, '[data-felixo-canvas-panel="prompts"]', /^Ver$/, 'Ver o detalhe do prompt')
    await page.locator('[data-felixo-canvas-panel="prompt-detail"]').waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    await page.waitForTimeout(500)
    const detalhe = Math.round(await largura('prompt-detail'))
    if (Math.abs(detalhe - 540) > 2) falhar('o detalhe do prompt herdou a largura da lista em vez da própria', { lista, detalhe })
  } finally {
    await page.evaluate((ks) => ks.forEach((k) => window.localStorage.removeItem(k)), chaves).catch(() => {})
  }
}

/**
 * Fetch All: varre uma raiz de fixture com dois clones atrasados em relação ao remoto, ignora um deles, executa o plano com a
 * confirmação (só o clone considerado avança, conferido com git) e volta a considerar a pasta ignorada. As raízes e as pastas
 * ignoradas originais voltam ao fim.
 */
async function checarFetchAll(page) {
  await prepararJanela(page)
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-fetchall-'))
  const raiz = path.join(base, 'raiz')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const configurar = (dir) => {
    git(dir, 'config', 'user.email', 'smoke@felixo.test')
    git(dir, 'config', 'user.name', 'Smoke')
    git(dir, 'config', 'core.autocrlf', 'false')
  }
  // O remoto e o clone que o empurra ficam fora da raiz varrida; dentro dela só os dois clones que ficam para trás.
  const remoto = path.join(base, 'remoto.git')
  const semente = path.join(base, 'semente')
  fs.mkdirSync(remoto)
  git(remoto, 'init', '-q', '--bare', '-b', 'main')
  git(base, '-c', 'core.autocrlf=false', 'clone', '-q', remoto, semente)
  configurar(semente)
  git(semente, 'checkout', '-q', '-B', 'main')
  fs.writeFileSync(path.join(semente, 'a.txt'), 'um\n')
  git(semente, 'add', '.')
  git(semente, 'commit', '-qm', 'inicial')
  git(semente, 'push', '-q', '-u', 'origin', 'main')
  fs.mkdirSync(raiz)
  const considerado = path.join(raiz, 'repo-considerado')
  const ignorado = path.join(raiz, 'repo-ignorado')
  for (const destino of [considerado, ignorado]) {
    git(raiz, '-c', 'core.autocrlf=false', 'clone', '-q', remoto, destino)
    configurar(destino)
  }
  fs.writeFileSync(path.join(semente, 'a.txt'), 'um\ndois\n')
  git(semente, 'commit', '-qam', 'segundo')
  git(semente, 'push', '-q')
  const contagem = (dir) => Number(git(dir, 'rev-list', '--count', 'HEAD'))

  const lerConfiguracao = () => page.evaluate(async () => { const r = await window.felixo.fetchAll.getSettings(); return r?.settings ?? r })
  const original = await lerConfiguracao()
  const painel = '[data-felixo-canvas-panel="fetch-all"]'
  const textoDoFetchAll = () => textoDoPainel(page, painel)
  try {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), { ...original, scanRoots: [raiz], ignoredPaths: [] })
    await abrirFerramenta(page, 'Fetch All', 'fetch-all')
    await exigirClique(page, painel, /^Varredura completa$/, 'Varredura completa')
    await esperar(page, (sel) => /repo-considerado/.test(document.querySelector(sel)?.innerText ?? '') && /repo-ignorado/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'a varredura não listou os dois clones da raiz')
    if (contagem(considerado) !== 1) falhar('a varredura não deveria alterar os repositórios (só o plano é montado)')

    // Ignorar pela linha do repositório: ele sai do plano e passa a constar em "Pastas ignoradas".
    const clicouNaLinha = await page.evaluate((sel) => {
      const linha = [...document.querySelectorAll(`${sel} li`)].find((li) => /repo-ignorado/.test(li.textContent ?? '') && li.querySelector('button[title^="Ignorar"]'))
      linha?.querySelector('button[title^="Ignorar"]')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return Boolean(linha)
    }, painel)
    if (!clicouNaLinha) falhar('a linha do repositório a ignorar não tem o botão de ignorar', await textoDoFetchAll())
    await esperar(page, (sel) => !/repo-ignorado/.test([...document.querySelectorAll(`${sel} li`)].map((li) => li.textContent).join(' ')) && /Pastas ignoradas \(1\)/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'ignorar não tirou o repositório do plano')

    // Executar o plano pede confirmação; só então o clone considerado avança (pull --ff-only).
    const depoisDeIgnorar = (await textoDoFetchAll()).replace(/\s+/g, ' ')
    if (!/Executar plano/.test(depoisDeIgnorar)) falhar('sem o botão Executar plano depois de ignorar', depoisDeIgnorar.slice(300, 1400))
    await exigirClique(page, painel, /^Executar plano$/, 'Executar plano')
    await exigirClique(page, painel, /^Confirmar execução$/, 'Confirmar execução')
    for (let k = 0; k < 60 && contagem(considerado) !== 2; k += 1) await page.waitForTimeout(150)
    if (contagem(considerado) !== 2) falhar('Executar plano não atualizou o repositório considerado', await textoDoFetchAll())
    if (contagem(ignorado) !== 1) falhar('Executar plano mexeu no repositório ignorado')

    // Voltar a varrer a pasta ignorada.
    await exigirClique(page, painel, /^Pastas ignoradas/, 'Pastas ignoradas (abrir)')
    await exigirClique(page, painel, /^Voltar a varrer esta pasta$/, 'Voltar a varrer esta pasta')
    await esperar(page, (sel) => /Pastas ignoradas \(0\)/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'Voltar a varrer não tirou a pasta da lista de ignoradas')
    const gravada = await lerConfiguracao()
    if ((gravada?.ignoredPaths ?? []).length !== 0) falhar('a pasta continua ignorada no main', gravada)
  } finally {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), original).catch(() => {})
    removeTreeSync(base)
  }
}

/** Lê um JSON que o app acabou de gravar: o arquivo pode existir antes de a escrita terminar, então repete por um instante. */
async function lerJsonQuandoPronto(page, arquivo) {
  let ultimo
  for (let k = 0; k < 30; k += 1) {
    try {
      return JSON.parse(fs.readFileSync(arquivo, 'utf8'))
    } catch (erro) {
      ultimo = erro
      await page.waitForTimeout(100)
    }
  }
  return falhar('o arquivo gravado não é um JSON válido', String(ultimo))
}

/**
 * Exportar e importar o canvas: "Exportar canvas" grava o .fxcanvas (o "Salvar como" nativo da instância de automação aponta o
 * arquivo combinado) com os blocos à vista; com um bloco a mais criado depois, "Importar canvas" (o campo de arquivo, com a
 * confirmação aceita) devolve o canvas ao que foi exportado.
 */
async function checarExportarEImportarCanvas(page) {
  await prepararJanela(page)
  const arquivo = arquivoDeExportacao()
  removeTreeSync(arquivo)
  const antes = await totalDeBlocos(page)
  await abrirSecaoFerramentas(page)
  await exigirClique(page, '[aria-label="Ferramentas auxiliares"]', /^Exportar canvas$/, 'Exportar canvas')
  for (let k = 0; k < 80 && !fs.existsSync(arquivo); k += 1) await page.waitForTimeout(100)
  if (!fs.existsSync(arquivo)) falhar('Exportar canvas não gravou o arquivo .fxcanvas', arquivo)
  const pacote = await lerJsonQuandoPronto(page, arquivo)
  if (!Array.isArray(pacote.nodes) || pacote.nodes.length !== antes) falhar('o arquivo exportado não tem os blocos do canvas', { blocos: antes, exportados: pacote.nodes?.length })

  // Um bloco a mais, e a importação (com a confirmação aceita) devolve o canvas ao exportado.
  await abrirFerramenta(page, 'Notas', 'notes')
  await exigirClique(page, '[data-felixo-canvas-panel="notes"]', /^Nova nota$/, 'Nova nota (bloco)')
  await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 1, antes, 'Nova nota não criou o bloco')
  const aceitar = (dialogo) => void dialogo.accept().catch(() => {})
  page.on('dialog', aceitar)
  try {
    await page.locator('input[type="file"][accept*="fxcanvas"]').setInputFiles(arquivo)
    await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n, antes, 'Importar canvas não devolveu o canvas ao exportado')
  } finally {
    page.off('dialog', aceitar)
  }

  // Recusar a confirmação da importação deixa o canvas como estava (um bloco a mais criado de novo continua lá).
  await abrirFerramenta(page, 'Notas', 'notes')
  await exigirClique(page, '[data-felixo-canvas-panel="notes"]', /^Nova nota$/, 'Nova nota (bloco)')
  await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 1, antes, 'a segunda Nova nota não criou o bloco')
  const recusar = (dialogo) => void dialogo.dismiss().catch(() => {})
  page.on('dialog', recusar)
  try {
    await page.locator('input[type="file"][accept*="fxcanvas"]').setInputFiles(arquivo)
    await page.waitForTimeout(1500)
    const depois = await totalDeBlocos(page)
    if (depois !== antes + 1) falhar('recusar a confirmação da importação mudou o canvas', { esperado: antes + 1, atual: depois })
  } finally {
    page.off('dialog', recusar)
  }

  // Exportar com a saída dos terminais: grava um pacote válido no mesmo caminho.
  removeTreeSync(arquivo)
  await abrirSecaoFerramentas(page)
  await exigirClique(page, '[aria-label="Ferramentas auxiliares"]', /^Exportar com a saída dos terminais$/, 'Exportar com a saída dos terminais')
  for (let k = 0; k < 80 && !fs.existsSync(arquivo); k += 1) await page.waitForTimeout(100)
  if (!fs.existsSync(arquivo)) falhar('Exportar com a saída dos terminais não gravou o arquivo', arquivo)
  const completo = await lerJsonQuandoPronto(page, arquivo)
  if (!Array.isArray(completo.nodes) || completo.nodes.length !== antes + 1) falhar('o pacote com a saída dos terminais não tem os blocos do canvas', { esperado: antes + 1, exportados: completo.nodes?.length })
}

/** A rodada de Limites e uso acabou: o Atualizar está na tela e solto. `aria-disabled`, para o botão não perder o foco. */
const rodadaDeLimitesTerminou = (page, painel) =>
  page
    .waitForFunction((sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Atualizar$/.test((b.textContent ?? '').trim()) && b.getAttribute('aria-disabled') !== 'true'), painel, { timeout: 90_000, polling: POLLING_MS })
    .then(() => true, () => false)

/**
 * Limites e uso (aba Uso): o Atualizar e o Recomeçar terminam a rodada sem erro, e o painel segue as contas cadastradas no app sem
 * ninguém pedir: a conta nova aparece, a renomeada troca de nome e a removida some, na tela e no main.
 */
async function checarLimitesEUso(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Limites e uso', 'agent-usage')
  const painel = '[data-felixo-canvas-panel="agent-usage"]'
  const rotulo = `Conta do smoke ${Date.now() % 100000}`
  const renomeada = `${rotulo} nova`
  const contasDoMain = () => page.evaluate(async () => JSON.stringify((await window.felixo.agentUsage.list()).accounts ?? []))
  const naTela = (nome) => esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], `"${nome}" não apareceu no painel`)
  let criada = null
  try {
    // A rodada consulta as CLIs de verdade (lenta em máquina com CLIs instaladas): o prazo é largo e o que se confere é que ela termina.
    if (!(await rodadaDeLimitesTerminou(page, painel))) falhar('a rodada da abertura não terminou', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 500))
    await exigirClique(page, painel, /^Atualizar$/, 'Atualizar')
    if (!(await rodadaDeLimitesTerminou(page, painel))) falhar('Atualizar: a rodada de consulta não terminou', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 400))

    // O Recomeçar só existe durante a rodada: clica o Atualizar e, no quadro seguinte, o Recomeçar que surgiu.
    const recomecou = await page.evaluate(async (sel) => {
      const botao = (nome) => [...document.querySelectorAll(`${sel} button`)].find((b) => (b.textContent ?? '').trim() === nome)
      botao('Atualizar')?.click()
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      const recomecar = botao('Recomeçar')
      recomecar?.click()
      return Boolean(recomecar)
    }, painel)
    if (!recomecou) {
      // Sem CLI nenhuma (o runner do CI) não há o que medir: a rodada acaba antes do quadro seguinte.
      const temCli = await page.evaluate(async () => ((await window.felixo.agentUsage.list()).providers ?? []).some((p) => p.detected))
      if (temCli) falhar('o Recomeçar não apareceu durante a rodada')
      console.log('[canvas-smoke:paineis] checarLimitesEUso: nenhuma CLI detectada neste ambiente, Recomeçar não verificado')
    }
    if (!(await rodadaDeLimitesTerminou(page, painel))) falhar('Recomeçar: a rodada de consulta não terminou', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 400))

    criada = await page.evaluate(async (label) => (await window.felixo.cliAccounts.create({ providerId: 'codex', label }))?.account?.id ?? null, rotulo)
    if (!criada) falhar('não foi possível cadastrar a conta de fixture')
    await naTela(rotulo)
    if (!(await contasDoMain()).includes(rotulo)) falhar('a conta nova não está no main')
    await page.evaluate(([accountId, label]) => window.felixo.cliAccounts.rename({ accountId, label }), [criada, renomeada])
    await naTela(renomeada)
    await page.evaluate((id) => window.felixo.cliAccounts.remove(id, { confirmed: true }), criada)
    await esperar(page, ([sel, n]) => !(document.querySelector(sel)?.innerText ?? '').includes(n), [painel, rotulo], 'a conta removida continuou no painel')
    if ((await contasDoMain()).includes(rotulo)) falhar('a conta removida continua no main')
    criada = null
  } finally {
    if (criada) await page.evaluate((id) => window.felixo.cliAccounts.remove(id, { confirmed: true }), criada).catch(() => {})
  }
}

/**
 * Limites e uso, busca: com seis contas o campo aparece; digitar o nome de uma deixa só ela, um texto que nenhuma tem diz isso, e
 * limpar traz as outras de volta. "Atualizar a conta" gira (aria-busy) e termina. As contas de fixture são locais (Codex, sem sessão)
 * e saem no fim, mesmo se um passo falhar.
 */
async function checarFiltroDasContas(page) {
  await prepararJanela(page)
  const marca = `Filtro${Date.now() % 100000}`
  const rotulos = Array.from({ length: 6 }, (_, i) => `${marca}x${i + 1}`)
  let criadas = []
  try {
    criadas = await page.evaluate(async (nomes) => {
      const ids = []
      for (const label of nomes) ids.push((await window.felixo.cliAccounts.create({ providerId: 'codex', label }))?.account?.id)
      return ids.filter(Boolean)
    }, rotulos)
    if (criadas.length !== rotulos.length) falhar('não foi possível cadastrar as contas de fixture da busca', { criadas: criadas.length })
    await abrirFerramenta(page, 'Limites e uso', 'agent-usage')
    const painel = '[data-felixo-canvas-panel="agent-usage"]'
    const busca = `${painel} input[data-felixo-agent-usage-filter]`
    await esperar(page, (sel) => document.querySelector(sel) !== null, busca, 'com seis contas a busca não apareceu')
    const visiveis = ([sel, nomes]) => nomes.filter((nome) => (document.querySelector(sel)?.innerText ?? '').includes(nome)).join()

    await preencher(page, busca, rotulos[2])
    await page.waitForFunction(([sel, nomes, so]) => nomes.filter((nome) => (document.querySelector(sel)?.innerText ?? '').includes(nome)).join() === so, [painel, rotulos, rotulos[2]], { timeout: TIMEOUT_MS, polling: POLLING_MS })
      .catch(async () => falhar('digitar o nome da conta não deixou só ela', await page.evaluate(visiveis, [painel, rotulos])))

    // Atualizar a conta: o botão da conta achada gira e a leitura termina.
    if (!(await rodadaDeLimitesTerminou(page, painel))) falhar('a rodada da abertura não terminou')
    const botao = `${painel} [data-felixo-agent-usage-refresh-account]`
    await exigirClique(page, painel, new RegExp(`^Atualizar a conta ${rotulos[2]}$`), 'Atualizar a conta')
    const terminou = await page.waitForFunction((sel) => document.querySelector(sel)?.getAttribute('aria-busy') === 'false', botao, { timeout: 90_000, polling: POLLING_MS }).then(() => true, () => false)
    if (!terminou) falhar('Atualizar a conta não terminou', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 400))

    await preencher(page, busca, `${marca}inexistente`)
    await esperar(page, (sel) => /Nenhuma conta com/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'a busca sem resultado não disse que não achou')
    await preencher(page, busca, '')
    await esperar(page, ([sel, nomes]) => nomes.every((nome) => (document.querySelector(sel)?.innerText ?? '').includes(nome)), [painel, rotulos], 'limpar a busca não trouxe as outras contas de volta')
  } finally {
    await page.evaluate(async (ids) => { for (const id of ids) await window.felixo.cliAccounts.remove(id, { confirmed: true }) }, criadas).catch(() => {})
  }
}

/** Clica o elemento achado pelo seletor CSS completo (switch, combobox e demais controles sem nome de botão). */
async function clicarSeletor(page, seletor, o_que) {
  const limite = Date.now() + TIMEOUT_MS
  while (Date.now() < limite) {
    const ok = await page.evaluate((sel) => {
      const alvo = document.querySelector(sel)
      if (!alvo || alvo.disabled || alvo.getAttribute('aria-disabled') === 'true') return false
      alvo.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return true
    }, seletor)
    if (ok) {
      await page.waitForTimeout(250)
      return
    }
    await page.waitForTimeout(POLLING_MS)
  }
  falhar(`controle não encontrado (ou desabilitado): ${o_que}`, seletor)
}

/** Escolhe a opção (menu em portal) de um seletor FelixoSelect pelo nome do combobox. */
async function escolherNoSeletor(page, nomeDoSeletor, opcao) {
  await clicarSeletor(page, `[role="combobox"][aria-label="${nomeDoSeletor}"]`, nomeDoSeletor)
  await exigirClique(page, 'body', opcao, `${nomeDoSeletor}: ${opcao.source}`)
}

/**
 * Cadeia de contas (aba Cadeia): liga a cadeia, troca a estratégia, reordena duas contas pelos botões ↑/↓, declara a cobrança e o
 * multiplicador e confere cada efeito no main. Duas contas locais são criadas para o teste; o estado original da cadeia e as
 * contas voltam ao fim.
 */
async function checarCadeiaDeContas(page) {
  await prepararJanela(page)
  const estado = () => page.evaluate(async () => { const r = await window.felixo.accountChain.getState(); return r?.state ?? r })
  const original = await estado()
  const sufixo = Date.now() % 100000
  const rotulos = [`Cadeia A ${sufixo}`, `Cadeia B ${sufixo}`]
  const criadas = []
  try {
    for (const label of rotulos) {
      const r = await page.evaluate((p) => window.felixo.cliAccounts.create(p), { providerId: 'codex', label })
      if (!r?.ok) falhar('não foi possível criar a conta de fixture', r)
      criadas.push(r.account.id)
    }
    const painel = await abrirConfiguracoes(page, 'Contas e limites')
    await esperar(page, () => document.querySelector('[role="switch"][aria-label="Cadeia de contas"]') !== null, null, 'a cadeia não carregou o interruptor')
    if ((await estado()).settings.enabled) await clicarSeletor(page, '[role="switch"][aria-label="Cadeia de contas"]', 'desligar a cadeia (partida)')
    await clicarSeletor(page, '[role="switch"][aria-label="Cadeia de contas"]', 'ligar a cadeia')
    for (let k = 0; k < 40 && !(await estado()).settings.enabled; k += 1) await page.waitForTimeout(100)
    if (!(await estado()).settings.enabled) falhar('o interruptor não ligou a cadeia no main')

    // Estratégia: o menu troca o valor gravado.
    const antesDaEstrategia = (await estado()).settings.strategy
    const textoDaOpcao = await page.evaluate(async () => document.querySelector('[role="combobox"][aria-label="Estratégia da cadeia"]')?.textContent ?? '')
    await clicarSeletor(page, '[role="combobox"][aria-label="Estratégia da cadeia"]', 'Estratégia da cadeia')
    const opcoes = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((o) => (o.textContent ?? '').trim()))
    const outra = opcoes.find((t) => t.startsWith('Rodízio'))
    if (!outra) falhar('o menu de estratégia não ofereceu outra opção', { opcoes, textoDaOpcao })
    await page.evaluate((t) => [...document.querySelectorAll('[role="option"]')].find((o) => (o.textContent ?? '').trim() === t)?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window })), outra)
    for (let k = 0; k < 40 && (await estado()).settings.strategy === antesDaEstrategia; k += 1) await page.waitForTimeout(100)
    if ((await estado()).settings.strategy === antesDaEstrategia) falhar('a estratégia escolhida não foi gravada', { antesDaEstrategia, opcoes })

    // Reordenar pelos botões: Mover para baixo/cima troca a posição das duas contas criadas.
    const ordemDe = async () => (await estado()).members.map((m) => m.label ?? m.accountId ?? m.id)
    const antes = await ordemDe()
    const alvo = rotulos[0]
    await exigirClique(page, painel, new RegExp(`^Mover ${alvo} para baixo$`), `Mover ${alvo} para baixo`)
    for (let k = 0; k < 40 && JSON.stringify(await ordemDe()) === JSON.stringify(antes); k += 1) await page.waitForTimeout(100)
    const depois = await ordemDe()
    if (JSON.stringify(depois) === JSON.stringify(antes)) falhar('Mover para baixo não mudou a ordem gravada', { antes })
    await exigirClique(page, painel, new RegExp(`^Mover ${alvo} para cima$`), `Mover ${alvo} para cima`)
    for (let k = 0; k < 40 && JSON.stringify(await ordemDe()) === JSON.stringify(depois); k += 1) await page.waitForTimeout(100)
    if (JSON.stringify(await ordemDe()) !== JSON.stringify(antes)) falhar('Mover para cima não devolveu a ordem', { antes, agora: await ordemDe() })

    // Cobrança declarada: o menu da conta grava a escolha.
    await clicarSeletor(page, `[role="combobox"][aria-label="Cobrança declarada de ${alvo}"]`, 'Cobrança declarada')
    await exigirClique(page, 'body', /^Assinatura/, 'Cobrança: Assinatura')
    for (let k = 0; k < 40 && !(await estado()).members.some((m) => m.billingDeclared === 'assinatura'); k += 1) await page.waitForTimeout(100)
    if (!(await estado()).members.some((m) => m.billingDeclared === 'assinatura')) falhar('a cobrança declarada não foi gravada', (await estado()).members.map((m) => m.billingDeclared))

    // Conferir agora: dispara a conferência do login da conta e o botão volta a ficar habilitado.
    await exigirClique(page, painel, new RegExp(`^Conferir agora o login de ${alvo}$`), 'Conferir agora o login')
    await esperar(page, ([sel, n]) => [...document.querySelectorAll(`${sel} button`)].some((b) => b.getAttribute('aria-label') === `Conferir agora o login de ${n}` && !b.disabled), [painel, alvo], 'Conferir agora não terminou')

    // Multiplicador declarado: valor válido grava, Enter confirma.
    const campo = `${painel} li input[inputmode="decimal"]`
    await preencher(page, campo, '3')
    await page.evaluate((sel) => document.querySelector(sel)?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })), campo)
    for (let k = 0; k < 40 && !(await estado()).members.some((m) => m.multiplierDeclared === 3); k += 1) await page.waitForTimeout(100)
    if (!(await estado()).members.some((m) => m.multiplierDeclared === 3)) falhar('o multiplicador declarado não foi gravado', (await estado()).members.map((m) => m.multiplierDeclared))

    await page.keyboard.press('Escape')
    await page.locator(DIALOGO_DE_CONFIGURACOES).waitFor({ state: 'detached', timeout: TIMEOUT_MS })

    // Aba Trocas: Atualizar recarrega o registro sem erro (sem terminal vivo a lista pode estar vazia).
    await abrirFerramenta(page, 'Limites e uso', 'agent-usage')
    const painelDeUso = '[data-felixo-canvas-panel="agent-usage"]'
    await exigirClique(page, painelDeUso, /^Trocas$/, 'aba Trocas')
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Atualizar$/.test((b.textContent ?? '').trim())), painelDeUso, 'a aba Trocas não carregou')
    await exigirClique(page, painelDeUso, /^Atualizar$/, 'Atualizar (trocas)')
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Atualizar$/.test((b.textContent ?? '').trim()) && !b.disabled && b.ariaDisabled !== 'true') && !/Não foi possível/.test(document.querySelector(sel)?.innerText ?? ''), painelDeUso, 'Atualizar (trocas) não terminou sem erro')
  } finally {
    if (original?.settings) await page.evaluate((c) => window.felixo.accountChain.updateSettings(c), { enabled: original.settings.enabled, strategy: original.settings.strategy }).catch(() => {})
    await page.evaluate(async (ids) => { for (const id of ids) await window.felixo.cliAccounts.remove(id, { confirmed: true }) }, criadas).catch(() => {})
  }
}

/**
 * Configurações: a rolagem do Claude Code (interruptor que grava a preferência local) e o ditado por voz (motor local/nuvem,
 * endereço, modelo e idioma gravados no main). O que depende de microfone e de chave de transcrição segue de fora. As duas
 * preferências voltam ao original no fim.
 */
async function checarRolagemEDitado(page) {
  await prepararJanela(page)
  // A rolagem do Claude mora no tópico "Terminal do Claude"; o ditado, em "Voz".
  let painel = await abrirConfiguracoes(page, 'Terminal do Claude')
  const chave = 'felixo-ai-core.claude-terminal-scroll.v2'
  const lerRolagem = () => page.evaluate((k) => window.localStorage.getItem(k), chave)
  const lerDitado = () => page.evaluate(async () => (await window.felixo.speech.getConfig())?.config ?? null)
  const originalRolagem = await lerRolagem()
  const originalDitado = await lerDitado()
  try {
    // Rolagem do Claude: o interruptor grava a preferência e mostra o aviso; desligar volta.
    const interruptor = `${painel} [role="switch"][aria-label="Modo clássico (barra de rolagem e histórico, sem mouse na interface do Claude)"]`
    await esperar(page, (sel) => document.querySelector(sel) !== null, interruptor, 'o interruptor da rolagem do Claude não apareceu')
    const estavaLigado = (await lerRolagem()) === 'on'
    await clicarSeletor(page, interruptor, 'ligar/desligar a rolagem do Claude')
    for (let k = 0; k < 30 && ((await lerRolagem()) === 'on') === estavaLigado; k += 1) await page.waitForTimeout(100)
    if (((await lerRolagem()) === 'on') === estavaLigado) falhar('o interruptor da rolagem não gravou a preferência', await lerRolagem())
    await clicarSeletor(page, interruptor, 'devolver a rolagem do Claude')
    for (let k = 0; k < 30 && ((await lerRolagem()) === 'on') !== estavaLigado; k += 1) await page.waitForTimeout(100)
    if (((await lerRolagem()) === 'on') !== estavaLigado) falhar('o segundo clique não devolveu a preferência da rolagem')

    // Ditado: modelo e idioma digitados e salvos ficam no main.
    if (!originalDitado) {
      console.log('[canvas-smoke:paineis] checarRolagemEDitado: configuração do ditado indisponível neste ambiente, campos do ditado não verificados')
      return
    }
    // Endereço, modelo e idioma moram em "Mostrar opções avançadas"; o idioma é um seletor.
    painel = `${await irParaTopicoDeConfiguracoes(page, 'Voz', { avancado: true })} [data-settings-id="ditado"]`
    await esperar(page, (sel) => document.querySelector(`${sel} #dictation-model`) !== null, painel, 'a seção do ditado não carregou')
    await preencher(page, `${painel} #dictation-model`, 'modelo-do-smoke')
    const idioma = originalDitado.language === 'ja' ? { codigo: 'it', opcao: /^Italiano \(it\)$/ } : { codigo: 'ja', opcao: /^Japonês \(ja\)$/ }
    await escolherNoSeletor(page, 'Idioma do ditado', idioma.opcao)
    await exigirClique(page, painel, /^Salvar endereço, modelo e idioma$/, 'Salvar endereço, modelo e idioma')
    await esperar(page, (sel) => /Configuração salva/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o ditado não confirmou "Configuração salva"')
    const gravado = await lerDitado()
    if (gravado?.model !== 'modelo-do-smoke' || gravado?.language !== idioma.codigo) falhar('o modelo e o idioma do ditado não ficaram gravados no main', gravado)
  } finally {
    await page.evaluate(([k, v]) => { try { v === null ? window.localStorage.removeItem(k) : window.localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }, [chave, originalRolagem]).catch(() => {})
    if (originalDitado) await page.evaluate((c) => window.felixo.speech.saveConfig({ baseUrl: c.baseUrl, model: c.model, language: c.language }), originalDitado).catch(() => {})
  }
}

/**
 * Carregamento dos painéis (hospedeiro e chunks): com o módulo do painel Modelos atrasado, o painel mostra "Carregando Modelos…" e
 * depois abre; com o módulo recusado, mostra "Não foi possível carregar este painel." e "Recarregar app" recarrega a janela, que
 * volta com o painel carregando normalmente. As rotas são desfeitas ao fim.
 */
async function checarCarregamentoDosPaineis(page) {
  await prepararJanela(page)
  const modulo = /ModelsPanel/
  const abrirModelosPeloMenu = async () => {
    await garantirSidebarAberta(page)
    await abrirSecaoFerramentas(page)
    await exigirClique(page, '[aria-label="Ferramentas auxiliares"]', /^Modelos$/, 'Modelos')
  }
  try {
    // 1. Módulo lento: o painel de carregamento aparece e é trocado pelo painel de verdade.
    await page.route(modulo, async (rota) => {
      await new Promise((resolve) => setTimeout(resolve, 2500))
      await rota.continue().catch(() => {})
    })
    await abrirModelosPeloMenu()
    await esperar(page, () => /Carregando Modelos/.test(document.querySelector('[data-felixo-canvas-panel="loading-models"]')?.innerText ?? ''), null, 'o painel não mostrou "Carregando Modelos…" enquanto o módulo demorava')
    await page.locator('[data-felixo-canvas-panel="models"]').waitFor({ state: 'visible', timeout: TIMEOUT_MS })
    await page.unroute(modulo)

    // 2. Módulo recusado (numa janela recarregada, sem o módulo em memória): mensagem de erro e botão para recarregar.
    await prepararJanela(page)
    await page.route(modulo, (rota) => rota.abort())
    await abrirModelosPeloMenu()
    await esperar(page, () => /Não foi possível carregar este painel/.test(document.querySelector('[data-felixo-canvas-panel="error-models"]')?.innerText ?? ''), null, 'o painel não mostrou o erro de carregamento com o módulo recusado')
    await page.unroute(modulo)
    // Recarregar app: a janela recarrega (o painel de erro some) e o painel carrega normalmente.
    await Promise.all([page.waitForEvent('load', { timeout: TIMEOUT_MS }), exigirClique(page, '[data-felixo-canvas-panel="error-models"]', /^Recarregar app$/, 'Recarregar app')])
    await page.waitForSelector('.felixo-zoom-pill', { timeout: TIMEOUT_MS })
    await garantirSidebarAberta(page)
    await abrirFerramenta(page, 'Modelos', 'models')
  } finally {
    await page.unroute(modulo).catch(() => {})
  }
}

/** Registra um pedido de agente de uma ação qualquer no perfil isolado (o que a CLI `felixo` faz) e devolve o repositório e o pedido. */
function registrarPedidoDeAgente(acao, detalhes) {
  const { readState } = require('../electron/cli/felixo-devtools.cjs')
  const { criarRepositorioDePedidos } = require('../electron/services/fetch-all/agent-requests.cjs')
  const estado = readState()
  if (!estado?.userData || estado.realProfile) falhar('gravar pedidos só é permitido num perfil isolado do felixo devtools')
  const pedidos = criarRepositorioDePedidos({ pasta: path.join(estado.userData, 'agent-requests') })
  return { pedidos, pedido: pedidos.registrar(acao, { origem: 'canvas-smoke', ...detalhes }) }
}

/**
 * Fetch All, o que a primeira rodada não alcança: pedidos de agente (Recusar e "Aplicar o plano revisado" depois de varrer),
 * o push de um repositório à frente, o commit automático de um repositório só com alteração e remover uma raiz. Tudo num
 * remoto local; as raízes e as pastas ignoradas originais voltam ao fim.
 */
async function checarFetchAllPedidosPushECommit(page) {
  await prepararJanela(page)
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-fetchall2-'))
  const raiz = path.join(base, 'raiz')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const configurar = (dir) => {
    git(dir, 'config', 'user.email', 'smoke@felixo.test')
    git(dir, 'config', 'user.name', 'Smoke')
    git(dir, 'config', 'core.autocrlf', 'false')
  }
  const remoto = path.join(base, 'remoto.git')
  const semente = path.join(base, 'semente')
  fs.mkdirSync(remoto)
  git(remoto, 'init', '-q', '--bare', '-b', 'main')
  git(base, '-c', 'core.autocrlf=false', 'clone', '-q', remoto, semente)
  configurar(semente)
  git(semente, 'checkout', '-q', '-B', 'main')
  fs.writeFileSync(path.join(semente, 'a.txt'), 'um\n')
  git(semente, 'add', '.')
  git(semente, 'commit', '-qm', 'inicial')
  git(semente, 'push', '-q', '-u', 'origin', 'main')
  fs.mkdirSync(raiz)
  const adiante = path.join(raiz, 'repo-adiante')
  const sujo = path.join(raiz, 'repo-sujo')
  for (const destino of [adiante, sujo]) {
    git(raiz, '-c', 'core.autocrlf=false', 'clone', '-q', remoto, destino)
    configurar(destino)
  }
  // Um à frente do remoto (push) e outro só com uma alteração rastreada (commit automático).
  fs.writeFileSync(path.join(adiante, 'a.txt'), 'um\nlocal\n')
  git(adiante, 'commit', '-qam', 'local')
  fs.writeFileSync(path.join(sujo, 'a.txt'), 'um\nalterado\n')
  const noRemoto = () => Number(git(remoto, 'rev-list', '--count', 'main'))

  const lerConfiguracao = () => page.evaluate(async () => { const r = await window.felixo.fetchAll.getSettings(); return r?.settings ?? r })
  const original = await lerConfiguracao()
  const painel = '[data-felixo-canvas-panel="fetch-all"]'
  try {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), { ...original, scanRoots: [raiz], ignoredPaths: [] })
    // O primeiro pedido é recusado pela pessoa; o segundo é aplicado depois de varrer.
    const primeiro = registrarPedidoDeAgente('executar-plano', {})
    await abrirFerramenta(page, 'Fetch All', 'fetch-all')
    await esperar(page, (sel) => /Um agente pediu para aplicar o plano/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o pedido do agente não apareceu no painel')
    await exigirClique(page, painel, /^Recusar$/, 'Recusar o pedido do agente')
    await esperarPedido(primeiro.pedidos, primeiro.pedido.id, 'recusado')
    if (noRemoto() !== 1) falhar('recusar o pedido não deveria enviar nada ao remoto')

    const segundo = registrarPedidoDeAgente('executar-plano', {})
    await esperar(page, (sel) => /Um agente pediu para aplicar o plano/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o segundo pedido do agente não apareceu')
    await exigirClique(page, painel, /^Varrer para revisar$/, 'Varrer para revisar')
    await exigirClique(page, painel, /^Aplicar o plano revisado$/, 'Aplicar o plano revisado')
    await esperarPedido(segundo.pedidos, segundo.pedido.id, 'aceito')
    for (let k = 0; k < 60 && noRemoto() !== 2; k += 1) await page.waitForTimeout(150)
    if (noRemoto() !== 2) falhar('aplicar o plano não enviou o commit do repositório à frente (push)', await textoDoPainel(page, painel))
    if (git(sujo, 'rev-list', '--count', 'HEAD') !== '1') falhar('aplicar o plano sem o commit automático não deveria commitar o repositório alterado')

    // Commit automático: só entra quem tem a alteração e não está atrás do remoto (o `repo-sujo` ficou atrás depois do push);
    // um clone novo, já no remoto atual e alterado, é o candidato.
    const sujo2 = path.join(raiz, 'repo-sujo-novo')
    git(raiz, '-c', 'core.autocrlf=false', 'clone', '-q', remoto, sujo2)
    configurar(sujo2)
    fs.writeFileSync(path.join(sujo2, 'a.txt'), 'um\nlocal\nnovo\n')
    await exigirClique(page, painel, /^Varredura completa$/, 'Varredura completa (2ª)')
    await esperar(page, (sel) => /Commitar automaticamente/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'a caixa do commit automático não apareceu para o repositório alterado')
    await page.evaluate((sel) => document.querySelector(`${sel} input[type="checkbox"]`)?.click(), painel)
    await exigirClique(page, painel, /^Executar plano$/, 'Executar plano (commit automático)')
    await exigirClique(page, painel, /^Confirmar execução$/, 'Confirmar execução (commit automático)')
    for (let k = 0; k < 80 && noRemoto() !== 3; k += 1) await page.waitForTimeout(150)
    if (noRemoto() !== 3) falhar('o commit automático não chegou ao remoto', await textoDoPainel(page, painel))
    if (git(sujo2, 'status', '--porcelain') !== '') falhar('o repositório alterado ficou com pendência depois do commit automático')

    // Adicionar pasta: o seletor da automação "escolhe" a pasta combinada e ela entra nas raízes; remover tira as duas.
    const pastaEscolhida = criarRepositorioDeFixture()
    await exigirClique(page, painel, /^Adicionar pasta$/, 'Adicionar pasta (raiz)')
    for (let k = 0; k < 40 && !((await lerConfiguracao())?.scanRoots ?? []).some((r) => path.resolve(r) === path.resolve(pastaEscolhida)); k += 1) await page.waitForTimeout(100)
    if (!((await lerConfiguracao())?.scanRoots ?? []).some((r) => path.resolve(r) === path.resolve(pastaEscolhida))) falhar('Adicionar pasta não gravou a pasta escolhida nas raízes', await lerConfiguracao())
    for (let rodada = 0; rodada < 2; rodada += 1) {
      await exigirClique(page, painel, /^Deixar de varrer /, 'Deixar de varrer a raiz')
      await page.waitForTimeout(400)
    }
    for (let k = 0; k < 40 && ((await lerConfiguracao())?.scanRoots ?? []).length !== 0; k += 1) await page.waitForTimeout(100)
    if (((await lerConfiguracao())?.scanRoots ?? []).length !== 0) falhar('remover as raízes não gravou a lista vazia', await lerConfiguracao())
  } finally {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), original).catch(() => {})
    removeTreeSync(base)
  }
}

/**
 * Orquestrador, o que o check anterior não alcança: o Modo (menu), a confirmação de ações sensíveis, um modelo marcado como
 * bloqueado (que desmarca o preferido, pois os dois se excluem) e os textos de contexto fixo e memórias. Salvar grava tudo no
 * main; a configuração original volta ao fim.
 */
async function checarOrquestradorModoBloqueioETextos(page) {
  await prepararJanela(page)
  const id = `smoke-orq2-${Date.now() % 100000}`
  const nome = `Modelo orquestrador ${id}`
  const lerGravado = () => page.evaluate(async () => { const r = await window.felixo.settings.loadOrchestrator(); return r?.settings ?? r })
  const original = await lerGravado()
  const salvo = await page.evaluate((m) => window.felixo.models.save(m), { id, name: nome, command: 'smoke-cli', source: 'smoke', cliType: 'claude' })
  if (!salvo?.ok) falhar('não foi possível gravar o modelo de fixture', salvo)
  try {
    await abrirFerramenta(page, 'Orquestrador', 'orchestrator')
    const painel = '[data-felixo-canvas-panel="orchestrator"]'
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'o formulário do orquestrador não carregou o modelo')
    await page.waitForTimeout(500) // o rascunho preenche depois da leitura do main

    // Modo: o menu troca para "Somente leitura".
    await escolherNoSeletor(page, 'Modo do orquestrador', /^Somente leitura/)

    // Confirmação de ações sensíveis: o primeiro caixa do painel (antes da lista de modelos) inverte o valor.
    // Sem nada gravado ainda, o padrão do app é pedir confirmação.
    const confirmacaoAntes = original?.requireConfirmationForSensitiveActions ?? true
    await page.evaluate((sel) => document.querySelector(`${sel} input[type="checkbox"]`)?.click(), painel)

    // Modelo: "Preferido" e depois "Bloqueado" no mesmo cartão (o segundo desmarca o primeiro).
    const marcar = (rotulo) => page.evaluate(([sel, n, r]) => {
      const cartao = [...document.querySelectorAll(`${sel} div`)].filter((el) => (el.textContent ?? '').includes(n) && el.querySelector('input[type="checkbox"]')).pop()
      const campo = [...(cartao?.querySelectorAll('label') ?? [])].find((l) => new RegExp(r).test(l.textContent ?? ''))?.querySelector('input')
      campo?.click()
      return Boolean(campo)
    }, [painel, nome, rotulo])
    if (!(await marcar('Preferido'))) falhar('o cartão do modelo não tem a caixa Preferido')
    if (!(await marcar('Bloqueado'))) falhar('o cartão do modelo não tem a caixa Bloqueado')

    await preencher(page, `${painel} textarea[placeholder^="Instruções enviadas"]`, 'contexto fixo do smoke')
    await preencher(page, `${painel} textarea[placeholder^="O que o orquestrador deve lembrar"]`, 'memória do smoke')
    await exigirClique(page, painel, /^Salvar$/, 'Salvar o orquestrador')
    await esperar(page, (sel) => /Salvo/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o painel não mostrou "Salvo"')
    let gravado = await lerGravado()
    for (let k = 0; k < 30 && gravado?.customContext !== 'contexto fixo do smoke'; k += 1) {
      await page.waitForTimeout(100)
      gravado = await lerGravado()
    }
    if (gravado?.mode !== 'read_only') falhar('o modo escolhido não foi gravado', gravado?.mode)
    if (gravado?.requireConfirmationForSensitiveActions === confirmacaoAntes) falhar('a confirmação de ações sensíveis não foi invertida no main', gravado)
    if (!(gravado?.blockedModelIds ?? []).includes(id)) falhar('o modelo bloqueado não foi gravado', gravado)
    if ((gravado?.preferredModelIds ?? []).includes(id)) falhar('bloquear o modelo não o tirou dos preferidos', gravado)
    if (gravado?.customContext !== 'contexto fixo do smoke' || gravado?.globalMemories !== 'memória do smoke') falhar('os textos de contexto e memórias não foram gravados', gravado)
  } finally {
    await page.evaluate((o) => window.felixo.settings.saveOrchestrator(o), original).catch(() => {})
    await page.evaluate((modeloId) => window.felixo.models.delete(modeloId), id).catch(() => {})
  }
}

/**
 * Lote do Orquestrador de ponta a ponta, com o PTY falso: 4 tasks com "Agentes por rodada" em 3 viram um grupo com 3 terminais
 * dentro e 1 task esperando com o motivo; "Marcar concluída" sobrevive a fechar o painel e a recarregar o canvas; e a fila, quando
 * a pessoa a liga, abre no mesmo grupo a task que esperava.
 */
async function checarLoteDoOrquestrador(page) {
  await prepararJanela(page)
  const painel = '[data-felixo-canvas-panel="orchestrator"]'
  const carregado = await page.evaluate(() => window.felixo.settings.loadOrchestrator())
  const original = carregado?.settings ?? carregado
  // O grupo e os terminais dele como estão GRAVADOS no canvas, que é o que volta depois de recarregar.
  const lerLote = () => page.evaluate(async () => {
    const { nodes = [] } = await window.felixo.canvas.list()
    const grupo = nodes.find((no) => no.data?.orchestration)
    if (!grupo) return null
    const terminais = nodes.filter((no) => no.parentId === grupo.id && no.type === 'terminal')
    return {
      tasks: grupo.data.orchestration.tasks.map(({ state, manual, note, terminalId, openedByQueue }) => ({ state, manual, note, terminalId, openedByQueue })),
      dentro: terminais.filter((no) => no.position.x >= 0 && no.position.y >= 0 && no.position.x + no.width <= grupo.width && no.position.y + no.height <= grupo.height).map((no) => no.id),
    }
  })
  const esperarLote = async (estados, resumo, quando) => {
    await esperar(page, ([sel, texto]) => document.querySelector(`${sel} [data-felixo-orchestration-summary]`)?.textContent === texto, [painel, resumo], `${quando}: o resumo do lote não é "${resumo}"`)
    let lote = null
    for (let i = 0; i < TIMEOUT_MS / POLLING_MS; i += 1) {
      lote = await lerLote()
      const comTerminal = lote?.tasks.flatMap((task) => (task.terminalId ? [task.terminalId] : [])) ?? []
      if (lote?.tasks.map((task) => task.state).join() === estados && [...comTerminal].sort().join() === [...lote.dentro].sort().join()) return lote
      await page.waitForTimeout(POLLING_MS)
    }
    return falhar(`${quando}: o canvas não gravou o lote (${estados}) com um terminal dentro do grupo por task aberta`, lote)
  }
  try {
    await page.evaluate((o) => window.felixo.settings.saveOrchestrator(o), { ...original, maxAgentsPerTurn: 3 })
    await abrirFerramenta(page, 'Orquestrador', 'orchestrator')
    await preencher(page, `${painel} textarea[aria-label="Tasks do lote, uma por linha"]`, 'Lote um\nLote dois\nLote três\nLote quatro')
    await exigirClique(page, painel, /^Abrir agentes$/, 'Abrir agentes')
    const aberto = await esperarLote('running,running,running,waiting', '0 de 4 concluídas · 3 rodando · 1 esperando', 'ao abrir')
    if (!/"Agentes por rodada" \(3\)/.test(aberto.tasks[3].note ?? '')) falhar('a task que esperou não diz o teto que a segurou', aberto.tasks[3])
    if (!(await textoDoPainel(page, painel)).includes('3 agentes abertos. 1 task ficou esperando')) falhar('o painel não disse quantos abriu e quantas esperam')

    await exigirClique(page, painel, /^Marcar Lote um como concluída$/, 'Marcar concluída')
    const resumo = '1 de 4 concluídas · 2 rodando · 1 esperando'
    const concluido = 'done,running,running,waiting'
    await esperarLote(concluido, resumo, 'ao marcar concluída')
    await exigirClique(page, painel, /^Fechar painel/, 'Fechar o Orquestrador')
    await page.locator(painel).waitFor({ state: 'hidden', timeout: TIMEOUT_MS })
    await abrirFerramenta(page, 'Orquestrador', 'orchestrator')
    await esperarLote(concluido, resumo, 'ao reabrir o painel')
    await page.reload()
    await page.waitForSelector('.felixo-zoom-pill', { timeout: 60_000 })
    await abrirFerramenta(page, 'Orquestrador', 'orchestrator')
    const recarregado = await esperarLote(concluido, resumo, 'ao recarregar o canvas')
    if (recarregado.tasks[0].manual !== true) falhar('a marca "concluída" à mão se perdeu ao recarregar', recarregado.tasks[0])

    await exigirClique(page, painel, /^Abrir e começar as que esperam de /, 'Abrir as que esperam quando houver vaga')
    const fila = await esperarLote('done,running,running,running', '1 de 4 concluídas · 3 rodando', 'com a fila ligada')
    if (fila.tasks[3].openedByQueue !== true) falhar('a task que esperava não foi aberta pela fila', fila.tasks[3])
  } finally {
    await page.evaluate((o) => window.felixo.settings.saveOrchestrator(o), original).catch(() => {})
  }
}

/**
 * Presets de agente, o que o check de criar/duplicar/excluir não alcança: Editar (o nome novo é gravado), Exportar (o arquivo
 * .fxpreset sai no caminho combinado da automação) e Importar (o arquivo exportado, depois de excluir o original, recria o preset).
 * .fxpreset sai no caminho combinado da automação) e Importar (o arquivo exportado, depois de excluir o original, recria o preset).
 * Os presets do teste são removidos no fim.
 */
async function checarPresetsEditarExportarImportar(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Presets de agente', 'agent-presets')
  const painel = '[data-felixo-canvas-panel="agent-presets"]'
  const base = `Preset editável ${Date.now() % 100000}`
  const editado = `${base} editado`
  const gravados = () => page.evaluate(async (n) => ((await window.felixo.agentPresets.list()).presets ?? []).filter((p) => p.name.startsWith(n)), base)
  const arquivo = arquivoDeExportacao()
  const aceitar = (dialogo) => void dialogo.accept().catch(() => {})
  page.on('dialog', aceitar)
  const acaoDaLinha = (nome, rotulo) => page.evaluate(([sel, n, r]) => {
    const linha = [...document.querySelectorAll(`${sel} li, ${sel} [role="listitem"]`)].find((el) => (el.textContent ?? '').includes(n))
    const botao = [...(linha?.querySelectorAll('button') ?? [])].find((b) => new RegExp(r).test((b.getAttribute('aria-label') || b.title || b.textContent || '').trim()))
    botao?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    return Boolean(botao)
  }, [painel, nome, rotulo])
  try {
    await exigirClique(page, painel, /^Novo preset$/, 'Novo preset')
    await preencher(page, await marcarCampoPorRotulo(page, painel, 'Nome'), base)
    await exigirClique(page, painel, /^Salvar$/, 'Salvar preset')
    for (let k = 0; k < 30 && (await gravados()).length === 0; k += 1) await page.waitForTimeout(150)
    if ((await gravados()).length !== 1) falhar('o preset de partida não foi gravado', await gravados())

    // Editar: o nome novo substitui o antigo (a mesma linha gravada, sem criar outra).
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, base], 'o preset não entrou na lista')
    if (!(await acaoDaLinha(base, '^Editar')) ) falhar('a linha do preset não tem o botão Editar')
    await preencher(page, await marcarCampoPorRotulo(page, painel, 'Nome'), editado)
    await exigirClique(page, painel, /^Salvar$/, 'Salvar a edição')
    for (let k = 0; k < 30 && !(await gravados()).some((p) => p.name === editado); k += 1) await page.waitForTimeout(150)
    const aposEdicao = await gravados()
    if (aposEdicao.length !== 1 || aposEdicao[0].name !== editado) falhar('Editar não trocou o nome do preset gravado', aposEdicao.map((p) => p.name))

    // Exportar: o arquivo sai no caminho combinado, com o preset editado dentro.
    removeTreeSync(arquivo)
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, editado], 'o preset editado não apareceu na lista')
    if (!(await acaoDaLinha(editado, 'Exportar'))) falhar('a linha do preset não tem o botão Exportar')
    for (let k = 0; k < 80 && !fs.existsSync(arquivo); k += 1) await page.waitForTimeout(100)
    if (!fs.existsSync(arquivo)) falhar('Exportar não gravou o arquivo do preset', arquivo)
    // O arquivo pode existir antes de a escrita terminar: lê de novo por um instante.
    for (let k = 0; k < 30 && !fs.readFileSync(arquivo, 'utf8').includes(editado); k += 1) await page.waitForTimeout(100)
    if (!fs.readFileSync(arquivo, 'utf8').includes(editado)) falhar('o arquivo exportado não traz o preset editado', fs.readFileSync(arquivo, 'utf8').slice(0, 200))

    // Importar: com o original excluído, o arquivo recria o preset.
    if (!(await acaoDaLinha(editado, 'Excluir|Remover'))) falhar('a linha do preset não tem o botão Excluir')
    for (let k = 0; k < 30 && (await gravados()).length !== 0; k += 1) await page.waitForTimeout(150)
    if ((await gravados()).length !== 0) falhar('Excluir não apagou o preset antes da importação')
    await page.locator('input[aria-label="Importar preset ou módulo"]').setInputFiles(arquivo)
    for (let k = 0; k < 40 && (await gravados()).length === 0; k += 1) await page.waitForTimeout(150)
    if ((await gravados()).length !== 1) falhar('Importar não recriou o preset exportado', await gravados())
  } finally {
    page.off('dialog', aceitar)
    await page.evaluate(async (n) => {
      for (const p of ((await window.felixo.agentPresets.list()).presets ?? []).filter((x) => x.name.startsWith(n))) await window.felixo.agentPresets.delete(p.id)
    }, base).catch(() => {})
  }
}

/**
 * Configurações, o que o check das instruções de arquivo não alcança: o Tema (cartões que gravam a preferência local) e o padrão de
 * qualidade (interruptor "Sempre lembrar o agente…" e o texto editado, salvo e gravado no main). O tema e o padrão originais voltam
 * ao fim.
 */
async function checarTemaEPadraoDeQualidade(page) {
  await prepararJanela(page)
  const chaveDoTema = 'felixo-ai-core.theme'
  const lerTema = () => page.evaluate((k) => window.localStorage.getItem(k), chaveDoTema)
  const lerPadrao = () => page.evaluate(async () => (await window.felixo.canvas.getQualityStandard()) ?? null)
  const temaOriginal = await lerTema()
  const padraoOriginal = await lerPadrao()
  try {
    // Tema (tópico Aparência): "Claro" grava a preferência e o documento passa a usá-la; "Sistema" também fica gravado.
    await abrirConfiguracoes(page, 'Aparência')
    await escolherTema(page, /^Claro/)
    for (let k = 0; k < 30 && (await lerTema()) !== 'light'; k += 1) await page.waitForTimeout(100)
    if ((await lerTema()) !== 'light') falhar('o tema Claro não ficou gravado', await lerTema())
    await escolherTema(page, /^Sistema/)
    for (let k = 0; k < 30 && (await lerTema()) !== 'system'; k += 1) await page.waitForTimeout(100)
    if ((await lerTema()) !== 'system') falhar('o tema Sistema não ficou gravado', await lerTema())

    // Padrão de qualidade (tópico Agentes): o interruptor e o texto editados são gravados juntos pelo Salvar.
    const secao = `${await irParaTopicoDeConfiguracoes(page, 'Agentes')} [data-settings-id="padrao-de-qualidade"]`
    const interruptor = `${secao} [role="switch"][aria-label="Sempre lembrar o agente do padrão de qualidade"]`
    await esperar(page, (sel) => document.querySelector(sel) !== null, interruptor, 'o interruptor do padrão de qualidade não apareceu')
    await page.waitForTimeout(600) // os campos preenchem depois da leitura do main
    const enabledAntes = Boolean(padraoOriginal?.enabled)
    await clicarSeletor(page, interruptor, 'interruptor do padrão de qualidade')
    let padrao
    const texto = 'padrão de qualidade do smoke'
    await preencher(page, `${secao} textarea`, texto)
    await exigirClique(page, secao, /^Salvar$/, 'Salvar o padrão de qualidade')
    padrao = await lerPadrao()
    for (let k = 0; k < 30 && !String(padrao?.prompt ?? '').includes(texto); k += 1) {
      await page.waitForTimeout(100)
      padrao = await lerPadrao()
    }
    if (!String(padrao?.prompt ?? '').includes(texto)) falhar('o texto do padrão de qualidade não ficou gravado no main', padrao)
    if (Boolean(padrao?.enabled) === enabledAntes) falhar('o interruptor do padrão de qualidade não mudou o valor gravado pelo Salvar', padrao)
  } finally {
    await page.evaluate(([k, v]) => { try { v === null ? window.localStorage.removeItem(k) : window.localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }, [chaveDoTema, temaOriginal]).catch(() => {})
    if (padraoOriginal) await page.evaluate((p) => window.felixo.canvas.setQualityStandard({ prompt: p.prompt ?? '', enabled: Boolean(p.enabled) }), padraoOriginal).catch(() => {})
  }
}

/**
 * Mexer nas Configurações não recarrega a janela nem encerra terminal: muda o tema, liga e desliga o Modo Performance,
 * grava e remove um atalho e fecha o diálogo. O documento tem de ser o mesmo (`performance.timeOrigin` e uma marca em
 * `window`) e o terminal aberto antes tem de continuar recebendo o que se escreve nele.
 */
async function checarConfiguracoesNaoRecarregam(page) {
  await prepararJanela(page)
  const chaveDoTema = 'felixo-ai-core.theme'
  const temaOriginal = await page.evaluate((k) => window.localStorage.getItem(k), chaveDoTema)
  const sessionId = `smoke-configuracoes-${Date.now()}`
  const aberto = await page.evaluate((id) => window.felixo.pty.spawn({ sessionId: id, cols: 80, rows: 24 }), sessionId)
  if (!aberto?.ok) falhar('não foi possível abrir o terminal de fixture', aberto)
  const origem = await page.evaluate(() => { window.__felixoSemRecarga = true; return performance.timeOrigin })
  try {
    await abrirConfiguracoes(page, 'Aparência')
    await escolherTema(page, /^Claro/)
    await escolherTema(page, /^Escuro/)

    const modo = `${await irParaTopicoDeConfiguracoes(page, 'Desempenho')} [data-settings-id="modo-performance"] [role="switch"]`
    const ligado = () => page.evaluate((sel) => document.querySelector(sel)?.getAttribute('aria-checked'), modo)
    await esperar(page, (sel) => document.querySelector(sel) !== null, modo, 'o interruptor do Modo Performance não apareceu')
    const modoAntes = await ligado()
    await clicarSeletor(page, modo, 'trocar o Modo Performance')
    await esperar(page, ([sel, antes]) => document.querySelector(sel)?.getAttribute('aria-checked') !== antes, [modo, modoAntes], 'o Modo Performance não mudou')
    await clicarSeletor(page, modo, 'voltar o Modo Performance')
    await esperar(page, ([sel, antes]) => document.querySelector(sel)?.getAttribute('aria-checked') === antes, [modo, modoAntes], 'o Modo Performance não voltou')

    const atalhos = await irParaTopicoDeConfiguracoes(page, 'Atalhos')
    const remover = `${atalhos} button[aria-label="Remover o atalho de Enquadrar"]`
    await clicarSeletor(page, `${atalhos} button[aria-label="Atalho de Enquadrar"]`, 'gravar um atalho')
    await page.keyboard.press('Control+Alt+9')
    await clicarSeletor(page, remover, 'remover o atalho gravado')

    await page.keyboard.press('Escape')
    await page.locator(DIALOGO_DE_CONFIGURACOES).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
    // Uma recarga disparada ao fechar ainda não aconteceu neste instante: sem a folga o check passava com ela.
    await page.waitForTimeout(2000)

    const depois = await page.evaluate(() => ({ origem: performance.timeOrigin, marca: window.__felixoSemRecarga === true }))
    if (depois.origem !== origem || !depois.marca) falhar('mexer nas Configurações recarregou a janela', { origem, depois })
    const escrita = await page.evaluate((id) => window.felixo.pty.write({ sessionId: id, data: '\r' }), sessionId)
    if (!escrita?.delivered) falhar('o terminal aberto antes das Configurações não continuou vivo', escrita)
  } finally {
    await page.evaluate((id) => window.felixo.pty.kill({ sessionId: id }), sessionId).catch(() => {})
    await page.evaluate(([k, v]) => { try { v === null ? window.localStorage.removeItem(k) : window.localStorage.setItem(k, v) } catch { /* sem armazenamento */ } }, [chaveDoTema, temaOriginal]).catch(() => {})
  }
}

/**
 * Prompts em .md, ida e volta: exporta um ("Salvar como") e vários (escolher pasta; os diálogos nativos são os da automação),
 * edita os arquivos e traz de volta por "Importar .md" e "Importar pasta". A prévia não grava nada antes de confirmar; o mesmo
 * arquivo sem mudança não duplica; Pular, Manter os dois e Sobrescrever fazem o que dizem; o inválido aparece com o motivo.
 */
async function checarPromptsEmMarkdown(page) {
  await prepararJanela(page)
  const painel = '[data-felixo-canvas-panel="prompts"]'
  const previa = `${painel} section[aria-label="Prévia da importação de prompts"]`
  const marca = Date.now() % 100000
  const nome = `WORKFLOW ATUALIZADO 3.0 md ${marca}`
  const outro = `Outro prompt md ${marca}`
  const texto = `# Ciclo: ação e coração\n\n1. Ler "antes" de escrever.\n---\n\n\`\`\`bash\necho "---"\n\`\`\`\n\n${'linha longa. '.repeat(400)}fim`
  const pasta = apagarAoSair(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-prompts-md-')))
  // O "escolher pasta" da automação aponta o repositório de fixture: os .md exportados saem de lá no fim.
  const destino = criarRepositorioDeFixture()
  const arquivoUnico = arquivoDeExportacao()
  const listarMd = () => fs.readdirSync(destino).filter((n) => n.endsWith('.md'))
  const jaHavia = new Set(listarMd())
  const meus = () => page.evaluate(async (m) => ((await window.felixo.automations.list()).automations ?? []).filter((a) => a.name.includes(m)), String(marca))
  const esperarMeus = async (predicado, mensagem) => {
    let lista = []
    for (let k = 0; k < 60; k += 1) {
      lista = await meus()
      if (predicado(lista)) return lista
      await page.waitForTimeout(150)
    }
    return falhar(mensagem, lista.map((a) => a.name))
  }
  const previaDiz = (trecho, mensagem) =>
    esperar(page, ([sel, t]) => (document.querySelector(sel)?.textContent ?? '').includes(t), [previa, trecho], mensagem)
  const escolher = async (arquivo, acao) => {
    await exigirClique(page, previa, new RegExp(`^O que fazer com ${arquivo.replace(/[.]/g, '[.]')}$`), `ação de ${arquivo}`)
    await exigirClique(page, '[role="listbox"]', new RegExp(`^${acao}$`), acao)
  }
  const importar = (arquivo) => page.locator('input[aria-label="Importar prompts de arquivos .md"]').setInputFiles(arquivo)
  const semPrevia = () => esperar(page, (sel) => !document.querySelector(sel), previa, 'a prévia não fechou')
  const gravarMd = (arquivo, conteudo) => {
    const caminho = path.join(pasta, arquivo)
    fs.mkdirSync(path.dirname(caminho), { recursive: true })
    fs.writeFileSync(caminho, conteudo, 'utf8')
    return caminho
  }

  try {
    await page.evaluate(async (itens) => {
      const agora = new Date().toISOString()
      for (const item of itens) await window.felixo.automations.save({ ...item, scope: 'notion', createdAt: agora, updatedAt: agora })
    }, [
      { id: `automation-md-a-${marca}`, name: nome, description: 'Contrato com "aspas"', prompt: texto },
      { id: `automation-md-b-${marca}`, name: outro, description: '', prompt: 'segundo texto' },
    ])
    await abrirFerramenta(page, 'Prompts', 'prompts')
    const marcar = (n) => page.locator(`${painel} input[aria-label="Selecionar ${n}"]`).dispatchEvent('click')

    removeTreeSync(arquivoUnico)
    await marcar(nome)
    await exigirClique(page, painel, /^Exportar 1$/, 'Exportar 1')
    await esperar(page, (sel) => /exportado\./.test(document.querySelector(sel)?.textContent ?? ''), painel, 'exportar um prompt não avisou')
    const exportado = fs.readFileSync(arquivoUnico, 'utf8')
    if (!exportado.startsWith('---\n') || !exportado.includes(`name: "${nome}"`) || !exportado.endsWith(`${texto}\n`)) falhar('o .md exportado não traz o cabeçalho e o texto intacto', exportado.slice(0, 300))

    await marcar(outro)
    await exigirClique(page, painel, /^Exportar 2$/, 'Exportar 2')
    await esperar(page, (sel) => /2 prompts exportados/.test(document.querySelector(sel)?.textContent ?? ''), painel, 'exportar vários não avisou')
    const novos = listarMd().filter((n) => !jaHavia.has(n))
    const conteudos = novos.map((n) => fs.readFileSync(path.join(destino, n), 'utf8'))
    if (novos.length !== 2 || ![nome, outro].every((n) => conteudos.some((c) => c.includes(`name: "${n}"`)))) falhar('exportar vários não gravou um .md por prompt', novos)

    // O arquivo como saiu: já existe, igual; nada a gravar.
    await importar(gravarMd('workflow.md', exportado))
    await previaDiz('já existe, igual', 'o arquivo sem mudança não apareceu como igual')
    await previaDiz('Nada a importar', 'o arquivo sem mudança ofereceu gravar')
    // Texto presente não basta: o seletor de ação já espremeu o nome até uma letra por linha.
    const larguraDoNome = await page.evaluate((sel) => document.querySelector(`${sel} li span`).getBoundingClientRect().width, previa)
    if (larguraDoNome < 120) falhar('a prévia espremeu o nome do prompt', { largura: larguraDoNome })
    await exigirClique(page, previa, /^Cancelar$/, 'Cancelar a prévia')
    await semPrevia()

    const editado = gravarMd('workflow.md', `${exportado}linha editada à mão\n`)
    await importar(editado)
    await previaDiz('já existe, com mudanças', 'o arquivo editado não apareceu como mudado')
    if ((await meus()).some((a) => a.prompt.includes('editada'))) falhar('a prévia gravou antes de confirmar')
    await escolher('workflow.md', 'Pular')
    await previaDiz('Nada a importar', 'Pular ainda ofereceu gravar')
    await exigirClique(page, previa, /^Cancelar$/, 'Cancelar a prévia')
    await semPrevia()

    await importar(editado)
    await previaDiz('já existe, com mudanças', 'a segunda prévia não abriu')
    await escolher('workflow.md', 'Manter os dois')
    await exigirClique(page, previa, /^Importar 1$/, 'Manter os dois')
    let lista = await esperarMeus((l) => l.some((a) => a.name === `${nome} (importado)`), 'Manter os dois não criou a cópia')
    if (lista.length !== 3 || lista.find((a) => a.name === nome).prompt !== texto) falhar('Manter os dois mexeu no original', lista.map((a) => a.name))

    await importar(editado)
    await previaDiz('já existe, com mudanças', 'a terceira prévia não abriu')
    await exigirClique(page, previa, /^Importar 1$/, 'Sobrescrever')
    lista = await esperarMeus((l) => l.some((a) => a.name === nome && a.prompt.includes('linha editada')), 'Sobrescrever não atualizou o prompt')
    if (lista.length !== 3 || lista.filter((a) => a.name === nome).length !== 1) falhar('Sobrescrever duplicou', lista.map((a) => a.name))

    // Pasta: um mudado (pulado), um novo sem cabeçalho, um com tópico inexistente e um arquivo que não é .md.
    gravarMd('lote/mudado.md', `${conteudos.find((c) => c.includes(`name: "${outro}"`))}mudou na pasta\n`)
    gravarMd(`lote/novo-${marca}.md`, 'texto solto, sem cabeçalho')
    gravarMd('lote/invalido.md', '---\nname: "Ruim"\nscope: inexistente\n---\n\ntexto')
    gravarMd('lote/leia.txt', 'não é prompt')
    await page.locator('input[aria-label="Importar prompts de uma pasta"]').setInputFiles(path.join(pasta, 'lote'))
    await previaDiz('3 arquivos lidos', 'a pasta não trouxe os três .md')
    await previaDiz('Tópico "inexistente" não existe', 'o inválido não mostrou o motivo')
    await escolher('mudado.md', 'Pular')
    await exigirClique(page, previa, /^Importar 1$/, 'Importar a pasta')
    lista = await esperarMeus((l) => l.some((a) => a.name === `novo-${marca}`), 'o arquivo novo da pasta não entrou')
    if (lista.length !== 4 || lista.find((a) => a.name === outro).prompt !== 'segundo texto') falhar('a importação da pasta gravou o que devia pular', lista.map((a) => a.name))
  } finally {
    for (const n of listarMd().filter((x) => !jaHavia.has(x))) removeTreeSync(path.join(destino, n))
    await page.evaluate(async (m) => {
      for (const a of ((await window.felixo.automations.list()).automations ?? []).filter((x) => x.name.includes(m))) await window.felixo.automations.delete(a.id)
    }, String(marca)).catch(() => {})
  }
}

/**
 * Prompt criado à mão, editado pela linha: o texto digitado é gravado sozinho (autosave), a troca de escopo é gravada e o botão
 * Remover da linha apaga o prompt no main. O prompt é criado pelo painel e removido no fim.
 */
async function checarPromptEditadoNaLinha(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Prompts', 'prompts')
  const painel = '[data-felixo-canvas-panel="prompts"]'
  const nome = `Prompt da linha ${Date.now() % 100000}`
  const gravados = () => page.evaluate(async (alvo) => ((await window.felixo.automations.list()).automations ?? []).filter((a) => a.name === alvo), nome)
  const esperarGravado = async (predicado, mensagem) => {
    let lista = []
    for (let k = 0; k < 40; k += 1) {
      lista = await gravados()
      if (predicado(lista)) return lista
      await page.waitForTimeout(150)
    }
    return falhar(mensagem, lista)
  }
  const aceitar = (dialogo) => void dialogo.accept().catch(() => {})
  page.on('dialog', aceitar)
  try {
    await exigirClique(page, painel, /^Novo prompt$/, 'Novo prompt')
    await preencher(page, `${painel} input[placeholder="Nome do prompt"]`, nome)
    await preencher(page, `${painel} textarea[placeholder="Texto do prompt…"]`, 'texto inicial da linha')
    await exigirClique(page, painel, /^Criar prompt$/, 'Criar prompt')
    await esperarGravado((l) => l.length === 1, 'o prompt criado não foi gravado')

    // Edição inline: o texto da linha é gravado sozinho.
    await preencher(page, `${painel} input[placeholder^="Filtrar"]`, nome)
    await esperar(page, (sel) => document.querySelector(`${sel} li textarea[placeholder="Texto do prompt…"]`) !== null, painel, 'a linha do prompt não mostrou o texto editável')
    await preencher(page, `${painel} li textarea[placeholder="Texto do prompt…"]`, 'texto editado na linha')
    await esperarGravado((l) => l[0]?.prompt === 'texto editado na linha', 'a edição inline não foi gravada (autosave)')

    // Troca de escopo: escolhe um escopo diferente do atual.
    const escopoAntes = (await gravados())[0].scope
    const seletor = '[role="combobox"][aria-label="Escopo do prompt"]'
    await clicarSeletor(page, `${painel} li ${seletor}`, 'Escopo do prompt (linha)')
    const opcoes = await page.evaluate(() => [...document.querySelectorAll('[role="option"]')].map((o) => (o.textContent ?? '').trim()))
    const outra = await page.evaluate((atual) => {
      const opcao = [...document.querySelectorAll('[role="option"]')].find((o) => o.getAttribute('aria-selected') !== 'true')
      const texto = (opcao?.textContent ?? '').trim()
      opcao?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return texto
    }, escopoAntes)
    if (!outra) falhar('o menu de escopo não ofereceu outra opção', opcoes)
    await esperarGravado((l) => l[0]?.scope !== escopoAntes, 'a troca de escopo não foi gravada')

    // Remover pela linha.
    await exigirClique(page, painel, /^Remover prompt$/, 'Remover prompt (linha)')
    await esperarGravado((l) => l.length === 0, 'Remover pela linha não apagou o prompt no main')
  } finally {
    page.off('dialog', aceitar)
    await page.evaluate(async (n) => {
      for (const a of ((await window.felixo.automations.list()).automations ?? []).filter((x) => x.name === n)) await window.felixo.automations.delete(a.id)
    }, nome).catch(() => {})
  }
}

/**
 * Escopo amplo do Fetch All: sem raízes configuradas, o painel oferece varrer todos os discos locais só depois de uma confirmação;
 * "Confirmar escopo amplo" registra a confirmação nesta sessão. A varredura em si não roda (varreria os discos da máquina). As raízes
 * originais voltam ao fim.
 */
async function checarEscopoAmploDoFetchAll(page) {
  await prepararJanela(page)
  const lerConfiguracao = () => page.evaluate(async () => { const r = await window.felixo.fetchAll.getSettings(); return r?.settings ?? r })
  const original = await lerConfiguracao()
  const painel = '[data-felixo-canvas-panel="fetch-all"]'
  try {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), { ...original, scanRoots: [] })
    await abrirFerramenta(page, 'Fetch All', 'fetch-all')
    await esperar(page, (sel) => /Confirmar escopo amplo e habilitar varredura/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'sem raízes, o painel não ofereceu o escopo amplo')
    if (/Escopo amplo confirmado nesta sessão/.test(await textoDoPainel(page, painel))) falhar('o escopo amplo já aparecia confirmado antes do clique')
    await exigirClique(page, painel, /^Confirmar escopo amplo e habilitar varredura$/, 'Confirmar escopo amplo')
    await esperar(page, (sel) => /Escopo amplo confirmado nesta sessão/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'a confirmação do escopo amplo não foi registrada')
  } finally {
    await page.evaluate((c) => window.felixo.fetchAll.saveSettings(c), original).catch(() => {})
  }
}

/**
 * Source Control, diff grande: um arquivo com milhares de linhas alteradas abre no leitor de diff sem travar a janela. O leitor
 * não virtualiza (uma tabela inteira, até 1 MB): o teste mede que a última linha aparece dentro do prazo e que o painel segue
 * respondendo (Fechar o diff). O repositório volta ao estado de partida no fim.
 */
async function checarDiffGrandeDoGit(page) {
  const dir = criarRepositorioDeFixture()
  const nome = path.basename(dir)
  restaurarFixture(dir)
  const linhas = Array.from({ length: 6000 }, (_, i) => `linha numero ${i + 1} do arquivo grande do smoke`)
  fs.writeFileSync(path.join(dir, 'b.txt'), `${linhas.join('\n')}\n`)
  try {
    await prepararJanela(page)
    await garantirProjetoDeFixture(page)
    await abrirFerramenta(page, 'Source Control', 'git')
    const painel = '[data-felixo-canvas-panel="git"]'
    await exigirClique(page, painel, /^Repositório$/, 'seletor de repositório')
    await exigirClique(page, 'body', new RegExp(nome), 'opção do repositório')
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n) && /Alterações/i.test(document.querySelector(sel)?.innerText ?? ''), [painel, nome], 'o painel não carregou o repositório escolhido')
    await esperar(page, (sel) => /b\.txt/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o arquivo grande não apareceu nas alterações')
    // Com outro arquivo no leitor, o clique no grande mede a leitura dele do zero.
    await exigirClique(page, painel, /^src\/a\.txt$/, 'abrir outro arquivo antes')
    await esperar(page, (sel) => /mudou/.test(document.querySelector(`${sel} .felixo-scm-diff`)?.innerText ?? ''), painel, 'o outro arquivo não abriu')
    const inicio = Date.now()
    await exigirClique(page, painel, /^b\.txt$/, 'abrir o arquivo grande')
    const abriu = await page.waitForFunction((sel) => (document.querySelector(sel)?.innerText ?? '').includes('linha numero 6000 do arquivo grande do smoke'), painel, { timeout: 60_000, polling: POLLING_MS }).then(() => true, () => false)
    const gasto = Date.now() - inicio
    if (!abriu) falhar('o diff grande não mostrou a última linha em 60 s', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 300))
    console.log(`[canvas-smoke:paineis] checarDiffGrandeDoGit: 6000 linhas renderizadas em ${gasto} ms`)
    if (gasto > 30_000) falhar('o diff grande demorou demais para renderizar', { gastoMs: gasto })
    // A janela segue respondendo: um clique simples no painel é atendido.
    await exigirClique(page, painel, /^Alterações/, 'aba Alterações depois do diff grande')
  } finally {
    restaurarFixture(dir)
  }
}

/**
 * Ditado, motor e chave: escolher "Servidor local" troca o endereço sugerido e esconde o campo da chave; voltar para "Nuvem" traz o
 * campo de volta. Guardar uma chave de mentira termina com a confirmação (ou com o aviso de que o sistema não tem cofre, como num
 * runner Linux sem chaveiro) e, quando guardou, Remover a apaga (conferido no main). O botão do microfone não é clicado: no macOS ele
 * abre o pedido de permissão do sistema.
 */
async function checarMotorEChaveDoDitado(page) {
  await prepararJanela(page)
  // Tópico Voz; a busca parte da seção do ditado, não do diálogo inteiro. O motor grava ao trocar.
  const painel = `${await abrirConfiguracoes(page, 'Voz')} [data-settings-id="ditado"]`
  const lerDitado = () => page.evaluate(async () => (await window.felixo.speech.getConfig())?.config ?? null)
  const original = await lerDitado()
  if (!original) {
    console.log('[canvas-smoke:paineis] checarMotorEChaveDoDitado: configuração do ditado indisponível neste ambiente, motor e chave não verificados')
    return
  }
  const clicarMotor = (local) => page.evaluate(([sel, quer]) => {
    const radios = [...document.querySelectorAll(`${sel} input[type="radio"][name="dictation-engine"]`)]
    const alvo = radios[quer ? 1 : 0]
    alvo?.click()
    return Boolean(alvo)
  }, [painel, local])
  try {
    await esperar(page, (sel) => document.querySelector(`${sel} #dictation-url`) !== null, painel, 'a seção do ditado não carregou')
    await page.waitForTimeout(500)
    // Motor: servidor local esconde a chave e põe o endereço desta máquina; nuvem devolve o campo.
    if (!(await clicarMotor(true))) falhar('o botão do servidor local não foi encontrado')
    await esperar(page, (sel) => document.querySelector(`${sel} #dictation-key`) === null && /(localhost|127\.0\.0\.1)/.test(document.querySelector(`${sel} #dictation-url`)?.value ?? ''), painel, 'escolher o servidor local não escondeu a chave nem trouxe o endereço desta máquina')
    // O endereço e o Salvar ficam nas opções avançadas: o rádio grava sozinho.
    if (!/(localhost|127\.0\.0\.1)/.test((await lerDitado())?.baseUrl ?? '')) falhar('escolher o servidor local não gravou o endereço no main', await lerDitado())
    if (!(await clicarMotor(false))) falhar('o botão da nuvem não foi encontrado')
    await esperar(page, (sel) => document.querySelector(`${sel} #dictation-key`) !== null, painel, 'voltar para a nuvem não trouxe o campo da chave de volta')

    // Chave: guardar uma chave de mentira e removê-la (só se não havia chave de verdade).
    if (original.keyConfigured) {
      console.log('[canvas-smoke:paineis] checarMotorEChaveDoDitado: já há chave configurada neste perfil, guardar/remover não verificado')
      return
    }
    await preencher(page, `${painel} #dictation-key`, 'sk-chave-de-mentira-do-smoke')
    await exigirClique(page, painel, /^Guardar$/, 'Guardar a chave')
    const desfecho = await page.waitForFunction((sel) => {
      const texto = document.querySelector(sel)?.innerText ?? ''
      if (/Chave guardada com criptografia do sistema/.test(texto)) return 'guardada'
      // A falha usa o mesmo parágrafo de status, só que no tom de erro.
      return document.querySelector(`${sel} p[role="status"][data-tone="error"]`) ? 'falhou' : false
    }, painel, { timeout: TIMEOUT_MS, polling: POLLING_MS }).then((h) => h.jsonValue(), () => null)
    if (!desfecho) falhar('guardar a chave não terminou nem com a confirmação nem com um aviso', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 300))
    if (desfecho === 'guardada') {
      if (!(await lerDitado())?.keyConfigured) falhar('a tela confirmou a chave, mas o main diz que ela não está configurada')
      await exigirClique(page, painel, /^Remover$/, 'Remover a chave')
      for (let k = 0; k < 30 && (await lerDitado())?.keyConfigured; k += 1) await page.waitForTimeout(100)
      if ((await lerDitado())?.keyConfigured) falhar('Remover não apagou a chave no main')
    }
  } finally {
    await page.evaluate(() => window.felixo.speech.clearKey()).catch(() => {})
    await page.evaluate((c) => window.felixo.speech.saveConfig({ baseUrl: c.baseUrl, model: c.model, language: c.language }), original).catch(() => {})
  }
}

/** Notas: criar blocos (nota e desenho), criar, editar e remover uma nota salva. */
async function checarNotas(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Notas', 'notes')
  const painel = '[data-felixo-canvas-panel="notes"]'
  const antes = await totalDeBlocos(page)
  await exigirClique(page, painel, /^Nova nota$/, 'Nova nota (bloco)')
  await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 1, antes, 'Nova nota não criou o bloco')
  await exigirClique(page, painel, /^Novo desenho$/, 'Novo desenho')
  await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 2, antes, 'Novo desenho não criou o bloco')

  // Nota salva: criar, editar (autosave com debounce) e remover.
  const salvas = () => page.evaluate(async () => ((await window.felixo.notes.list()).notes ?? []).filter((n) => n.title.startsWith('Nota do smoke') || n.title === 'Nova nota').map((n) => ({ id: n.id, title: n.title, content: n.content })))
  await exigirClique(page, painel, /^Nova$/, 'Nova (nota salva)')
  await esperar(page, () => document.querySelectorAll('[data-felixo-canvas-panel="notes"] textarea[placeholder="Conteúdo…"]').length > 0, null, 'a nota salva não apareceu no painel')
  await preencher(page, `${painel} textarea[placeholder="Conteúdo…"]`, 'conteúdo digitado no smoke')
  let gravadas = []
  for (let k = 0; k < 40; k += 1) {
    gravadas = await salvas()
    if (gravadas.some((n) => n.content === 'conteúdo digitado no smoke')) break
    await page.waitForTimeout(150)
  }
  if (!gravadas.some((n) => n.content === 'conteúdo digitado no smoke')) falhar('a edição da nota salva não foi gravada (autosave)', gravadas)
  await exigirClique(page, painel, /^Remover nota$/, 'Remover nota')
  await esperar(page, () => document.querySelectorAll('[data-felixo-canvas-panel="notes"] textarea[placeholder="Conteúdo…"]').length === 0, null, 'Remover nota não tirou a nota da lista')
  if ((await salvas()).some((n) => n.content === 'conteúdo digitado no smoke')) falhar('Remover nota não apagou a nota gravada')
}

// ---------------------------------------------------------------------------
// Prompts, Skills e Presets de agente
// ---------------------------------------------------------------------------

/** O campo ligado a um `<label>` pelo texto (nome visível), para formulários sem aria-label. */
async function marcarCampoPorRotulo(page, painel, rotulo) {
  const marca = `smk-${Math.random().toString(36).slice(2, 8)}`
  const ok = await page.evaluate(
    ([sel, texto, id]) => {
      const rotuloEl = [...document.querySelectorAll(`${sel} label`)].find((l) => (l.textContent ?? '').trim().startsWith(texto))
      const campo = rotuloEl?.htmlFor ? document.getElementById(rotuloEl.htmlFor) : rotuloEl?.querySelector('input,textarea,select')
      if (!campo) return false
      campo.setAttribute('data-smk', id)
      return true
    },
    [painel, rotulo, marca],
  )
  if (!ok) falhar('campo por rótulo não encontrado', { painel, rotulo })
  return `${painel} [data-smk="${marca}"]`
}

/** Prompts: criar um prompt próprio (gravado) e isolar o catálogo pelo filtro. */
async function checarPrompts(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Prompts', 'prompts')
  const painel = '[data-felixo-canvas-panel="prompts"]'
  const nome = `Prompt do smoke ${Date.now() % 100000}`
  const gravados = (n) => page.evaluate(async (alvo) => ((await window.felixo.automations.list()).automations ?? []).filter((a) => a.name === alvo), n)
  const esperarGravado = async (n, predicado, mensagem) => {
    let lista = []
    for (let k = 0; k < 40; k += 1) {
      lista = await gravados(n)
      if (predicado(lista)) return lista
      await page.waitForTimeout(150)
    }
    return falhar(mensagem, lista)
  }
  await exigirClique(page, painel, /^Novo prompt$/, 'Novo prompt')
  await preencher(page, `${painel} input[placeholder="Nome do prompt"]`, nome)
  await preencher(page, `${painel} textarea[placeholder="Texto do prompt…"]`, 'texto do prompt do smoke')
  await exigirClique(page, painel, /^Criar prompt$/, 'Criar prompt')
  await esperarGravado(nome, (l) => l.length === 1, 'o prompt criado não foi gravado')
  // O filtro isola o prompt criado e esconde o catálogo.
  await preencher(page, `${painel} input[placeholder^="Filtrar"]`, nome)
  await esperar(page, (sel) => !/Revisar codigo/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'o filtro não escondeu o catálogo')
  await preencher(page, `${painel} input[placeholder^="Filtrar"]`, '')
  await esperar(page, (sel) => /Revisar codigo/.test(document.querySelector(sel)?.innerText ?? ''), painel, 'limpar o filtro não trouxe o catálogo de volta')

  // Limpeza do que a rodada criou (a remoção pela interface é da linha do prompt, que só existe com o grupo aberto).
  await page.evaluate(async (n) => {
    for (const a of ((await window.felixo.automations.list()).automations ?? []).filter((x) => x.name === n)) await window.felixo.automations.delete(a.id)
  }, nome)
}

/**
 * Detalhe do preset de prompt: "Ver" abre o texto completo, a edição vira rascunho (Cancelar/Salvar só aparecem sujos), Salvar grava
 * uma versão personalizada no main, "Restaurar padrão" a descarta e "Voltar à lista" devolve a lista. A edição criada é removida no fim.
 */
async function checarDetalheDoPrompt(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Prompts', 'prompts')
  const painelLista = '[data-felixo-canvas-panel="prompts"]'
  const painel = '[data-felixo-canvas-panel="prompt-detail"]'
  const preset = 'Revisar codigo'
  const gravados = () => page.evaluate(async (alvo) => ((await window.felixo.automations.list()).automations ?? []).filter((a) => a.name === alvo), preset)
  const limpar = () =>
    page.evaluate(async (alvo) => {
      for (const a of ((await window.felixo.automations.list()).automations ?? []).filter((x) => x.name === alvo)) await window.felixo.automations.delete(a.id)
    }, preset)
  const textoDoDetalhe = () => page.evaluate((sel) => document.querySelector(`${sel} textarea`)?.value ?? null, painel)
  const temBotao = (rotulo) => page.evaluate(([sel, r]) => [...document.querySelectorAll(`${sel} button`)].some((b) => new RegExp(r).test((b.textContent ?? '').trim())), [painel, rotulo])
  await limpar()
  try {
    await preencher(page, `${painelLista} input[placeholder^="Filtrar"]`, preset)
    await exigirClique(page, painelLista, /^Ver$/, 'Ver (detalhe do preset)')
    const abriu = await page.waitForFunction((sel) => (document.querySelector(`${sel} textarea`)?.value ?? '').length > 0, painel, { timeout: TIMEOUT_MS, polling: POLLING_MS }).then(() => true, () => false)
    if (!abriu) falhar('o detalhe não mostrou o texto do preset', (await textoDoPainel(page, painel)).replace(/\s+/g, ' ').slice(0, 400))
    const original = await textoDoDetalhe()
    if ((await temBotao('^(Salvar|Cancelar)$'))) falhar('Salvar/Cancelar apareceram sem edição')
    // Cancelar descarta o rascunho e nada é gravado.
    await preencher(page, `${painel} textarea`, 'rascunho descartado')
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Cancelar$/.test((b.textContent ?? '').trim())), painel, 'a edição não mostrou Cancelar')
    await exigirClique(page, painel, /^Cancelar$/, 'Cancelar (rascunho)')
    await esperar(page, ([sel, t]) => document.querySelector(`${sel} textarea`)?.value === t, [painel, original], 'Cancelar não devolveu o texto original')
    if ((await gravados()).length !== 0) falhar('Cancelar gravou o rascunho')
    // Salvar grava a versão personalizada.
    await preencher(page, `${painel} textarea`, 'texto salvo pelo detalhe')
    // Escopo: escolhe um escopo diferente do atual, e a versão salva o leva junto.
    const escopoAntes = (await page.evaluate((sel) => document.querySelector(`${sel} [role="combobox"][aria-label="Escopo"]`)?.textContent ?? '', painel)).trim()
    await clicarSeletor(page, `${painel} [role="combobox"][aria-label="Escopo"]`, 'Escopo (detalhe)')
    const escolhido = await page.evaluate(() => {
      const opcao = [...document.querySelectorAll('[role="option"]')].find((o) => o.getAttribute('aria-selected') !== 'true')
      opcao?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return (opcao?.textContent ?? '').trim()
    })
    if (!escolhido) falhar('o menu de escopo do detalhe não ofereceu outra opção')
    await exigirClique(page, painel, /^Salvar$/, 'Salvar (detalhe do preset)')
    let lista = await gravados()
    for (let k = 0; k < 40 && lista[0]?.prompt !== 'texto salvo pelo detalhe'; k += 1) {
      await page.waitForTimeout(150)
      lista = await gravados()
    }
    if (lista[0]?.prompt !== 'texto salvo pelo detalhe') falhar('Salvar não gravou o texto editado no main', lista)
    if (escolhido === escopoAntes || lista[0]?.scope === undefined) falhar('o escopo escolhido não difere do original ou não foi gravado', { escopoAntes, escolhido, gravado: lista[0]?.scope })
    // Inserir: sem terminal aberto o painel responde na própria tela (copiado ou aviso), depois que o "Salvo" some.
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Inserir$/.test((b.textContent ?? '').trim()) && !b.disabled), painel, 'o botão Inserir não voltou depois de salvar')
    await exigirClique(page, painel, /^Inserir$/, 'Inserir (detalhe)')
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} [role="status"], ${sel} [role="alert"]`)].some((p) => (p.textContent ?? '').trim().length > 0), painel, 'Inserir não mostrou o desfecho na tela')
    // Restaurar padrão descarta a versão personalizada e volta ao texto do preset.
    await exigirClique(page, painel, /Restaurar padrão/, 'Restaurar padrão')
    for (let k = 0; k < 40 && (await gravados()).length !== 0; k += 1) await page.waitForTimeout(150)
    if ((await gravados()).length !== 0) falhar('Restaurar padrão não removeu a versão personalizada do main')
    await exigirClique(page, painel, /Voltar à lista/, 'Voltar à lista')
    await esperar(page, (sel) => document.querySelector(sel) !== null, painelLista, 'Voltar à lista não trouxe a lista de volta')
  } finally {
    await limpar()
  }
}

/** Skills: criar uma skill própria (gravada), ocultar e restaurar uma da biblioteca, e remover a própria. */
async function checarSkills(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Skills', 'skills')
  const painel = '[data-felixo-canvas-panel="skills"]'
  const nome = `Skill do smoke ${Date.now() % 100000}`
  const proprias = () =>
    page.evaluate(async (n) => {
      const r = await window.felixo.canvas.getSkills()
      return (Array.isArray(r) ? r : (r?.skills ?? [])).filter((k) => k.name === n)
    }, nome)

  // Sobras de rodadas que falharam no meio: tira as skills próprias do smoke antes de começar.
  await page.evaluate(async () => {
    const r = await window.felixo.canvas.getSkills()
    const lista = Array.isArray(r) ? r : (r?.skills ?? [])
    if (lista.some((k) => /^Skill do smoke/.test(k.name))) await window.felixo.canvas.setSkills(lista.filter((k) => !/^Skill do smoke/.test(k.name)))
  })
  await page.reload()
  await page.waitForSelector('.felixo-zoom-pill', { timeout: TIMEOUT_MS * 3 })
  await abrirFerramenta(page, 'Skills', 'skills')
  await exigirClique(page, painel, /^Nova skill$/, 'Nova skill')
  await preencher(page, `${painel} input[placeholder="Nome"]`, nome)
  await preencher(page, `${painel} input[placeholder="Caminho do arquivo da skill"]`, path.join(os.tmpdir(), 'SKILL-smoke.md'))
  await exigirClique(page, painel, /^Salvar$/, 'Salvar skill')
  await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'a skill criada não entrou na lista')
  for (let k = 0; k < 30 && (await proprias()).length === 0; k += 1) await page.waitForTimeout(150)
  if ((await proprias()).length !== 1) falhar('a skill criada não foi gravada')

  // Ocultar uma skill da biblioteca e restaurá-la.
  const ocultas = () => page.evaluate((sel) => Number(/Ocultas \((\d+)\)/.exec(document.querySelector(sel)?.innerText ?? '')?.[1] ?? 0), painel)
  const antes = await ocultas()
  await exigirClique(page, painel, /^Não enviar a skill/, 'ocultar skill da biblioteca')
  await esperar(page, ([sel, n]) => Number(/Ocultas \((\d+)\)/.exec(document.querySelector(sel)?.innerText ?? '')?.[1] ?? 0) === n + 1, [painel, antes], 'ocultar não aumentou o contador de ocultas')
  await exigirClique(page, painel, /^Ocultas \(/, 'abrir as ocultas')
  await exigirClique(page, painel, /^(Restaurar|Voltar a enviar)/, 'restaurar a skill oculta')
  await esperar(page, ([sel, n]) => Number(/Ocultas \((\d+)\)/.exec(document.querySelector(sel)?.innerText ?? '')?.[1] ?? 0) === n, [painel, antes], 'restaurar não devolveu a skill')

  // Ativar a skill própria: o painel mostra o desfecho (enviada, copiada ou falha) na linha dela.
  const clicarNaLinha = (rotulo) =>
    page.evaluate(([sel, n, r]) => {
      const linha = [...document.querySelectorAll(`${sel} li`)].find((el) => (el.textContent ?? '').includes(n))
      const botao = linha && [...linha.querySelectorAll('button')].find((b) => new RegExp(r).test((b.getAttribute('aria-label') || b.title || b.textContent || '').trim()))
      botao?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      return Boolean(botao)
    }, [painel, nome, rotulo])
  if (!(await clicarNaLinha('^Ativar'))) falhar('o botão Ativar da skill própria não foi encontrado')
  await esperar(page, (sel) => document.querySelector(`${sel} [data-felixo-delivery-feedback]`) !== null, painel, 'Ativar não mostrou o desfecho da ativação na linha da skill')

  // Editar: a descrição nova é gravada na mesma skill.
  if (!(await clicarNaLinha('^Editar'))) falhar('o botão Editar da skill própria não foi encontrado')
  await preencher(page, `${painel} [placeholder="Descrição (opcional)"]`, 'descrição editada pelo smoke')
  await exigirClique(page, painel, /^Salvar$/, 'Salvar a edição da skill')
  for (let k = 0; k < 30 && (await proprias())[0]?.description !== 'descrição editada pelo smoke'; k += 1) await page.waitForTimeout(150)
  const editadas = await proprias()
  if (editadas.length !== 1 || editadas[0].description !== 'descrição editada pelo smoke') falhar('Editar não gravou a descrição nova na mesma skill', editadas)

  // Skills de terceiros: o caixa inverte a configuração gravada e é devolvido ao fim.
  const terceiros = () => page.evaluate(async () => { const r = await window.felixo.canvas.listAvailableSkills(); return (r?.communityEnabled ?? r?.catalog?.communityEnabled) })
  const terceirosAntes = await terceiros()
  const caixa = (sel) => `${sel} label input[type="checkbox"]`
  try {
    await page.evaluate((sel) => document.querySelector(sel)?.click(), caixa(painel))
    for (let k = 0; k < 30 && (await terceiros()) === terceirosAntes; k += 1) await page.waitForTimeout(150)
    if ((await terceiros()) === terceirosAntes) falhar('o caixa de skills de terceiros não mudou a configuração gravada', { antes: terceirosAntes, agora: await terceiros() })
  } finally {
    await page.evaluate((v) => window.felixo.canvas.setSkillsSettings({ communityEnabled: v }), terceirosAntes !== false).catch(() => {})
  }

  // Remover a skill própria.
  const removida = await page.evaluate(([sel, n]) => {
    const linha = [...document.querySelectorAll(`${sel} li`)].find((el) => (el.textContent ?? '').includes(n))
    const botao = linha && [...linha.querySelectorAll('button')].find((b) => /^Remover/.test((b.getAttribute('aria-label') || b.title || b.textContent || '').trim()))
    if (!botao) return false
    botao.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
    return true
  }, [painel, nome])
  if (!removida) falhar('o botão Remover da skill própria não foi encontrado na linha dela')
  for (let k = 0; k < 30 && (await proprias()).length !== 0; k += 1) await page.waitForTimeout(150)
  if ((await proprias()).length !== 0) falhar('Remover não apagou a skill gravada')
}

/** Presets de agente: criar, duplicar e excluir um preset próprio (gravados). */
async function checarPresetsDeAgente(page) {
  await prepararJanela(page)
  await abrirFerramenta(page, 'Presets de agente', 'agent-presets')
  const painel = '[data-felixo-canvas-panel="agent-presets"]'
  const nome = `Preset do smoke ${Date.now() % 100000}`
  const gravados = () => page.evaluate(async (n) => ((await window.felixo.agentPresets.list()).presets ?? []).filter((p) => p.name.startsWith(n)), nome)

  await exigirClique(page, painel, /^Novo preset$/, 'Novo preset')
  const campoNome = await marcarCampoPorRotulo(page, painel, 'Nome')
  await preencher(page, campoNome, nome)
  await exigirClique(page, painel, /^Salvar$/, 'Salvar preset')
  for (let k = 0; k < 30 && (await gravados()).length === 0; k += 1) await page.waitForTimeout(150)
  if ((await gravados()).length !== 1) falhar('o preset criado não foi gravado', await gravados())

  await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'o preset criado não entrou na lista')
  await page.evaluate(([sel, n]) => {
    const linha = [...document.querySelectorAll(`${sel} li, ${sel} [role="listitem"]`)].find((el) => (el.textContent ?? '').includes(n))
    ;[...linha.querySelectorAll('button')].find((b) => /^Duplicar/.test((b.textContent ?? '').trim()))?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
  }, [painel, nome])
  for (let k = 0; k < 30 && (await gravados()).length < 2; k += 1) await page.waitForTimeout(150)
  if ((await gravados()).length !== 2) falhar('Duplicar não criou o segundo preset', (await gravados()).map((p) => p.name))

  const aceitar = (dialogo) => void dialogo.accept().catch(() => {})
  page.on('dialog', aceitar)
  try {
    for (let rodada = 0; rodada < 2; rodada += 1) {
      await page.evaluate(([sel, n]) => {
        const linha = [...document.querySelectorAll(`${sel} li, ${sel} [role="listitem"]`)].find((el) => (el.textContent ?? '').includes(n))
        ;[...linha.querySelectorAll('button')].find((b) => /Excluir|Remover/.test(b.getAttribute('aria-label') || b.title || b.textContent || ''))?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }))
      }, [painel, nome])
      await page.waitForTimeout(600)
    }
    for (let k = 0; k < 30 && (await gravados()).length !== 0; k += 1) await page.waitForTimeout(150)
    if ((await gravados()).length !== 0) falhar('Excluir não apagou os presets gravados', (await gravados()).map((p) => p.name))
  } finally {
    page.off('dialog', aceitar)
  }
}

// ---------------------------------------------------------------------------
// Projetos
// ---------------------------------------------------------------------------

/** Projetos: adicionar a pasta pelo seletor e remover em dois toques (o primeiro só pede confirmação). */
async function checarProjetos(page) {
  const dir = criarRepositorioDeFixture()
  const nome = path.basename(dir)
  await prepararJanela(page)
  await exigirClique(page, 'nav.felixo-activity-rail', /^Projetos$/, 'Projetos (trilho)')
  const painel = '[data-felixo-canvas-panel="projects"]'
  await page.locator(painel).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  const botoes = () => page.evaluate((sel) => [...document.querySelectorAll(`${sel} button`)].map((b) => (b.getAttribute('aria-label') || b.title || b.textContent || '').trim()), painel)
  const listados = async () => (await page.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', painel)).includes(nome)

  if (!(await listados())) {
    await exigirClique(page, painel, /^Adicionar pasta$/, 'Adicionar pasta')
    await esperar(page, ([sel, n]) => (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'a pasta adicionada não entrou na lista')
  }

  // Navegar: abrir o projeto lista a pasta, entrar numa subpasta e voltar; "Abrir ... no canvas" cria um bloco de arquivo.
  const navegador = '[data-felixo-canvas-panel="project-browser"]'
  const textoDosProjetos = async () => (await page.evaluate((sel) => document.querySelector(sel)?.innerText ?? '', navegador)).replace(/\s+/g, ' ')
  const arquivoParaRodar = path.join(dir, 'rodar.js')
  fs.writeFileSync(arquivoParaRodar, 'console.log("smoke")\n')
  await exigirClique(page, painel, /^Abrir a pasta e rodar arquivos dela/, 'abrir o projeto')
  const listou = await page.waitForFunction((sel) => /b\.txt/.test(document.querySelector(sel)?.innerText ?? '') && /src/.test(document.querySelector(sel)?.innerText ?? ''), navegador, { timeout: TIMEOUT_MS, polling: POLLING_MS }).then(() => true, () => false)
  if (!listou) falhar('abrir o projeto não listou o conteúdo da pasta', (await textoDosProjetos()).slice(0, 500))
  // Rodar um arquivo executável: o painel fecha e um terminal novo nasce no canvas (o arquivo de apoio sai no fim).
  try {
    await esperar(page, (sel) => /rodar\.js/.test(document.querySelector(sel)?.innerText ?? ''), navegador, 'o arquivo para rodar não apareceu na pasta')
    const antesDoTerminal = await totalDeBlocos(page)
    await exigirClique(page, navegador, /^rodar\.js/, 'escolher rodar.js')
    await exigirClique(page, navegador, /^Rodar rodar\.js$/, 'Rodar rodar.js')
    await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 1, antesDoTerminal, 'Rodar não criou o terminal no canvas')
  } finally {
    removeTreeSync(arquivoParaRodar)
  }
  await exigirClique(page, 'nav.felixo-activity-rail', /^Projetos$/, 'Projetos (voltar à lista)')
  await exigirClique(page, painel, /^Abrir a pasta e rodar arquivos dela/, 'abrir o projeto (navegar)')
  await esperar(page, (sel) => /src/.test(document.querySelector(sel)?.innerText ?? ''), navegador, 'a pasta não listou a subpasta depois de rodar')
  const blocosAntes2 = await totalDeBlocos(page)
  await exigirClique(page, navegador, /^src/, 'entrar na subpasta src')
  await esperar(page, (sel) => /a\.txt/.test(document.querySelector(sel)?.innerText ?? '') && !/b\.txt/.test(document.querySelector(sel)?.innerText ?? ''), navegador, 'entrar na subpasta não mostrou o conteúdo dela')
  await exigirClique(page, navegador, /^Voltar para a pasta anterior$/, 'voltar para a pasta anterior')
  await esperar(page, (sel) => /b\.txt/.test(document.querySelector(sel)?.innerText ?? ''), navegador, 'Voltar não devolveu a pasta do projeto')
  // As três visualizações mostram a mesma pasta; a escolhida volta à lista antes de seguir (a fixture é reaproveitada).
  for (const [vista, papel] of [['Árvore', '[role="treeitem"]'], ['Ícones', 'li button'], ['Lista', 'li button']]) {
    await exigirClique(page, navegador, new RegExp(`^${vista}$`), `vista ${vista}`)
    await esperar(page, ([sel, item]) => [...document.querySelectorAll(`${sel} ul[aria-label] ${item}`)].some((el) => /b\.txt/.test(el.textContent ?? '')), [navegador, papel], `a vista ${vista} não mostrou o arquivo`)
  }
  await exigirClique(page, navegador, /^b\.txt/, 'escolher b.txt')
  await exigirClique(page, navegador, /^Abrir b\.txt no canvas$/, 'abrir b.txt no canvas')
  await esperar(page, (n) => Number(/(\d+)\D*bloco/.exec(document.querySelector('.felixo-canvas-statusbar')?.textContent ?? '')?.[1]) === n + 1, blocosAntes2, `abrir o arquivo no canvas não criou o bloco: ${await textoDosProjetos()}`.slice(0, 300))
  // Abrir o arquivo no canvas fecha o navegador de pastas: a lista de projetos volta pelo trilho.
  await esperar(page, (sel) => document.querySelector(sel) === null, navegador, 'o navegador de pastas seguiu aberto depois de abrir o arquivo no canvas')
  await exigirClique(page, 'nav.felixo-activity-rail', /^Projetos$/, 'Projetos (trilho)')
  await page.locator(painel).waitFor({ state: 'visible', timeout: TIMEOUT_MS })
  await esperar(page, ([sel, n]) => /Adicionar pasta/.test(document.querySelector(sel)?.innerText ?? '') && (document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'a lista de projetos não voltou')

  // Remover em dois toques: o primeiro não remove (pede confirmação), o segundo remove.
  await exigirClique(page, painel, new RegExp(`^Remover ${nome}`), 'Remover (primeiro toque)')
  if (!(await listados())) falhar('o primeiro toque em Remover já removeu o projeto', await botoes())
  const pediu = await botoes()
  if (!pediu.includes('Cancelar') || !pediu.includes('Remover')) falhar('o primeiro toque não pediu confirmação (Remover/Cancelar)', pediu)
  // Cancelar mantém o projeto; o toque seguinte pede de novo; a confirmação remove.
  await exigirClique(page, painel, /^Cancelar$/, 'Cancelar a remoção')
  if (!(await listados())) falhar('Cancelar removeu o projeto')
  await exigirClique(page, painel, new RegExp(`^Remover ${nome}`), 'Remover (segundo pedido)')
  await exigirClique(page, painel, /^Remover$/, 'Remover (confirmar)')
  await esperar(page, ([sel, n]) => !(document.querySelector(sel)?.innerText ?? '').includes(n), [painel, nome], 'confirmar a remoção não tirou o projeto da lista')
}

// ---------------------------------------------------------------------------
// Configurações
// ---------------------------------------------------------------------------

/**
 * Configurações: a instrução enviada ao ligar um arquivo a um agente é editada, salva ("Salvo") e fica gravada no main; o
 * valor original é devolvido ao fim (o perfil é do smoke, mas a rodada seguinte parte do padrão).
 */
async function checarConfiguracoes(page) {
  await prepararJanela(page)
  // A instrução de ligar arquivo é uma opção avançada do tópico Agentes: abre o avançado e limita tudo a essa seção.
  const area = await abrirConfiguracoes(page, 'Agentes', { avancado: true })
  const painel = `${area} [data-settings-id="instrucao-arquivo"]`
  // As instruções de arquivo (a de ligar e a de diagnóstico) e o padrão de qualidade voltam ao valor original no fim.
  const lerGravados = () =>
    page.evaluate(async () => ({
      ligar: (await window.felixo.canvas.getFileLinkPrompt())?.prompt ?? null,
      diagnostico: (await window.felixo.canvas.getFileBootstrapPrompt())?.prompt ?? null,
      qualidade: (await window.felixo.canvas.getQualityStandard())?.prompt ?? null,
    }))
  await esperar(page, (sel) => document.querySelectorAll(`${sel} textarea`).length > 0, painel, 'a seção de instruções não carregou os campos')
  const antes = await lerGravados()
  await page.waitForTimeout(800) // os campos preenchem depois da leitura do main
  const original = await page.evaluate((sel) => document.querySelector(`${sel} textarea`).value, painel)
  const novo = `${original}
linha do smoke`
  try {
    await preencher(page, `${painel} textarea`, novo)
    await exigirClique(page, painel, /^Salvar$/, 'Salvar a instrução de arquivo')
    await esperar(page, (sel) => [...document.querySelectorAll(`${sel} button`)].some((b) => /^Salvo$/.test((b.textContent ?? '').trim())), painel, 'o botão não mostrou "Salvo" depois de salvar')
    let depois = await lerGravados()
    for (let k = 0; k < 30 && depois.ligar !== novo; k += 1) {
      await page.waitForTimeout(100)
      depois = await lerGravados()
    }
    if (depois.ligar !== novo) falhar('o texto salvo não ficou gravado no main', { esperado: novo.slice(-30), gravado: Object.fromEntries(Object.entries(depois).map(([k, v]) => [k, v === null ? null : v.slice(-30)])) })
  } finally {
    await page.evaluate(async (v) => {
      await window.felixo.canvas.setFileLinkPrompt(v.ligar ?? '')
      await window.felixo.canvas.setFileBootstrapPrompt(v.diagnostico ?? '')
      await window.felixo.canvas.setQualityStandard({ prompt: v.qualidade ?? '' })
    }, antes)
  }
}

const GUIAS_QUE_PEDEM_LOGIN = ['Guia A do smoke', 'Guia B do smoke', 'Guia C do smoke']
const CANAIS_DO_LOGIN_DO_SYSTEM_DESIGN = ['system-design:get-config', 'system-design:list-documents', 'system-design:sync']
const AVISO_DE_LOGIN = '.felixo-notice-stack [role="status"]:has(button[aria-label="Dispensar aviso de login do System Design"])'

/**
 * Expressão para o processo principal (`devtools:main-eval`, que só existe na automação): troca os canais do System Design por falsos,
 * em que três guias pedem login até chegar um sync com `interactive: true`. `base` é a configuração real, para o formato vir do app;
 * os pedidos de sync ficam em `mainWindow.felixoSmokeSyncs`.
 */
function scriptDoLoginDoSystemDesign(base) {
  const guias = GUIAS_QUE_PEDEM_LOGIN.map((label, i) => ({ key: `smoke-guia-${i}`, kind: 'git', repoUrl: `https://example.invalid/guia-${i}.git`, branch: 'main', label, origin: 'custom' }))
  return `(() => {
  const ipc = mainWindow.webContents.ipc
  const base = ${JSON.stringify(base)}
  const guias = ${JSON.stringify(guias)}
  const chamadas = []
  mainWindow.felixoSmokeSyncs = chamadas
  let logado = false
  const config = () => ({ ...base, enabled: true, guides: guias.map((guia) => ({ ...guia, syncState: logado ? 'synced' : 'offline-fallback', sha: logado ? 'c0ffee0000' : null, syncedAt: null, lastError: logado ? null : 'O repositório pede login (smoke).' })) })
  for (const canal of ${JSON.stringify(CANAIS_DO_LOGIN_DO_SYSTEM_DESIGN)}) ipc.removeHandler(canal)
  ipc.handle('system-design:get-config', async () => ({ ok: true, config: config() }))
  ipc.handle('system-design:list-documents', async () => ({ ok: true, documents: [] }))
  ipc.handle('system-design:sync', async (_event, pedido) => {
    chamadas.push({ interactive: pedido?.interactive === true, projectRoot: pedido?.projectRoot ?? null })
    logado = logado || pedido?.interactive === true
    const results = guias.map(({ key, label }) => (logado ? { key, label, ok: true } : { key, label, ok: false, reason: 'login' }))
    return { ok: logado, ...(logado ? {} : { reason: 'login', message: 'O repositório pede login (smoke).' }), config: config(), results }
  })
})()`
}

/**
 * Aviso de guia do System Design que pede login: um aviso por vez, "Agora não" e × passam ao próximo sem sincronizar, e só
 * "Fazer login e sincronizar" sincroniza com `interactive: true`, com o resultado no estado do guia em Configurações. O sync real
 * pediria um repositório privado, por isso os canais são falsos (como a sessão G faz com o Notion).
 */
async function checarAvisoDeLoginDoSystemDesign(page) {
  // A recarga zera o "já sincronizou" e o "já avisou" da sessão: a sincronização automática roda de novo, agora nos falsos.
  await prepararJanela(page)
  const base = await page.evaluate(async () => (await window.felixo.systemDesign.getConfig()).config)
  await page.evaluate((fonte) => window.felixo.devtools.mainEval(fonte), scriptDoLoginDoSystemDesign(base))
  const lerPedidos = async () => JSON.parse(await page.evaluate(() => window.felixo.devtools.mainEval('JSON.stringify(mainWindow.felixoSmokeSyncs)')))
  const esperarAviso = (guia) =>
    esperar(page, ([sel, nome]) => { const avisos = document.querySelectorAll(sel); return avisos.length === 1 && avisos[0].textContent.includes(`O guia "${nome}" não foi atualizado`) }, [AVISO_DE_LOGIN, guia], `o aviso de login do ${guia} não apareceu sozinho`)
  const esperarGuias = (area, texto) =>
    esperar(page, ([sel, t, total]) => { const linhas = [...document.querySelectorAll(`${sel} [data-felixo-system-design-status] > li`)]; return linhas.length === total && linhas.every((li) => li.textContent.includes(t)) }, [area, texto, GUIAS_QUE_PEDEM_LOGIN.length], `os guias em Configurações não mostraram "${texto}"`)
  try {
    const area = await abrirConfiguracoes(page, 'Agentes')
    await esperarGuias(area, 'Sem acesso à fonte')
    await esperarAviso(GUIAS_QUE_PEDEM_LOGIN[0])
    await page.keyboard.press('Escape')
    await page.locator(DIALOGO_DE_CONFIGURACOES).waitFor({ state: 'detached', timeout: TIMEOUT_MS })

    // Sem o diálogo por cima, os três botões do aviso precisam ser o que o ponteiro encontra.
    const cobertos = await page.evaluate((sel) => [...document.querySelectorAll(`${sel} button`)].filter((botao) => { const r = botao.getBoundingClientRect(); return !botao.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) }).map((botao) => botao.getAttribute('aria-label') ?? botao.textContent), AVISO_DE_LOGIN)
    if (cobertos.length) falhar('botões do aviso de login cobertos', cobertos)
    await exigirClique(page, AVISO_DE_LOGIN, /^Agora não$/, 'Agora não (aviso de login)')
    await esperarAviso(GUIAS_QUE_PEDEM_LOGIN[1])
    await exigirClique(page, AVISO_DE_LOGIN, /^Dispensar aviso de login do System Design$/, 'Dispensar (aviso de login)')
    await esperarAviso(GUIAS_QUE_PEDEM_LOGIN[2])
    const antes = await lerPedidos()
    if (antes.length !== 1 || antes[0].interactive) falhar('só a sincronização automática, sem pedir login, podia ter rodado até aqui', antes)

    // Com o diálogo aberto de novo, o resultado do clique tem de chegar à tela que já está montada.
    const reaberta = await abrirConfiguracoes(page, 'Agentes')
    await esperarGuias(reaberta, 'Sem acesso à fonte')
    await exigirClique(page, AVISO_DE_LOGIN, /^Fazer login e sincronizar$/, 'Fazer login e sincronizar')
    await esperarGuias(reaberta, 'Sincronizado @ c0ffee0')
    await esperar(page, (sel) => !document.querySelector(sel), AVISO_DE_LOGIN, 'o aviso de login continuou depois do clique')
    const pedidos = await lerPedidos()
    if (pedidos.length !== 2 || !pedidos[1].interactive || pedidos[1].projectRoot !== null) falhar('o clique não sincronizou uma vez, podendo pedir login', pedidos)
    await page.keyboard.press('Escape')
    await page.locator(DIALOGO_DE_CONFIGURACOES).waitFor({ state: 'detached', timeout: TIMEOUT_MS })
  } finally {
    // Tira os falsos: os canais reais do processo principal voltam a valer.
    await page.evaluate((fonte) => window.felixo.devtools.mainEval(fonte), `for (const canal of ${JSON.stringify(CANAIS_DO_LOGIN_DO_SYSTEM_DESIGN)}) mainWindow.webContents.ipc.removeHandler(canal)`)
  }
}

/** Os checks na ordem da sessão J: cada um recomeça da fixture (`prepararJanela`), então a ordem só importa para o Git (depois de Projetos). */
const CHECKS_DOS_PAINEIS = [
  checarMolduraDosPaineis,
  checarLarguraPorVistaDoPainel,
  checarBuscaDeBlocos,
  checarProjetos,
  checarSourceControl,
  checarDiffGrandeDoGit,
  checarPedidosDeEscrita,
  checarNotas,
  checarPrompts,
  checarPromptsEmMarkdown,
  checarDetalheDoPrompt,
  checarSkills,
  checarPresetsDeAgente,
  checarQaLogger,
  checarFetchAll,
  checarFetchAllPedidosPushECommit,
  checarExportarEImportarCanvas,
  checarLimitesEUso,
  checarFiltroDasContas,
  checarCadeiaDeContas,
  checarConfiguracoes,
  checarRolagemEDitado,
  checarMotorEChaveDoDitado,
  checarCarregamentoDosPaineis,
  checarModelos,
  checarOrquestrador,
  checarOrquestradorModoBloqueioETextos,
  checarLoteDoOrquestrador,
  checarPresetsEditarExportarImportar,
  checarTemaEPadraoDeQualidade,
  checarAvisoDeLoginDoSystemDesign,
  checarConfiguracoesNaoRecarregam,
  checarPromptEditadoNaLinha,
  checarEscopoAmploDoFetchAll,
]

async function executarChecksDosPaineis(page) {
  for (const check of CHECKS_DOS_PAINEIS) {
    await check(page)
    console.log(`[canvas-smoke:paineis] ${check.name}: ok`)
  }
}

module.exports = {
  CHECKS_DOS_PAINEIS,
  // Helpers compartilhados com as outras sessões do smoke (canvas-smoke-imagem.cjs).
  esperar,
  exigirClique,
  falhar,
  prepararJanela,
  preencher,
  ambienteDosPaineis,
  executarChecksDosPaineis,
  checarBuscaDeBlocos,
  checarConfiguracoes,
  checarAvisoDeLoginDoSystemDesign,
  scriptDoLoginDoSystemDesign,
  checarCadeiaDeContas,
  checarCarregamentoDosPaineis,
  checarDetalheDoPrompt,
  checarDiffGrandeDoGit,
  checarEscopoAmploDoFetchAll,
  checarExportarEImportarCanvas,
  checarFetchAll,
  checarFetchAllPedidosPushECommit,
  checarLarguraPorVistaDoPainel,
  checarLimitesEUso,
  checarFiltroDasContas,
  checarLoteDoOrquestrador,
  checarModelos,
  checarMolduraDosPaineis,
  checarMotorEChaveDoDitado,
  checarNotas,
  checarOrquestrador,
  checarOrquestradorModoBloqueioETextos,
  checarPedidosDeEscrita,
  checarPresetsDeAgente,
  checarPresetsEditarExportarImportar,
  checarProjetos,
  checarPromptEditadoNaLinha,
  checarPrompts,
  checarPromptsEmMarkdown,
  checarSkills,
  checarTemaEPadraoDeQualidade,
  checarConfiguracoesNaoRecarregam,
  checarQaLogger,
  checarRolagemEDitado,
  checarSourceControl,
  criarRepositorioDeFixture,
  garantirProjetoDeFixture,
  restaurarFixture,
}
