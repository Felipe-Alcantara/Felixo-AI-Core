'use strict'

const { toErrorResult } = require('../ipc-result.cjs')

/** "Meus domínios" para a interface (ver `meus-dominios.cjs`). */
function registerDominiosIpcHandlers({ ipcMain = require('electron').ipcMain, servico }) {
  const responder = (canal, falha, acao) =>
    ipcMain.handle(canal, async (_event, params) => {
      try {
        return await acao(params)
      } catch (error) {
        return toErrorResult(error, falha)
      }
    })

  responder('dominios:conferir', 'Não foi possível ler a sua lista de domínios.', () => servico.conferir())
  responder('dominios:adicionar', 'Não foi possível acompanhar este domínio.', (nome) => servico.adicionar(nome))
  responder('dominios:remover', 'Não foi possível remover o domínio.', (dominio) => servico.remover(dominio))
  responder('dominios:visto', 'Não foi possível guardar que você viu o aviso.', (params) => servico.marcarVisto(params?.dominio, params?.chave))
}

module.exports = { registerDominiosIpcHandlers }
