'use strict'

const { ipcMain } = require('electron')

const { SEM_PERMISSAO, SEM_PERMISSOES, aceiteSemPermissao } = require('./agent-permissions.cjs')
const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { createCanvasRepository } = require('./storage/canvas-repository.cjs')
const { prepararEscrita } = require('./canvas-agent-write.cjs')
const { avaliarEnvio, idDoNo } = require('./canvas-agent-send.cjs')
const { descreverElemento } = require('./canvas-agent-read.cjs')

const ESCREVER_ACTION = 'canvas-escrever'
const ENVIAR_ACTION = 'canvas-enviar'

/** Avisa o painel que um agente deixou um pedido de escrita esperando confirmação. */
const REQUESTS_CHANNEL = 'canvas:agent-write-requests'

/**
 * Empurra o novo `data` de um nó para o canvas já aberto, sem esperar reload.
 *
 * O renderer é dono do estado vivo (`useCanvasPersistence`); persistir no
 * SQLite não move um pixel na tela sozinho, e a próxima autosave do bloco
 * (debounce de posição/tamanho) poderia sobrescrever a escrita do agente com
 * a cópia velha que o renderer ainda tem em memória. Por isso a escrita só
 * conta como aplicada depois que o renderer confirma que atualizou o nó vivo.
 */
const NODE_UPDATED_CHANNEL = 'canvas:agent-node-updated'

/**
 * Consome os pedidos de escrita do canvas pela mesma fila de intenções do
 * Fetch All/navegador/leitura (`agent-requests.cjs`).
 *
 * Ao contrário de `canvas-listar`/`canvas-ler`, `canvas-escrever` fica pendente: é
 * exatamente o risco que a task original nomeia (prompt injection vindo de um
 * terminal ou página lido por outro agente mandando escrever em outro lugar).
 * Espera `canvas:resolve-write-request`, que vem de um clique da pessoa ou, se ela
 * já liberou esse tipo de agente (`agent-permissions.cjs`), do painel sozinho.
 *
 * A auditoria não ganhou um log separado: cada pedido já fica persistido como
 * arquivo em `userData/agent-requests` com pedidoEm/resolvidoEm/estado/
 * resultado — o mesmo arquivo que já serve de fila é o registro do que foi
 * pedido, quando, e o que a pessoa decidiu.
 *
 * @param {{ getMainWindow: () => import('electron').BrowserWindow | undefined, database: unknown, appPaths: { agentRequests: string }, dependencies?: object }} options
 */
function registerAgentCanvasWriteIpcHandlers({ getMainWindow, database, appPaths, dependencies = {} }) {
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests })
  const canvasRepository = dependencies.canvasRepository ?? createCanvasRepository(database)
  const permissoes = dependencies.permissoes ?? SEM_PERMISSOES

  function sendToWindow(channel, payload) {
    const window = getMainWindow?.()
    if (window && !window.isDestroyed()) {
      window.webContents.send(channel, payload)
    }
  }

  /** Os envios que passam pelas travas; os outros já saem recusados, com o motivo para o agente. */
  function triarEnvios(pendentes) {
    const envios = pendentes.filter((pedido) => pedido.acao === ENVIAR_ACTION)
    if (envios.length === 0) return []
    const nodes = canvasRepository.list()
    let historico = pedidos.listar({ acao: ENVIAR_ACTION })
    return envios.filter((pedido) => {
      const avaliacao = avaliarEnvio({ pedido, anteriores: historico, nodes })
      if (avaliacao.ok) return true
      pedidos.resolver(pedido.id, { aceito: false, resultado: { ok: false, recusadoPor: 'app', message: avaliacao.message } })
      historico = historico.filter((item) => item.id !== pedido.id)
      return false
    })
  }

  /** O que o painel mostra: escritas e envios pendentes, do mais antigo ao mais novo. */
  function listarParaOPainel() {
    const pendentes = pedidos.listarPendentes()
    return [...pendentes.filter((pedido) => pedido.acao === ESCREVER_ACTION), ...triarEnvios(pendentes)]
      .sort((a, b) => String(a.pedidoEm).localeCompare(String(b.pedidoEm)))
      .map((pedido) => ({ ...pedido, ...permissoes.anotar(pedido) }))
  }

  function avisar() {
    try {
      sendToWindow(REQUESTS_CHANNEL, { requests: listarParaOPainel() })
    } catch {
      // Banco fechando: o painel relê a fila quando abrir.
    }
  }

  const watcher = observeAgentRequests(appPaths.agentRequests, avisar)
  permissoes.aoMudar(avisar)

  ipcMain.handle('canvas:list-write-requests', () =>
    guard('Falha ao ler os pedidos de escrita dos agentes.', () => ({
      requests: listarParaOPainel(),
    })),
  )

  function aceitarEnvio(pedido) {
    // As travas valem no clique também: o bloco pode ter sumido desde o pedido.
    const nodes = canvasRepository.list()
    const avaliacao = avaliarEnvio({ pedido, anteriores: pedidos.listar({ acao: ENVIAR_ACTION }), nodes })
    if (!avaliacao.ok) {
      const resultado = { ok: false, recusadoPor: 'app', message: avaliacao.message }
      return { resolved: pedidos.resolver(pedido.id, { aceito: false, resultado }), resultado }
    }
    const origem = nodes.find((node) => node.id === idDoNo(pedido.origemTerminalId))
    const resultado = { ok: true, entregue: false }
    // Deixa de estar pendente antes de o renderer digitar: dois cliques não digitam duas vezes.
    return {
      resolved: pedidos.resolver(pedido.id, { aceito: true, resultado }),
      resultado,
      remetente: origem ? descreverElemento(origem) : 'que saiu do canvas',
    }
  }

  // O renderer conta se o texto chegou ao terminal: é o que o `ver-pedido` do agente lê.
  ipcMain.handle('canvas:report-send-delivery', (_event, params) =>
    guard('Falha ao registrar a entrega do envio.', () => {
      const id = typeof params?.id === 'string' ? params.id.trim() : ''
      const pedido = id ? pedidos.ler(id) : null
      if (pedido?.acao !== ENVIAR_ACTION || pedido.resultado?.entregue !== false) return { resolved: null }
      const aceito = params?.entregue === true
      const resultado = aceito
        ? { ok: true, entregue: true }
        : { ok: false, recusadoPor: 'app', message: String(params?.message || 'O texto não foi digitado.').slice(0, 300) }
      return { resolved: pedidos.resolver(id, { aceito, resultado }) }
    }),
  )

  ipcMain.handle('canvas:resolve-write-request', (_event, params) =>
    guard('Falha ao responder o pedido de escrita do agente.', () => {
      const id = typeof params?.id === 'string' ? params.id.trim() : ''
      const pedido = id ? pedidos.ler(id) : null

      if (!pedido || pedido.estado !== 'pendente' || ![ESCREVER_ACTION, ENVIAR_ACTION].includes(pedido.acao)) {
        return { resolved: null, message: 'Esse pedido não está mais pendente.' }
      }
      if (aceiteSemPermissao(permissoes, pedido, params)) return { resolved: null, message: SEM_PERMISSAO }

      if (params?.aceito !== true) {
        const resultado = pedido.acao === ENVIAR_ACTION ? { ok: false, recusadoPor: 'pessoa' } : undefined
        return { resolved: pedidos.resolver(id, { aceito: false, resultado }) }
      }

      if (pedido.acao === ENVIAR_ACTION) return aceitarEnvio(pedido)

      // Canvas de verdade no momento do clique, não o que veio no pedido —
      // o nó pode ter sido apagado ou mudado de tipo desde que o agente pediu.
      const nodes = canvasRepository.list()
      const preparo = prepararEscrita({ id: pedido.idDoElemento, nodes, conteudo: pedido.conteudo })

      if (!preparo.ok) {
        return {
          resolved: pedidos.resolver(id, { aceito: false, resultado: { ok: false, message: preparo.message } }),
          resultado: { ok: false, message: preparo.message },
        }
      }

      const novoNo = { ...preparo.node, data: preparo.novaData, updatedAt: new Date().toISOString() }
      canvasRepository.save(novoNo)
      sendToWindow(NODE_UPDATED_CHANNEL, { id: novoNo.id, data: preparo.novaData })

      const resultado = { ok: true, id: novoNo.id, type: novoNo.type }
      return { resolved: pedidos.resolver(id, { aceito: true, resultado }), resultado }
    }),
  )

  return {
    pedidos,
    pararDeObservarPedidos: () => watcher?.close(),
  }
}

/**
 * @param {string} fallbackMessage
 * @param {() => object} run
 * @returns {object}
 */
function guard(fallbackMessage, run) {
  try {
    return { ok: true, ...run() }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : fallbackMessage,
    }
  }
}

module.exports = {
  ENVIAR_ACTION,
  ESCREVER_ACTION,
  NODE_UPDATED_CHANNEL,
  REQUESTS_CHANNEL,
  registerAgentCanvasWriteIpcHandlers,
}
