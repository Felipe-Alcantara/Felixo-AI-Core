'use strict'

/**
 * @module claude-google-connectors
 * Os conectores do Google da conta claude.ai (Gmail, Drive e Agenda, `mcp__claude_ai_*`). São da
 * conta da pessoa e o app não os instala: o que ele controla são as regras de permissão, e o que
 * lê é em quais contas já estão ligados.
 *
 * O que muda algo no Gmail, no Drive ou na Agenda pergunta sempre, em qualquer modo, inclusive no
 * acesso total; sem tela, não é entregue. Enviar pelo Gmail nem chega ao agente, até a pessoa
 * liberar (SQLite, `app.gmailComEnvio`); liberado, também passa a perguntar.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { isClaudeRemoteControlAvailable } = require('./cli-account-profiles.cjs')

const GMAIL_COM_ENVIO_KEY = 'app.gmailComEnvio'

const ENVIA = ['*send*', '*reply*', '*forward*']
// shortcut: ferramenta nova com outro verbo no nome não pergunta; perguntar por toda desconhecida
// pede um hook PreToolUse (as regras do Claude não têm negação).
const ESCREVE = {
  Gmail: ['create_*', 'update_*', 'delete_*', 'trash_*', 'untrash_*', 'mark_*', 'unmark_*', 'label_*', 'unlabel_*', 'apply_*'],
  Google_Drive: ['create_*', 'copy_*', 'update_*', 'share_*', 'trash_*', 'request_*'],
  Google_Calendar: ['create_*', 'update_*', 'delete_*', 'respond_*'],
}

/** Como a CLI grava cada um em `claudeAiMcpEverConnected` e no cache de quem pede login de novo. */
const NA_CONTA = { drive: 'claude.ai Google Drive', agenda: 'claude.ai Google Calendar' }

const regras = (conector, nomes) => nomes.map((nome) => `mcp__claude_ai_${conector}__${nome}`)
const ENVIOS = regras('Gmail', ENVIA)
const ESCRITAS = Object.entries(ESCREVE).flatMap(([conector, nomes]) => regras(conector, nomes))

/** `permissions` do terminal do Claude. */
function googlePermissions(gmailComEnvio) {
  return gmailComEnvio === true ? { ask: [...ENVIOS, ...ESCRITAS] } : { ask: [...ESCRITAS], deny: [...ENVIOS] }
}

/** Sem tela, ou sem as regras no terminal, ninguém confirma: nada que envie ou mude algo é entregue. */
const GOOGLE_SEM_CONFIRMACAO = `--disallowedTools=${[...ENVIOS, ...ESCRITAS].join(',')}`

function readGmailComEnvio(settingsRepository) {
  try {
    return settingsRepository?.get(GMAIL_COM_ENVIO_KEY) === true
  } catch {
    return false
  }
}

const lerJson = (arquivo) => JSON.parse(fs.readFileSync(arquivo, 'utf8'))

/**
 * Conectores que a conta já ligou no claude.ai, pelo que a CLI guardou em disco. Sem login
 * claude.ai, nenhum; arquivo ausente ou ilegível estoura, e quem chama trata como nenhum.
 */
function conectoresDaConta(env, homeDir) {
  if (!isClaudeRemoteControlAvailable(env, { homeDir })) return []
  // Com CLAUDE_CONFIG_DIR o `.claude.json` fica dentro dela; sem, na home.
  const { oauthAccount, claudeAiMcpEverConnected } = lerJson(path.join(env.CLAUDE_CONFIG_DIR || homeDir, '.claude.json'))
  if (!oauthAccount || !Array.isArray(claudeAiMcpEverConnected)) return []
  let pedemLogin = {}
  try {
    pedemLogin = lerJson(path.join(env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude'), 'mcp-needs-auth-cache.json')) ?? {}
  } catch {
    // Sem o cache, nenhum está pedindo login.
  }
  return claudeAiMcpEverConnected.filter((nome) => !Object.hasOwn(pedemLogin, nome))
}

function registerGoogleIpc({ ipcMain, settingsRepository, listClaudeAccounts, claudeEnv, homeDir = os.homedir() }) {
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
  // Só nomes de conta saem daqui: nada do `.claude.json` chega à interface.
  ipcMain.handle('google:contas-conectadas', () => {
    let contas = []
    try {
      contas = listClaudeAccounts()
    } catch {
      // Registro de contas ilegível: vale só o Login do sistema.
    }
    const lidas = [{ id: null, label: 'Login do sistema' }, ...contas].map(({ id, label }) => {
      try {
        return { label, conectores: conectoresDaConta(claudeEnv(id), homeDir) }
      } catch {
        return { label, conectores: [] } // uma conta com problema não esconde as outras
      }
    })
    const com = (conector) => lidas.filter((conta) => conta.conectores.includes(conector)).map((conta) => conta.label)
    return { ok: true, contas: { drive: com(NA_CONTA.drive), agenda: com(NA_CONTA.agenda) } }
  })
}

module.exports = {
  GMAIL_COM_ENVIO_KEY,
  GOOGLE_SEM_CONFIRMACAO,
  googlePermissions,
  readGmailComEnvio,
  registerGoogleIpc,
}
