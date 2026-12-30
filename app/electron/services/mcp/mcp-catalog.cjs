'use strict'

/**
 * @module mcp-catalog
 * Instalação das entradas do catálogo curado, em três passos para que cancelar
 * em qualquer ponto não deixe resto: `preparar` (só arquivos, na pasta do app),
 * `testar` (saúde, com os segredos ainda fora do cofre) e `concluir` (registro
 * e cofre). `descartar` apaga o preparado; `desinstalar` desfaz tudo.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const { appText } = require('../../core/app-locale.cjs')
const { emIdioma } = require('./mcp-catalog-idioma.cjs')
const { validarEntrada } = require('./mcp-catalog-validator.cjs')
const { detectarNavegador } = require('./mcp-installers.cjs')
const { temConector, temPlugin, TAMBEM_PLUGIN } = require('./mcp-injection.cjs')
const { ID: ID_DA_TELA, instalarIntermediario } = require('./tela-mcp.cjs')
const { ID_COM_CHAVE, ID_FELIXO, NOTION_IDS, instalarChave, instalarChaveNoPython, notionDoClaude } = require('./notion-mcp.cjs')

const ORIGEM = 'catalogo:'
const AGENTES = ['claude', 'codex', 'gemini']
// Instalado a partir do registro oficial, sem curadoria.
const ORIGEM_REGISTRO = 'registro:'
const doCatalogo = (server) => server.origem.startsWith(ORIGEM) || server.origem.startsWith(ORIGEM_REGISTRO)
const origemDe = (entrada) =>
  entrada.felixo.naoCurado ? `${ORIGEM_REGISTRO}${entrada.name}` : `${ORIGEM}${entrada.felixo.id}`
const removeTree = (target) => fs.promises.rm(target, { recursive: true, force: true })

/** Pasta do catálogo que acompanha o app, em desenvolvimento e empacotado. */
function getBundledMcpCatalogDir({ appRoot = path.join(__dirname, '..', '..', '..'), resourcesPath = process.resourcesPath, isPackaged = false } = {}) {
  return isPackaged && resourcesPath
    ? path.join(resourcesPath, 'mcp-catalogo')
    : path.join(appRoot, 'resources', 'mcp-catalogo')
}

/**
 * @param {object} options
 * @param {string} options.catalogDir
 * @param {string} options.userData
 * @param {object} options.registry registro central (`mcp-registry.cjs`).
 * @param {object} options.installers `pypi`, `npm` e `binario`: instalam em `dir` e devolvem `{ comando, args, env }`.
 *   `chromium` baixa o navegador de um MCP de navegador quando não há Edge nem Chrome e devolve o `env` a mais.
 * @param {Function} options.health `(servidor, saude, signal)` → resultado de `checkMcpHealth`.
 * @param {Function} [options.login] `({ server, onCodigo, signal })` → login por código (ver `ms365-login.cjs`).
 */
function createMcpCatalog({ catalogDir, userData, registry, installers, health, officialRegistry = null, login = null, platformName = process.platform, arch = process.arch, env = process.env, navegador = (canal) => detectarNavegador({ platformName, canal }), logger = console }) {
  /** Rascunhos vindos da busca no registro, só nesta execução. */
  const drafts = new Map()
  const serversDir = path.join(userData, 'mcp', 'servidores')
  // O login de cada instalação (Microsoft): um só para todos os agentes e contas do app.
  const dadosDir = path.join(userData, 'mcp', 'dados')
  /** id → { definicao, pasta } preparado e ainda não registrado. */
  const prepared = new Map()
  const running = new Map()
  /** id → promessa que resolve quando o preparo em curso acabou, já com a limpeza dele. */
  const preparing = new Map()

  function entries() {
    let files = []
    try {
      files = fs.readdirSync(catalogDir).filter((name) => name.endsWith('.json'))
    } catch (error) {
      logger.warn?.(`[felixo] catálogo de MCPs ilegível: ${error.message}`)
    }
    return files.flatMap((file) => {
      try {
        const entrada = JSON.parse(fs.readFileSync(path.join(catalogDir, file), 'utf8'))
        const erros = validarEntrada(entrada, { id: file.slice(0, -'.json'.length), pasta: catalogDir })
        if (erros.length === 0) return [entrada]
        logger.warn?.(`[felixo] entrada de MCP recusada (${file}): ${erros.join(' ')}`)
      } catch (error) {
        logger.warn?.(`[felixo] entrada de MCP ilegível (${file}): ${error.message}`)
      }
      return []
    })
  }

  const installedIds = () => new Set(registry.list().filter(doCatalogo).map((server) => server.id))

  function list() {
    const installed = installedIds()
    return entries().map((entrada) => {
      const { id } = entrada.felixo
      // Só o login do sistema: nas contas do app a conferência acontece ao abrir o terminal (mcp-injection).
      const peloPlugin = TAMBEM_PLUGIN.has(id)
        ? [['claude', 'Claude'], ['codex', 'Codex'], ['gemini', 'Gemini']].filter(([cli]) => temPlugin(cli, id, { env })).map(([, nome]) => nome)
        : []
      return {
        entrada: emIdioma(entrada),
        instalado: installed.has(id),
        compativel: entrada.felixo.sistemas?.includes(platformName) ?? true,
        // A tela diz antes de instalar qual navegador será usado, ou que um será baixado.
        ...(entrada.felixo.navegador ? { navegador: navegador(entrada.felixo.navegador === 'chrome' ? 'chrome' : undefined) } : {}),
        ...(peloPlugin.length > 0 && { peloPlugin }),
        ...(temConector('claude', id, { env }) && { peloClaudeAi: true }),
        ...(NOTION_IDS.includes(id) && notionDoClaude({ env }) === 'conector' && { peloConector: true }),
      }
    })
  }

  /** MCP de navegador: qual navegador e onde ele salva arquivos dependem deste computador. */
  async function comNavegador(launch, { id, pasta, signal, onLog }) {
    const canal = navegador()
    const env = canal ? {} : await installers.chromium({ launch, pasta, signal, onLog })
    return {
      ...launch,
      args: [...launch.args, '--browser', canal ?? 'chromium', '--output-dir', path.join(userData, 'mcp', 'saidas', id)],
      env: { ...launch.env, ...env },
    }
  }

  function require_(id) {
    const entrada = entries().find((item) => item.felixo.id === id) ?? drafts.get(id)
    if (!entrada) throw new Error(appText(`O catálogo não tem a entrada "${id}".`, `The catalog has no entry "${id}".`))
    if (entrada.felixo.tipo && entrada.felixo.tipo !== 'servidor') throw new Error(appText(`"${entrada.felixo.nome}" não é um servidor para instalar.`, `"${entrada.felixo.nome}" is not a server to install.`))
    if (!entrada.felixo.sistemas.includes(platformName)) throw new Error(appText(`"${entrada.felixo.nome}" não funciona neste sistema.`, `"${entrada.felixo.nome}" does not work on this system.`))
    const existing = registry.list().find((server) => server.id === id)
    if (existing && existing.origem !== origemDe(entrada)) {
      throw new Error(appText(`Já existe um MCP cadastrado à mão com o identificador "${id}". Renomeie ou remova antes.`, `There is already a hand-registered MCP with the identifier "${id}". Rename or remove it first.`))
    }
    const outroNotion = NOTION_IDS.includes(id) && registry.list().find((server) => server.id !== id && NOTION_IDS.includes(server.id))
    if (outroNotion) {
      throw new Error(appText(`Já existe o MCP "${outroNotion.nome}". Desinstale-o antes: um agente com dois Notions se confunde.`, `The MCP "${outroNotion.nome}" already exists. Uninstall it first: an agent with two Notions gets confused.`))
    }
    return entrada
  }

  /**
   * Baixa e instala os arquivos. Falha ou cancelamento apagam a pasta. `aceite` é a versão das
   * regras que a pessoa marcou: sem ela, entrada que pede aceite não baixa nada.
   */
  async function preparar(id, { onLog, variante, aceite } = {}) {
    const entrada = comVariante(require_(id), variante)
    const termos = entrada.felixo.aceiteDeTermos
    if (termos && aceite !== termos.versao) throw new Error(appText('Leia e aceite as regras antes de instalar.', 'Read and accept the rules before installing.'))
    const aceito = termos ? { versao: termos.versao, em: new Date().toISOString() } : undefined
    if (running.has(id)) throw new Error(appText('Esta instalação já está em andamento.', 'This installation is already in progress.'))
    const { instalacao } = entrada.felixo
    const porSistema = instalacao.porSistema ?? {}
    // Chave `sistema-arquitetura` (as releases têm um arquivo por processador) vale mais que a do sistema.
    const arquiteturas = Object.keys(porSistema).filter((chave) => chave.startsWith(`${platformName}-`))
    if (arquiteturas.length > 0 && !porSistema[`${platformName}-${arch}`]) {
      throw new Error(appText(`"${entrada.felixo.nome}" não tem versão para o processador ${arch} deste computador.`, `"${entrada.felixo.nome}" has no version for this computer's ${arch} processor.`))
    }
    // Antes de baixar: sem o Chrome o servidor instalaria e só falharia na primeira ferramenta.
    if (entrada.felixo.navegador === 'chrome' && !navegador('chrome')) {
      throw new Error(appText(`Instale o Google Chrome antes: "${entrada.felixo.nome}" não funciona sem ele.`, `Install Google Chrome first: "${entrada.felixo.nome}" does not work without it.`))
    }
    const plano = { ...instalacao, ...porSistema[platformName], ...porSistema[`${platformName}-${arch}`] }
    // Pasta nova a cada preparo: uma instalação em uso por um agente não é sobrescrita.
    const pasta = path.join(serversDir, id, `${plano.versao ?? entrada.version}-${crypto.randomBytes(3).toString('hex')}`)
    // Um preparo anterior não concluído sai antes de começar este.
    await descartar(id)
    const controller = new AbortController()
    running.set(id, controller)
    let terminar
    preparing.set(id, new Promise((ok) => (terminar = ok)))
    try {
      let launch = {}
      if (plano.tipo !== 'remoto') {
        const install = installers[plano.tipo]
        if (!install) throw new Error(appText(`O app ainda não instala pacotes do tipo "${plano.tipo}".`, `The app does not install "${plano.tipo}" packages yet.`))
        fs.mkdirSync(pasta, { recursive: true })
        launch = await install({ plano, pasta, catalogDir, entrada, signal: controller.signal, onLog })
        if (entrada.felixo.navegador === true) launch = await comNavegador(launch, { id, pasta, signal: controller.signal, onLog })
        // Um agente por vez e só as ferramentas de tela: quem o agente abre é o intermediário.
        if (id === ID_DA_TELA && !entrada.felixo.naoCurado) launch = instalarIntermediario(launch, pasta)
        if (id === ID_COM_CHAVE && !entrada.felixo.naoCurado) launch = instalarChave(launch, pasta)
        if (id === ID_FELIXO && !entrada.felixo.naoCurado) launch = instalarChaveNoPython(launch, pasta)
      }
      if (controller.signal.aborted) throw new Error(appText('A instalação foi cancelada.', 'The installation was cancelled.'))
      // Pasta de dados com o mesmo nome da instalação: trocar de conta ou desistir não mexe no login em uso.
      const dados = path.join(dadosDir, id, path.basename(pasta))
      prepared.set(id, { definicao: toServer(entrada, plano, launch, dados), pasta, dados, entrada, aceito })
      return { ok: true }
    } catch (error) {
      await removeTree(pasta).catch(() => {})
      // Só sai se estiver vazia: uma versão já instalada fica.
      await fs.promises.rmdir(path.join(serversDir, id)).catch(() => {})
      return { ok: false, cancelled: controller.signal.aborted, message: controller.signal.aborted ? appText('A instalação foi cancelada.', 'The installation was cancelled.') : error.message }
    } finally {
      running.delete(id)
      preparing.delete(id)
      terminar()
    }
  }

  /**
   * A pasta que os agentes vão poder usar. Ela vem do seletor do sistema, aberto
   * por `abrirSeletor(pergunta)`: a tela nunca informa um caminho.
   */
  async function escolherPasta(id, abrirSeletor) {
    const item = prepared.get(id)
    const regra = item?.entrada.felixo.pasta
    if (!regra) throw new Error(appText('Prepare a instalação antes de escolher a pasta.', 'Prepare the installation before choosing the folder.'))
    const escolhida = await abrirSeletor(emIdioma(require_(id)).felixo.pasta.pergunta)
    if (!escolhida) return item.liberada ?? null
    const recusa = motivoDeRecusa(escolhida)
    if (recusa) throw new Error(recusa)
    item.liberada = escolhida
    return escolhida
  }

  /**
   * Login por código: o processo principal roda o servidor preparado e a tela só mostra o endereço
   * e o código. `conta` é o id de uma variante da entrada; o ambiente dela vale para o login e para
   * o que for cadastrado.
   */
  async function entrar(id, conta, { onCodigo = () => {} } = {}) {
    const item = prepared.get(id)
    if (item?.entrada.felixo.autorizacao.tipo !== 'codigo') throw new Error(appText('Prepare a instalação antes de entrar.', 'Prepare the installation before signing in.'))
    const variante = item.entrada.felixo.variantes.find((opcao) => opcao.id === conta)
    if (!variante) throw new Error(appText('Escolha o tipo de conta.', 'Choose the account type.'))
    if (running.has(id)) throw new Error(appText('Espere a etapa em andamento terminar.', 'Wait for the current step to finish.'))
    const definicao = { ...item.definicao, env: { ...item.definicao.env, ...variante.env } }
    const controller = new AbortController()
    running.set(id, controller)
    let terminar
    preparing.set(id, new Promise((ok) => (terminar = ok)))
    item.conta = null
    try {
      const resultado = await login({ server: definicao, onCodigo, signal: controller.signal })
      if (resultado.ok) Object.assign(item, { definicao, conta: resultado.conta })
      return resultado
    } finally {
      running.delete(id)
      preparing.delete(id)
      terminar()
    }
  }

  function cancelarLogin(id) {
    running.get(id)?.abort()
    return { ok: true }
  }

  /**
   * Saúde do que foi preparado, com os segredos que a pessoa acabou de digitar.
   * `ambiente` é o que o processo principal descobriu neste computador (a porta do OBS).
   */
  async function testar(id, { segredos = {}, ambiente = {}, somenteLeitura = false, projeto, alterar } = {}) {
    const item = prepared.get(id)
    if (!item) throw new Error(appText('Prepare a instalação antes de testar.', 'Prepare the installation before testing.'))
    exigirConta(item)
    const secretValues = onlyKnownSecrets(item.definicao, segredos)
    const controller = new AbortController()
    running.set(id, controller)
    try {
      const definicao = comProjeto(comPasta(item, somenteLeitura), item.entrada, { projeto, alterar })
      return await health({ ...definicao, env: { ...definicao.env, ...ambiente }, secretValues }, emIdioma(item.entrada).felixo.saude, controller.signal)
    } finally {
      running.delete(id)
    }
  }

  /** Guarda no registro e no cofre. Só aqui o MCP passa a existir para os agentes. */
  async function concluir(id, { segredos = {}, ambiente = {}, emTodoAgente = false, somenteLeitura = false, projeto, alterar } = {}) {
    const item = prepared.get(id)
    if (!item) throw new Error(appText('Prepare a instalação antes de concluir.', 'Prepare the installation before finishing.'))
    exigirConta(item)
    const secretValues = onlyKnownSecrets(item.definicao, segredos)
    const guardados = registry.list().find((server) => server.id === id)?.segredosConfigurados ?? []
    const faltando = (item.entrada.felixo.segredos ?? []).filter(
      (segredo) => segredo.obrigatorio && item.definicao.segredos.includes(segredo.nome) && !secretValues[segredo.nome] && !guardados.includes(segredo.nome),
    )
    if (faltando.length) throw new Error(appText(`Preencha: ${faltando.map((segredo) => segredo.rotulo).join(', ')}.`, `Fill in: ${faltando.map((segredo) => emIdioma(item.entrada).felixo.segredos?.find((outro) => outro.nome === segredo.nome)?.rotulo ?? segredo.rotulo).join(', ')}.`))
    const definicao = comProjeto(comPasta(item, somenteLeitura), item.entrada, { projeto, alterar })
    const server = await registry.save({ ...definicao, env: { ...definicao.env, ...ambiente }, emTodoAgente, aceite: item.aceito }, secretValues)
    prepared.delete(id)
    // A pasta da versão anterior sai na limpeza da próxima abertura: um agente ainda pode usá-la.
    return server
  }

  /** Cancela o que estiver rodando e apaga o preparado que não foi concluído. */
  async function descartar(id) {
    const instalando = preparing.get(id)
    running.get(id)?.abort()
    running.delete(id)
    // Apagar com o instalador ainda encerrando deixa resto (no Windows, a pasta fica presa).
    await instalando
    const item = prepared.get(id)
    prepared.delete(id)
    // Cancelar não deixa arquivo nem login para trás; o que já estava instalado fica.
    if (item) {
      await removeTree(item.pasta)
      await removeTree(item.dados).catch(() => {})
    }
    if (!installedIds().has(id)) {
      for (const base of [serversDir, dadosDir]) await removeTree(path.join(base, id)).catch(() => {})
    }
    return { ok: true }
  }

  async function desinstalar(id) {
    if (!installedIds().has(id)) throw new Error(appText('Este MCP não foi instalado pelo catálogo.', 'This MCP was not installed from the catalog.'))
    const entrada = entries().find((item) => item.felixo.id === id) ?? drafts.get(id)
    await registry.remove(id)
    let sobrou = false
    for (const base of [serversDir, dadosDir]) {
      await removeTree(path.join(base, id)).catch(() => {
        sobrou = true
      })
    }
    return {
      ok: true,
      foraDoApp: emIdioma(entrada)?.felixo.desinstalacao.foraDoApp ?? [],
      // No Windows um agente aberto segura os arquivos; a limpeza da abertura os apaga.
      ...(sobrou ? { aviso: 'Feche os agentes que usam este MCP: os arquivos serão apagados na próxima abertura do app.' } : {}),
    }
  }

  /** Sobra de instalação interrompida (app fechado no meio) ou de MCP removido. */
  async function limpar() {
    const registered = registry.list()
    for (const base of [serversDir, dadosDir]) {
      for (const id of safeList(base)) {
        const server = registered.find((item) => item.id === id && doCatalogo(item))
        if (!server) {
          await removeTree(path.join(base, id)).catch(() => {})
          continue
        }
        const usados = [server.comando, ...(server.args ?? []), ...Object.values(server.env ?? {})]
        for (const name of safeList(path.join(base, id))) {
          const dir = path.join(base, id, name)
          const inUse = usados.some((value) => value && path.normalize(value).startsWith(dir + path.sep))
          if (!inUse && !prepared.has(id)) await removeTree(dir).catch(() => {})
        }
      }
    }
  }

  /** Busca no registro oficial; os resultados dizem quando há versão curada no catálogo e quando o catálogo recusa o serviço. */
  async function buscar(query, cursor) {
    const { resultados, proximo } = await officialRegistry.buscar(query, cursor)
    const entradas = entries()
    const curados = new Map(entradas.map((item) => [item.felixo.origem.registroOficial, item.felixo.id]))
    const recusados = entradas.filter((item) => item.felixo.nomeNoRegistro).map(emIdioma)
    const recusa = (name) => recusados.find((item) => name.toLowerCase().includes(item.felixo.nomeNoRegistro))?.felixo.motivo ?? null
    return { resultados: resultados.map((item) => ({ ...item, curadoComo: curados.get(item.name) ?? null, recusa: recusa(item.name) })), proximo }
  }

  /** Prepara o terreno para instalar um resultado da busca: não curado, confirmado à parte. */
  async function rascunho(name) {
    const entrada = await officialRegistry.rascunho(name)
    const { id } = entrada.felixo
    drafts.set(id, entrada)
    return { entrada, instalado: installedIds().has(id), compativel: true }
  }

  /** Versões mais novas do que as instaladas. Só avisa. */
  async function novidades() {
    const curadas = new Map(entries().map((item) => [item.felixo.id, item]))
    const pedidos = registry
      .list()
      .filter(doCatalogo)
      .map((server) => {
        if (server.origem.startsWith(ORIGEM_REGISTRO)) {
          return { id: server.id, versao: server.versao, registro: server.origem.slice(ORIGEM_REGISTRO.length) }
        }
        const entrada = curadas.get(server.id)
        const instalacao = entrada?.felixo.instalacao
        const pacote = ['npm', 'pypi'].includes(instalacao?.tipo)
          ? { tipo: instalacao.tipo, nome: instalacao.pacote, versao: server.versao }
          : undefined
        return { id: server.id, versao: server.versao, pacote, registro: entrada?.felixo.origem.registroOficial }
      })
    return pedidos.length ? officialRegistry.novidades(pedidos) : []
  }

  /** Ao sair do app: nenhum instalador pode continuar rodando sozinho. */
  function encerrar() {
    for (const controller of running.values()) controller.abort()
  }

  return { list, preparar, escolherPasta, entrar, cancelarLogin, testar, concluir, descartar, desinstalar, limpar, encerrar, buscar, rascunho, novidades }
}

/** A variante escolhida troca o endereço, o login, os segredos e o teste; sem escolha, vale a entrada. */
function comVariante(entrada, escolhida) {
  if (!escolhida) return entrada
  const variante = entrada.felixo.variantes?.find((item) => item.id === escolhida && item.url)
  if (!variante) throw new Error(appText(`"${entrada.felixo.nome}" não tem essa opção de entrada.`, `"${entrada.felixo.nome}" has no such sign-in option.`))
  const { url, autorizacao = entrada.felixo.autorizacao, segredos = entrada.felixo.segredos, saude = entrada.felixo.saude } = variante
  return { ...entrada, remotes: [{ ...entrada.remotes?.[0], url }], felixo: { ...entrada.felixo, autorizacao, segredos, saude, ...(entrada.felixo.en && { en: enDaVariante(entrada.felixo, variante) }) } }
}

/** Da entrada do catálogo para a definição do registro. */
function toServer(entrada, plano, launch, pastaDeDados) {
  const { felixo } = entrada
  // Executável avulso tem um endereço por sistema e o mesmo ambiente: vale o primeiro item de packages.
  const pacote = entrada.packages?.find((item) => item.identifier === plano.pacote) ?? (plano.tipo === 'binario' ? entrada.packages?.[0] : undefined)
  const remoto = entrada.remotes?.[0]
  const campos = felixo.transporte === 'stdio' ? (pacote?.environmentVariables ?? []) : (remoto?.headers ?? pacote?.transport?.headers ?? [])
  const fixos = Object.fromEntries(
    campos.filter((campo) => !campo.isSecret).flatMap((campo) => {
      const value = campo.value ?? campo.default
      // `{pastaDoPrograma}`: o servidor .NET lê o appsettings.json de onde é aberto; assim ele lê o da própria pasta, não o do projeto.
      if (typeof value !== 'string') return []
      return [[campo.name, value.replace('{pastaDoPrograma}', () => path.dirname(launch.comando)).replace('{pastaDeDados}', () => pastaDeDados)]]
    }),
  )
  const base = {
    id: felixo.id,
    nome: felixo.nome,
    origem: origemDe(entrada),
    transporte: felixo.transporte,
    execucao: felixo.execucao,
    segredos: (felixo.segredos ?? []).map((segredo) => segredo.nome),
    ferramentasQueAgemFora: felixo.ferramentasQueAgemFora,
    // O registro aplica a trava nas três CLIs e não grava o MCP travado nos arquivos delas.
    // Sem bloqueio na entrada a chave não vai, e o registro mantém a trava que já houver.
    ...(felixo.ferramentasBloqueadas ? { ferramentasForaDaSessao: felixo.ferramentasBloqueadas } : {}),
    ...(felixo.exigeConfirmacao ? { exigeConfirmacao: true } : {}),
    confirmarSempre: felixo.confirmarSempre === true,
    ...(felixo.confirmacao ? { confirmacao: felixo.confirmacao } : {}),
    ...(felixo.ferramentasLivres ? { ferramentasLivres: felixo.ferramentasLivres } : {}),
    ...(felixo.conectorClaude ? { conectorClaude: felixo.conectorClaude } : {}),
    // Sempre presente, como abaixo: a entrada que deixa de ter cliente fixo tira o antigo.
    oauth: felixo.autorizacao.cliente ? { clientId: felixo.autorizacao.cliente.id, callbackPort: felixo.autorizacao.cliente.porta } : null,
    // Sempre presente: reinstalar depois que a CLI passar a funcionar tira a restrição antiga.
    agentesSemSuporte: felixo.agentes ? AGENTES.filter((id) => !felixo.agentes.some((agente) => agente.id === id)) : [],
    ...(felixo.prazoFerramentaSeg ? { prazoFerramentaSeg: felixo.prazoFerramentaSeg } : {}),
    ...(felixo.ferramentasLiberadas ? { ferramentasLiberadas: felixo.ferramentasLiberadas } : {}),
    ...(felixo.ferramentasComConfirmacao ? { ferramentasComConfirmacao: felixo.ferramentasComConfirmacao } : {}),
    versao: entrada.version,
    saude: felixo.saude?.ajuda && felixo.en?.saude?.ajuda ? { ...felixo.saude, ajudaEn: felixo.en.saude.ajuda } : felixo.saude,
  }
  if (felixo.transporte === 'stdio') {
    return { ...base, comando: launch.comando, args: launch.args ?? [], env: { ...fixos, ...launch.env } }
  }
  const url = remoto?.url ?? pacote?.transport?.url
  if (!url || /\{[^}]*\}/.test(url)) throw new Error(appText('Esta entrada usa um endereço com variáveis, que o app ainda não preenche.', 'This entry uses an address with variables, which the app does not fill in yet.'))
  return { ...base, url, cabecalhos: fixos }
}

/** Entrada que pede login por código só é testada e cadastrada depois dele. */
function exigirConta({ entrada, conta }) {
  if (entrada.felixo.autorizacao.tipo === 'codigo' && !conta) throw new Error(appText('Entre na sua conta antes de continuar.', 'Sign in to your account before continuing.'))
}

/** Entrada que pede pasta não liga sem ela: sem o argumento ou a variável, o programa abre qualquer arquivo do disco. */
function comPasta({ definicao, entrada, liberada }, somenteLeitura) {
  const regra = entrada.felixo.pasta
  if (!regra) return definicao
  if (!liberada) throw new Error(appText('Escolha a pasta que os agentes podem usar.', 'Choose the folder the agents may use.'))
  const trava = somenteLeitura && regra.somenteLeitura ? [regra.somenteLeitura] : []
  const args = [...definicao.args, ...(regra.argumento ? [regra.argumento, liberada] : []), ...trava]
  return regra.variavel ? { ...definicao, args, env: { ...definicao.env, [regra.variavel]: liberada } } : { ...definicao, args }
}

/** Entrada presa a um projeto não liga sem ele: sem o código na url, o login alcançaria a conta inteira. */
function comProjeto(definicao, entrada, { projeto, alterar }) {
  const regra = entrada.felixo.projeto
  if (!regra) return definicao
  // Do que a pessoa colou só o código vai para a url: o host e os outros parâmetros são os da entrada.
  const codigo = new RegExp(regra.padrao).exec(String(projeto ?? '').trim())?.[1]
  if (!codigo) throw new Error(appText(`Cole o link do seu projeto, no formato ${regra.exemplo}.`, `Paste your project link, in the format ${regra.exemplo}.`))
  const escrita = alterar === true ? regra.aoAlterar : undefined
  const url = new URL(escrita?.url ?? definicao.url)
  url.searchParams.set(regra.parametro, codigo)
  if (!escrita) url.searchParams.set(regra.somenteLeitura, 'true')
  const pedemSim = escrita?.ferramentas ?? []
  return {
    ...definicao,
    url: url.href,
    ferramentasLiberadas: definicao.ferramentasLiberadas.filter((tool) => !pedemSim.includes(tool)),
    // Vai mesmo vazia: sem isso o registro manteria a escrita de uma instalação anterior.
    ferramentasComConfirmacao: pedemSim,
  }
}

function motivoDeRecusa(pasta) {
  if (!path.isAbsolute(pasta)) return appText('Escolha uma pasta deste computador.', 'Choose a folder on this computer.')
  if (/^[\\/]{2}/.test(pasta)) return appText('Pasta de rede não é aceita. Escolha uma pasta deste computador.', 'Network folders are not accepted. Choose a folder on this computer.')
  if (path.parse(pasta).root === path.resolve(pasta)) return appText('Escolha uma pasta específica, não o disco inteiro.', 'Choose a specific folder, not the whole disk.')
  try {
    if (fs.statSync(pasta).isDirectory()) return null
  } catch {
    // Apagada ou sem acesso entre a escolha e agora: mesma resposta.
  }
  return appText('Essa pasta não pode ser aberta. Escolha outra.', 'That folder cannot be opened. Choose another one.')
}

/** O inglês acompanha a variante escolhida: os textos dela valem no lugar dos da entrada. */
function enDaVariante({ en, variantes = [] }, variante) {
  const { autorizacao = en.autorizacao, segredos = en.segredos, saude = en.saude } = en.variantes?.[variantes.indexOf(variante)] ?? {}
  return { ...en, autorizacao, segredos, saude }
}

function onlyKnownSecrets(definicao, segredos) {
  return Object.fromEntries(
    Object.entries(segredos ?? {}).filter(([name, value]) => definicao.segredos.includes(name) && typeof value === 'string' && value !== ''),
  )
}

function safeList(dir) {
  try {
    return fs.readdirSync(dir)
  } catch {
    return []
  }
}

module.exports = { createMcpCatalog, getBundledMcpCatalogDir }
