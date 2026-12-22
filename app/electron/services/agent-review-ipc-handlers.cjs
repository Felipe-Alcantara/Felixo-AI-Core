'use strict'

const path = require('node:path')
const { ipcMain } = require('electron')

const { observeAgentRequests } = require('./agent-request-watcher.cjs')
const { criarRepositorioDeRevisoes } = require('./agent-review-store.cjs')
const { appText } = require('../core/app-locale.cjs')

/** Avisa a interface que o produtor enviou ou o checador decidiu uma revisão. */
const REVIEWS_CHANNEL = 'canvas:agent-reviews'
/** Um envio grava várias vezes na pasta; a interface só quer o estado final. */
const ESPERA_DO_AVISO_MS = 200

/**
 * O que a interface vê e faz no pareamento produtor × checador: listar o que
 * está em aberto e liberar uma nova rodada depois do limite de recusas. Liberar
 * só existe aqui, não no comando `felixo`.
 *
 * @param {{ getMainWindow: () => import('electron').BrowserWindow | undefined, appPaths: { agentReviews: string } }} options
 */
function registerAgentReviewIpcHandlers({ getMainWindow, appPaths }) {
  const revisoes = criarRepositorioDeRevisoes({ pasta: appPaths.agentReviews })
  const listar = () => revisoes.emAberto().map((revisao) => ({
    id: revisao.id,
    nome: path.basename(revisao.arquivo),
    arquivo: revisao.arquivo,
    papel: revisao.papel ?? null,
    estado: revisao.estado,
    rodada: revisao.rodada,
    motivo: revisao.motivo ?? null,
  }))

  let avisoAgendado = null
  // O checador roda em outro processo e grava dentro de uma subpasta por revisão.
  const watcher = observeAgentRequests(appPaths.agentReviews, () => {
    clearTimeout(avisoAgendado)
    avisoAgendado = setTimeout(() => {
      const window = getMainWindow?.()
      if (!window || window.isDestroyed()) return
      const resposta = guard(() => ({ reviews: listar() }))
      if (resposta.ok) window.webContents.send(REVIEWS_CHANNEL, { reviews: resposta.reviews })
    }, ESPERA_DO_AVISO_MS)
  }, { recursive: true })

  ipcMain.handle('canvas:list-reviews', () => guard(() => ({ reviews: listar() })))

  ipcMain.handle('canvas:release-review', (_event, params) =>
    guard(() => {
      const { ok, message } = revisoes.liberarNovaRodada(params?.id)
      return ok ? { reviews: listar() } : { ok, message }
    }),
  )

  return {
    pararDeObservarPedidos: () => {
      clearTimeout(avisoAgendado)
      watcher?.close()
    },
  }
}

function guard(run) {
  try {
    return { ok: true, ...run() }
  } catch {
    return { ok: false, message: appText('Não foi possível ler as revisões dos agentes.', 'Couldn\'t read the agents\' reviews.') }
  }
}

module.exports = { REVIEWS_CHANNEL, registerAgentReviewIpcHandlers }
