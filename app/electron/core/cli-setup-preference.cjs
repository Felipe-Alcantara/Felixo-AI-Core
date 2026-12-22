'use strict'

/**
 * @module cli-setup-preference
 * "Instalar e atualizar as CLIs sozinho" (Configurações → Geral). A escolha é do processo
 * principal, gravada no SQLite (`app.cliAutoInstall`); só `false` desliga. Desligada, as
 * rodadas automáticas do `cli-auto-install` (abertura e nova tentativa) e o reparo antes de
 * abrir um terminal não acontecem; o que a pessoa pede (Tentar de novo, Instalar) continua.
 */

const CLI_AUTO_INSTALL_KEY = 'app.cliAutoInstall'

function readCliAutoInstall(settingsRepository) {
  try {
    return settingsRepository?.get(CLI_AUTO_INSTALL_KEY) !== false
  } catch {
    return true
  }
}

/**
 * `setTimeoutFn` do `cli-auto-install`: ele só agenda as rodadas automáticas por aqui.
 * A escolha é lida na hora de rodar, então desligar vale para o que já estava agendado.
 */
function createCliAutoInstallTimer(settingsRepository, schedule = setTimeout) {
  return (callback, delayMs) =>
    schedule(() => {
      if (readCliAutoInstall(settingsRepository)) callback()
    }, delayMs)
}

function registerCliAutoInstallPreferenceIpc({ ipcMain, settingsRepository, onEnable = () => {} }) {
  ipcMain.handle('clis:get-auto-install', () => ({ ok: true, enabled: readCliAutoInstall(settingsRepository) }))
  ipcMain.handle('clis:set-auto-install', (_event, enabled) => {
    if (typeof enabled !== 'boolean') return { ok: false, message: 'Opção inválida.' }
    try {
      settingsRepository.set(CLI_AUTO_INSTALL_KEY, enabled)
    } catch {
      return { ok: false, message: 'Não foi possível salvar a opção das CLIs.' }
    }
    if (enabled) onEnable()
    return { ok: true, enabled }
  })
}

module.exports = {
  CLI_AUTO_INSTALL_KEY,
  createCliAutoInstallTimer,
  readCliAutoInstall,
  registerCliAutoInstallPreferenceIpc,
}
