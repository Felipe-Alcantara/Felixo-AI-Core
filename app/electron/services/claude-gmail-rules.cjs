'use strict'

/**
 * @module claude-gmail-rules
 * O que o Claude aberto pelo app pode fazer com o conector Gmail do claude.ai
 * (`mcp__claude_ai_Gmail__*`). O conector é da conta da pessoa e o app não o instala; o que o app
 * controla são as regras de permissão. Padrão: só leitura e rascunho, enviar nem chega ao agente.
 * Com envio liberado, enviar passa a perguntar. Apagar, rotular e rascunhar perguntam nos dois, em
 * qualquer modo, inclusive no acesso total. A escolha fica no SQLite (`app.gmailComEnvio`).
 */

const GMAIL_COM_ENVIO_KEY = 'app.gmailComEnvio'

const ENVIA = ['*send*', '*reply*', '*forward*']
// shortcut: ferramenta nova com outro verbo no nome não pergunta; perguntar por toda desconhecida
// pede um hook PreToolUse (as regras do Claude não têm negação).
const ESCREVE = ['create_*', 'update_*', 'delete_*', 'trash_*', 'untrash_*', 'mark_*', 'unmark_*', 'label_*', 'unlabel_*', 'apply_*']

const regras = (nomes) => nomes.map((nome) => `mcp__claude_ai_Gmail__${nome}`)

/** `permissions` do terminal do Claude. */
function gmailPermissions(comEnvio) {
  return comEnvio === true
    ? { ask: regras([...ENVIA, ...ESCREVE]) }
    : { ask: regras(ESCREVE), deny: regras(ENVIA) }
}

/** Sem tela, ou sem as regras no terminal, ninguém confirma: nada que envie ou mude a caixa é entregue. */
const GMAIL_SEM_CONFIRMACAO = `--disallowedTools=${regras([...ENVIA, ...ESCREVE]).join(',')}`

function readGmailComEnvio(settingsRepository) {
  try {
    return settingsRepository?.get(GMAIL_COM_ENVIO_KEY) === true
  } catch {
    return false
  }
}

function registerGmailIpc({ ipcMain, settingsRepository }) {
  ipcMain.handle('gmail:get-com-envio', () => ({ ok: true, comEnvio: readGmailComEnvio(settingsRepository) }))
  ipcMain.handle('gmail:set-com-envio', (_event, comEnvio) => {
    if (typeof comEnvio !== 'boolean') return { ok: false, message: 'Opção inválida.' }
    try {
      settingsRepository.set(GMAIL_COM_ENVIO_KEY, comEnvio)
    } catch {
      return { ok: false, message: 'Não foi possível salvar a opção do Gmail.' }
    }
    return { ok: true, comEnvio }
  })
}

module.exports = {
  GMAIL_COM_ENVIO_KEY,
  GMAIL_SEM_CONFIRMACAO,
  gmailPermissions,
  readGmailComEnvio,
  registerGmailIpc,
}
