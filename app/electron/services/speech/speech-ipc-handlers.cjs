'use strict'

const { ipcMain, safeStorage, systemPreferences } = require('electron')
const { toErrorResult } = require('../ipc-result.cjs')
const { createSpeechSettingsStore } = require('./speech-settings-store.cjs')
const { createVaultFetch, transcribeAudio } = require('./speech-transcription.cjs')
const { appText } = require('../../core/app-locale.cjs')

/**
 * Estado do acesso ao microfone segundo o sistema. macOS e Windows respondem
 * (`granted`/`denied`/`not-determined`/`restricted`); Linux não tem esse
 * conceito, então devolve `unknown` e o pedido de permissão só aparece quando
 * o Chromium abre o dispositivo.
 */
function microphoneStatus(prefs = systemPreferences) {
  try {
    const status = prefs?.getMediaAccessStatus?.('microphone')
    return typeof status === 'string' && status ? status : 'unknown'
  } catch {
    return 'unknown'
  }
}

/**
 * Ponte do ditado por voz. Áudio e chave só existem aqui: o renderer manda o
 * áudio gravado, este processo chama a API e devolve só o texto. A chave nunca
 * volta ao renderer; com a cópia no cofre do sistema, nem ao JS daqui: o
 * addon nativo a lê e faz o envio.
 *
 * @param {{ userData: string, dependencies?: object }} options
 */
function registerSpeechIpcHandlers({ userData, dependencies = {} }) {
  const store =
    dependencies.store ??
    createSpeechSettingsStore({
      userData,
      safeStorage: dependencies.safeStorage ?? safeStorage,
      mirror: dependencies.mirror,
      addon: dependencies.addon,
    })
  const transcribe = dependencies.transcribe ?? transcribeAudio
  const prefs = dependencies.systemPreferences ?? systemPreferences
  const platform = dependencies.platform ?? process.platform

  ipcMain.handle('speech:get-config', () => {
    try {
      return { ok: true, config: store.getConfig() }
    } catch (error) {
      return toErrorResult(error, appText('Nao foi possivel ler a configuracao do ditado.', 'Couldn\'t read the dictation settings.'))
    }
  })

  ipcMain.handle('speech:save-config', (_event, config) => {
    try {
      store.saveConfig(config)
      return { ok: true, config: store.getConfig() }
    } catch (error) {
      return toErrorResult(error, appText('Nao foi possivel salvar a configuracao do ditado.', 'Couldn\'t save the dictation settings.'))
    }
  })

  ipcMain.handle('speech:set-key', async (_event, key) => {
    try {
      await store.setKey(key)
      return { ok: true }
    } catch (error) {
      return toErrorResult(error, appText('Nao foi possivel guardar a chave.', 'Couldn\'t store the key.'))
    }
  })

  ipcMain.handle('speech:clear-key', async () => {
    // Falha ao apagar o cofre vira { ok: false } com mensagem, em vez de rejeitar: a tela só dizia "Chave removida.".
    try {
      await store.clearKey()
      return { ok: true }
    } catch {
      return { ok: false, message: appText('Não foi possível remover a chave guardada.', 'Couldn\'t remove the stored key.') }
    }
  })

  ipcMain.handle('speech:transcribe', async (_event, params) => {
    try {
      const origin = store.origemNoCofre()
      const credential = origin
        ? {
            fetchImpl: createVaultFetch({ addon: dependencies.addon, origin, readKey: store.readKeyForRequest }),
            keyInTransport: true,
          }
        : { apiKey: await store.readKeyForRequest() }
      return await transcribe({
        audio: params?.audio,
        mimeType: params?.mimeType,
        config: store.readConfig(),
        ...credential,
      })
    } catch (error) {
      return toErrorResult(error, appText('Nao foi possivel transcrever o audio.', 'Couldn\'t transcribe the audio.'))
    }
  })

  ipcMain.handle('speech:microphone-status', () => ({ ok: true, status: microphoneStatus(prefs), platform }))

  // No macOS o pedido de permissão só é feito pelo processo principal; no
  // Windows a configuração de privacidade é da pessoa, então só informamos.
  ipcMain.handle('speech:request-microphone', async () => {
    try {
      if (platform === 'darwin' && typeof prefs?.askForMediaAccess === 'function') {
        await prefs.askForMediaAccess('microphone')
      }
    } catch {
      // O estado abaixo diz o que de fato ficou.
    }
    return { ok: true, status: microphoneStatus(prefs), platform }
  })

  return { store }
}

module.exports = { microphoneStatus, registerSpeechIpcHandlers }
