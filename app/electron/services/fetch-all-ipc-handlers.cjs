/**
 * @module fetch-all-ipc-handlers
 * Ponte de IPC da ferramenta Fetch All.
 *
 * Valida o que chega do renderer e devolve sempre `{ ok, … }`, no mesmo
 * contrato dos outros handlers do app: falha esperada vira mensagem legível,
 * nunca uma exceção atravessando o IPC.
 */

const { ipcMain, dialog } = require('electron')
const { createFetchAllService } = require('./fetch-all-service.cjs')
const { criarRepositorioDePedidos } = require('./fetch-all/agent-requests.cjs')
const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { appText } = require('../core/app-locale.cjs')

const PROGRESS_CHANNEL = 'fetch-all:progress'
const FETCH_ALL_REQUEST_ACTION = 'executar-plano'

/** Avisa a interface que um agente deixou um pedido esperando confirmação. */
const REQUESTS_CHANNEL = 'fetch-all:agent-requests'

/**
 * Registra os handlers e devolve o serviço criado.
 *
 * @param {() => import('electron').BrowserWindow | undefined} getMainWindow
 * @param {{ config: string, cache: string, reports: string, agentRequests: string }} appPaths
 * @param {{ createService?: typeof createFetchAllService, createRequests?: typeof criarRepositorioDePedidos, dialog?: Pick<import('electron').Dialog, 'showOpenDialog'> }} [dependencias]
 * @returns {object} O serviço, para os testes e o encerramento do app.
 */
function registerFetchAllIpcHandlers(getMainWindow, appPaths, dependencias = {}) {
  const folderDialog = dependencias.dialog ?? dialog
  const service = (dependencias.createService ?? createFetchAllService)({
    appPaths,
    sendEvent: (event) => {
      const window = getMainWindow?.()

      if (window && !window.isDestroyed()) {
        window.webContents.send(PROGRESS_CHANNEL, event)
      }
    },
  })

  const pedidos = (dependencias.createRequests ?? criarRepositorioDePedidos)({
    pasta: appPaths.agentRequests,
  })

  // A pasta é observada em vez de consultada de tempos em tempos: um pedido é
  // raro, e uma varredura periódica gastaria disco o dia inteiro para descobrir
  // que continua vazia. Se o sistema não suportar observação, o painel ainda
  // lista os pedidos ao abrir — só não acende sozinho.
  const observador = observeAgentRequests(appPaths.agentRequests, () => {
    const window = getMainWindow?.()

    if (window && !window.isDestroyed()) {
      window.webContents.send(REQUESTS_CHANNEL, {
        requests: pedidos.listarPendentes({ acao: FETCH_ALL_REQUEST_ACTION }),
      })
    }
  })

  ipcMain.handle('fetch-all:get-state', () => ({ ok: true, ...service.getState() }))

  ipcMain.handle('fetch-all:get-settings', () =>
    guard(appText('Falha ao ler as configurações do Fetch All.', 'Failed to read the Fetch All settings.'), async () => ({
      settings: await service.getSettings(),
    })),
  )

  ipcMain.handle('fetch-all:save-settings', (_event, params) =>
    guard(appText('Falha ao salvar as configurações do Fetch All.', 'Failed to save the Fetch All settings.'), async () => ({
      settings: await service.saveSettings(params?.settings),
    })),
  )

  // Canal próprio em vez de `projects:pick-folder`: aquele também concede à
  // pasta o acesso de projeto, e escolher onde varrer não é abrir um projeto.
  // Aqui só voltam os caminhos; quem grava é `save-settings`, que já valida e
  // normaliza a lista.
  ipcMain.handle('fetch-all:pick-roots', (_event, params) =>
    guard(appText('Não foi possível abrir o seletor de pastas.', 'Couldn\'t open the folder picker.'), async () => {
      const window = getMainWindow?.()
      const options = {
        title:
          typeof params?.title === 'string' && params.title.trim()
            ? params.title.trim().slice(0, 120)
            : appText('Escolher pastas para o Fetch All varrer', 'Choose folders for Fetch All to scan'),
        buttonLabel: 'Adicionar',
        properties: ['openDirectory', 'multiSelections'],
      }
      const result =
        window && !window.isDestroyed()
          ? await folderDialog.showOpenDialog(window, options)
          : await folderDialog.showOpenDialog(options)

      return { paths: result.canceled ? [] : result.filePaths.map(readPath).filter(Boolean) }
    }),
  )

  ipcMain.handle('fetch-all:get-scope', () =>
    guard(appText('Falha ao listar os discos locais.', 'Failed to list the local disks.'), async () => ({
      scope: await service.describeScanScope(),
    })),
  )

  ipcMain.handle('fetch-all:scan', (_event, params) =>
    service.scan({
      useCache: params?.useCache === true,
      confirmUnconfiguredScope: params?.confirmUnconfiguredScope === true,
      scopeKey: typeof params?.scopeKey === 'string' ? params.scopeKey : undefined,
    }),
  )

  ipcMain.handle('fetch-all:execute', (_event, params) =>
    service.execute({ autoCommit: params?.autoCommit === true }),
  )

  ipcMain.handle('fetch-all:cancel', () => service.cancel())

  ipcMain.handle('fetch-all:list-requests', () =>
    guard(appText('Falha ao ler os pedidos dos agentes.', 'Failed to read the agents\' requests.'), async () => ({
      requests: pedidos.listarPendentes({ acao: FETCH_ALL_REQUEST_ACTION }),
    })),
  )

  ipcMain.handle('fetch-all:resolve-request', (_event, params) =>
    guard(appText('Falha ao responder o pedido do agente.', 'Failed to answer the agent\'s request.'), async () => {
      const id = readPath(params?.id)
      const pedido = id ? pedidos.ler(id) : null

      if (
        !pedido ||
        pedido.estado !== 'pendente' ||
        pedido.acao !== FETCH_ALL_REQUEST_ACTION
      ) {
        return { resolved: null, message: appText('Esse pedido não está mais pendente.', 'That request is no longer pending.') }
      }

      if (params?.aceito !== true) {
        return { resolved: pedidos.resolver(id, { aceito: false }) }
      }

      // A escrita é a mesma do botão do painel, com o mesmo plano que está na
      // tela: o pedido do agente não traz plano nenhum: o dele veio de outro
      // processo e já está velho. Quem executa é o app, sobre o que a pessoa viu.
      const resultado = await service.execute({ autoCommit: pedido.comCommit === true })

      // `execute` devolve falhas esperadas como resultado, em vez de lançar.
      // Só tirar o pedido da fila depois de uma execução confirmadamente bem-
      // sucedida evita anunciar como aceito algo que não aconteceu e mantém a
      // pessoa capaz de corrigir o plano ou tentar novamente.
      if (resultado?.ok !== true) {
        return {
          ok: false,
          resolved: null,
          resultado: resultado ?? {
            ok: false,
            message: appText('A execução não foi concluída.', 'The run didn\'t finish.'),
          },
          message:
            resultado?.message ??
            appText('A execução não foi concluída; o pedido continua pendente.', 'The run didn\'t finish; the request is still pending.'),
        }
      }

      return {
        resolved: pedidos.resolver(id, { aceito: true, resultado }),
        resultado,
      }
    }),
  )

  ipcMain.handle('fetch-all:ignore-path', (_event, params) => {
    const targetPath = readPath(params?.path)

    if (!targetPath) {
      return { ok: false, message: 'Informe a pasta a ignorar.' }
    }

    return guard(appText('Falha ao ignorar a pasta.', 'Failed to ignore the folder.'), () => service.ignorePath(targetPath))
  })

  ipcMain.handle('fetch-all:unignore-path', (_event, params) => {
    const targetPath = readPath(params?.path)

    if (!targetPath) {
      return { ok: false, message: appText('Informe a pasta a deixar de ignorar.', 'Enter the folder to stop ignoring.') }
    }

    return guard(appText('Falha ao remover a pasta da lista de ignoradas.', 'Failed to remove the folder from the ignored list.'), async () => ({
      settings: await service.unignorePath(targetPath),
    }))
  })

  return { ...service, pedidos, pararDeObservarPedidos: () => observador?.close() }
}

/**
 * Executa a ação e transforma qualquer falha numa resposta legível.
 *
 * @param {string} fallbackMessage
 * @param {() => Promise<object>} run
 * @returns {Promise<object>}
 */
async function guard(fallbackMessage, run) {
  try {
    return { ok: true, ...(await run()) }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error && error.message ? error.message : fallbackMessage,
    }
  }
}

/**
 * @param {unknown} value
 * @returns {string}
 */
function readPath(value) {
  return typeof value === 'string' ? value.trim() : ''
}

module.exports = {
  PROGRESS_CHANNEL,
  registerFetchAllIpcHandlers,
}
