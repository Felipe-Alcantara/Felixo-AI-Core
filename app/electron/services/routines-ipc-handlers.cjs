'use strict'

const electron = require('electron')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { criarRepositorioDePedidos, pedidoAindaVale } = require('./fetch-all/agent-requests.cjs')
const { describeRoutine } = require('../core/routines.cjs')
const { appText } = require('../core/app-locale.cjs')

const CRIAR = 'rotina-criar'
const REMOVER = 'rotina-remover'
/** Avisa a interface que um agente propôs criar ou remover uma rotina. */
const ROUTINE_REQUESTS_CHANNEL = 'canvas:routine-requests'

const naoPendente = () => appText('Esse pedido não está mais pendente.', 'That request is no longer pending.')
const EXPIROU = 'O pedido expirou sem resposta da pessoa.'

/**
 * Rotinas do sistema. O agente só propõe (`felixo rotina propor|remover`);
 * criar e remover esperam o clique da pessoa, sem exceção, nem em acesso total.
 * O renderer manda só o id do pedido e a escolha: o que vai para o agendador
 * sai do pedido gravado, e o programa sai do diálogo de arquivo.
 */
function registerRoutineIpcHandlers({ getMainWindow, appPaths, service, dependencies = {} }) {
  const pedidos = (dependencies.createRequests ?? criarRepositorioDePedidos)({ pasta: appPaths.agentRequests })
  const agora = dependencies.agora ?? (() => Date.now())
  const ipc = dependencies.ipcMain ?? electron.ipcMain
  const dialog = dependencies.dialog ?? electron.dialog
  const emAndamento = new Set()

  function apresentar(pedido) {
    const criar = pedido.acao === CRIAR
    const rotina = criar ? pedido.rotina : service.find(pedido.rotinaId)
    const descricao = rotina ? describeRoutine(rotina) : null
    return {
      id: pedido.id,
      pedidoEm: pedido.pedidoEm,
      origem: pedido.origem,
      titulo: `${criar ? 'Criar' : 'Remover'} a rotina "${rotina?.nome ?? pedido.rotinaId}"?`,
      detalhes: [
        ...(descricao ? [appText(`O que faz: ${descricao.oque}.`, `What it does: ${descricao.oque}.`), appText(`Quando: ${descricao.quando}.`, `When: ${descricao.quando}.`)] : []),
        ...(criar && descricao
          ? [descricao.ate, appText('Roda mesmo com o app fechado. Você vê e desliga em Configurações, Geral, Rotinas.', 'Runs even with the app closed. You can see and turn it off in Settings, General, Routines.')]
          : []),
        ...(criar && rotina?.acao === 'ajuste' ? [appText('Cada mudança fica em Configurações, Geral, Ajustes do sistema, para desfazer.', 'Each change is kept in Settings, General, System adjustments, so you can undo it.')] : []),
      ],
      aceitar: criar ? 'Criar' : 'Remover',
    }
  }

  function listRequests() {
    return [CRIAR, REMOVER]
      .flatMap((acao) => pedidos.listarPendentes({ acao }))
      .flatMap((pedido) => {
        try {
          return [apresentar(pedido)]
        } catch {
          return []
        }
      })
  }

  function avisar() {
    const window = getMainWindow?.()
    if (window && !window.isDestroyed()) window.webContents.send(ROUTINE_REQUESTS_CHANNEL, { requests: listRequests() })
  }

  function pendente(id) {
    const pedido = id ? pedidos.ler(id) : null
    return pedido && pedido.estado === 'pendente' && [CRIAR, REMOVER].includes(pedido.acao) ? pedido : null
  }

  async function decide({ id, aceitar } = {}) {
    const pedido = pendente(id)
    if (!pedido) return { ok: false, message: naoPendente() }
    if (!pedidoAindaVale(pedido, agora())) {
      pedidos.resolver(id, { aceito: false, resultado: { ok: false, recusadoPor: 'app', expirou: true, message: EXPIROU } })
      return { ok: false, message: appText(EXPIROU, 'The request expired with no answer from the person.') }
    }
    if (aceitar !== true) {
      pedidos.resolver(id, { aceito: false, resultado: { ok: false, recusadoPor: 'pessoa', message: 'A pessoa recusou.' } })
      return { ok: true }
    }
    if (emAndamento.has(id)) return { ok: false, message: appText('Esse pedido já está sendo atendido.', 'This request is already being handled.') }
    emAndamento.add(id)
    try {
      let rotinaId = pedido.rotinaId
      if (pedido.acao === CRIAR) {
        let programa
        if (pedido.rotina?.acao === 'abrir-programa') {
          const options = { title: appText(`Programa que a rotina "${pedido.rotina.nome}" vai abrir`, `Program the routine "${pedido.rotina.nome}" will open`), properties: ['openFile'] }
          const window = getMainWindow?.()
          const escolha = await (window ? dialog.showOpenDialog(window, options) : dialog.showOpenDialog(options))
          if (escolha.canceled || !escolha.filePaths?.[0]) {
            return { ok: false, message: appText('Nenhum programa escolhido. O pedido continua esperando.', 'No program chosen. The request is still waiting.') }
          }
          programa = escolha.filePaths[0]
          // O diálogo pode ficar aberto muito tempo: o pedido pode ter sido resolvido nele.
          if (!pendente(id)) return { ok: false, message: naoPendente() }
        }
        rotinaId = (await service.create(pedido.rotina, { programa, origem: pedido.origem })).id
      } else {
        await service.remove(rotinaId)
      }
      pedidos.resolver(id, { aceito: true, resultado: { ok: true, rotinaId } })
      return { ok: true }
    } catch (error) {
      // O pedido fica pendente: a pessoa lê o motivo e tenta de novo ou recusa.
      return { ok: false, message: error instanceof Error ? error.message : appText('Não foi possível concluir a rotina.', 'Couldn\'t complete the routine.') }
    } finally {
      emAndamento.delete(id)
    }
  }

  async function guard(run) {
    try {
      return { ok: true, ...(await run()) }
    } catch (error) {
      return { ok: false, message: error instanceof Error ? error.message : appText('Falha ao tratar a rotina.', 'Failed to handle the routine.') }
    }
  }

  ipc.handle('canvas:list-routine-requests', () => guard(() => ({ requests: listRequests() })))
  ipc.handle('canvas:decide-routine-request', (_event, params) => guard(() => decide(params)))
  ipc.handle('routines:list', () => guard(async () => ({ rotinas: await service.list() })))
  ipc.handle('routines:remove', (_event, params) =>
    guard(async () => {
      await service.remove(String(params?.id ?? ''))
      return { rotinas: await service.list() }
    }),
  )
  ipc.handle('routines:set-paused', (_event, params) =>
    guard(async () => {
      await service.setPaused(String(params?.id ?? ''), params?.pausada === true)
      return { rotinas: await service.list() }
    }),
  )

  const watcher = (dependencies.observeRequests ?? observeAgentRequests)(appPaths.agentRequests, avisar)

  return { listRequests, decide, pararDeObservarPedidos: () => watcher?.close() }
}

module.exports = { ROUTINE_REQUESTS_CHANNEL, registerRoutineIpcHandlers }
