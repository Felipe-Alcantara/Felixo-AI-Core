'use strict'

/**
 * @module close-behavior
 * "Ao fechar a janela": esconder na bandeja (os agentes seguem) ou encerrar o app.
 * A escolha é do processo principal, gravada no SQLite (`app.closeBehavior`) e lida
 * pelo `tray-controller.cjs` a cada X; valor desconhecido nunca vira escolha da
 * pessoa: a leitura cai na bandeja (o comportamento de sempre) e a gravação recusa.
 * Só vale onde existe bandeja (Windows e Linux empacotados): no macOS o app já
 * fica no Dock quando a janela fecha.
 */

const CLOSE_BEHAVIOR_KEY = 'app.closeBehavior'
const CLOSE_BEHAVIORS = Object.freeze(['tray', 'quit'])
const DEFAULT_CLOSE_BEHAVIOR = 'tray'

function isCloseBehavior(value) {
  return typeof value === 'string' && CLOSE_BEHAVIORS.includes(value)
}

/** O comportamento gravado, ou a bandeja quando não há nada válido (ou o banco falha). */
function readCloseBehavior(settingsRepository) {
  try {
    const saved = settingsRepository?.get(CLOSE_BEHAVIOR_KEY)
    return isCloseBehavior(saved) ? saved : DEFAULT_CLOSE_BEHAVIOR
  } catch {
    return DEFAULT_CLOSE_BEHAVIOR
  }
}

/**
 * @param {object} deps
 * @param {{ handle: Function }} deps.ipcMain
 * @param {{ get: Function, set: Function }} deps.settingsRepository
 * @param {() => boolean} deps.isTrayAvailable - Há bandeja neste processo? Sem ela a escolha não muda nada.
 */
function registerCloseBehaviorIpc({ ipcMain, settingsRepository, isTrayAvailable = () => false }) {
  ipcMain.handle('app:get-close-behavior', () => ({
    ok: true,
    behavior: readCloseBehavior(settingsRepository),
    supported: Boolean(isTrayAvailable()),
  }))

  ipcMain.handle('app:set-close-behavior', (_event, behavior) => {
    if (!isCloseBehavior(behavior)) {
      return { ok: false, message: 'Escolha inválida para "Ao fechar a janela".' }
    }
    try {
      settingsRepository.set(CLOSE_BEHAVIOR_KEY, behavior)
    } catch {
      return { ok: false, message: 'Não foi possível salvar o que fazer ao fechar a janela.' }
    }
    return { ok: true, behavior, supported: Boolean(isTrayAvailable()) }
  })
}

module.exports = {
  CLOSE_BEHAVIOR_KEY,
  CLOSE_BEHAVIORS,
  DEFAULT_CLOSE_BEHAVIOR,
  isCloseBehavior,
  readCloseBehavior,
  registerCloseBehaviorIpc,
}
