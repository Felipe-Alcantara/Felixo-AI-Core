'use strict'

/**
 * Login do GitHub em segundo plano: `gh auth login --web` roda sem terminal, o código
 * de uso único chega à interface e o navegador abre sozinho. O token fica só na pasta
 * da sessão (`--insecure-storage`, `GH_CONFIG_DIR`); o app nunca o lê nem o repassa.
 * No cofre do sistema o `gh` guarda por host e login, não por pasta: a mesma conta no
 * app e no `gh` da pessoa dividiria a entrada (`scripts/gh-cofre-sonda.cjs`).
 * Molde: `mcp/mcp-codex-login.cjs`.
 */

const { appText } = require('../core/app-locale.cjs')
const path = require('node:path')

const PRAZO_MS = 5 * 60_000
const PRAZO_CONSULTA_MS = 30_000
const PRAZO_INSTALACAO_MS = 10 * 60_000
const HOST = 'github.com'
const URL_PADRAO = 'https://github.com/login/device'
const REGEX_CODIGO = /One-time code \(([A-Z0-9]{4}-[A-Z0-9]{4})\)/
const REGEX_URL = /Open this URL to continue in your web browser:\s*(https?:\/\/\S+)/
const VARIAVEIS_DE_TOKEN = ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN']

/** Ambiente do `gh` da sessão: pasta própria, gitconfig descartável e nenhum token herdado. */
function criarAmbiente(baseEnv, profileDir) {
  const env = {}
  for (const [chave, valor] of Object.entries(baseEnv)) {
    if (!VARIAVEIS_DE_TOKEN.includes(chave.toUpperCase())) env[chave] = valor
  }
  return {
    ...env,
    GH_CONFIG_DIR: profileDir,
    GIT_CONFIG_GLOBAL: path.join(profileDir, 'gitconfig-descartavel'),
    GH_PROMPT_DISABLED: '1',
  }
}

function createGithubLogin({
  cliAccounts,
  githubSessions,
  resolveGhPath,
  invalidateGhPath = () => {},
  getProfileDir,
  openExternalUrl,
  runCommand,
  spawn,
  baseEnv = process.env,
  platform = process.platform,
} = {}) {
  let emCurso = null

  async function descartar(accountId) {
    try {
      await cliAccounts.remove(accountId, { confirmed: true })
    } catch {
      // A conta pela metade some no próximo ciclo de limpeza; o erro original é o que importa.
    }
  }

  async function entrar({ onCode = () => {} } = {}) {
    if (emCurso) return { ok: false, message: appText('Já há um login do GitHub em andamento.', 'A GitHub sign-in is already in progress.') }
    const ghPath = await resolveGhPath()
    if (!ghPath) return { ok: false, message: appText('GitHub CLI (gh) não está instalado. Instale-o para entrar.', 'GitHub CLI (gh) is not installed. Install it to sign in.') }

    const controller = new AbortController()
    emCurso = controller
    let accountId = null
    try {
      accountId = cliAccounts.create({ providerId: 'github', label: 'GitHub (entrando…)' }).id
      const profileDir = getProfileDir(accountId)
      const env = criarAmbiente(baseEnv, profileDir)

      // O `gh` imprime o código e fica esperando: ele precisa chegar à tela antes do fim.
      // A entrada fica aberta (pipe) até o processo sair, como no login do Codex.
      let anunciado = false
      let texto = ''
      const escutar = (comando, args, opcoes) => {
        const filho = spawn(comando, args, { ...opcoes, stdio: ['pipe', 'pipe', 'pipe'] })
        for (const saida of [filho.stdout, filho.stderr]) {
          saida?.on('data', (trecho) => {
            if (anunciado) return
            texto += String(trecho)
            const code = texto.match(REGEX_CODIGO)?.[1]
            if (!code) return
            anunciado = true
            const url = texto.match(REGEX_URL)?.[1] ?? URL_PADRAO
            onCode({ code, url })
            openExternalUrl(url)
          })
        }
        return filho
      }

      const resultado = await runCommand({
        command: ghPath,
        args: [
          'auth', 'login', '--hostname', HOST, '--git-protocol', 'https', '--web',
          '--clipboard', '--insecure-storage', '--scopes', 'workflow',
        ],
        env,
        timeoutMs: PRAZO_MS,
        signal: controller.signal,
        spawn: escutar,
      })

      if (!resultado.ok) {
        await descartar(accountId)
        if (resultado.cancelled) return { ok: false, cancelled: true, message: 'Login cancelado.' }
        if (resultado.timedOut) return { ok: false, message: appText('O login não terminou em 5 minutos.', 'The sign-in did not finish within 5 minutes.') }
        const motivo = `${resultado.stderr ?? ''}\n${resultado.stdout ?? ''}`.trim().split('\n').pop() || resultado.message
        return { ok: false, message: appText(`O GitHub CLI não concluiu o login: ${String(motivo ?? '').slice(0, 300)}`, `GitHub CLI did not complete the sign-in: ${String(motivo ?? '').slice(0, 300)}`) }
      }

      const consulta = await runCommand({ command: ghPath, args: ['api', 'user'], env, timeoutMs: PRAZO_CONSULTA_MS })
      let usuario = null
      try {
        usuario = consulta.ok ? JSON.parse(consulta.stdout) : null
      } catch {
        usuario = null
      }
      if (!usuario?.login || usuario.id == null) {
        await descartar(accountId)
        return { ok: false, message: appText('Não foi possível ler a conta do GitHub depois do login.', 'Could not read the GitHub account after signing in.') }
      }

      const githubId = String(usuario.id)
      if (cliAccounts.list('github').some((conta) => conta.id !== accountId && String(conta.githubId) === githubId)) {
        await descartar(accountId)
        return { ok: false, message: appText('Esta conta já está conectada.', 'This account is already connected.') }
      }

      cliAccounts.update(accountId, {
        label: usuario.login,
        githubLogin: usuario.login,
        githubId,
        githubName: usuario.name ?? null,
        avatarUrl: usuario.avatar_url ?? null,
        commitName: usuario.name || usuario.login,
        commitEmail: `${githubId}+${usuario.login}@users.noreply.github.com`,
      })
      if (!githubSessions.getGlobalSessionId()) githubSessions.setGlobalSessionId(accountId)
      return { ok: true, session: githubSessions.list().find((sessao) => sessao.id === accountId) }
    } catch (error) {
      if (accountId) await descartar(accountId)
      return { ok: false, message: error instanceof Error ? error.message : appText('Não foi possível entrar no GitHub.', 'Could not sign in to GitHub.') }
    } finally {
      emCurso = null
    }
  }

  function cancelar() {
    emCurso?.abort()
    return { ok: true }
  }

  async function sair(id, { confirmed = false, acknowledgedSessionIds = [] } = {}) {
    const sessao = githubSessions.list().find((item) => item.id === id)
    if (!sessao) return { ok: false, message: appText('Esta conta do GitHub não existe mais.', 'This GitHub account no longer exists.') }

    // Sem `gh auth logout`: ele apaga a entrada do cofre por host e login, e sairia também do
    // `gh` da pessoa na mesma conta. O token do app só existe na pasta, que `remove` apaga.
    const resultado = await cliAccounts.remove(id, { confirmed: confirmed === true, acknowledgedSessionIds })
    if (resultado.requiresConfirmation) {
      return {
        ok: false,
        requiresConfirmation: true,
        sessions: resultado.sessions,
        message: appText('Sair desta conta exige confirmação explícita.', 'Signing out of this account requires explicit confirmation.'),
      }
    }
    if (!resultado.removed) return { ok: false, message: appText('Esta conta do GitHub não existe mais.', 'This GitHub account no longer exists.') }
    if (githubSessions.getGlobalSessionId() === id) githubSessions.setGlobalSessionId(null)
    return { ok: true }
  }

  async function instalarGh() {
    if (platform !== 'win32') return { ok: false, message: appText('Instale o GitHub CLI: https://cli.github.com', 'Install the GitHub CLI: https://cli.github.com') }
    const resultado = await runCommand({
      command: 'winget',
      args: [
        'install', '--id', 'GitHub.cli', '-e', '--silent',
        '--accept-source-agreements', '--accept-package-agreements',
      ],
      env: baseEnv,
      timeoutMs: PRAZO_INSTALACAO_MS,
    })
    invalidateGhPath()
    if (resultado.ok) return { ok: true, message: 'GitHub CLI instalado.' }
    return { ok: false, message: appText('Não foi possível instalar o GitHub CLI. Instale em https://cli.github.com', 'Could not install the GitHub CLI. Install it from https://cli.github.com') }
  }

  return { entrar, cancelar, sair, instalarGh }
}

module.exports = { createGithubLogin }
