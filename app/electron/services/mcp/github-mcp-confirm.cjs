'use strict'

/**
 * @module github-mcp-confirm
 * Ponte stdio entre o agente e o GitHub MCP: repassa tudo, menos a chamada que muda código no
 * GitHub, que espera a pessoa clicar em "Permitir" no app (a mesma pergunta do `felixo perguntar`).
 * Vale nas três CLIs e também no acesso total. Sem resposta, não faz.
 *
 * shortcut: guarda o caminho pelo MCP, não o agente. Quem tem terminal ainda alcança o GitHub pelo
 * `gh` ou pelo acesso no ambiente, e a resposta é um arquivo na pasta de pedidos. Barreira de
 * verdade pede sandbox.
 *
 * Uso (montado por `comConfirmacao`, em github-mcp.cjs):
 *   node github-mcp-confirm.cjs <pasta de pedidos> <ferramentas,...> <comando do MCP> [args...]
 */

const { spawn } = require('node:child_process')

const { criarRepositorioDePedidos } = require('../fetch-all/agent-requests.cjs')

const PRAZO_MS = 5 * 60_000
const INTERVALO_MS = 500
const PERMITIR = 1
const OPCOES = [{ label: 'Não permitir' }, { label: 'Permitir', descricao: 'Vale só para este pedido.' }]
const RECUSAS = {
  recusado: 'A pessoa não permitiu esta ação no app. Nada foi feito no GitHub.',
  'sem-resposta': 'Ninguém respondeu à confirmação no app em 5 minutos. Nada foi feito no GitHub.',
  falhou: 'O app não conseguiu mostrar a confirmação. Nada foi feito no GitHub.',
  lote: 'Peça esta ação sozinha, fora de um lote. Nada foi feito no GitHub.',
}

/** O texto vem do modelo: uma linha só, sem caractere de controle ou que inverte a leitura, e curto. */
const limpo = (valor) => String(valor ?? '?').replace(/[\s\p{C}]+/gu, ' ').slice(0, 80)

function textoDaPergunta(ferramenta, dados = {}) {
  const repo = `${limpo(dados.owner)}/${limpo(dados.repo)}`
  const pr = `pull request #${limpo(dados.pullNumber)} de ${repo}`
  if (ferramenta === 'merge_pull_request') return `Um agente quer mesclar o ${pr}, no GitHub.`
  if (ferramenta === 'update_pull_request_branch') return `Um agente quer atualizar o branch do ${pr}, no GitHub.`
  const arquivos = Array.isArray(dados.files) ? dados.files.map((arquivo) => arquivo?.path) : [dados.path]
  const resto = arquivos.length > 5 ? ` e mais ${arquivos.length - 5}` : ''
  return `Um agente quer gravar ${arquivos.length} arquivo(s) no branch ${limpo(dados.branch)} de ${repo}, no GitHub: ${arquivos.slice(0, 5).map(limpo).join(', ')}${resto}.`.slice(0, 500)
}

/**
 * @param {object} deps
 * @param {Set<string>} deps.confirmar ferramentas que esperam a pessoa.
 * @param {ReturnType<typeof criarRepositorioDePedidos>} deps.pedidos
 * @param {(linha: string) => void} deps.paraServidor
 * @param {(linha: string) => void} deps.paraAgente
 */
function criarPonte({ confirmar, pedidos, paraServidor, paraAgente, origem = '', prazoMs = PRAZO_MS, intervaloMs = INTERVALO_MS }) {
  /** id do pedido JSON-RPC → cancela a espera. */
  const esperando = new Map()

  const recusar = (id, motivo) => {
    if (id === undefined) return
    paraAgente(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: RECUSAS[motivo] }], isError: true } }))
  }

  const guardada = (mensagem) => mensagem?.method === 'tools/call' && confirmar.has(mensagem.params?.name)

  async function perguntar(mensagem, sinal) {
    let pedido
    try {
      pedido = pedidos.registrar('perguntar', { pergunta: textoDaPergunta(mensagem.params.name, mensagem.params.arguments), opcoes: OPCOES, origem })
    } catch {
      return 'falhou'
    }
    const limite = Date.now() + prazoMs
    while (!sinal.aborted && Date.now() < limite) {
      const atual = pedidos.ler(pedido.id)
      if (atual && atual.estado !== 'pendente') {
        return atual.estado === 'aceito' && atual.resultado?.indice === PERMITIR ? 'permitido' : 'recusado'
      }
      await new Promise((resolve) => setTimeout(resolve, intervaloMs))
    }
    // Tira a pergunta da tela: um "Permitir" atrasado não pode valer.
    try {
      pedidos.resolver(pedido.id, { aceito: false })
    } catch {
      // Pasta indisponível: a pergunta vence sozinha e ninguém mais a lê.
    }
    return sinal.aborted ? 'cancelado' : 'sem-resposta'
  }

  async function doAgente(linha) {
    let mensagem
    try {
      mensagem = JSON.parse(linha)
    } catch {
      return // O que não deu para ler aqui não segue para o servidor.
    }
    if (mensagem?.method === 'notifications/cancelled') esperando.get(mensagem.params?.requestId)?.abort()
    // Reescrito a partir do que foi lido: o servidor recebe exatamente o que foi conferido.
    const conferida = JSON.stringify(mensagem)
    if (Array.isArray(mensagem)) {
      if (!mensagem.some(guardada)) return paraServidor(conferida)
      for (const item of mensagem) recusar(item?.id, 'lote')
      return
    }
    if (!guardada(mensagem)) return paraServidor(conferida)
    if (mensagem.id === undefined) return

    const controle = new AbortController()
    esperando.set(mensagem.id, controle)
    const desfecho = await perguntar(mensagem, controle.signal)
    esperando.delete(mensagem.id)
    if (desfecho === 'permitido') paraServidor(conferida)
    else if (desfecho !== 'cancelado') recusar(mensagem.id, desfecho)
  }

  /** O agente fechou: nenhuma pergunta fica para trás. */
  const encerrar = () => {
    for (const controle of esperando.values()) controle.abort()
  }

  return { doAgente, encerrar }
}

// Só o `\n` separa mensagens: o `readline` quebraria também em U+2028, que o JSON leva sem escapar.
function porLinha(stream, aoLer) {
  let resto = ''
  stream.setEncoding('utf8')
  stream.on('data', (pedaco) => {
    const linhas = (resto + pedaco).split('\n')
    resto = linhas.pop()
    for (const linha of linhas) if (linha.trim()) aoLer(linha)
  })
}

function principal([pasta, ferramentas, comando, ...args]) {
  const filho = spawn(comando, args, { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true })
  const ponte = criarPonte({
    confirmar: new Set(ferramentas.split(',')),
    pedidos: criarRepositorioDePedidos({ pasta }),
    paraServidor: (linha) => filho.stdin.write(`${linha}\n`),
    paraAgente: (linha) => process.stdout.write(`${linha}\n`),
    origem: process.cwd(),
  })
  porLinha(process.stdin, (linha) => void ponte.doAgente(linha))
  porLinha(filho.stdout, (linha) => process.stdout.write(`${linha}\n`))
  process.stdin.on('end', () => {
    ponte.encerrar()
    filho.stdin.end()
  })
  filho.stdin.on('error', () => {})
  filho.on('error', (error) => process.stderr.write(`Não foi possível abrir o MCP: ${error.message}\n`))
  filho.on('close', (codigo) => {
    ponte.encerrar()
    process.exitCode = codigo ?? 1
    process.stdin.destroy()
  })
  for (const sinal of ['SIGINT', 'SIGTERM']) {
    process.on(sinal, () => {
      ponte.encerrar()
      filho.kill()
    })
  }
}

if (require.main === module) principal(process.argv.slice(2))

module.exports = { criarPonte, textoDaPergunta }
