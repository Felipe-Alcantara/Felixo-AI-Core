'use strict'

const { toErrorResult } = require('../ipc-result.cjs')

/**
 * Cadastro de MCPs para a interface. O valor de um segredo só entra (em `save`):
 * nenhuma resposta o devolve, só os nomes dos que já estão guardados.
 */
function registerMcpIpcHandlers({ ipcMain = require('electron').ipcMain, registry }) {
  const responder = (canal, falha, acao) =>
    ipcMain.handle(canal, (_event, params) => {
      try {
        return { ok: true, ...acao(params) }
      } catch (error) {
        return toErrorResult(error, falha)
      }
    })

  responder('mcp:list', 'Não foi possível carregar os MCPs.', () => ({ servers: registry.list() }))
  responder('mcp:save', 'Não foi possível salvar o MCP.', (params) => ({
    server: registry.save(params?.server, params?.secrets),
  }))
  responder('mcp:remove', 'Não foi possível remover o MCP.', (id) => ({ removed: registry.remove(id) }))
}

module.exports = { registerMcpIpcHandlers }
