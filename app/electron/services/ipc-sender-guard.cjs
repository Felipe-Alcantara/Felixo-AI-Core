'use strict'

/**
 * Remetente conferido num lugar só, para todo canal IPC. Só o quadro principal
 * da janela principal fala com o processo principal: é o único que o app
 * programa com a ponte do preload (as auxiliares apenas hospedam o DOM que ele
 * desenha). O preload dos blocos "Página Web" fala só pelo `ipc` do próprio
 * webContents do bloco, que este guarda não cobre. Pedido de outro
 * `webContents`, ou de um subquadro, é recusado antes de o handler rodar.
 *
 * Instalar antes do primeiro registro, para valer também para os canais futuros.
 *
 * @param {{ handle: Function, on: Function }} ipcMain
 * @param {() => ({ webContents: object } | null)} getMainWindow
 * @param {(entry: object) => void} log - só para `on`: a recusa de `handle` rejeita e o log de erro do IPC já a registra.
 */
function guardIpcSender(ipcMain, getMainWindow, log = () => {}) {
  const { handle, on } = ipcMain
  const fromMainWindow = (event) => {
    const contents = getMainWindow()?.webContents
    return Boolean(contents) && event.sender === contents && !event.senderFrame?.parent
  }

  ipcMain.handle = function guardedHandle(channel, listener) {
    return handle.call(this, channel, function (event, ...args) {
      if (!fromMainWindow(event)) throw new Error('Pedido recusado: só a janela principal do app é atendida.')
      return listener.call(this, event, ...args)
    })
  }

  ipcMain.on = function guardedOn(channel, listener) {
    function guarded(event, ...args) {
      if (fromMainWindow(event)) return listener.call(this, event, ...args)
      log({ level: 'warn', scope: 'main:ipc', message: `Remetente recusado no canal IPC "${channel}".`, details: { channel } })
    }
    // Para o `removeListener(canal, original)` continuar achando o ouvinte.
    guarded.listener = listener.listener ?? listener
    return on.call(this, channel, guarded)
  }
}

module.exports = { guardIpcSender }
