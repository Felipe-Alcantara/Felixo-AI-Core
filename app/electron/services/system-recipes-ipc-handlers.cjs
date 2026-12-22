'use strict'

const electron = require('electron')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { criarRepositorioDePedidos, pedidoAindaVale } = require('./fetch-all/agent-requests.cjs')

const APLICAR = 'sistema-aplicar'
const DESFAZER = 'sistema-desfazer'
/** Avisa a interface que um agente propôs mudar ou desfazer um ajuste do sistema. */
const SYSTEM_REQUESTS_CHANNEL = 'canvas:system-requests'
const HISTORICO_NA_TELA = 50

const NAO_PENDENTE = 'Esse pedido não está mais pendente.'
const EXPIROU = 'O pedido expirou sem resposta da pessoa.'

/**
 * Ajustes do sistema. O agente só propõe (`felixo sistema propor|desfazer`);
 * aplicar e desfazer esperam o clique da pessoa, sem exceção, nem em acesso
 * total. O renderer manda só o id e a escolha: o que muda sai do pedido gravado
 * e passa de novo pela lista fechada de receitas.
 */
function registerSystemRecipeIpcHandlers({ getMainWindow, appPaths, service, dependencies = {} }) {
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests })
  const agora = dependencies.agora ?? (() => Date.now())
  const ipc = dependencies.ipcMain ?? electron.ipcMain
  const emAndamento = new Set()
  let ultimoAviso = 0

  async function apresentar(pedido) {
    const base = { id: pedido.id, pedidoEm: pedido.pedidoEm, origem: pedido.origem }
    if (pedido.acao === DESFAZER) {
      const mudanca = service.mudancaParaDesfazer(pedido.mudancaId)
      return {
        ...base,
        titulo: `${mudanca.titulo}: ${mudanca.para} → ${mudanca.de}`,
        detalhes: ['Desfaz uma mudança feita antes: volta ao que era.'],
        aceitar: 'Desfazer',
      }
    }
    const plano = await service.planejar(pedido.receita, pedido.params)
    return {
      ...base,
      titulo: `${plano.titulo}: ${plano.de} → ${plano.para}`,
      detalhes: ['Dá para desfazer depois em Configurações, Geral, Ajustes do sistema.'],
      aceitar: 'Aplicar',
    }
  }

  async function listRequests() {
    const lidos = await Promise.all(
      [APLICAR, DESFAZER]
        .flatMap((acao) => pedidos.listarPendentes({ acao }))
        // Pedido que já não se sustenta (programa removido, mudança já desfeita) não vira item.
        .map((pedido) => apresentar(pedido).catch(() => null)),
    )
    return lidos.filter(Boolean)
  }

  async function avisar() {
    const aviso = ++ultimoAviso
    const requests = await listRequests()
    const window = getMainWindow?.()
    // Ler o sistema leva tempo: só a leitura mais nova vale.
    if (aviso === ultimoAviso && window && !window.isDestroyed()) window.webContents.send(SYSTEM_REQUESTS_CHANNEL, { requests })
  }

  async function decide({ id, aceitar } = {}) {
    const pedido = id ? pedidos.ler(id) : null
    if (!pedido || pedido.estado !== 'pendente' || ![APLICAR, DESFAZER].includes(pedido.acao)) {
      return { ok: false, message: NAO_PENDENTE }
    }
    if (!pedidoAindaVale(pedido, agora())) {
      pedidos.resolver(id, { aceito: false, resultado: { ok: false, recusadoPor: 'app', expirou: true, message: EXPIROU } })
      return { ok: false, message: EXPIROU }
    }
    if (emAndamento.has(id)) return { ok: false, message: 'Esse pedido já está sendo atendido.' }
    if (aceitar !== true) {
      pedidos.resolver(id, { aceito: false, resultado: { ok: false, recusadoPor: 'pessoa', message: 'A pessoa recusou.' } })
      return { ok: true }
    }
    emAndamento.add(id)
    try {
      const feito =
        pedido.acao === APLICAR
          ? await service.aplicar(pedido.receita, pedido.params, { origem: pedido.origem })
          : await service.desfazer(pedido.mudancaId)
      pedidos.resolver(id, { aceito: true, resultado: { ok: true, ...feito } })
      return { ok: true }
    } catch (error) {
      // O pedido fica pendente: a pessoa lê o motivo e tenta de novo ou recusa.
      return { ok: false, message: error instanceof Error ? error.message : 'Não foi possível concluir o ajuste.' }
    } finally {
      emAndamento.delete(id)
    }
  }

  async function guard(run) {
    try {
      return { ok: true, ...(await run()) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : 'Falha ao tratar o ajuste.' }
    }
  }

  const historico = () => service.historico().slice(0, HISTORICO_NA_TELA)

  ipc.handle('canvas:list-system-requests', () => guard(async () => ({ requests: await listRequests() })))
  ipc.handle('canvas:decide-system-request', (_event, params) => guard(() => decide(params)))
  ipc.handle('system-recipes:history', () => guard(() => ({ mudancas: historico() })))
  // O botão "Desfazer" da tela é o próprio clique da pessoa.
  ipc.handle('system-recipes:undo', (_event, params) =>
    guard(async () => {
      await service.desfazer(String(params?.id ?? ''))
      return { mudancas: historico() }
    }),
  )

  const watcher = (dependencies.observeRequests ?? observeAgentRequests)(appPaths.agentRequests, () => {
    avisar().catch(() => {})
  })

  return { listRequests, decide, pararDeObservarPedidos: () => watcher?.close() }
}

module.exports = { SYSTEM_REQUESTS_CHANNEL, registerSystemRecipeIpcHandlers }
