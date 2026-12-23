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
  if (!app.isPackaged) return { code: 'updater.notPackaged', message: 'Auto-update fica ativo apenas no app empacotado.' }
  const port = Number.parseInt(env.FELIXO_DEVTOOLS_PORT ?? '', 10)
  if ((port > 0 && port <= 65535) || env.FELIXO_USER_DATA_DIR?.trim()) {
    return { code: 'updater.testInstance', message: 'Atualização desligada nesta instância de teste.' }
  }
  return null
}

function registerAutoUpdateHandlers(getMainWindow, options = {}) {
  let checkTimer = null
  let autoDownload = readAutoDownload(options.settingsRepository)
  const blocked = blockedReason()
  const active = !blocked && !options.disabled && process.env.FELIXO_DISABLE_AUTO_UPDATE !== '1'
  let status = {
    ...createStatus(blocked ? 'disabled' : 'idle', blocked ?? { code: 'updater.ready', message: 'Atualizador pronto.' }),
    autoDownload,
  }

  function setStatus(nextStatus) {
    // O código acompanha a frase: frase nova sem código não herda o anterior.
    if (nextStatus.message) {
      delete status.code
      delete status.params
    }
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
        ...blocked,
      })

      return failure(nextStatus)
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
        ...errorText(error, 'updater.checkFailed', 'Não foi possível verificar atualizações.'),
      })

      return failure(nextStatus)
    }
  }

  ipcMain.handle('updates:get-status', () => ({ ok: true, status }))
  ipcMain.handle('updates:check', () => checkForUpdates('manual'))
  ipcMain.handle('updates:install', async () => {
    if (status.state !== 'downloaded') {
      return {
        ok: false,
        code: 'updater.nothingToInstall',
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
      return { ok: false, code: 'updater.nothingToDownload', message: 'Nenhuma atualização para baixar agora.', status }
    }
    try {
      await autoUpdater.downloadUpdate()
      return { ok: true, status }
    } catch (error) {
      const nextStatus = setStatus({
        state: 'error',
        ...errorText(error, 'updater.downloadFailed', 'Não foi possível baixar a atualização.'),
      })
      return failure(nextStatus)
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
      code: 'updater.checking',
      message: 'Verificando atualizações.',
    })
  })

  autoUpdater.on('update-available', (info) => {
    setStatus({
      state: 'available',
      code: autoDownload ? 'updater.found' : 'updater.foundManual',
      params: { version: info.version },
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
      code: 'updater.upToDate',
      message: 'Aplicativo atualizado.',
      version: info.version,
      lastCheckedAt: new Date().toISOString(),
    })
  })

  autoUpdater.on('download-progress', (progress) => {
    setStatus({
      state: 'downloading',
      code: 'updater.downloading',
      params: { percent: Math.round(progress.percent) },
      message: `Baixando atualização (${Math.round(progress.percent)}%).`,
      progress: progress.percent,
    })
  })

  autoUpdater.on('update-downloaded', (info) => {
    setStatus({
      state: 'downloaded',
      code: 'updater.downloaded',
      params: { version: info.version },
      message: `Atualização ${info.version} baixada. Ela será instalada ao fechar o app.`,
      version: info.version,
      progress: 100,
    })
  })

  autoUpdater.on('error', (error) => {
    setStatus({
      state: 'error',
      ...errorText(error, 'updater.failed', 'Falha no auto-update.'),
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

function createStatus(state, text) {
  return {
    state,
    ...text,
    updatedAt: new Date().toISOString(),
  }
}

/** A mensagem do próprio erro vem sem código: é texto do sistema, não nosso. */
function errorText(error, code, fallback) {
  return error?.message ? { message: String(error.message) } : { code, message: fallback }
}

/** Resposta de IPC que falhou, com a frase e o código do status. */
function failure(status) {
  const { message, code, params } = status
  return { ok: false, message, ...(code ? { code, params } : {}), status }
}

module.exports = {
  registerAutoUpdateHandlers,
}
