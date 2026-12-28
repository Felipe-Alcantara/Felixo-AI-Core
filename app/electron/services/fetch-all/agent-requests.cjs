'use strict'

/**
 * @module agent-requests
 * Intenções que um agente deixa para o app atender.
 *
 * Por que arquivo numa pasta, e não um servidor local com porta e token: o
 * agente roda num terminal do canvas, do lado de fora do processo principal, e
 * a única coisa que ele precisa fazer é **pedir**. Abrir um listener para isso
 * criaria superfície nova (porta, autenticação, ciclo de vida) para transportar
 * um JSON de três campos. A pasta fica no `userData`, que já é do usuário, e a
 * efeitos continuam acontecendo só no app, no consumidor da intenção.
 *
 * O pedido nunca carrega a ação a executar em forma de comando: carrega uma
 * *intenção* de uma lista fechada. `executar-plano` continua dependendo da
 * confirmação humana no painel; `abrir-pagina` carrega apenas URL http(s) e o
 * destino (`externo` ou `embutido`) que o app já conhece.
 */

const { createHmac } = require('node:crypto')
const fs = require('node:fs')
const { assinarPedido } = require('../agent-request-credential.cjs')
const { normalizarScript } = require('../agent-userscripts.cjs')
const path = require('node:path')

const { EXTERNAL_WEB_SCHEMES, classifyExternalUrl } = require('../external-url-policy.cjs')
const { ID_ROTINA, normalizeRoutine } = require('../../core/routines.cjs')
const { ID_MUDANCA } = require('../system-recipes/service.cjs')
const { normalizarTextoDeEnvio } = require('../canvas-agent-send.cjs')
const { CONDICOES_DE_ESPERA, ESPERA_MAX_MS, PADRAO_MAX } = require('../canvas-agent-wait.cjs')

/** Intenções aceitas. Lista fechada de propósito. */
const ACOES_ACEITAS = [
  'executar-plano',
  'abrir-pagina',
  // Rotinas do sistema: nunca resolvidas sozinhas (ver routines-ipc-handlers.cjs).
  'rotina-criar',
  'rotina-remover',
  // Ajustes do sistema: idem (ver system-recipes-ipc-handlers.cjs).
  'sistema-aplicar',
  'sistema-desfazer',
  'canvas-listar',
  'canvas-ler',
  'canvas-escrever',
  'canvas-esperar',
  'canvas-enviar',
  'perguntar',
  'pagina-inspecionar',
  'pagina-agir',
  'abrir-agentes',
  'pagina-script',
  'github-comando',
]

/** Limites de um comando git/gh pedido com outra conta do GitHub. */
const GITHUB_EXECUTAVEIS = ['git', 'gh']

/**
 * Subcomandos que entregariam a credencial da outra conta ao agente ou
 * rodariam shell arbitrário com ela. Com o agente já liberado, nenhum
 * clique os veria, então a recusa mora na entrada da fila.
 */
function motivoDeBloqueioGithub(executavel, args) {
  if (executavel === 'gh') {
    const [sub, acao] = args
    if (sub === 'auth' && acao !== 'status') return 'gh auth (exceto status) não é aceito: ele expõe ou troca a credencial da conta.'
    if (['alias', 'extension', 'ext', 'config'].includes(sub)) return `gh ${sub} não é aceito: pode rodar comandos fora do git/gh ou mudar a configuração da conta.`
    return null
  }
  const proibido = args.find((arg) => arg === '-c' || arg.startsWith('-c') || arg.startsWith('--config-env') || arg.startsWith('--exec-path'))
  if (proibido) return `git ${proibido} não é aceito: troca a configuração que protege a conta.`
  const sub = args.find((arg) => !arg.startsWith('-'))
  if (['credential', 'credential-cache', 'credential-store', 'config'].includes(sub)) return `git ${sub} não é aceito: expõe ou muda a credencial da conta.`
  return null
}
const GITHUB_ARGS_MAX = 64
const GITHUB_ARG_MAX = 4000
const GITHUB_MOTIVO_MAX = 500
const GITHUB_CONTA_MAX = 100

/** Limites de um lote de agentes pedido por um coordenador (`felixo canvas abrir-agentes`). */
const AGENTES_LOTE_MAX = 20
const AGENTE_TITULO_MAX = 120
const AGENTE_CONTEXTO_MAX = 20000

/** Limites de uma pergunta com opções (o diálogo precisa caber numa tela). */
const PERGUNTA_MAX = 500
const OPCOES_MIN = 2
const OPCOES_MAX = 4
const OPCAO_LABEL_MAX = 120
const OPCAO_DESCRICAO_MAX = 300

/** Nome de perfil do navegador interno citado num pedido (igual ao limite do repositório). */
const PERFIL_NOME_MAX = 40

/** Tamanho máximo do conteúdo que um pedido de escrita pode carregar. */
const CONTEUDO_ESCRITA_MAX = 20000

const MODOS_ABERTURA_PAGINA = ['externo', 'embutido']

/** O que um agente pode pedir de um bloco Página Web: só olhar, nunca agir. */
const TIPOS_INSPECAO_PAGINA = ['captura', 'dom', 'logs', 'estrutura', 'rede']
const ID_ELEMENTO_MAX = 200

/** O que um agente pode fazer num bloco Página Web depois da sessão curta: clicar e digitar. */
const TIPOS_ACAO_PAGINA = ['clicar', 'digitar', 'rolar', 'tecla']
/** Teclas que um agente pode apertar na página (nomes do CLI). Lista fechada: nada de atalhos do sistema. */
const TECLAS_PAGINA = ['Enter', 'Tab', 'Escape', 'Backspace', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'PageUp', 'PageDown', 'Home', 'End']
const ROLAGEM_MAX = 20000
const TEXTO_DIGITAR_MAX = 2000
const COORDENADA_MAX = 20000

/** Estados possíveis de um pedido. */
const ESTADOS = {
  pendente: 'pendente',
  aceito: 'aceito',
  recusado: 'recusado',
}

/** Depois disto, um pedido é lixo de sessão antiga e não deve acender a tela. */
const VALIDADE_MS = 60 * 60 * 1000

/** Por quanto tempo uma resposta que o agente não leu ainda atende o mesmo pedido feito de novo. */
const RESPOSTA_NAO_LIDA_MS = 10 * 60 * 1000

/**
 * Nome de arquivo que não sai da pasta: o formato de todo id que `registrar`
 * gera. É também o único id que `ler` e `resolver` alcançam.
 */
const ID_SEGURO = /^[\w.-]+$/

/**
 * Valida e normaliza o que veio da linha de comando.
 *
 * Função pura: é a fronteira onde texto vindo de fora vira dado confiável.
 *
 * @param {unknown} acao
 * @param {unknown} opcoes
 * @returns {{ acao: string, comCommit: boolean, url?: string, modo?: string }}
 * @throws {Error} quando a ação não está na lista fechada.
 */
function normalizarPedido(acao, opcoes = {}) {
  const nome = typeof acao === 'string' ? acao.trim() : ''

  if (!ACOES_ACEITAS.includes(nome)) {
    throw new Error(
      `Ação não reconhecida: "${nome}". Aceita: ${ACOES_ACEITAS.join(', ')}.`,
    )
  }

  if (nome === 'rotina-criar') {
    return { acao: nome, comCommit: false, rotina: normalizeRoutine(opcoes?.rotina) }
  }

  if (nome === 'rotina-remover') {
    const rotinaId = typeof opcoes?.rotinaId === 'string' ? opcoes.rotinaId.trim() : ''
    if (!ID_ROTINA.test(rotinaId)) throw new Error('Informe o id da rotina (veja "felixo rotina listar").')
    return { acao: nome, comCommit: false, rotinaId }
  }

  if (nome === 'sistema-aplicar') {
    // Só a forma: a lista fechada de receitas e valores é conferida no app, ao aplicar.
    const receita = typeof opcoes?.receita === 'string' ? opcoes.receita : ''
    const params = Object.entries(opcoes?.params ?? {})
    if (!/^[a-z-]{1,40}$/.test(receita)) throw new Error('Informe a receita (veja "felixo sistema listar").')
    if (params.length > 8 || params.some(([, valor]) => typeof valor !== 'string' || valor.length > 200)) {
      throw new Error('Parâmetros inválidos (texto de até 200 caracteres).')
    }
    return { acao: nome, comCommit: false, receita, params: Object.fromEntries(params) }
  }

  if (nome === 'sistema-desfazer') {
    const mudancaId = typeof opcoes?.mudancaId === 'string' ? opcoes.mudancaId : ''
    if (!ID_MUDANCA.test(mudancaId)) throw new Error('Informe o id da mudança (veja "felixo sistema historico").')
    return { acao: nome, comCommit: false, mudancaId }
  }

  if (nome === 'abrir-pagina') {
    const url = normalizarUrlWeb(opcoes?.url)
    const modo = typeof opcoes?.modo === 'string' ? opcoes.modo.trim() : 'externo'

    if (!url) {
      throw new Error('Informe uma URL http:// ou https:// para abrir.')
    }

    if (!MODOS_ABERTURA_PAGINA.includes(modo)) {
      throw new Error(
        `Modo de abertura nao reconhecido: "${modo}". Aceitos: ${MODOS_ABERTURA_PAGINA.join(', ')}.`,
      )
    }

    // Perfil do navegador interno (por NOME; o app resolve). Só faz sentido no
    // bloco embutido — o navegador do sistema tem os perfis dele.
    const perfil = typeof opcoes?.perfil === 'string' ? opcoes.perfil.trim() : ''
    if (perfil && modo !== 'embutido') {
      throw new Error('O perfil so vale com --embedded (bloco Pagina Web).')
    }
    if (perfil.length > PERFIL_NOME_MAX) {
      throw new Error(`Nome de perfil muito grande (maximo ${PERFIL_NOME_MAX} caracteres).`)
    }

    return { acao: nome, comCommit: false, url, modo, ...(perfil ? { perfil } : {}) }
  }

  // Olhar um bloco Página Web (captura de tela ou DOM). Sempre pendente até a
  // pessoa permitir no cartão: a página pode estar logada como ela. Nada aqui
  // clica, digita ou lê cookie — só "olhar", e só estes dois jeitos.
  if (nome === 'pagina-inspecionar') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    const tipo = typeof opcoes?.tipo === 'string' ? opcoes.tipo.trim() : ''
    if (!idDoElemento) {
      throw new Error('Informe o id do bloco Página Web (veja "felixo canvas listar").')
    }
    if (idDoElemento.length > ID_ELEMENTO_MAX) {
      throw new Error(`Id do bloco muito grande (máximo ${ID_ELEMENTO_MAX} caracteres).`)
    }
    if (!TIPOS_INSPECAO_PAGINA.includes(tipo)) {
      throw new Error(`Tipo de inspeção não reconhecido: "${tipo}". Aceitos: ${TIPOS_INSPECAO_PAGINA.join(', ')}.`)
    }
    if (tipo === 'estrutura') {
      const seletor = typeof opcoes?.seletor === 'string' ? opcoes.seletor.trim() : ''
      if (seletor && (seletor.length > 200 || /[\u0000-\u001f]/.test(seletor))) {
        throw new Error('Seletor inválido (até 200 caracteres, sem caractere de controle).')
      }
      const bruta = opcoes?.profundidade
      const profundidade = bruta === undefined || bruta === true || bruta === '' ? undefined : Number(bruta)
      if (profundidade !== undefined && !(Number.isInteger(profundidade) && profundidade >= 1 && profundidade <= 40)) {
        throw new Error('Profundidade inválida (inteiro de 1 a 40).')
      }
      return { acao: nome, comCommit: false, idDoElemento, tipo, ...(seletor ? { seletor } : {}), ...(profundidade ? { profundidade } : {}) }
    }
    if (tipo === 'rede') {
      const filtro = normalizarFiltroDeRede(opcoes?.filtro)
      return { acao: nome, comCommit: false, idDoElemento, tipo, ...(filtro ? { filtro } : {}) }
    }
    return { acao: nome, comCommit: false, idDoElemento, tipo }
  }

  // Agir num bloco Página Web (clicar, digitar). Pendente até a pessoa abrir
  // uma sessão curta no cartão; dentro dela o app atende sozinho (ver
  // agent-webpage-act-ipc-handlers.cjs). O texto digitado só mora neste
  // arquivo enquanto o pedido está pendente: `resolver` o apaga.
  if (nome === 'pagina-agir') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    const tipo = typeof opcoes?.tipo === 'string' ? opcoes.tipo.trim() : ''
    if (!idDoElemento) {
      throw new Error('Informe o id do bloco Página Web (veja "felixo canvas listar").')
    }
    if (idDoElemento.length > ID_ELEMENTO_MAX) {
      throw new Error(`Id do bloco muito grande (máximo ${ID_ELEMENTO_MAX} caracteres).`)
    }
    if (!TIPOS_ACAO_PAGINA.includes(tipo)) {
      throw new Error(`Ação na página não reconhecida: "${tipo}". Aceitas: ${TIPOS_ACAO_PAGINA.join(', ')}.`)
    }
    if (tipo === 'clicar') {
      const coordenada = (valor) =>
        (typeof valor === 'number' || (typeof valor === 'string' && valor.trim() !== '')) && Number.isFinite(Number(valor))
          ? Math.round(Number(valor))
          : NaN
      const x = coordenada(opcoes?.x)
      const y = coordenada(opcoes?.y)
      if (!(x >= 0 && x <= COORDENADA_MAX && y >= 0 && y <= COORDENADA_MAX)) {
        throw new Error(`Informe x e y do clique em pixels CSS da página (0 a ${COORDENADA_MAX}).`)
      }
      return { acao: nome, comCommit: false, idDoElemento, tipo, x, y }
    }
    if (tipo === 'rolar') {
      const dy = Number(opcoes?.dy)
      if (!Number.isFinite(dy) || Math.round(dy) === 0 || Math.abs(dy) > ROLAGEM_MAX) {
        throw new Error(`Informe dy, quantos pixels rolar na vertical (positivo desce, negativo sobe; 1 a ${ROLAGEM_MAX}).`)
      }
      return { acao: nome, comCommit: false, idDoElemento, tipo, dy: Math.round(dy) }
    }
    if (tipo === 'tecla') {
      const tecla = typeof opcoes?.tecla === 'string' ? opcoes.tecla.trim() : ''
      if (!TECLAS_PAGINA.includes(tecla)) {
        throw new Error(`Tecla não permitida: "${tecla}". Aceitas: ${TECLAS_PAGINA.join(', ')}.`)
      }
      return { acao: nome, comCommit: false, idDoElemento, tipo, tecla }
    }
    const texto = typeof opcoes?.texto === 'string' ? opcoes.texto : ''
    if (!texto) throw new Error('Informe o texto a digitar.')
    if (texto.length > TEXTO_DIGITAR_MAX) {
      throw new Error(`Texto muito grande (máximo ${TEXTO_DIGITAR_MAX} caracteres).`)
    }
    return { acao: nome, comCommit: false, idDoElemento, tipo, texto }
  }

  // Leitura: nada aqui decide SE o elemento existe (isso é responsabilidade
  // de quem atende o pedido, que tem acesso ao canvas de verdade) — só que o
  // pedido chegou com o que ele precisa pra ser atendido.
  if (nome === 'canvas-ler') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    if (!idDoElemento) {
      throw new Error('Informe o id do elemento do canvas a ler.')
    }
    return { acao: nome, comCommit: false, idDoElemento }
  }

  if (nome === 'canvas-listar') {
    return { acao: nome, comCommit: false }
  }

  // Escrita: fica pendente até confirmação humana (ver agent-canvas-write-
  // ipc-handlers.cjs). Este pedido não decide SE o elemento aceita escrita —
  // isso é responsabilidade de quem atende, com o canvas de verdade na mão.
  if (nome === 'canvas-escrever') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    const conteudo = typeof opcoes?.conteudo === 'string' ? opcoes.conteudo : ''

    if (!idDoElemento) {
      throw new Error('Informe o id do elemento do canvas a escrever.')
    }
    if (!opcoes || typeof opcoes.conteudo !== 'string') {
      throw new Error('Informe o conteúdo a escrever.')
    }
    if (conteudo.length > CONTEUDO_ESCRITA_MAX) {
      throw new Error(`Conteúdo muito grande (máximo ${CONTEUDO_ESCRITA_MAX} caracteres).`)
    }

    return { acao: nome, comCommit: false, idDoElemento, conteudo }
  }

  // Espera: só observa outro terminal, então o app resolve sozinho, como a leitura.
  if (nome === 'canvas-esperar') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    const { condicao, padrao, ociosidadeMs, timeoutMs } = opcoes ?? {}
    if (!idDoElemento) throw new Error('Informe o id do terminal a esperar.')
    if (!CONDICOES_DE_ESPERA.includes(condicao)) {
      throw new Error('Use --ate=ocioso, --ate=saiu ou --ate=texto:<regex>.')
    }
    if (condicao === 'texto') {
      if (typeof padrao !== 'string' || !padrao || padrao.length > PADRAO_MAX) {
        throw new Error(`Informe o que esperar com --ate=texto:<regex> (até ${PADRAO_MAX} caracteres).`)
      }
      try {
        new RegExp(padrao, 'm')
      } catch {
        throw new Error(`Expressão regular inválida: ${padrao}`)
      }
    }
    if (!Number.isInteger(ociosidadeMs) || ociosidadeMs < 1000 || ociosidadeMs > 60 * 60 * 1000) {
      throw new Error('A ociosidade vai de 1s a 60m.')
    }
    if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > ESPERA_MAX_MS) {
      throw new Error(`O timeout vai de 1s a ${ESPERA_MAX_MS / 60000}m; para esperar mais, chame de novo.`)
    }
    return { acao: nome, comCommit: false, idDoElemento, condicao, ...(condicao === 'texto' ? { padrao } : {}), ociosidadeMs, timeoutMs }
  }

  // Envio: fica pendente até a pessoa confirmar (ver agent-canvas-write-ipc-handlers.cjs).
  if (nome === 'canvas-enviar') {
    const idDoElemento = typeof opcoes?.idDoElemento === 'string' ? opcoes.idDoElemento.trim() : ''
    const origemTerminalId = typeof opcoes?.origemTerminalId === 'string' ? opcoes.origemTerminalId : ''
    if (!idDoElemento) throw new Error('Informe o id do terminal de destino.')
    if (!origemTerminalId.startsWith('canvas:')) {
      throw new Error('Este comando só funciona dentro de um terminal do canvas.')
    }
    const texto = normalizarTextoDeEnvio(opcoes?.texto)
    return { acao: nome, comCommit: false, idDoElemento, origemTerminalId, texto, semEnter: opcoes?.semEnter === true }
  }

  // Pergunta: a pessoa responde clicando numa das opções. O pedido carrega
  // só texto — quem responde é sempre um humano, e a resposta devolvida ao
  // agente é uma das opções que ELE mesmo ofereceu (nunca texto livre).
  if (nome === 'perguntar') {
    const pergunta = typeof opcoes?.pergunta === 'string' ? opcoes.pergunta.trim() : ''
    if (!pergunta) throw new Error('Informe a pergunta.')
    if (pergunta.length > PERGUNTA_MAX) {
      throw new Error(`Pergunta muito grande (máximo ${PERGUNTA_MAX} caracteres).`)
    }
    const bruto = Array.isArray(opcoes?.opcoes) ? opcoes.opcoes : []
    const lista = bruto.map((item) => {
      const label = typeof item === 'string' ? item : item?.label
      const descricao = typeof item === 'object' && typeof item?.descricao === 'string' ? item.descricao.trim() : ''
      const texto = typeof label === 'string' ? label.trim() : ''
      if (!texto) throw new Error('Toda opção precisa de um texto.')
      if (texto.length > OPCAO_LABEL_MAX) {
        throw new Error(`Opção muito grande (máximo ${OPCAO_LABEL_MAX} caracteres).`)
      }
      if (descricao.length > OPCAO_DESCRICAO_MAX) {
        throw new Error(`Descrição da opção muito grande (máximo ${OPCAO_DESCRICAO_MAX} caracteres).`)
      }
      return descricao ? { label: texto, descricao } : { label: texto }
    })
    if (lista.length < OPCOES_MIN || lista.length > OPCOES_MAX) {
      throw new Error(`Informe de ${OPCOES_MIN} a ${OPCOES_MAX} opções.`)
    }
    return { acao: nome, comCommit: false, pergunta, opcoes: lista }
  }

  // Script de usuário (Tampermonkey nativo). `registrar` fica pendente até a pessoa ler o código e
  // aceitar; `remover`, `ativar` e `desativar` só reduzem o que roda e o app atende sozinho.
  if (nome === 'pagina-script') {
    const operacao = typeof opcoes?.operacao === 'string' ? opcoes.operacao.trim() : ''
    if (!['registrar', 'remover', 'ativar', 'desativar'].includes(operacao)) {
      throw new Error(`Operação de script não reconhecida: "${operacao}". Aceitas: registrar, remover, ativar, desativar.`)
    }
    if (operacao === 'registrar') {
      return { acao: nome, comCommit: false, operacao, ...normalizarScript(opcoes) }
    }
    const scriptId = typeof opcoes?.scriptId === 'string' ? opcoes.scriptId.trim() : ''
    if (!/^us-[a-z0-9]{1,16}$/.test(scriptId)) throw new Error('Informe o id do script (veja "felixo browser script list").')
    return { acao: nome, comCommit: false, operacao, scriptId }
  }

  // Comando git/gh com OUTRA conta do GitHub. Só carrega o pedido: quem roda é o app, depois do
  // clique da pessoa (ver github-request-ipc-handlers.cjs). Nunca shell: executável + argv.
  if (nome === 'github-comando') {
    const conta = typeof opcoes?.conta === 'string' ? opcoes.conta.trim() : ''
    const motivo = typeof opcoes?.motivo === 'string' ? opcoes.motivo.trim() : ''
    const executavel = typeof opcoes?.executavel === 'string' ? opcoes.executavel.trim() : ''
    const cwd = typeof opcoes?.cwd === 'string' ? opcoes.cwd : ''
    if (!conta || conta.length > GITHUB_CONTA_MAX) {
      throw new Error(`Informe a conta (login ou id da sessão, até ${GITHUB_CONTA_MAX} caracteres).`)
    }
    if (motivo.length > GITHUB_MOTIVO_MAX) {
      throw new Error(`Motivo muito grande (máximo ${GITHUB_MOTIVO_MAX} caracteres).`)
    }
    if (!GITHUB_EXECUTAVEIS.includes(executavel)) {
      throw new Error(`Só ${GITHUB_EXECUTAVEIS.join(' e ')} são aceitos, não "${executavel}".`)
    }
    const args = opcoes?.args
    if (!Array.isArray(args) || args.length > GITHUB_ARGS_MAX) {
      throw new Error(`Informe os argumentos do comando (até ${GITHUB_ARGS_MAX}).`)
    }
    for (const arg of args) {
      if (typeof arg !== 'string' || arg.length > GITHUB_ARG_MAX || arg.includes('\0')) {
        throw new Error(`Argumento inválido (texto de até ${GITHUB_ARG_MAX} caracteres, sem caractere nulo).`)
      }
    }
    const bloqueio = motivoDeBloqueioGithub(executavel, args)
    if (bloqueio) throw new Error(bloqueio)
    if (!cwd || !path.isAbsolute(cwd)) throw new Error('A pasta do comando precisa ser um caminho absoluto.')
    const terminalId = typeof opcoes?.terminalId === 'string' && opcoes.terminalId ? opcoes.terminalId : null
    return { acao: nome, comCommit: false, conta, motivo, executavel, args: [...args], cwd, terminalId }
  }

  // Lote de agentes: o coordenador só propõe as tasks. Quem abre os terminais
  // é o app, depois da pessoa aceitar, e dentro dos tetos do orquestrador.
  if (nome === 'abrir-agentes') {
    const bruto = Array.isArray(opcoes?.tarefas) ? opcoes.tarefas : []
    if (bruto.length === 0) throw new Error('Informe ao menos uma task para abrir um agente.')
    if (bruto.length > AGENTES_LOTE_MAX) {
      throw new Error(`Lote grande demais (máximo ${AGENTES_LOTE_MAX} tasks por pedido).`)
    }
    const tarefas = bruto.map((item) => {
      // Texto solto: a primeira linha é o título e o resto é o contexto.
      const linhas = typeof item === 'string' ? item.split(/\r?\n/) : []
      const objeto = typeof item === 'object' && item !== null
      const titulo = (objeto ? String(item.titulo ?? '') : (linhas[0] ?? '')).trim()
      const contexto = (objeto ? String(item.contexto ?? '') : linhas.slice(1).join('\n')).trim()
      if (!titulo) throw new Error('Toda task precisa de um título.')
      if (titulo.length > AGENTE_TITULO_MAX) {
        throw new Error(`Título de task muito grande (máximo ${AGENTE_TITULO_MAX} caracteres).`)
      }
      if (contexto.length > AGENTE_CONTEXTO_MAX) {
        throw new Error(`Contexto de task muito grande (máximo ${AGENTE_CONTEXTO_MAX} caracteres).`)
      }
      return contexto ? { titulo, contexto } : { titulo }
    })
    return { acao: nome, comCommit: false, tarefas }
  }

  return { acao: nome, comCommit: opcoes?.comCommit === true }
}

/**
 * Filtro de `browser network`: trecho do endereço, método e status. Opção sem
 * valor é erro, para o agente não achar que filtrou.
 *
 * @param {{ url?: unknown, metodo?: unknown, status?: unknown }|undefined} bruto
 * @returns {{ url?: string, metodo?: string, status?: string }|null}
 */
function normalizarFiltroDeRede(bruto) {
  const filtro = {}
  const formatos = {
    url: [/^[^\u0000-\u001f]{1,200}$/, 'Informe o trecho do endereço com --url=<trecho> (até 200 caracteres).'],
    metodo: [/^[A-Za-z]{1,10}$/, 'Informe o método com --metodo=GET, POST…'],
    status: [/^(0|[1-5]xx|[1-5]\d\d)$/i, 'Informe o status com --status=404, 4xx ou 0 (falhou).'],
  }
  for (const [nome, [formato, erro]] of Object.entries(formatos)) {
    const valor = bruto?.[nome]
    if (valor === undefined) continue
    if (typeof valor !== 'string' || !formato.test(valor)) throw new Error(erro)
    filtro[nome] = valor
  }
  return Object.keys(filtro).length ? filtro : null
}

/**
 * URL que pode atravessar o canal de pedidos: exatamente o que a política
 * única de URL externa aceita como página web (controles, invisíveis, espaço
 * e esquema fora de http/https ficam de fora na entrada, com erro claro para
 * o agente). Devolve o texto aparado, não a forma serializada, para o pedido
 * gravado continuar sendo o que o agente escreveu; quem abre serializa de novo.
 *
 * @param {unknown} valor
 * @returns {string}
 */
function normalizarUrlWeb(valor) {
  if (typeof valor !== 'string') return ''

  const url = valor.trim()
  return classifyExternalUrl(url, EXTERNAL_WEB_SCHEMES).ok ? url : ''
}

/**
 * Um pedido só vale enquanto a sessão que o criou faz sentido.
 *
 * Sem isso, um pedido esquecido de ontem acenderia o painel hoje e a pessoa
 * confirmaria uma escrita que ninguém está esperando.
 *
 * @param {{ pedidoEm?: string }} pedido
 * @param {number} agora
 * @returns {boolean}
 */
function pedidoAindaVale(pedido, agora) {
  // Só texto: `Date.parse` converte o valor em texto antes, e uma lista com a
  // data dentro (arquivo escrito à mão) passaria por data válida.
  if (typeof pedido?.pedidoEm !== 'string') return false
  const instante = Date.parse(pedido.pedidoEm)
  return Number.isFinite(instante) && agora - instante < VALIDADE_MS
}

/**
 * Chave de ordem da fila. `pedidoEm` que não é texto vai para o começo em vez
 * de lançar no `localeCompare` — o que derrubaria a listagem de todos os
 * consumidores da pasta (Fetch All, perguntas, canvas, navegador).
 *
 * @param {{ pedidoEm?: unknown }} pedido
 * @returns {string}
 */
function chaveDeOrdem(pedido) {
  return typeof pedido.pedidoEm === 'string' ? pedido.pedidoEm : ''
}

/**
 * Cria o repositório de pedidos.
 *
 * @param {object} opcoes
 * @param {string} opcoes.pasta - onde os pedidos ficam (`appPaths.agentRequests`).
 * @param {object} [opcoes.sistemaDeArquivos] - injeção para teste.
 * @param {() => number} [opcoes.agora] - injeção para teste.
 * @param {{ terminalId: string, agente: string, chave: string } | null} [opcoes.credencial] - do terminal que pede (`lerCredencial`); assina os pedidos.
 * @returns {object}
 */
function criarRepositorioDePedidos(opcoes) {
  const { pasta, sistemaDeArquivos = fs, agora = () => Date.now(), credencial = null } = opcoes

  /**
   * Registra um pedido novo e devolve o registro gravado.
   *
   * @param {string} acao
   * @param {{ comCommit?: boolean, origem?: string, url?: string, modo?: string }} [detalhes]
   * @returns {{ id: string, acao: string, comCommit: boolean, estado: string, pedidoEm: string, origem: string, url?: string, modo?: string }}
   */
  function registrar(acao, detalhes = {}) {
    return gravarNovo(normalizarPedido(acao, detalhes), detalhes)
  }

  /**
   * `registrar` para quem pode repetir o comando: o mesmo pedido, do mesmo terminal, que ainda espera a
   * pessoa é devolvido em vez de virar outro aviso. Com `retomarResposta` (comandos que ficam esperando)
   * vale também o que ela respondeu há pouco e o agente não leu, porque o comando dele foi cortado antes:
   * ele recebe aquela resposta, e nada roda duas vezes.
   *
   * @param {string} acao
   * @param {object} [detalhes] - como em `registrar`.
   * @param {{ retomarResposta?: boolean }} [opcoes]
   */
  function pedir(acao, detalhes = {}, { retomarResposta = false } = {}) {
    const normalizado = normalizarPedido(acao, detalhes)
    const repeticao = createHmac('sha256', credencial?.chave ?? '')
      .update(JSON.stringify([normalizado, detalhes.origem ?? '']))
      .digest('hex')
    const instante = agora()
    const anterior = lerTodos().find(
      (pedido) =>
        pedido.repeticao === repeticao &&
        (pedido.estado === ESTADOS.pendente
          ? pedidoAindaVale(pedido, instante)
          : retomarResposta && !pedido.entregueEm && instante - Date.parse(pedido.resolvidoEm) < RESPOSTA_NAO_LIDA_MS),
    )
    return anterior ?? gravarNovo(normalizado, detalhes, repeticao)
  }

  function gravarNovo(normalizado, detalhes, repeticao) {
    const instante = new Date(agora()).toISOString()
    const semAutor = {
      id: `${instante.replace(/[:.]/g, '-')}-${Math.random().toString(36).slice(2, 8)}`,
      ...normalizado,
      estado: ESTADOS.pendente,
      pedidoEm: instante,
      origem: typeof detalhes.origem === 'string' ? detalhes.origem : '',
      ...(repeticao ? { repeticao } : {}),
    }
    const pedido = credencial ? assinarPedido(semAutor, credencial) : semAutor

    sistemaDeArquivos.mkdirSync(pasta, { recursive: true })
    sistemaDeArquivos.writeFileSync(
      path.join(pasta, `${pedido.id}.json`),
      `${JSON.stringify(pedido, null, 2)}\n`,
      'utf8',
    )
    return pedido
  }

  /**
   * Lista os pedidos pendentes que ainda valem, do mais antigo ao mais novo.
   *
   * Arquivo ilegível é ignorado em silêncio: um JSON corrompido não pode
   * impedir a pessoa de ver os pedidos legítimos ao lado dele.
   *
   * `incluirVencidos: true` traz também os pendentes que passaram da
   * validade. É para quem dá desfecho a eles — sem isso o agente leria
   * "pendente" para sempre —, nunca para o que aparece na tela.
   *
   * @param {{ acao?: string, incluirVencidos?: boolean }} [filtro]
   * @returns {Array<object>}
   */
  function listarPendentes(filtro = {}) {
    const instante = agora()
    const acao = typeof filtro?.acao === 'string' ? filtro.acao : ''
    const incluirVencidos = filtro?.incluirVencidos === true

    return lerTodos()
      .filter(
        (pedido) =>
          pedido.estado === ESTADOS.pendente &&
          (incluirVencidos || pedidoAindaVale(pedido, instante)) &&
          (!acao || pedido.acao === acao),
      )
      .sort((a, b) => chaveDeOrdem(a).localeCompare(chaveDeOrdem(b)))
  }

  /**
   * Todos os pedidos de uma ação, em qualquer estado: o histórico que os limites de envio consultam.
   *
   * @param {{ acao?: string }} [filtro]
   * @returns {Array<object>}
   */
  function listar({ acao } = {}) {
    return lerTodos().filter((pedido) => !acao || pedido.acao === acao)
  }

  /**
   * Marca o desfecho de um pedido. Só o app chama isto, depois do clique.
   *
   * @param {string} id
   * @param {{ aceito: boolean, resultado?: object }} desfecho
   * @returns {object|null} o pedido atualizado, ou `null` se ele não existe.
   */
  function resolver(id, desfecho) {
    // Pela mesma leitura de `ler`: um arquivo reescrito com outro id dentro
    // não recebe o desfecho do pedido que a pessoa decidiu.
    const pedido = ler(id)

    if (!pedido) {
      return null
    }

    const atualizado = {
      ...pedido,
      estado: desfecho?.aceito === true ? ESTADOS.aceito : ESTADOS.recusado,
      resolvidoEm: new Date(agora()).toISOString(),
      resultado: desfecho?.resultado ?? null,
    }
    // O que o agente digitou (pode ser senha) não fica no disco depois do desfecho.
    delete atualizado.texto
    // Sem crachá a marca de repetição é um resumo simples, e dá para adivinhar um texto curto por ele.
    if ('texto' in pedido && !pedido.autor) delete atualizado.repeticao

    sistemaDeArquivos.writeFileSync(
      arquivoDoPedido(pedido.id),
      `${JSON.stringify(atualizado, null, 2)}\n`,
      'utf8',
    )
    return atualizado
  }

  /** O agente leu o desfecho: repetir o comando depois disto é um pedido novo. */
  function marcarEntregue(id) {
    const pedido = ler(id)
    if (!pedido?.repeticao || pedido.estado === ESTADOS.pendente || pedido.entregueEm) return
    try {
      sistemaDeArquivos.writeFileSync(
        arquivoDoPedido(id),
        `${JSON.stringify({ ...pedido, entregueEm: new Date(agora()).toISOString() }, null, 2)}\n`,
        'utf8',
      )
    } catch {
      // A resposta já está com o agente; no pior caso ela é entregue de novo.
    }
  }

  /**
   * Lê um pedido pelo id, em qualquer estado. É como o comando descobre o
   * desfecho de um pedido que ele mesmo deixou.
   *
   * O id é o nome do arquivo, e o conteúdo precisa dizer o mesmo id: um
   * `a.json` com `"id": "b"` dentro apareceria na tela como o pedido b e, na
   * hora de decidir, o app leria o `b.json` — a pessoa veria um pedido e
   * atenderia outro. Id com caractere fora do nome de arquivo nunca foi
   * gravado por `registrar`, e não é lido.
   *
   * @param {string} id
   * @returns {object|null}
   */
  function ler(id) {
    const nome = String(id)
    return ID_SEGURO.test(nome) ? lerPedido(nome) : null
  }

  /** @returns {Array<object>} */
  function lerTodos() {
    let nomes

    try {
      nomes = sistemaDeArquivos.readdirSync(pasta)
    } catch {
      return []
    }

    // Só o que `ler` também leria (ver lá): um arquivo com outro id dentro, ou
    // com um nome que `resolver` não alcança, ficaria na tela sem desfecho
    // possível — ou seria atendido como outro pedido.
    return nomes
      .filter((nome) => nome.endsWith('.json'))
      .map((nome) => nome.slice(0, -'.json'.length))
      .filter((nome) => ID_SEGURO.test(nome))
      .map((nome) => lerPedido(nome))
      .filter(Boolean)
  }

  /** @returns {string} */
  function arquivoDoPedido(id) {
    return path.join(pasta, `${id}.json`)
  }

  /** O pedido do `<id>.json`, só se o id de dentro for o próprio nome. */
  function lerPedido(id) {
    const pedido = lerArquivo(arquivoDoPedido(id))
    return pedido?.id === id ? pedido : null
  }

  /** @returns {object|null} */
  function lerArquivo(arquivo) {
    try {
      const bruto = JSON.parse(sistemaDeArquivos.readFileSync(arquivo, 'utf8'))
      return bruto && typeof bruto === 'object' && typeof bruto.id === 'string' ? bruto : null
    } catch {
      return null
    }
  }

  return { registrar, pedir, listar, listarPendentes, resolver, marcarEntregue, ler }
}

module.exports = {
  ACOES_ACEITAS,
  CONTEUDO_ESCRITA_MAX,
  OPCOES_MAX,
  OPCOES_MIN,
  AGENTES_LOTE_MAX,
  ESTADOS,
  MODOS_ABERTURA_PAGINA,
  TECLAS_PAGINA,
  TIPOS_ACAO_PAGINA,
  TIPOS_INSPECAO_PAGINA,
  VALIDADE_MS,
  criarRepositorioDePedidos,
  normalizarUrlWeb,
  normalizarPedido,
  pedidoAindaVale,
}
