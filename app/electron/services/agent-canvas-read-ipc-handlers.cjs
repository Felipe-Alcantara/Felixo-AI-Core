'use strict'

const fsPromises = require('node:fs/promises')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { createCanvasRepository } = require('./storage/canvas-repository.cjs')
const { createNotionCacheRepository } = require('./storage/notion-cache-repository.cjs')
const { redactSensitiveText } = require('./git-secret-redaction.cjs')
const { renderizarTextoDaTela } = require('./terminal-screen-text.cjs')
const { lerElemento, listarElementos } = require('./canvas-agent-read.cjs')
const { avaliarEspera } = require('./canvas-agent-wait.cjs')

// Mesmo esquema do renderer (src/features/canvas/terminal/pty-session-id.ts).
const ptySessionId = (id) => `canvas:${id}`
const LISTAR_ACTION = 'canvas-listar'
const LER_ACTION = 'canvas-ler'
const ESPERAR_ACTION = 'canvas-esperar'
const ESPERA_INTERVALO_MS = 500

/**
 * Consome os pedidos de leitura do canvas pela mesma fila de intenções do
 * Fetch All/navegador (`agent-requests.cjs`) — mesmo canal, ação nova.
 *
 * Diferente de `executar-plano` (que espera um clique no painel) e de
 * `abrir-pagina` (que espera a pessoa escolher no cartão do canvas): leitura
 * é resolvida sozinha, sem confirmação humana. O
 * ponto de atenção da task ("maior risco de segurança: prompt injection")
 * é sobre ESCREVER — uma fatia futura, ainda não implementada — não sobre
 * listar/ler, que não tem efeito nenhum no canvas ou fora dele.
 *
 * @param {{ database: unknown, appPaths: { agentRequests: string, canvasFiles: string }, getTerminalLogStore: () => { getSessions: () => Promise<unknown[]> } | null }} options
 * @returns {{ pedidos: object, processPending: () => Promise<void>, pararDeObservarPedidos: () => void }}
 */
function registerAgentCanvasReadIpcHandlers({ database, appPaths, getTerminalLogStore, getPtyManager = () => null, dependencies = {} }) {
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests })
  const canvasRepository = dependencies.canvasRepository ?? createCanvasRepository(database)
  const readFile = dependencies.readFile ?? ((filePath) => fsPromises.readFile(filePath, 'utf8'))
  const redact = dependencies.redact ?? redactSensitiveText

  const renderizar = dependencies.renderizarTextoDaTela ?? renderizarTextoDaTela
  async function lerTerminalDoPty(id) {
    const lido = getPtyManager()?.readOutput?.(ptySessionId(id))
    if (!lido?.output) return null
    return renderizar(lido.output, { cols: lido.cols, rows: lido.rows })
  }

  // `canvas esperar`: o pedido fica pendente até a condição valer ou o prazo vencer. O relógio só
  // existe enquanto há alguém esperando.
  const agora = dependencies.now ?? Date.now
  const esperas = new Map()
  let relogio = null
  let avaliando = false

  function pararRelogio() {
    clearInterval(relogio)
    relogio = null
  }

  async function avaliarUmaEspera(espera, nodes) {
    const { pedido } = espera
    const node = nodes.find((item) => item.id === pedido.idDoElemento)
    if (!node) return { ok: false, message: `Nenhum elemento com id "${pedido.idDoElemento}" neste canvas.` }
    if (node.type !== 'terminal') return { ok: false, message: 'Só dá para esperar por um terminal.' }

    const status = getPtyManager()?.readStatus?.(ptySessionId(node.id)) ?? null
    let tela = null
    // Renderizar a tela custa: só de novo quando saiu coisa nova ou o processo acabou.
    const versao = `${status?.lastOutputAt}:${status?.encerrada}`
    if (pedido.condicao === 'texto' && status && versao !== espera.versao) {
      // O mesmo caminho do `canvas ler`, com a mesma redação: a regex não pode sondar um segredo.
      const lido = await lerElemento({ id: node.id, nodes, terminalSessions: [], lerTerminalDoPty, readFile, redact, canvasFilesDir: appPaths.canvasFiles })
      tela = lido.content ?? ''
      espera.versao = versao
    }
    return avaliarEspera({ pedido, status, tela, agora: agora() })
  }

  async function avaliarEsperas() {
    if (avaliando) return
    avaliando = true
    try {
      const nodes = canvasRepository.list()
      for (const espera of [...esperas.values()]) {
        // Uma falha ao olhar um terminal não pode travar as outras esperas.
        const resultado = await avaliarUmaEspera(espera, nodes).catch(() => ({ ok: false, message: 'O app não conseguiu olhar o terminal.' }))
        if (!resultado) continue
        esperas.delete(espera.pedido.id)
        pedidos.resolver(espera.pedido.id, { aceito: true, resultado })
      }
    } finally {
      avaliando = false
      if (esperas.size === 0) pararRelogio()
    }
  }

  let processing = false
  let queued = false

  function schedule() {
    if (processing) {
      queued = true
      return
    }
    processing = true
    void processPending()
      .catch(() => {})
      .finally(() => {
        processing = false
        if (queued) {
          queued = false
          schedule()
        }
      })
  }

  const watcher = observeAgentRequests(appPaths.agentRequests, schedule)
  schedule()

  async function processPending() {
    for (const pedido of pedidos.listarPendentes({ acao: ESPERAR_ACTION })) {
      if (!esperas.has(pedido.id)) esperas.set(pedido.id, { pedido })
    }
    if (esperas.size > 0) {
      await avaliarEsperas()
      if (esperas.size > 0 && !relogio) {
        relogio = setInterval(() => void avaliarEsperas().catch(() => {}), ESPERA_INTERVALO_MS)
        relogio.unref?.()
      }
    }

    const pendentes = [
      ...pedidos.listarPendentes({ acao: LISTAR_ACTION }),
      ...pedidos.listarPendentes({ acao: LER_ACTION }),
    ]
    if (pendentes.length === 0) return

    const nodes = canvasRepository.list()

    for (const pedido of pendentes) {
      if (pedido.acao === LISTAR_ACTION) {
        pedidos.resolver(pedido.id, { aceito: true, resultado: { ok: true, elementos: listarElementos(nodes) } })
        continue
      }

      const sessions = await carregarSessoesDeTerminal(getTerminalLogStore)
      const resultado = await lerElemento({
        id: pedido.idDoElemento,
        nodes,
        terminalSessions: sessions,
        lerTerminalDoPty,
        lerTarefasNotion: (chave) => createNotionCacheRepository(database).readSnapshot(chave),
        readFile,
        redact,
        canvasFilesDir: appPaths.canvasFiles,
      })
      pedidos.resolver(pedido.id, { aceito: true, resultado })
    }
  }

  return {
    pedidos,
    processPending,
    avaliarEsperas,
    pararDeObservarPedidos: () => {
      watcher?.close()
      pararRelogio()
      esperas.clear()
    },
  }
}

/** O log store nasce depois do primeiro `whenReady`; um pedido que chegar antes disso só vê sessões vazias, nunca quebra. */
async function carregarSessoesDeTerminal(getTerminalLogStore) {
  const store = typeof getTerminalLogStore === 'function' ? getTerminalLogStore() : null
  if (!store) return []
  try {
    return await store.getSessions()
  } catch {
    return []
  }
}

module.exports = { ESPERAR_ACTION, LER_ACTION, LISTAR_ACTION, registerAgentCanvasReadIpcHandlers }
