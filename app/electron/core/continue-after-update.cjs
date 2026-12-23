'use strict'

/**
 * @module continue-after-update
 * Depois de atualizar, o app continua o trabalho sozinho: cada agente volta na conversa dele, o Claude já sobe com o
 * Remote Control, para a pessoa acompanhar do celular, e quem estava no meio de um turno recebe o pedido de continuar
 * (`useWorkflowRecovery.ts`). Vale só na primeira abertura de uma versão nova; numa queda, o app segue perguntando.
 */

/** Opção "Depois de atualizar, continuar os agentes sozinho" (Configurações → Geral); ausente = ligada. */
const CONTINUE_AFTER_UPDATE_KEY = 'app.continueAgentsAfterUpdate'
const LAST_VERSION_KEY = 'app.lastVersion'
/** Fica ligada até o canvas dizer que terminou: fechar o app logo depois de atualizar não perde a continuação. */
const PENDING_KEY = 'app.continueAgentsPending'

/**
 * @param {object} deps
 * @param {{ get: Function, set: Function }} deps.settingsRepository
 * @param {string} deps.version - A versão que está abrindo.
 */
function createContinueAfterUpdate({ settingsRepository, version }) {
  function enabled() {
    try {
      return settingsRepository.get(CONTINUE_AFTER_UPDATE_KEY) !== false
    } catch {
      return true
    }
  }

  let atualizou = false
  try {
    // Sem versão anterior guardada, veio de uma que ainda não a guardava (ou é a primeira instalação, sem agentes).
    const mudou = settingsRepository.get(LAST_VERSION_KEY) !== version
    if (mudou) {
      settingsRepository.set(PENDING_KEY, enabled())
      settingsRepository.set(LAST_VERSION_KEY, version)
    }
    atualizou = mudou || settingsRepository.get(PENDING_KEY) === true
  } catch {
    // Sem conseguir gravar, toda abertura pareceria uma atualização: melhor perguntar.
    atualizou = false
  }
  let concluida = false
  let aReabrir = new Map()

  function done() {
    concluida = true
    settingsRepository.set(PENDING_KEY, false)
  }

  return {
    enabled,
    active: () => atualizou && !concluida && enabled(),
    done,
    setEnabled: (value) => {
      settingsRepository.set(CONTINUE_AFTER_UPDATE_KEY, value)
      if (!value) done()
    },
    /** Os terminais que esta abertura vai retomar, com o nome do bloco de cada um. */
    expect: (nomes) => {
      aReabrir = new Map(nomes)
    },
    /**
     * O que somar à abertura de um Claude retomado: só na primeira vez de cada bloco. O Reiniciar, depois, é da pessoa.
     *
     * @param {{ sessionId: string, args: string[], remoteControl: () => boolean }} launch
     * @returns {{ args: string[], env: Record<string, string> } | null}
     */
    claudeLaunch: ({ sessionId, args, remoteControl }) => {
      const nome = aReabrir.get(sessionId)
      if (nome === undefined || !atualizou || !enabled() || args[0] !== '--resume') return null
      aReabrir.delete(sessionId)
      const ligado = args.some((arg) => arg === '--remote-control' || arg === '--rc')
      return {
        args: !ligado && remoteControl() ? ['--remote-control', nome] : [],
        // Conversa grande e parada há mais de uma hora abre com uma pergunta (resumo ou inteira) que seguraria o agente.
        env: { CLAUDE_CODE_RESUME_THRESHOLD_MINUTES: '525600' },
      }
    },
  }
}

function registerContinueAfterUpdateIpc({ ipcMain, continueAfterUpdate }) {
  const estado = () => ({ ok: true, enabled: continueAfterUpdate.enabled(), continueNow: continueAfterUpdate.active() })
  ipcMain.handle('agents-after-update:get', estado)
  ipcMain.handle('agents-after-update:done', () => {
    try {
      continueAfterUpdate.done()
    } catch {
      return { ok: false, message: 'Não foi possível salvar o que fazer depois de atualizar.' }
    }
    return estado()
  })
  ipcMain.handle('agents-after-update:set', (_event, enabled) => {
    if (typeof enabled !== 'boolean') return { ok: false, message: 'Escolha inválida para continuar os agentes.' }
    try {
      continueAfterUpdate.setEnabled(enabled)
    } catch {
      return { ok: false, message: 'Não foi possível salvar o que fazer depois de atualizar.' }
    }
    return estado()
  })
}

module.exports = { CONTINUE_AFTER_UPDATE_KEY, LAST_VERSION_KEY, createContinueAfterUpdate, registerContinueAfterUpdateIpc }
