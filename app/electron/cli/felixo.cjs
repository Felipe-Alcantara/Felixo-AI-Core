'use strict'

/**
 * @module felixo
 * O comando `felixo`, exposto no PATH dos terminais que o canvas abre.
 *
 * Existe para que **qualquer** agente — Claude, Codex, Gemini, o que vier —
 * consiga usar as ferramentas do app sem saber nada da nossa arquitetura: ele
 * roda um comando e lê texto, como faria com `git` ou `ls`.
 *
 * Este processo é Node puro. Ele não fala com o Electron, não abre porta e não
 * carrega nada do renderer: o Fetch All inteiro (`fetch-all-service` e os
 * módulos em `fetch-all/`) não depende do Electron, e `getAppPaths()` resolve as
 * mesmas pastas do app mesmo fora dele. Então a varredura roda aqui, no
 * processo do agente, lendo a mesma configuração e gravando o mesmo relatório.
 *
 * O que **não** roda aqui é escrita. `pull`, `push` e `commit` continuam
 * existindo só dentro do app, atrás de um clique da pessoa. Este comando sabe
 * apenas deixar um pedido — e a garantia é estrutural: o código que escreve não
 * está no caminho que o agente alcança.
 */

const nodeFs = require('node:fs')
const nodePath = require('node:path')
const { getAppPaths } = require('../core/app-paths.cjs')
const { CODIGO_MAX } = require('../services/agent-userscripts.cjs')
const { describeRoutine } = require('../core/routines.cjs')
const { createFetchAllService } = require('../services/fetch-all-service.cjs')
const {
  VALIDADE_MS,
  criarRepositorioDePedidos,
  pedidoAindaVale,
} = require('../services/fetch-all/agent-requests.cjs')
const { comCrachaDoProcesso } = require('../services/agent-pass-process.cjs')
const { lerCredencial } = require('../services/agent-request-credential.cjs')
const { loadAgentScanState, saveAgentScanState } = require('./agent-scan-state.cjs')
const { AJUDA, formatarDominio, formatarElementos, formatarLeitura, formatarPlano } = require('./agent-command-output.cjs')
const { executarContexto } = require('./context-command.cjs')
const { executarRevisao } = require('./review-command.cjs')
const { executarSistema } = require('./system-command.cjs')
const { consultarDominio: consultarDominioPadrao } = require('../services/domains/registro-br-rdap.cjs')

/**
 * O DevTools usa scripts de desenvolvimento que não existem no app empacotado.
 * Ele só pode ser carregado quando esse subcomando for solicitado; um import
 * no topo faria até `felixo context read` falhar antes de ser roteado.
 *
 * @returns {{ AJUDA_DEVTOOLS: string, executarDevtools: Function }}
 */
function carregarDevtools() {
  return require('./felixo-devtools.cjs')
}

const AJUDA_DEVTOOLS_FALLBACK = `felixo devtools — automação da instância de desenvolvimento.

O subcomando DevTools não está disponível nesta instalação empacotada.`

/**
 * A ajuda geral continua disponível mesmo quando os scripts opcionais de
 * desenvolvimento não foram incluídos no pacote de produção.
 *
 * @returns {string}
 */
function obterAjudaDevtools() {
  try {
    return carregarDevtools().AJUDA_DEVTOOLS
  } catch {
    return AJUDA_DEVTOOLS_FALLBACK
  }
}

/**
 * Interpreta a linha de comando.
 *
 * Função pura, e é onde mora a regra de segurança: o verbo é procurado numa
 * lista fechada. Um verbo desconhecido vira ajuda, nunca uma tentativa.
 *
 * @param {string[]} argumentos - `process.argv.slice(2)`.
 * @returns {{ ferramenta: string, verbo: string, opcoes: Record<string, boolean> }}
 */
function interpretarArgumentos(argumentos) {
  const positivos = argumentos.filter((item) => !item.startsWith('--'))
  const opcoes = {}

  for (const item of argumentos) {
    if (item.startsWith('--')) {
      // `--chave=valor` guarda o valor (texto); `--chave` sozinha é uma opção
      // ligada. Só `--profile=Nome` usa o valor; o resto continua booleano.
      const igual = item.indexOf('=')
      if (igual > 2) {
        opcoes[item.slice(2, igual)] = item.slice(igual + 1)
      } else {
        opcoes[item.slice(2)] = true
      }
    }
  }

  return {
    ferramenta: positivos[0] ?? '',
    verbo: positivos[1] ?? '',
    argumento: positivos[2] ?? '',
    // Só `canvas escrever <id> <conteúdo>` usa um segundo argumento; os
    // demais verbos ignoram este campo. Contar em vez de checar verdade:
    // "" é um conteúdo válido (limpar a nota), e precisa se distinguir de
    // "o argumento nem foi passado".
    argumento2: positivos[3] ?? '',
    argumento2Fornecido: positivos.length > 3,
    // `perguntar "<pergunta>" <opção> <opção> ...`: tudo depois do verbo.
    restantes: positivos.slice(2),
    opcoes,
  }
}

/** Verbos aceitos. Lista fechada: nada de escrita mora aqui. */
const VERBOS = ['varrer', 'estado', 'pedir-execucao', 'ver-pedido']
const FERRAMENTAS_BROWSER = ['browser', 'navegador']
const FERRAMENTAS_CONTEXT = ['context', 'contexto']
const FERRAMENTAS_CANVAS = ['canvas']
const FERRAMENTAS_ROTINA = ['rotina', 'routine']
const VERBOS_BROWSER_ABRIR = ['open', 'abrir']
const VERBOS_BROWSER_STATUS = ['status', 'ver-pedido']
// Olhar um bloco Página Web: só leitura, mas sempre com a permissão da pessoa.
const VERBOS_BROWSER_CAPTURA = ['capture', 'captura', 'capturar']
const VERBOS_BROWSER_DOM = ['read', 'ler']
const VERBOS_BROWSER_LOGS = ['logs', 'log']
const VERBOS_BROWSER_REDE = ['network', 'rede']
const VERBOS_BROWSER_ESTRUTURA = ['dom', 'estrutura']
// Agir num bloco Página Web: só dentro de uma sessão curta que a pessoa abre no app.
const VERBOS_BROWSER_CLICAR = ['click', 'clicar']
const VERBOS_BROWSER_DIGITAR = ['type', 'digitar']
const VERBOS_BROWSER_ROLAR = ['scroll', 'rolar']
const VERBOS_BROWSER_TECLA = ['key', 'tecla']
const VERBOS_CANVAS_LISTAR = ['listar']
const VERBOS_CANVAS_LER = ['ler']
const FERRAMENTAS_PERGUNTAR = ['perguntar']
const FERRAMENTAS_DOMINIO = ['dominio', 'domain']
// Pergunta espera um clique humano, que demora mais que uma leitura: o agente
// precisa da resposta no stdout, então este comando BLOQUEIA até responderem.
// Fica abaixo dos 2 min em que o Bash do Claude Code corta um comando: cortado, ele perdia a resposta e o
// agente pedia tudo de novo. Quem repete o mesmo comando continua no mesmo pedido (`pedir`).
const PERGUNTAR_ESPERA_MAXIMA_MS = 90_000
const PERGUNTAR_ESPERA_INTERVALO_MS = 500
const VERBOS_CANVAS_ESCREVER = ['escrever']
const VERBOS_CANVAS_ESPERAR = ['esperar']
const VERBOS_CANVAS_ENVIAR = ['enviar']
const USO_ESPERAR = 'Uso: felixo canvas esperar <id> --ate=ocioso|saiu|texto:<regex> [--ociosidade=30s] [--timeout=90s] [--json]'
const USO_ENVIAR =
  'Uso: felixo canvas enviar <id> "<texto>" [--sem-enter] [--json]\nVárias linhas: felixo canvas enviar <id> --arquivo=<texto.txt>'
// O padrão fica abaixo dos 2 min em que o Bash do Claude Code corta um comando.
const ESPERAR_TIMEOUT_PADRAO_MS = 90_000
const ESPERAR_OCIOSIDADE_PADRAO_MS = 30_000
const VERBOS_CANVAS_STATUS = ['ver-pedido']
const VERBOS_CANVAS_ABRIR_AGENTES = ['abrir-agentes']
// Leitura é auto-resolvida pelo app (sem confirmação humana — ver
// agent-canvas-read-ipc-handlers.cjs), então uma espera curta aqui poupa o
// agente de ter que rodar "ver-pedido" ele mesmo no caso comum (app aberto).
const CANVAS_ESPERA_MAXIMA_MS = 4000
const CANVAS_ESPERA_INTERVALO_MS = 150
/** Comando que não espera a pessoa: o tempo de o app atender sozinho o que ela já liberou. */
const LIBERADO_ESPERA_MAXIMA_MS = 3000

/**
 * Executa o comando e devolve o que imprimir e com qual código de saída.
 *
 * Recebe as dependências por parâmetro para o teste não precisar de disco real
 * nem de uma varredura de verdade.
 *
 * @param {string[]} argumentos
 * @param {object} [dependencias]
 * @returns {Promise<{ saida: string, erro?: string, codigo: number }>}
 */
async function executar(argumentos, dependencias = {}) {
  if (argumentos[0] === 'devtools') {
    try {
      const { executarDevtools } = carregarDevtools()
      return executarDevtools(argumentos.slice(1), dependencias.devtools)
    } catch (error) {
      return {
        saida: '',
        erro: `O comando DevTools não está disponível nesta instalação. ${error?.message ?? ''}`.trim(),
        codigo: 1,
      }
    }
  }
  if (FERRAMENTAS_CONTEXT.includes(argumentos[0])) {
    return executarContexto(argumentos.slice(1), dependencias.contexto)
  }
  if (argumentos[0] === 'revisao') {
    return executarRevisao(argumentos.slice(1), dependencias.revisao)
  }
  // Parser próprio: o geral quebra `--conta x` e engole o `--` que separa o comando pedido.
  if (argumentos[0] === 'github') {
    return executarGithub(argumentos.slice(1), dependencias)
  }
  const {
    criarServico = () => criarServicoPadrao(),
    criarPedidos = criarPedidosPadrao,
    diretorioAtual = () => process.cwd(),
    esperar: esperarRapido = esperarPadrao,
    gravarRelatorio = gravarRelatorioPadrao,
    gravarEstado = gravarEstadoPadrao,
    lerEstado = lerEstadoPadrao,
    agora = () => Date.now(),
  } = dependencias

  const { ferramenta, verbo, argumento, argumento2, argumento2Fornecido, restantes, opcoes } =
    interpretarArgumentos(argumentos)

  // Só leitura, num serviço público: não passa pela fila de pedidos nem precisa do app aberto.
  if (FERRAMENTAS_DOMINIO.includes(ferramenta)) {
    if (!verbo) return { saida: '', erro: 'Informe o domínio: felixo dominio <nome.com.br> [--json]', codigo: 2 }
    const { consultarDominio = consultarDominioPadrao } = dependencias
    const resultado = await consultarDominio(verbo)
    if (!resultado.ok) return { saida: '', erro: resultado.message, codigo: resultado.invalido ? 2 : 1 }
    return { saida: opcoes.json ? JSON.stringify(resultado, null, 2) : formatarDominio(resultado, agora()), codigo: 0 }
  }

  if (FERRAMENTAS_BROWSER.includes(ferramenta)) {
    if (VERBOS_BROWSER_ABRIR.includes(verbo)) {
      if (!argumento) {
        return { saida: '', erro: 'Informe a URL da página a abrir.', codigo: 2 }
      }

      try {
        const perfil = opcoes.profile ?? opcoes.perfil
        if (perfil === true) {
          return { saida: '', erro: 'Informe o perfil com --profile=<nome> (sem espaço antes do nome).', codigo: 2 }
        }
        const pedidos = criarPedidos()
        const pedido = pedidos.pedir('abrir-pagina', {
          url: argumento,
          modo: opcoes.embedded === true || opcoes.embutido === true ? 'embutido' : 'externo',
          ...(typeof perfil === 'string' ? { perfil } : {}),
          origem: diretorioAtual(),
        })
        const atendido = await atendidoPeloApp(pedidos, pedido, esperarRapido, opcoes)
        if (atendido) return atendido

        if (opcoes.json === true) {
          return { saida: JSON.stringify({ ok: true, pedido }, null, 2), codigo: 0 }
        }

        return {
          saida: [
            `Pedido registrado: ${pedido.id}`,
            `URL: ${pedido.url}`,
            `Destino: ${pedido.modo}`,
            ...(pedido.perfil ? [`Perfil: ${pedido.perfil}`] : []),
            '',
            'O app mostra o pedido e a pessoa escolhe entre o navegador, a Página Web',
            'ou recusar. O destino acima é só a sugestão.',
            `Para acompanhar: felixo browser status ${pedido.id}`,
          ].join('\n'),
          codigo: 0,
        }
      } catch (error) {
        return {
          saida: '',
          erro: error instanceof Error ? error.message : 'Nao foi possivel registrar o pedido.',
          codigo: 2,
        }
      }
    }

    const tipoDeInspecao = VERBOS_BROWSER_CAPTURA.includes(verbo) ? 'captura' : VERBOS_BROWSER_DOM.includes(verbo) ? 'dom' : VERBOS_BROWSER_LOGS.includes(verbo) ? 'logs' : VERBOS_BROWSER_ESTRUTURA.includes(verbo) ? 'estrutura' : VERBOS_BROWSER_REDE.includes(verbo) ? 'rede' : null
    const tipoDeAcao = VERBOS_BROWSER_CLICAR.includes(verbo) ? 'clicar' : VERBOS_BROWSER_DIGITAR.includes(verbo) ? 'digitar' : VERBOS_BROWSER_ROLAR.includes(verbo) ? 'rolar' : VERBOS_BROWSER_TECLA.includes(verbo) ? 'tecla' : null
    if (tipoDeInspecao || tipoDeAcao) {
      const { esperar = esperarPadrao, esperaMaximaMs = PERGUNTAR_ESPERA_MAXIMA_MS } = dependencias
      if (!argumento) {
        return { saida: '', erro: 'Informe o id do bloco Página Web (veja "felixo canvas listar").', codigo: 2 }
      }
      let pedido
      try {
        pedido = tipoDeAcao
          ? criarPedidos().pedir('pagina-agir', {
              idDoElemento: argumento,
              tipo: tipoDeAcao,
              ...(tipoDeAcao === 'clicar'
                ? { x: argumento2, y: restantes[2] }
                : tipoDeAcao === 'rolar'
                  ? { dy: argumento2 }
                  : tipoDeAcao === 'tecla'
                    ? { tecla: argumento2 }
                    : { texto: argumento2 }),
              origem: diretorioAtual(),
            }, { retomarResposta: true })
          : criarPedidos().pedir('pagina-inspecionar', {
              idDoElemento: argumento,
              tipo: tipoDeInspecao,
              ...(tipoDeInspecao === 'estrutura' ? { seletor: opcoes.seletor === true ? '' : opcoes.seletor, profundidade: opcoes.profundidade } : {}),
              ...(tipoDeInspecao === 'rede' ? { filtro: { url: opcoes.url, metodo: opcoes.metodo ?? opcoes.method, status: opcoes.status } } : {}),
              origem: diretorioAtual(),
            }, { retomarResposta: true })
      } catch (error) {
        return { saida: '', erro: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.', codigo: 2 }
      }

      // Bloqueia até a pessoa decidir (como `perguntar`): o agente precisa do
      // resultado no stdout, e nada acontece na página sem o clique dela.
      const resolvido = await aguardarResolucao(criarPedidos(), pedido.id, esperar, {
        maximoMs: esperaMaximaMs,
        intervaloMs: PERGUNTAR_ESPERA_INTERVALO_MS,
      })
      if (!resolvido) {
        return {
          saida: [
            `Pedido registrado (${pedido.id}), e a pessoa ainda não respondeu.`,
            CONTINUE_ESPERANDO,
            `Para só conferir: felixo browser status ${pedido.id} --json`,
          ].join('\n'),
          codigo: 1,
        }
      }
      if (resolvido.estado !== 'aceito' || !resolvido.resultado?.ok) {
        const motivo = resolvido.resultado?.recusadoPor === 'pessoa' ? 'A pessoa recusou. Não repita o pedido sem ela pedir.' : (resolvido.resultado?.message ?? 'Pedido recusado.')
        return {
          saida: opcoes.json ? JSON.stringify({ ok: false, pedido: resolvido.id, estado: resolvido.estado, ...resolvido.resultado }, null, 2) : motivo,
          codigo: 3,
        }
      }
      return {
        saida: opcoes.json
          ? JSON.stringify(resolvido.resultado, null, 2)
          : tipoDeAcao
            ? formatarAcaoNaPagina(resolvido.resultado)
            : formatarInspecaoDePagina(resolvido.resultado),
        codigo: 0,
      }
    }

    // Tampermonkey nativo: o agente propõe, a pessoa aceita no painel de aprovações. `list` só lê o
    // arquivo que o app mantém; remove/enable/disable o app atende sozinho (só reduzem o que roda).
    if (verbo === 'script') {
      const sub = argumento
      if (sub === 'list') {
        let scripts = []
        try {
          scripts = JSON.parse(nodeFs.readFileSync(nodePath.join(getAppPaths().config, 'userscripts.json'), 'utf8')).scripts ?? []
        } catch {
          scripts = []
        }
        // O que o script guardou pode vir de uma página logada: não vai para o contexto do agente.
        if (opcoes.json === true) return { saida: JSON.stringify({ scripts: scripts.map(({ valores: _valores, ...s }) => s) }, null, 2), codigo: 0 }
        if (scripts.length === 0) return { saida: 'Nenhum script instalado.', codigo: 0 }
        return {
          saida: scripts
            .map((s) => `${s.id}  ${s.ativo ? 'ativo  ' : 'inativo'}  ${s.mundo}  ${s.nome}  @match ${s.match.join(', ')}`)
            .join('\n'),
          codigo: 0,
        }
      }
      try {
        let dados
        if (sub === 'add') {
          if (!argumento2) return { saida: '', erro: 'Informe o nome: felixo browser script add "<nome>" --match=<padrão> --arquivo=<script.js> [--mundo=pagina|isolado]', codigo: 2 }
          if (typeof opcoes.match !== 'string' || typeof opcoes.arquivo !== 'string') {
            return { saida: '', erro: 'Informe --match=<padrão>[,<padrão>] e --arquivo=<script.js> (ex.: --match="https://*.exemplo.com/*").', codigo: 2 }
          }
          let codigo
          try {
            const estatistica = nodeFs.statSync(opcoes.arquivo)
            if (estatistica.size > CODIGO_MAX * 4) return { saida: '', erro: `Arquivo grande demais (máximo ${CODIGO_MAX} caracteres).`, codigo: 2 }
            codigo = nodeFs.readFileSync(opcoes.arquivo, 'utf8')
          } catch {
            return { saida: '', erro: `Não consegui ler o arquivo: ${opcoes.arquivo}`, codigo: 2 }
          }
          dados = { operacao: 'registrar', nome: argumento2, match: opcoes.match.split(',').map((m) => m.trim()).filter(Boolean), codigo, ...(typeof opcoes.mundo === 'string' ? { mundo: opcoes.mundo } : {}) }
        } else if (['remove', 'enable', 'disable'].includes(sub)) {
          dados = { operacao: { remove: 'remover', enable: 'ativar', disable: 'desativar' }[sub], scriptId: argumento2 }
        } else {
          return { saida: '', erro: 'Use: felixo browser script add|list|remove|enable|disable (veja a ajuda).', codigo: 2 }
        }
        // Ligar, desligar e remover o app atende na hora: repetir ali é uma ordem nova, não o mesmo pedido.
        const pedido = criarPedidos()[dados.operacao === 'registrar' ? 'pedir' : 'registrar']('pagina-script', { ...dados, origem: diretorioAtual() })
        if (opcoes.json === true) return { saida: JSON.stringify({ ok: true, pedido: { id: pedido.id, operacao: pedido.operacao } }, null, 2), codigo: 0 }
        return {
          saida: [
            `Pedido registrado: ${pedido.id}`,
            pedido.operacao === 'registrar'
              ? 'Nada foi instalado: a pessoa lê o código e aceita no painel de aprovações do canvas.'
              : 'O app atende esta operação sozinho.',
            `Para acompanhar: felixo browser status ${pedido.id}`,
          ].join('\n'),
          codigo: 0,
        }
      } catch (error) {
        return { saida: '', erro: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.', codigo: 2 }
      }
    }

    if (VERBOS_BROWSER_STATUS.includes(verbo)) {
      const pedido = argumento ? criarPedidos().ler(argumento) : null

      if (!pedido) {
        return { saida: '', erro: `Pedido nao encontrado: ${argumento || '(sem id)'}`, codigo: 1 }
      }
      criarPedidos().marcarEntregue(pedido.id)

      return {
        saida: opcoes.json ? JSON.stringify(pedido, null, 2) : descreverPedido(pedido, agora()),
        codigo: 0,
      }
    }

    return { saida: `${AJUDA}\n\n${obterAjudaDevtools()}`, codigo: 2 }
  }

  if (ferramenta === 'sistema') {
    const { esperar = esperarPadrao, esperaMaximaMs = PERGUNTAR_ESPERA_MAXIMA_MS } = dependencias
    return executarSistema(
      { verbo, argumento, opcoes },
      {
        criarServico: dependencias.criarServicoDoSistema,
        criarPedidos,
        diretorioAtual,
        aguardar: (id) =>
          aguardarResolucao(criarPedidos(), id, esperar, { maximoMs: esperaMaximaMs, intervaloMs: PERGUNTAR_ESPERA_INTERVALO_MS }),
      },
    )
  }

  if (FERRAMENTAS_ROTINA.includes(ferramenta)) {
    const { arquivoRotinas = () => nodePath.join(getAppPaths().config, 'rotinas.json') } = dependencias
    let rotinas = []
    try {
      rotinas = JSON.parse(nodeFs.readFileSync(arquivoRotinas(), 'utf8')).rotinas ?? []
    } catch (error) {
      if (error?.code !== 'ENOENT') return { saida: '', erro: 'Não consegui ler a lista de rotinas do app.', codigo: 1 }
    }
    if (verbo === 'listar' || verbo === 'list') {
      if (opcoes.json === true) return { saida: JSON.stringify({ rotinas }, null, 2), codigo: 0 }
      if (rotinas.length === 0) return { saida: 'Nenhuma rotina criada pelo app.', codigo: 0 }
      return {
        saida: rotinas
          .map((rotina) => {
            const { oque, quando } = describeRoutine(rotina)
            return `${rotina.id}  ${rotina.pausada ? 'pausada' : 'ativa  '}  ${rotina.nome}: ${oque}; ${quando}`
          })
          .join('\n'),
        codigo: 0,
      }
    }
    try {
      let pedido
      if (verbo === 'propor') {
        // O que sobra são os parâmetros do ajuste (`--modo`, `--programa`...), como em `sistema propor`.
        const { json: _json, nome, acao, atalho, receita, quando, hora, dia, data, ...params } = opcoes
        pedido = criarPedidos().pedir('rotina-criar', {
          rotina: { nome, acao, atalho, receita, params, quando, hora, dia, data },
          origem: diretorioAtual(),
        })
      } else if (verbo === 'remover' || verbo === 'remove') {
        if (!rotinas.some((rotina) => rotina.id === argumento)) {
          return { saida: '', erro: 'Informe o id de uma rotina de "felixo rotina listar".', codigo: 2 }
        }
        pedido = criarPedidos().pedir('rotina-remover', { rotinaId: argumento, origem: diretorioAtual() })
      } else {
        return { saida: '', erro: 'Use: felixo rotina propor|listar|remover (veja "felixo --help").', codigo: 2 }
      }
      return {
        saida:
          opcoes.json === true
            ? JSON.stringify({ pedido }, null, 2)
            : `Pedido ${pedido.id} registrado. Nada muda no computador até a pessoa confirmar no painel de aprovações do canvas; confira com "felixo canvas ver-pedido ${pedido.id}".`,
        codigo: 0,
      }
    } catch (error) {
      return { saida: '', erro: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.', codigo: 2 }
    }
  }

  if (FERRAMENTAS_PERGUNTAR.includes(ferramenta)) {
    const { esperar = esperarPadrao, esperaMaximaMs = PERGUNTAR_ESPERA_MAXIMA_MS } = dependencias
    // O "verbo" posicional é a própria pergunta; as opções vêm depois dela.
    const pergunta = verbo
    if (!pergunta) {
      return { saida: '', erro: 'Informe a pergunta: felixo perguntar "<pergunta>" "<opção 1>" "<opção 2>" ...', codigo: 2 }
    }

    let pedido
    try {
      pedido = criarPedidos().pedir('perguntar', { pergunta, opcoes: restantes, origem: diretorioAtual() }, { retomarResposta: true })
    } catch (error) {
      return { saida: '', erro: error instanceof Error ? error.message : 'Não foi possível registrar a pergunta.', codigo: 2 }
    }

    const resolvido = await aguardarResolucao(criarPedidos(), pedido.id, esperar, {
      maximoMs: esperaMaximaMs,
      intervaloMs: PERGUNTAR_ESPERA_INTERVALO_MS,
    })

    if (!resolvido) {
      return {
        saida: [
          `Pergunta registrada (${pedido.id}), e ninguém respondeu ainda.`,
          CONTINUE_ESPERANDO,
          `Para só conferir: felixo canvas ver-pedido ${pedido.id}`,
        ].join('\n'),
        codigo: 1,
      }
    }

    if (resolvido.estado !== 'aceito' || !resolvido.resultado?.ok) {
      return {
        saida: opcoes.json ? JSON.stringify({ ok: false, pedido: resolvido.id, estado: resolvido.estado }, null, 2) : 'A pessoa dispensou a pergunta sem escolher uma opção.',
        codigo: 3,
      }
    }

    return {
      saida: opcoes.json ? JSON.stringify(resolvido.resultado, null, 2) : resolvido.resultado.label,
      codigo: 0,
    }
  }

  if (FERRAMENTAS_CANVAS.includes(ferramenta)) {
    const { esperar = esperarPadrao } = dependencias

    if (VERBOS_CANVAS_ESPERAR.includes(verbo)) {
      return executarEsperar({ id: argumento, opcoes, pedidos: criarPedidos(), esperar, origem: diretorioAtual() })
    }

    if (VERBOS_CANVAS_ENVIAR.includes(verbo)) {
      const { terminalId = process.env.FELIXO_TERMINAL_ID } = dependencias
      return executarEnviar({ restantes, opcoes, pedidos: criarPedidos(), esperar, origem: diretorioAtual(), terminalId })
    }

    // Escrita espera um clique da pessoa no painel de aprovações, que pode demorar
    // minutos, a não ser que ela tenha liberado este agente. Por isso o comando só
    // dá um instante ao app e devolve o id para acompanhar, igual a "browser abrir".
    if (VERBOS_CANVAS_ESCREVER.includes(verbo)) {
      if (!argumento) {
        return { saida: '', erro: 'Informe o id do elemento a escrever (veja "felixo canvas listar").', codigo: 2 }
      }
      if (!argumento2Fornecido) {
        return { saida: '', erro: 'Informe o conteúdo a escrever (pode ser vazio: "").', codigo: 2 }
      }

      try {
        const pedidos = criarPedidos()
        const pedido = pedidos.pedir('canvas-escrever', {
          idDoElemento: argumento,
          conteudo: argumento2,
          origem: diretorioAtual(),
        })
        const atendido = await atendidoPeloApp(pedidos, pedido, esperarRapido, opcoes)
        if (atendido) return atendido

        if (opcoes.json === true) {
          return { saida: JSON.stringify({ ok: true, pedido }, null, 2), codigo: 0 }
        }

        return {
          saida: [
            `Pedido registrado: ${pedido.id}`,
            `Elemento: ${pedido.idDoElemento}`,
            '',
            'A escrita espera a confirmação da pessoa no painel de aprovações do canvas.',
            `Para acompanhar: felixo canvas ver-pedido ${pedido.id}`,
          ].join('\n'),
          codigo: 0,
        }
      } catch (error) {
        return {
          saida: '',
          erro: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.',
          codigo: 2,
        }
      }
    }

    if (VERBOS_CANVAS_LISTAR.includes(verbo)) {
      const pedido = criarPedidos().registrar('canvas-listar', { origem: diretorioAtual() })
      const resolvido = await aguardarResolucao(criarPedidos(), pedido.id, esperar)

      if (!resolvido) return respostaPedidoNaoAtendido(pedido, 'canvas ver-pedido')

      return {
        saida: opcoes.json ? JSON.stringify(resolvido.resultado, null, 2) : formatarElementos(resolvido.resultado?.elementos),
        codigo: 0,
      }
    }

    if (VERBOS_CANVAS_LER.includes(verbo)) {
      if (!argumento) {
        return { saida: '', erro: 'Informe o id do elemento a ler (veja "felixo canvas listar").', codigo: 2 }
      }

      const pedido = criarPedidos().registrar('canvas-ler', { idDoElemento: argumento, origem: diretorioAtual() })
      const resolvido = await aguardarResolucao(criarPedidos(), pedido.id, esperar)

      if (!resolvido) return respostaPedidoNaoAtendido(pedido, 'canvas ver-pedido')

      return {
        saida: opcoes.json ? JSON.stringify(resolvido.resultado, null, 2) : formatarLeitura(resolvido.resultado),
        codigo: resolvido.resultado?.ok ? 0 : 1,
      }
    }

    // Coordenador pede um agente por task. Não abre nada: o pedido espera a
    // pessoa aceitar no painel de aprovações, e o app aplica os tetos do
    // orquestrador. Devolve na hora, com o id para acompanhar, como a escrita.
    if (VERBOS_CANVAS_ABRIR_AGENTES.includes(verbo)) {
      // No Windows o `felixo` é um .cmd, que corta o comando na primeira quebra
      // de linha de um argumento: task com contexto vai por arquivo.
      const { arquivo } = opcoes
      // `--arquivo tasks.json`, com espaço, viraria uma task chamada "tasks.json".
      if (arquivo === true || (arquivo !== undefined && restantes.length > 0)) {
        return {
          saida: '',
          erro: 'Use --arquivo=<tasks.json> (com "=") ou as tasks como argumentos, não os dois.',
          codigo: 2,
        }
      }
      if (arquivo === undefined && restantes.length === 0) {
        return {
          saida: '',
          erro: 'Informe as tasks: felixo canvas abrir-agentes --arquivo=<tasks.json>, ou "<task 1>" "<task 2>" ... (a primeira linha de cada uma é o título).',
          codigo: 2,
        }
      }

      try {
        const tarefas = arquivo === undefined ? restantes : lerTasksDoArquivo(nodePath.resolve(diretorioAtual(), arquivo))
        const pedidos = criarPedidos()
        const pedido = pedidos.pedir('abrir-agentes', { tarefas, origem: diretorioAtual() })
        const atendido = await atendidoPeloApp(pedidos, pedido, esperarRapido, opcoes)
        if (atendido) return atendido

        if (opcoes.json === true) {
          return { saida: JSON.stringify({ ok: true, pedido }, null, 2), codigo: 0 }
        }

        return {
          saida: [
            `Pedido registrado: ${pedido.id}`,
            `Tasks: ${pedido.tarefas.length}`,
            ...pedido.tarefas.map((tarefa, indice) => `  ${indice + 1}. ${tarefa.titulo}`),
            '',
            'A pessoa aceita ou recusa no painel de aprovações do canvas,',
            'e o app respeita "Agentes por rodada" e "Agentes no total" do orquestrador.',
            'Você coordena; não execute nenhuma dessas tasks.',
            `Para acompanhar: felixo canvas ver-pedido ${pedido.id}`,
          ].join('\n'),
          codigo: 0,
        }
      } catch (error) {
        return {
          saida: '',
          erro: error instanceof Error ? error.message : 'Não foi possível registrar o pedido.',
          codigo: 2,
        }
      }
    }

    if (VERBOS_CANVAS_STATUS.includes(verbo)) {
      const pedido = argumento ? criarPedidos().ler(argumento) : null

      if (!pedido) {
        return { saida: '', erro: `Pedido nao encontrado: ${argumento || '(sem id)'}`, codigo: 1 }
      }
      criarPedidos().marcarEntregue(pedido.id)

      return {
        saida: opcoes.json ? JSON.stringify(pedido, null, 2) : descreverPedido(pedido),
        codigo: 0,
      }
    }

    return { saida: `${AJUDA}\n\n${obterAjudaDevtools()}`, codigo: 2 }
  }

  if (ferramenta !== 'fetch-all' || !VERBOS.includes(verbo)) {
    return { saida: `${AJUDA}\n\n${obterAjudaDevtools()}`, codigo: ferramenta || verbo ? 2 : 0 }
  }

  if (verbo === 'pedir-execucao') {
    const pedido = criarPedidos().pedir('executar-plano', {
      comCommit: opcoes['com-commit'] === true,
      origem: diretorioAtual(),
    })

    return {
      saida: [
        `Pedido registrado: ${pedido.id}`,
        pedido.comCommit
          ? 'Inclui os repositórios cuja única pendência é commitar.'
          : 'Só pull e push; commitar não foi pedido.',
        '',
        'O pedido está esperando confirmação no painel do Fetch All. Avise a',
        'pessoa — nada acontece até ela clicar. Para acompanhar:',
        `  felixo fetch-all ver-pedido ${pedido.id}`,
      ].join('\n'),
      codigo: 0,
    }
  }

  if (verbo === 'ver-pedido') {
    const pedido = argumento ? criarPedidos().ler(argumento) : null

    if (!pedido) {
      return { saida: '', erro: `Pedido não encontrado: ${argumento || '(sem id)'}`, codigo: 1 }
    }
    criarPedidos().marcarEntregue(pedido.id)

    return {
      saida: opcoes.json ? JSON.stringify(pedido, null, 2) : descreverPedido(pedido),
      codigo: 0,
    }
  }

  const servico = criarServico()

  if (verbo === 'estado') {
    const estadoAtual = servico.getState()
    const estadoPersistido = estadoAtual.plan ? null : await lerEstado()
    const estado = estadoPersistido
      ? { ...estadoAtual, plan: estadoPersistido.plan, scanMode: estadoPersistido.scanMode }
      : estadoAtual
    return {
      saida: opcoes.json
        ? JSON.stringify(estado, null, 2)
        : formatarPlano(estado.plan, { modo: estado.scanMode }),
      codigo: 0,
    }
  }

  const scanParams = { useCache: opcoes.cache === true }

  if (opcoes['todos-discos'] === true) {
    const scope = await servico.describeScanScope?.()
    scanParams.confirmUnconfiguredScope = true
    scanParams.scopeKey = scope?.scopeKey
  }

  const resultado = await servico.scan(scanParams)

  if (!resultado?.ok) {
    return {
      saida: '',
      erro: resultado?.message || 'A varredura não pôde ser concluída.',
      codigo: 1,
    }
  }

  if (resultado.cancelled) {
    return { saida: 'Varredura cancelada.', codigo: 0 }
  }

  await gravarEstado(resultado)

  // O painel mostra o plano na tela e só grava relatório ao executar. Aqui não
  // há tela: se a passada do agente não deixar arquivo, ela não deixa rastro
  // nenhum — e o Fetch All existe justamente para ser auditável.
  const relatorio = await gravarRelatorio(resultado)

  return {
    saida: opcoes.json
      ? JSON.stringify({ ...resultado, reportPath: relatorio }, null, 2)
      : formatarPlano(resultado.plan, { modo: resultado.scanMode, relatorio }),
    codigo: 0,
  }
}

/**
 * Grava o relatório Markdown da varredura.
 *
 * Falha aqui não derruba o comando: o agente já tem o plano na mão, e perder o
 * arquivo de auditoria é pior do que não ter varrido? Não — então o plano é
 * entregue e o caminho volta vazio.
 *
 * @param {{ plan: object, scanMode?: string }} resultado
 * @returns {Promise<string>}
 */
async function gravarRelatorioPadrao(resultado) {
  try {
    const { writeRunReport } = require('../services/fetch-all/run-report.cjs')

    return await writeRunReport({
      reportsDir: getAppPaths().reports,
      plan: resultado.plan,
      results: [],
      executed: false,
      scanMode: resultado.scanMode || 'não informada',
      when: new Date(),
    })
  } catch {
    return ''
  }
}

/**
 * Persiste o plano para que uma chamada posterior de `estado` consiga lê-lo.
 * Falha de cache não esconde o resultado que já está na saída do agente.
 *
 * @param {{ plan: object, scanMode?: string }} resultado
 * @returns {Promise<string>}
 */
async function gravarEstadoPadrao(resultado) {
  try {
    const { reports } = getAppPaths()

    return await saveAgentScanState({
      reportsDir: reports,
      plan: resultado.plan,
      scanMode: resultado.scanMode || '',
    })
  } catch {
    return ''
  }
}

/** @returns {Promise<void>} */
function esperarPadrao(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Espera curta e limitada até o app resolver um pedido de leitura — leitura
 * não precisa de clique humano (ver agent-canvas-read-ipc-handlers.cjs), só
 * do app estar aberto e de um instante pra processar a fila. Sem essa
 * espera, o agente teria que rodar "canvas ver-pedido" manualmente pro caso
 * comum (app já aberto), o que é pior experiência sem ganhar nada.
 *
 * @param {ReturnType<typeof criarRepositorioDePedidos>} pedidos
 * @param {string} id
 * @param {(ms: number) => Promise<void>} esperar
 * @param {{ maximoMs?: number, intervaloMs?: number, pronto?: (pedido: object) => boolean }} [opcoes]
 * @returns {Promise<object|null>} o pedido resolvido, ou `null` se o prazo estourou.
 */
async function aguardarResolucao(
  pedidos,
  id,
  esperar,
  { maximoMs = CANVAS_ESPERA_MAXIMA_MS, intervaloMs = CANVAS_ESPERA_INTERVALO_MS, pronto = (pedido) => pedido.estado !== 'pendente' } = {},
) {
  const tentativas = Math.ceil(maximoMs / intervaloMs)
  for (let tentativa = 0; tentativa < tentativas; tentativa += 1) {
    const pedido = pedidos.ler(id)
    if (pedido && pronto(pedido)) {
      pedidos.marcarEntregue(id)
      return pedido
    }
    await esperar(intervaloMs)
  }
  return null
}

/** A fila do app, com os pedidos assinados pelo terminal em que o comando roda. */
function criarPedidosPadrao() {
  return criarRepositorioDePedidos({ pasta: getAppPaths().agentRequests, credencial: lerCredencial(comCrachaDoProcesso(process.env)) })
}

/** O que o agente faz quando a pessoa ainda não respondeu. */
const CONTINUE_ESPERANDO =
  'Rode o mesmo comando de novo para continuar esperando: é o mesmo pedido, a pessoa não recebe outro aviso e a resposta não se perde.'

/**
 * O desfecho de um pedido que o app atende sozinho porque a pessoa já liberou este agente, ou `null` se ele
 * vai esperar por ela. Só pedido assinado pode estar liberado: os outros nem esperam.
 */
async function atendidoPeloApp(pedidos, pedido, esperar, opcoes) {
  if (!pedido.autor) return null
  const resolvido = await aguardarResolucao(pedidos, pedido.id, esperar, { maximoMs: LIBERADO_ESPERA_MAXIMA_MS })
  if (!resolvido) return null
  const aceito = resolvido.estado === 'aceito'
  return {
    saida: opcoes.json === true ? JSON.stringify({ ok: aceito, pedido: resolvido }, null, 2) : descreverPedido(resolvido),
    codigo: aceito ? 0 : 3,
  }
}

/** `500ms`, `30s`, `2m` ou só o número (segundos). `null` quando não dá para ler. */
function lerDuracaoMs(valor, padraoMs) {
  if (valor === undefined) return padraoMs
  const partes = /^(\d+)(ms|s|m)?$/.exec(String(valor))
  return partes ? Number(partes[1]) * { ms: 1, s: 1000, m: 60_000 }[partes[2] ?? 's'] : null
}

/**
 * `felixo canvas esperar`: registra a espera e fica até o app responder. Código 0 = condição atingida,
 * 2 = ainda não (chame de novo), 1 = erro. Por isso o erro de uso deste verbo sai com 1, e não com 2.
 *
 * @returns {Promise<{ saida: string, erro?: string, codigo: number }>}
 */
async function executarEsperar({ id, opcoes, pedidos, esperar, origem }) {
  const erro = (texto) => ({ saida: '', erro: texto, codigo: 1 })
  if (!id || typeof opcoes.ate !== 'string') return erro(USO_ESPERAR)
  const ociosidadeMs = lerDuracaoMs(opcoes.ociosidade, ESPERAR_OCIOSIDADE_PADRAO_MS)
  const timeoutMs = lerDuracaoMs(opcoes.timeout, ESPERAR_TIMEOUT_PADRAO_MS)
  if (ociosidadeMs === null || timeoutMs === null) return erro(`Duração inválida: use 30s ou 2m.\n${USO_ESPERAR}`)

  const porTexto = opcoes.ate.startsWith('texto:')
  let pedido
  try {
    pedido = pedidos.registrar('canvas-esperar', {
      idDoElemento: id,
      condicao: porTexto ? 'texto' : opcoes.ate,
      ...(porTexto ? { padrao: opcoes.ate.slice('texto:'.length) } : {}),
      ociosidadeMs,
      timeoutMs,
      origem,
    })
  } catch (error) {
    return erro(error instanceof Error ? error.message : 'Não foi possível registrar a espera.')
  }

  const resolvido = await aguardarResolucao(pedidos, pedido.id, esperar, { maximoMs: timeoutMs + 5000, intervaloMs: 500 })
  if (!resolvido) return respostaPedidoNaoAtendido(pedido, 'canvas ver-pedido')

  const resultado = resolvido.resultado ?? {}
  const codigo = resultado.ok !== true ? 1 : resultado.atingida ? 0 : 2
  if (opcoes.json) return { saida: JSON.stringify(resultado, null, 2), codigo }
  if (codigo === 1) return erro(resultado.message ?? 'O app não conseguiu esperar.')
  return {
    saida:
      codigo === 0
        ? `Condição atingida: ${resultado.motivo}.`
        : `Ainda não: ${resultado.motivo}. Rode o mesmo comando de novo para continuar esperando.`,
    codigo,
  }
}

/**
 * `felixo canvas enviar`: deixa o pedido e devolve. Nada é digitado aqui; quem digita é o app, depois
 * do clique da pessoa.
 *
 * @returns {Promise<{ saida: string, erro?: string, codigo: number }>}
 */
async function executarEnviar({ restantes, opcoes, pedidos, esperar, origem, terminalId }) {
  const uso = (erro) => ({ saida: '', erro, codigo: 2 })
  const { arquivo } = opcoes
  const [id, ...textos] = restantes
  // Sem aspas, `rode os testes` chegaria como `rode`: melhor recusar do que digitar pela metade.
  if (!id || arquivo === true || textos.length !== (arquivo === undefined ? 1 : 0)) {
    return uso(`O texto vai entre aspas, num argumento só.\n${USO_ENVIAR}`)
  }

  let texto = textos[0]
  if (arquivo !== undefined) {
    const caminho = nodePath.resolve(origem, arquivo)
    try {
      texto = nodeFs.readFileSync(caminho, 'utf8')
    } catch {
      return uso(`Não consegui ler o arquivo: ${caminho}`)
    }
    // O BOM que o PowerShell 5.1 grava não faz parte do texto.
    if (texto.charCodeAt(0) === 0xfeff) texto = texto.slice(1)
  }

  let pedido
  try {
    pedido = pedidos.pedir('canvas-enviar', {
      idDoElemento: id,
      texto,
      semEnter: opcoes['sem-enter'] === true,
      origemTerminalId: terminalId,
      origem,
    })
  } catch (error) {
    return uso(error instanceof Error ? error.message : 'Não foi possível registrar o pedido.')
  }

  // As travas do app respondem na hora; passou disso, o pedido está com a pessoa. Aceito e ainda não
  // digitado (`entregue: false`) não é desfecho: o app está escrevendo no terminal de destino.
  const resolvido = await aguardarResolucao(pedidos, pedido.id, esperar, {
    maximoMs: pedido.autor ? LIBERADO_ESPERA_MAXIMA_MS : 1500,
    pronto: ({ estado, resultado }) => estado === 'recusado' || resultado?.entregue === true,
  })
  if (resolvido?.estado === 'recusado') {
    return {
      saida: '',
      erro: resolvido.resultado?.message ?? 'A pessoa recusou este envio: não repita sem ela pedir.',
      codigo: 1,
    }
  }

  if (opcoes.json === true) {
    return { saida: JSON.stringify({ ok: true, pedido: resolvido ?? pedido }, null, 2), codigo: 0 }
  }
  if (resolvido) return { saida: descreverPedido(resolvido), codigo: 0 }
  return {
    saida: [
      `Pedido registrado: ${pedido.id}`,
      `Destino: ${pedido.idDoElemento}`,
      '',
      'Nada é digitado antes de a pessoa confirmar no painel de aprovações do canvas.',
      `Para acompanhar: felixo canvas ver-pedido ${pedido.id}`,
    ].join('\n'),
    codigo: 0,
  }
}

const USO_GITHUB_PEDIR = 'Uso: felixo github pedir --conta <login|id> --motivo "<texto>" [--json] -- <git|gh> <argumentos...>'

/**
 * `felixo github pedir`: pede ao app para rodar um git/gh com OUTRA sessão do GitHub e
 * BLOQUEIA até a pessoa decidir. Devolve stdout/stderr e o código de saída do próprio comando.
 *
 * @param {string[]} argumentos - o que vem depois de `github`.
 * @param {object} dependencias
 * @returns {Promise<{ saida: string, erro?: string, codigo: number }>}
 */
async function executarGithub(argumentos, dependencias = {}) {
  const {
    criarPedidos = criarPedidosPadrao,
    diretorioAtual = () => process.cwd(),
    esperar = esperarPadrao,
    esperaMaximaMs = PERGUNTAR_ESPERA_MAXIMA_MS,
    terminalId = process.env.FELIXO_TERMINAL_ID || null,
  } = dependencias
  const uso = (erro) => ({ saida: '', erro, codigo: 2 })

  if (argumentos[0] !== 'pedir') return uso(USO_GITHUB_PEDIR)
  const separador = argumentos.indexOf('--')
  if (separador === -1 || separador === argumentos.length - 1) {
    return uso(`Informe o comando depois de "--".\n${USO_GITHUB_PEDIR}`)
  }
  const [executavel, ...args] = argumentos.slice(separador + 1)

  let conta = ''
  let motivo = ''
  let json = false
  const opcoes = argumentos.slice(1, separador)
  for (let i = 0; i < opcoes.length; i += 1) {
    const [chave, ...resto] = opcoes[i].split('=')
    if (chave === '--json') json = true
    else if (chave === '--conta' || chave === '--motivo') {
      const valor = resto.length ? resto.join('=') : opcoes[++i]
      if (typeof valor !== 'string') return uso(`Falta o valor de ${chave}.\n${USO_GITHUB_PEDIR}`)
      if (chave === '--conta') conta = valor
      else motivo = valor
    } else return uso(`Opção desconhecida: ${opcoes[i]}.\n${USO_GITHUB_PEDIR}`)
  }
  if (!conta.trim()) return uso(`Informe a conta com --conta.\n${USO_GITHUB_PEDIR}`)
  if (!motivo.trim()) return uso(`Informe o motivo com --motivo: a pessoa lê isto antes de aprovar.\n${USO_GITHUB_PEDIR}`)

  const pedidos = criarPedidos()
  let pedido
  try {
    pedido = pedidos.pedir('github-comando', { conta, motivo, executavel, args, cwd: diretorioAtual(), terminalId, origem: diretorioAtual() }, { retomarResposta: true })
  } catch (error) {
    return uso(error instanceof Error ? error.message : 'Não foi possível registrar o pedido.')
  }

  const resolvido = await aguardarResolucao(pedidos, pedido.id, esperar, {
    maximoMs: esperaMaximaMs,
    intervaloMs: PERGUNTAR_ESPERA_INTERVALO_MS,
  })
  if (!resolvido) {
    return {
      saida: [
        `Pedido registrado (${pedido.id}), e o resultado ainda não chegou.`,
        CONTINUE_ESPERANDO,
        `Para só conferir: felixo canvas ver-pedido ${pedido.id}`,
      ].join('\n'),
      codigo: 1,
    }
  }

  const resultado = resolvido.resultado ?? {}
  if (resolvido.estado !== 'aceito') {
    const pessoa = resultado.recusadoPor === 'pessoa'
    const texto = pessoa
      ? 'A pessoa recusou este pedido — não repita sem a pessoa pedir.'
      : `O app recusou o pedido: ${resultado.message ?? 'motivo não informado'}.`
    return { saida: json ? JSON.stringify({ ok: false, pedido: resolvido.id, estado: resolvido.estado, message: texto }, null, 2) : texto, codigo: 3 }
  }

  const codigo = Number.isInteger(resultado.exitCode) ? resultado.exitCode : 1
  if (json) return { saida: JSON.stringify(resultado, null, 2), codigo }
  return {
    saida: resultado.stdout ?? '',
    erro: [resultado.stderr, resultado.message].filter(Boolean).join('\n') || undefined,
    codigo,
  }
}

/**
 * @param {{ id: string }} pedido
 * @param {string} comandoStatus
 * @returns {{ saida: string, codigo: number }}
 */
function formatarAcaoNaPagina(resultado) {
  const feito =
    resultado.tipo === 'clicar'
      ? `Clique em (${resultado.x},${resultado.y})`
      : resultado.tipo === 'rolar'
        ? `Rolagem de ${resultado.dy}px (posição agora ${resultado.rolagem?.x},${resultado.rolagem?.y})`
        : resultado.tipo === 'tecla'
          ? `Tecla ${resultado.tecla}${resultado.campoSensivel ? ` (campo ${resultado.campoSensivel}, confirmado pela pessoa)` : ''}`
          : `${resultado.caracteres} caractere(s) digitado(s)${resultado.campoSensivel ? ` (campo ${resultado.campoSensivel}, confirmado pela pessoa)` : ''}`
  return [`${feito} na página ${resultado.url}.`, 'Confira o resultado com "felixo browser capture" ou "read".'].join('\n')
}

function formatarInspecaoDePagina(resultado) {
  if (resultado.tipo === 'estrutura') {
    return [
      `Página: ${resultado.url}`,
      `Título: ${resultado.titulo}${resultado.idioma ? ` (${resultado.idioma})` : ''}`,
      `Elementos: ${resultado.total}${resultado.truncado ? ' (cortado no limite; use --seletor ou --profundidade para focar)' : ''} · folhas de estilo ${resultado.recursos.estilos}, scripts ${resultado.recursos.scripts}, iframes ${resultado.recursos.iframes}`,
      `Arquivo completo (JSON: atributos, classes, estilos, retângulos, recursos): ${resultado.arquivo}`,
      '',
      `Árvore (primeiras ${resultado.arvore.length} linhas; tag#id.classes "texto" x,y largura×altura):`,
      ...resultado.arvore,
    ].join('\n')
  }
  if (resultado.tipo === 'rede') {
    return [
      `Página: ${resultado.url}`,
      `Requisições: ${resultado.linhas.length} mostradas, ${resultado.encontradas} no filtro, ${resultado.total} desde que o bloco abriu`,
      ...(resultado.capturando ? [] : ['A captura de rede não está ligada neste bloco (outro depurador em uso quando ele abriu). Recarregar não resolve: feche e abra o bloco.']),
      `Cabeçalhos e corpos (JSON, já redigidos): ${resultado.arquivo}`,
      '',
      ...resultado.linhas.map((linha) => `${linha.em} ${linha.metodo} ${linha.status ?? '(sem resposta)'} ${linha.url}`),
    ].join('\n')
  }
  if (resultado.tipo === 'logs') {
    return [
      `Página: ${resultado.url}`,
      `Entradas: ${resultado.entradas.length} (de ${resultado.total} desde que o bloco abriu; guarda as últimas ${resultado.limite})`,
      ...resultado.entradas.map((entrada) =>
        [entrada.em, entrada.tipo, entrada.nivel ?? (entrada.tipo === 'rede' ? `${entrada.metodo} ${entrada.status}` : ''), entrada.tipo === 'rede' ? entrada.url : (entrada.texto ?? entrada.url), entrada.tipo === 'console' && entrada.origem ? `(${entrada.origem}:${entrada.linha})` : '']
          .filter(Boolean)
          .join(' '),
      ),
    ].join('\n')
  }
  if (resultado.tipo === 'captura') {
    return [
      `Captura: ${resultado.arquivo}`,
      `Página: ${resultado.url}`,
      `Imagem: ${resultado.imagem.largura}x${resultado.imagem.altura} px`,
      `Viewport: ${resultado.viewport.largura}x${resultado.viewport.altura} (devicePixelRatio ${resultado.viewport.devicePixelRatio})`,
      // Tela com escala: a imagem vem maior que a página, e o click usa pixels CSS.
      ...(resultado.viewport.devicePixelRatio && resultado.viewport.devicePixelRatio !== 1
        ? [`Para clicar, divida o ponto medido na imagem por ${resultado.viewport.devicePixelRatio}.`]
        : []),
    ].join('\n')
  }
  const { viewport } = resultado
  return [
    `Página: ${resultado.url}`,
    `Título: ${resultado.titulo}`,
    `Viewport: ${viewport.largura}x${viewport.altura} (devicePixelRatio ${viewport.devicePixelRatio}, rolagem ${viewport.rolagemX},${viewport.rolagemY})`,
    '',
    'Elementos interativos (x,y,largura,altura em pixels CSS da página):',
    ...resultado.elementos.map((item) => {
      const { x, y, largura, altura } = item.retangulo
      const rotulo = [item.papel || item.tag, item.tipo, item.sensivel ? 'campo sensível' : '', item.desativado ? 'desativado' : '']
        .filter(Boolean)
        .join(' ')
      return `  [${x},${y},${largura},${altura}] ${rotulo}${item.nome ? ` "${item.nome}"` : ''}${item.href ? ` -> ${item.href}` : ''}`
    }),
    '',
    'Texto visível:',
    resultado.texto,
  ].join('\n')
}

function respostaPedidoNaoAtendido(pedido, comandoStatus) {
  return {
    saida: [
      `Pedido registrado (${pedido.id}), mas o app não respondeu a tempo.`,
      'Verifique se o Felixo está aberto e tente de novo, ou confira depois:',
      `  felixo ${comandoStatus} ${pedido.id}`,
    ].join('\n'),
    codigo: 1,
  }
}

/**
 * @returns {Promise<{ plan: object, scanMode: string, scannedAt: string }|null>}
 */
async function lerEstadoPadrao() {
  try {
    return await loadAgentScanState({ reportsDir: getAppPaths().reports })
  } catch {
    return null
  }
}

/**
 * Descreve um pedido em uma linha por fato.
 *
 * @param {object} pedido
 * @param {number} [agora] - para dizer que um pendente de abertura já venceu.
 * @returns {string}
 */
function descreverPedido(pedido, agora = Date.now()) {
  if (pedido.acao === 'pagina-script') {
    const resultado = pedido.resultado ?? {}
    const desfecho =
      pedido.estado === 'pendente'
        ? pedido.operacao === 'registrar' ? 'esperando a pessoa ler o código e aceitar no painel de aprovações' : 'esperando o app'
        : pedido.estado === 'aceito'
          ? pedido.operacao === 'registrar' ? `instalado (id ${resultado.scriptId}; rodou em ${resultado.aplicadoEmPaginasAbertas ?? 0} página(s) já abertas)` : 'feito'
          : resultado.recusadoPor === 'pessoa' ? 'recusado pela pessoa — não repita sem ela pedir' : `recusado: ${resultado.message ?? 'sem motivo'}`
    return [`Pedido ${pedido.id}`, '  ação: pagina-script', `  operação: ${pedido.operacao}${pedido.nome ? ` "${pedido.nome}"` : ''}`, `  estado: ${pedido.estado} (${desfecho})`].join('\n')
  }
  if (pedido.acao === 'abrir-agentes') return descreverPedidoDeAgentes(pedido, agora)
  if (pedido.acao === 'canvas-enviar') return descreverPedidoDeEnvio(pedido, agora)
  if (pedido.acao === 'github-comando') {
    const resultado = pedido.resultado ?? {}
    const vencido = pedido.estado === 'pendente' && !pedidoAindaVale(pedido, agora)
    const desfecho = vencido
      ? `expirou: ninguém respondeu em ${VALIDADE_TEXTO}`
      : pedido.estado === 'pendente'
        ? 'esperando a pessoa decidir no painel de aprovações'
        : pedido.estado === 'aceito'
          ? `rodou com a conta pedida (código de saída ${resultado.exitCode ?? 'desconhecido'})`
          : resultado.recusadoPor === 'pessoa'
            ? 'recusado pela pessoa — não repita sem ela pedir'
            : `recusado pelo app: ${resultado.message ?? 'motivo não informado'}`
    return [
      `Pedido ${pedido.id}`,
      '  ação: github-comando',
      `  conta: ${pedido.conta}`,
      `  comando: ${pedido.executavel} ${(pedido.args ?? []).join(' ')}`,
      `  estado: ${pedido.estado} (${desfecho})`,
    ].join('\n')
  }
  if (['rotina-criar', 'rotina-remover', 'sistema-aplicar', 'sistema-desfazer'].includes(pedido.acao)) {
    const desfecho = {
      pendente: 'esperando a pessoa confirmar no app',
      aceito: 'confirmado e feito pelo app',
      recusado: `recusado: ${pedido.resultado?.message ?? 'motivo não informado'}`,
    }[pedido.estado]
    return [
      `Pedido ${pedido.id}`,
      `  ação: ${pedido.acao}`,
      `  estado: ${pedido.estado} (${desfecho ?? 'desconhecido'})`,
      pedido.resultado?.rotinaId ? `  rotina: ${pedido.resultado.rotinaId}` : null,
      pedido.resultado?.mudancaId ? `  mudança: ${pedido.resultado.mudancaId}` : null,
    ]
      .filter(Boolean)
      .join('\n')
  }
  const pagina = pedido.acao === 'abrir-pagina'
  const estados = pagina
    ? {
        pendente: 'esperando a pessoa escolher no app: navegador, Página Web ou recusar',
        aceito: 'aberto pelo app',
        recusado: 'não abriu',
      }
    : {
        pendente: 'ainda esperando a confirmação da pessoa no painel',
        aceito: 'confirmado e executado pelo app',
        recusado: 'recusado — nada foi escrito',
      }
  const abertoEm = pedido.resultado?.modo === 'embutido' ? 'Página Web (canvas)' : 'navegador'
  const desfecho = (pagina && explicarDesfechoDaPagina(pedido, agora)) || estados[pedido.estado] || 'desconhecido'
  // Recusa gravada antes de `recusadoPor` existir: o motivo em linha própria, como sempre.
  const recusaSemAutor = pagina && pedido.estado === 'recusado' && !pedido.resultado?.recusadoPor

  return [
    `Pedido ${pedido.id}`,
    pedido.acao ? `  ação: ${pedido.acao}` : null,
    pagina ? `  url: ${pedido.url}` : null,
    pagina ? `  destino sugerido: ${pedido.modo}` : null,
    pagina && pedido.perfil ? `  perfil: ${pedido.perfil}` : null,
    `  estado: ${pedido.estado} (${desfecho})`,
    pagina && pedido.estado === 'aceito' ? `  aberto em: ${abertoEm}` : null,
    recusaSemAutor && pedido.resultado?.message ? `  motivo: ${pedido.resultado.message}` : null,
    `  pedido em: ${pedido.pedidoEm}`,
    pedido.resolvidoEm ? `  resolvido em: ${pedido.resolvidoEm}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** Tasks de `abrir-agentes --arquivo`: uma lista JSON. `normalizarPedido` valida cada item. */
function lerTasksDoArquivo(caminho) {
  let texto
  try {
    texto = nodeFs.readFileSync(caminho, 'utf8')
  } catch {
    throw new Error(`Não consegui ler o arquivo: ${caminho}`)
  }
  let tasks = null
  try {
    // `trim` também tira o BOM que o PowerShell 5.1 grava.
    tasks = JSON.parse(texto.trim())
  } catch {
    // Cai na mesma mensagem de formato.
  }
  if (!Array.isArray(tasks)) {
    throw new Error('O arquivo de tasks precisa ser uma lista JSON: [{"titulo": "...", "contexto": "..."}].')
  }
  return tasks
}

/**
 * Pedido de agentes: o coordenador precisa saber quantos abriram, quais o app
 * recusou pelos tetos (para pedir de novo na rodada seguinte) e se a pessoa
 * recusou (então não repete o pedido sem ela pedir).
 *
 * @param {object} pedido
 * @param {number} agora
 * @returns {string}
 */
function descreverPedidoDeAgentes(pedido, agora) {
  const resultado = pedido.resultado ?? {}
  const vencido = pedido.estado === 'pendente' && !pedidoAindaVale(pedido, agora)
  let desfecho = 'esperando a pessoa aceitar no painel de aprovações do canvas'
  if (vencido) desfecho = `expirou: ninguém respondeu em ${VALIDADE_TEXTO}; o app não mostra mais esse pedido`
  else if (pedido.estado === 'aceito') desfecho = `aceito: ${resultado.abertas ?? 0} agente(s) aberto(s) no canvas`
  else if (pedido.estado === 'recusado') {
    desfecho = resultado.recusadoPor === 'pessoa' ? 'recusado pela pessoa' : 'recusado pelo app'
  }
  const recusadas = Array.isArray(resultado.recusadas) ? resultado.recusadas : []

  return [
    `Pedido ${pedido.id}`,
    '  ação: abrir-agentes',
    `  tasks: ${(pedido.tarefas ?? []).map((tarefa) => tarefa.titulo).join(' | ')}`,
    `  estado: ${pedido.estado} (${desfecho})`,
    pedido.estado === 'recusado' && resultado.message ? `  motivo: ${resultado.message}` : null,
    ...recusadas.map((item) => `  recusada: ${item.titulo} — ${item.motivo}`),
    `  pedido em: ${pedido.pedidoEm}`,
    pedido.resolvidoEm ? `  resolvido em: ${pedido.resolvidoEm}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/**
 * Envio a outro terminal: o agente precisa distinguir "confirmado" de "digitado", e a recusa da pessoa
 * (não repete) da recusa do app (limite, bloco que sumiu).
 *
 * @param {object} pedido
 * @param {number} agora
 * @returns {string}
 */
function descreverPedidoDeEnvio(pedido, agora) {
  const resultado = pedido.resultado ?? {}
  let desfecho = 'esperando a pessoa confirmar no painel de aprovações do canvas'
  if (pedido.estado === 'pendente' && !pedidoAindaVale(pedido, agora)) {
    desfecho = `expirou: ninguém respondeu em ${VALIDADE_TEXTO}`
  } else if (pedido.estado === 'aceito') {
    desfecho = resultado.entregue === true
      ? 'confirmado e digitado no terminal de destino'
      : 'confirmado; o app ainda não informou a digitação'
  } else if (pedido.estado === 'recusado') {
    desfecho = resultado.recusadoPor === 'pessoa'
      ? 'recusado pela pessoa: não repita sem ela pedir'
      : `recusado pelo app: ${resultado.message ?? 'motivo não informado'}`
  }
  return [
    `Pedido ${pedido.id}`,
    '  ação: canvas-enviar',
    `  destino: ${pedido.idDoElemento}`,
    `  estado: ${pedido.estado} (${desfecho})`,
    `  pedido em: ${pedido.pedidoEm}`,
    pedido.resolvidoEm ? `  resolvido em: ${pedido.resolvidoEm}` : null,
  ]
    .filter(Boolean)
    .join('\n')
}

/** A validade da fila como a ajuda e a skill dizem ("1 h"). */
const VALIDADE_TEXTO = `${VALIDADE_MS / (60 * 60 * 1000)} h`

/**
 * Quem decidiu um pedido de abertura, em uma frase — o agente age diferente
 * em cada caso. Só a recusa da pessoa é resposta dela (não se repete o pedido
 * sem ela pedir); a do app traz o motivo, que o agente pode corrigir; e a
 * expiração diz que ninguém respondeu. '' = a frase de sempre do estado.
 *
 * @param {object} pedido
 * @param {number} agora
 * @returns {string}
 */
function explicarDesfechoDaPagina(pedido, agora) {
  // O app resolve o vencido quando está aberto; com ele fechado, o arquivo
  // continua "pendente", mas não vai mais aparecer para a pessoa.
  if (pedido.estado === 'pendente' && !pedidoAindaVale(pedido, agora)) {
    return `expirou: ninguém respondeu em ${VALIDADE_TEXTO}; o app não mostra mais esse pedido`
  }
  if (pedido.estado !== 'recusado') return ''

  const resultado = pedido.resultado ?? {}
  if (resultado.recusadoPor === 'pessoa') return 'recusado pela pessoa'
  if (resultado.recusadoPor !== 'app') return ''
  if (resultado.expirou === true) return `expirou: ninguém respondeu em ${VALIDADE_TEXTO}`
  return `recusado pelo app: ${typeof resultado.message === 'string' ? resultado.message : 'motivo não informado'}`
}

/**
 * Monta o serviço do Fetch All apontado para as mesmas pastas do app.
 *
 * Sem `sendEvent`: não há renderer do outro lado. O progresso da varredura
 * simplesmente não é publicado; o agente recebe o resultado no fim.
 *
 * @returns {object}
 */
function criarServicoPadrao() {
  const { config, cache, reports } = getAppPaths()
  return createFetchAllService({ appPaths: { config, cache, reports } })
}

/* c8 ignore start — casca de processo; o comportamento está em `executar`. */
if (require.main === module) {
  executar(process.argv.slice(2))
    .then(({ saida, erro, codigo }) => {
      if (saida) process.stdout.write(`${saida}\n`)
      if (erro) process.stderr.write(`${erro}\n`)
      process.exitCode = codigo
    })
    .catch((error) => {
      process.stderr.write(`${error?.message ?? 'Falha inesperada.'}\n`)
      process.exitCode = 1
    })
}
/* c8 ignore stop */

module.exports = { executar, interpretarArgumentos, VERBOS }
