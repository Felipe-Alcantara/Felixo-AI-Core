'use strict'

const { createGithubAvatarLoader } = require('./github-avatar.cjs')
const { toErrorResult } = require('./ipc-result.cjs')

/** Teto de terminais aceitos numa confirmação; mais que isso é entrada torta. */
const MAX_ACKNOWLEDGED_SESSIONS = 200
const MAX_TEXTO = 200

function limpar(valor) {
  const texto = typeof valor === 'string' ? valor.trim() : ''
  // Quebra de linha ou NUL no nome/e-mail iria parar no autor do commit.
  return texto && texto.length <= MAX_TEXTO && !/[\r\n\0<>]/.test(texto) ? texto : null
}

/**
 * Superfície IPC das sessões do GitHub. O token nunca passa por aqui: a interface só
 * recebe login, nome, avatar e identidade dos commits.
 */
function registerGithubSessionsIpcHandlers({
  ipcMain = require('electron').ipcMain,
  cliAccounts,
  githubSessions,
  login,
  resolveGhPath,
  fetchImpl,
  onChanged = () => {},
} = {}) {
  const carregarAvatar = createGithubAvatarLoader({ fetchImpl })
  const responder = (canal, falha, acao) =>
    ipcMain.handle(canal, async (event, ...params) => {
      try {
        return await acao(event, ...params)
      } catch (error) {
        return toErrorResult(error, falha)
      }
    })

  responder('github-sessions:list', 'Não foi possível listar as sessões do GitHub.', async () => ({
    ok: true,
    sessions: await Promise.all(
      githubSessions.list().map(async (sessao) =>
        sessao.avatarUrl ? { ...sessao, avatarUrl: await carregarAvatar(sessao.avatarUrl) } : sessao,
      ),
    ),
    globalSessionId: githubSessions.getGlobalSessionId(),
    gh: { installed: Boolean(await resolveGhPath()) },
  }))

  // Toda mudança que der certo avisa quem mostra as contas fora das Configurações.
  const avisar = (resultado) => {
    if (resultado?.ok) onChanged()
    return resultado
  }

  responder('github-sessions:login', 'Não foi possível entrar no GitHub.', async (event) =>
    avisar(
      await login.entrar({
        onCode: (payload) => {
          if (!event.sender.isDestroyed()) event.sender.send('github-sessions:login-code', payload)
        },
      }),
    ),
  )

  responder('github-sessions:cancel-login', 'Não foi possível cancelar o login.', () => login.cancelar())

  responder('github-sessions:set-global', 'Não foi possível trocar a sessão global.', (_event, id) => {
    githubSessions.setGlobalSessionId(id === null || id === undefined ? null : String(id))
    return avisar({ ok: true })
  })

  responder('github-sessions:update-commit-identity', 'Não foi possível salvar o nome e o e-mail.', (_event, id, identidade) => {
    const commitName = limpar(identidade?.commitName)
    const commitEmail = limpar(identidade?.commitEmail)
    if (!commitName) return { ok: false, message: 'Informe um nome válido para os commits.' }
    if (!commitEmail || !/^[^\s@]+@[^\s@]+$/.test(commitEmail)) return { ok: false, message: 'Informe um e-mail válido para os commits.' }
    cliAccounts.update(String(id), { commitName, commitEmail })
    return avisar({ ok: true, session: githubSessions.list().find((sessao) => sessao.id === id) })
  })

  responder('github-sessions:logout', 'Não foi possível sair da conta.', async (_event, id, options) =>
    avisar(
      await login.sair(String(id), {
        confirmed: options?.confirmed === true,
        acknowledgedSessionIds: Array.isArray(options?.acknowledgedSessionIds)
          ? options.acknowledgedSessionIds
              .filter((sessionId) => typeof sessionId === 'string' && sessionId !== '')
              .slice(0, MAX_ACKNOWLEDGED_SESSIONS)
          : [],
      }),
    ),
  )

  responder('github-sessions:install-gh', 'Não foi possível instalar o GitHub CLI.', () => login.instalarGh())
}

module.exports = { registerGithubSessionsIpcHandlers }
