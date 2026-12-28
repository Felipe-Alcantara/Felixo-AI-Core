'use strict'

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { VALIDADE_MS, criarRepositorioDePedidos, pedidoAindaVale } = require('./fetch-all/agent-requests.cjs')

/** Pede ao canvas para contar a um terminal que a resposta do pedido dele chegou. */
const ANSWERED_CHANNEL = 'agent-requests:answered'
/** O comando que ainda espera lê o desfecho em meio segundo; depois disto, ninguém estava esperando. */
const LEITURA_MS = 5000
/** O app atende estas sozinho, em instantes ou no prazo do próprio comando. */
const SEM_PESSOA = new Set(['canvas-listar', 'canvas-ler', 'canvas-esperar'])
const EXPIROU = 'O pedido expirou sem resposta da pessoa.'
const TERMINAL_FECHOU = 'O terminal que fez o pedido foi fechado.'

/**
 * O que acontece com um pedido depois de feito, para todas as ações da fila:
 * - sem resposta no prazo, ganha desfecho: o aviso some da tela na hora e o agente lê que expirou;
 * - com o terminal fechado, também: ninguém mais espera por ele;
 * - respondido depois de o comando do agente desistir de esperar, o terminal que pediu é avisado.
 *
 * @param {{ getMainWindow: () => object | undefined, appPaths: { agentRequests: string }, dependencies?: object }} options
 */
function createAgentRequestFollowup({ getMainWindow, appPaths, dependencies = {} }) {
  const agora = dependencies.agora ?? (() => Date.now())
  const timers = dependencies.timers ?? { setTimeout, clearTimeout }
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests, agora })
  /** Pendentes vistos nesta execução: só a resposta deles é novidade, não o histórico da pasta. */
  const esperando = new Set()
  let vencimento = null

  function recusar(pedido, resultado) {
    pedidos.resolver(pedido.id, { aceito: false, resultado: { ok: false, recusadoPor: 'app', ...resultado } })
  }

  function conferir() {
    timers.clearTimeout(vencimento)
    const instante = agora()
    let proximo = Infinity
    const pendentes = new Set()
    for (const pedido of pedidos.listarPendentes({ incluirVencidos: true })) {
      if (SEM_PESSOA.has(pedido.acao)) continue
      if (!pedidoAindaVale(pedido, instante)) {
        recusar(pedido, { expirou: true, message: EXPIROU })
        continue
      }
      pendentes.add(pedido.id)
      esperando.add(pedido.id)
      proximo = Math.min(proximo, Date.parse(pedido.pedidoEm) + VALIDADE_MS)
    }
    for (const id of esperando) {
      if (pendentes.has(id)) continue
      esperando.delete(id)
      timers.setTimeout(() => avisarQuemPediu(id), LEITURA_MS)?.unref?.()
    }
    if (proximo === Infinity) return
    // `pedidoEm` no futuro (arquivo escrito à mão) não pode virar um prazo que o setTimeout não representa.
    vencimento = timers.setTimeout(conferir, Math.min(proximo - instante, VALIDADE_MS))
    vencimento?.unref?.()
  }

  /** O texto é todo do app: nada do que o agente escreveu no pedido é digitado de volta num terminal. */
  function avisarQuemPediu(id) {
    const pedido = pedidos.ler(id)
    if (!pedido?.repeticao || pedido.entregueEm || pedido.estado === 'pendente') return
    // Num terminal comum o texto viraria um comando do shell.
    if (!pedido.autor || pedido.autor.agente === 'outro') return
    // Ninguém respondeu: avisar acordaria o agente só para ele pedir de novo, de hora em hora.
    if (pedido.resultado?.expirou) return
    const window = getMainWindow?.()
    if (!window || window.isDestroyed?.()) return
    window.webContents.send(ANSWERED_CHANNEL, {
      id,
      nodeId: String(pedido.autor.terminalId).replace(/^canvas:/, ''),
      aceito: pedido.estado === 'aceito',
    })
  }

  function seguro(run) {
    try {
      run()
    } catch {
      // Pasta fora do ar: a próxima mudança tenta de novo, e os cartões seguem funcionando.
    }
  }

  const watcher = (dependencies.observeRequests ?? observeAgentRequests)(appPaths.agentRequests, () => seguro(conferir))
  seguro(conferir)

  return {
    conferir,
    /** O terminal acabou (fechado ou reiniciado): os pedidos dele não têm mais quem espere. */
    aoFecharTerminal: (sessionId) =>
      seguro(() => {
        for (const pedido of pedidos.listarPendentes()) {
          if (pedido.autor?.terminalId !== sessionId) continue
          recusar(pedido, { message: TERMINAL_FECHOU })
          // Um agente reaberto no mesmo bloco não pode herdar esta recusa ao pedir de novo.
          pedidos.marcarEntregue(pedido.id)
        }
      }),
    parar: () => {
      timers.clearTimeout(vencimento)
      watcher?.close()
    },
  }
}

module.exports = { ANSWERED_CHANNEL, LEITURA_MS, createAgentRequestFollowup }
