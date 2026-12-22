const { app, ipcMain } = require('electron')
const { autoUpdater } = require('electron-updater')

const CHECK_INTERVAL_MS = 10 * 60 * 1000
const STARTUP_CHECK_DELAY_MS = 10 * 1000
/** Preferência "Baixar atualizações automaticamente" (Configurações → Geral → Avançado); ausente = ligada, como sempre foi. */
const AUTO_DOWNLOAD_KEY = 'app.autoDownloadUpdates'

function readAutoDownload(settingsRepository) {
  try {
    return settingsRepository?.get(AUTO_DOWNLOAD_KEY) !== false
  } catch {
    return true
  }
}

/**
 * Por que o atualizador não pode rodar neste processo, ou vazio. A instância de automação (`felixo devtools` ou perfil
 * isolado) baixa o instalador para a mesma pasta do app em uso, e ao fechar o instalaria por cima dele.
 */
function blockedReason(env = process.env) {
  if (!app.isPackaged) return 'Auto-update fica ativo apenas no app empacotado.'
  const port = Number.parseInt(env.FELIXO_DEVTOOLS_PORT ?? '', 10)
  if ((port > 0 && port <= 65535) || env.FELIXO_USER_DATA_DIR?.trim()) {
    return 'Atualização desligada nesta instância de teste.'
  }
  return ''
}

function registerAutoUpdateHandlers(getMainWindow, options = {}) {
  let checkTimer = null
  let autoDownload = readAutoDownload(options.settingsRepository)
  const blocked = blockedReason()
  const active = !blocked && !options.disabled && process.env.FELIXO_DISABLE_AUTO_UPDATE !== '1'
  let status = {
    ...createStatus(blocked ? 'disabled' : 'idle', blocked || 'Atualizador pronto.'),
    autoDownload,
  }

  function setStatus(nextStatus) {
    status = {
      ...status,
      ...nextStatus,
      autoDownload,
      updatedAt: new Date().toISOString(),
    }

    sendStatus(getMainWindow, status)
    return status
  }

  async function checkForUpdates(reason = 'manual') {
    if (blocked) {
      const nextStatus = setStatus({
        state: 'disabled',
        reason,
        message: blocked,
      })

      return { ok: false, message: nextStatus.message, status: nextStatus }
    }

    try {
      const result = await autoUpdater.checkForUpdates()

      return {
        ok: true,
        status,
        updateInfo: result?.updateInfo ?? null,
      }
    } catch (error) {
      const nextStatus = setStatus({
        state: 'error',
        reason,
        message: getErrorMessage(error, 'Não foi possível verificar atualizações.'),
      })

      return { ok: false, message: nextStatus.message, status: nextStatus }
    }
  }

  ipcMain.handle('updates:get-status', () => ({ ok: true, status }))
  ipcMain.handle('updates:check', () => checkForUpdates('manual'))
  ipcMain.handle('updates:install', async () => {
    if (status.state !== 'downloaded') {
      return {
        ok: false,
        message: 'Nenhuma atualização baixada para instalar.',
        status,
      }
    }

    // Reiniciar encerra os agentes: com algum rodando, só segue com o "sim" da pessoa.
    if ((await options.confirmInstall?.()) === false) return { ok: true, cancelled: true, status }

    autoUpdater.quitAndInstall(false, true)
    return { ok: true, status }
  })

  // A pessoa escolhe, em Configurações → Geral → Avançado, se a atualização baixa sozinha; sem isso ela segue o botão "Baixar agora".
  ipcMain.handle('updates:set-auto-download', (_event, value) => {
    if (typeof value !== 'boolean') return { ok: false, message: 'Escolha inválida para baixar atualizações.', status }
    try {
      options.settingsRepository?.set(AUTO_DOWNLOAD_KEY, value)
    } catch {
      return { ok: false, message: 'Não foi possível salvar a escolha de baixar atualizações.', status }
    }
    autoDownload = value
    if (active) autoUpdater.autoDownload = value
    return { ok: true, status: setStatus({}) }
  })
  ipcMain.handle('updates:download', async () => {
    if (!active || status.state !== 'available') {
      return { ok: false, message: 'Nenhuma atualização para baixar agora.', status }
    }
    try {
      await autoUpdater.downloadUpdate()
      return { ok: true, status }
    } catch (error) {
      const nextStatus = setStatus({
        state: 'error',
        message: getErrorMessage(error, 'Não foi possível baixar a atualização.'),
      })
      return { ok: false, message: nextStatus.message, status: nextStatus }
    }
  })

  if (!active) {
    return {
      checkForUpdates,
      getStatus: () => status,
      stop: () => {},
    }
  }

  autoUpdater.autoDownload = autoDownload
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.allowPrerelease = process.env.FELIXO_UPDATE_PRERELEASE === '1'

  if (process.env.FELIXO_UPDATE_CHANNEL) {
    autoUpdater.channel = process.env.FELIXO_UPDATE_CHANNEL
  }

  autoUpdater.on('checking-for-update', () => {
    setStatus({
      state: 'checking',
      message: 'Verificando atualizações.',
    })
  })

  autoUpdater.on('update-available', (info) => {
    setStatus({
      state: 'available',
      message: autoDownload
        ? `Atualização ${info.version} encontrada. Baixando...`
        : `Atualização ${info.version} encontrada. Baixe quando quiser, em Configurações → Geral.`,
      version: info.version,
      lastCheckedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('update-not-available', (info) => {
    setStatus({
      state: 'idle',
      message: 'Aplicativo atualizado.',
      version: info.version,
      lastCheckedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    setStatus({
      state: 'downloading',
      message: `Baixando atualização (${Math.round(progress.percent)}%).`,
      progress: progress.percent,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    setStatus({
      state: 'downloaded',
      message: `Atualização ${info.version} baixada. Ela será instalada ao fechar o app.`,
      version: info.version,
      progress: 100,
    })
  })

  autoUpdater.on('error', (error) => {
    setStatus({
      state: 'error',
      message: getErrorMessage(error, 'Falha no auto-update.'),
    })
  })

  const startupTimer = setTimeout(() => {
    checkForUpdates('startup')
  }, STARTUP_CHECK_DELAY_MS)

  checkTimer = setInterval(() => {
    checkForUpdates('interval')
  }, CHECK_INTERVAL_MS)

  app.once('before-quit', () => {
    clearTimeout(startupTimer)
    clearInterval(checkTimer)
  })

  return {
    checkForUpdates,
    getStatus: () => status,
    stop: () => {
      clearTimeout(startupTimer)
      clearInterval(checkTimer)
    },
  }
}

function sendStatus(getMainWindow, status) {
  const mainWindow =
    typeof getMainWindow === 'function' ? getMainWindow() : getMainWindow

  if (!mainWindow?.webContents || mainWindow.webContents.isDestroyed()) {
    return
  }

  mainWindow.webContents.send('updates:status', status)
}

function createStatus(state, message) {
  return {
    state,
    message,
    updatedAt: new Date().toISOString(),
  }
}

function getErrorMessage(error, fallback) {
  return error?.message ? String(error.message) : fallback
}

module.exports = {
  registerAutoUpdateHandlers,
}
