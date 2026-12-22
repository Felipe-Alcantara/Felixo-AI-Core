'use strict'

/**
 * @module app-relaunch-ipc-handlers
 * Canal `app:relaunch`: o "Reiniciar agora" das configurações que só valem ao
 * reabrir o app (modo gráfico e placa de vídeo, escolhidas antes do `ready`).
 *
 * A tela não manda caminho, comando nem contagem: só diz se a pessoa já
 * confirmou. Quantos terminais estão vivos é decisão do processo principal.
 */

const { relaunchApp } = require('../core/app-relaunch.cjs')

/**
 * @param {object} deps
 * @param {{ handle: (channel: string, handler: Function) => void }} deps.ipcMain
 * @param {{ isPackaged: boolean, relaunch: () => unknown, releaseSingleInstanceLock?: () => void, requestSingleInstanceLock?: () => boolean }} deps.app
 * @param {() => number} deps.countLiveSessions - `PtyProcessManager.contarSessoesVivas`.
 * @param {() => void} deps.quit - Encerra o app depois de o novo processo ter sido pedido
 *   (no `main.cjs`: mata os terminais e chama `app.quit()`, para o `before-quit` rodar).
 * @param {typeof relaunchApp} [deps.relaunch] - Injetável para teste.
 */
function registerAppRelaunchIpcHandlers({ ipcMain, app, countLiveSessions, quit, relaunch = relaunchApp }) {
  ipcMain.handle('app:relaunch', (_event, request) => {
    const liveTerminals = Number(countLiveSessions() ?? 0)
    // Reiniciar encerra os terminais: com algum vivo, só segue com o "sim" da pessoa.
    if (liveTerminals > 0 && request?.confirmed !== true) {
      return { ok: false, needsConfirmation: true, liveTerminals }
    }

    // No AppImage o processo novo nasce antes deste sair: com a trava de
    // instância única ainda aqui, ele a perderia e fecharia (ver `gpu-launch.cjs`).
    app.releaseSingleInstanceLock?.()
    const outcome = relaunch({ app, dropOpenedFile: true })
    if (!outcome.ok) {
      app.requestSingleInstanceLock?.()
      return { ok: false, message: 'Não foi possível reiniciar o Felixo. Feche e abra o app.' }
    }
    quit()
    return { ok: true, liveTerminals }
  })
}

module.exports = { registerAppRelaunchIpcHandlers }
