'use strict'

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

/**
 * Contas simultâneas por CLI, cada uma com o próprio login.
 *
 * A troca de conta sem perfil obriga a `logout` seguido de `login`: derruba a
 * autenticação de todos os terminais vivos e faz a pessoa reconstruir o
 * trabalho. Com uma pasta por conta não existe logout — as duas ficam
 * autenticadas ao mesmo tempo e o terminal escolhe com qual nasce.
 *
 * O que cada CLI aceita foi medido nesta máquina, não presumido:
 *
 * | CLI    | Isolamento           | Como foi verificado                        |
 * |--------|----------------------|--------------------------------------------|
 * | codex  | `CODEX_HOME`         | `codex login status` responde "Not logged   |
 * |        |                      | in" com a pasta isolada (Codex 0.159.2)     |
 * | claude | `CLAUDE_CONFIG_DIR`  | `claude auth status --json` devolve         |
 * |        |                      | `loggedIn: false` e cria estrutura própria  |
 * | gemini | `HOME`               | bundle 0.69.0-preview.0: `GEMINI_CLI_HOME`  |
 * |        |                      | muda o `~/.gemini` (lido; login não testado)|
 * | openia | `OPENROUTER_API_KEY` | `load_api_key()` lê a env antes do store    |
 *
 * Na conta com login, o app nunca lê o segredo: quem escreve na pasta do perfil
 * é a própria CLI, pelo fluxo de login dela. As exceções são o Openia e as
 * contas por chave (Claude e Gemini), em que o app guarda a chave cifrada.
 */

/** Onde ficam as pastas de perfil, dentro do perfil do próprio app. */
const PROFILES_DIRNAME = 'cli-profiles'

const ISOLATION = Object.freeze({
  codex: { kind: 'env-dir', variable: 'CODEX_HOME' },
  claude: { kind: 'env-dir', variable: 'CLAUDE_CONFIG_DIR' },
  // shortcut: isola por HOME, o que arrasta git, ssh e npm (espelho abaixo);
  // GEMINI_CLI_HOME também muda o ~/.gemini no 0.69.0-preview.0, trocar quando
  // o login isolado por ela for testado.
  gemini: { kind: 'env-home', mirror: ['.gitconfig', '.npmrc'] },
  openia: { kind: 'env-secret', variable: 'OPENROUTER_API_KEY' },
  // Sessão do GitHub (gh). Não entra em CREDENCIAIS_HERDADAS: quem tira
  // GH_TOKEN etc. é `applyGithubSessionEnv`, e só quando o terminal tem sessão.
  github: { kind: 'env-dir', variable: 'GH_CONFIG_DIR' },
})

/**
 * Credenciais do ambiente do app que a CLI leria ANTES da pasta do perfil.
 *
 * Um perfil isola a pasta de login, mas não o que vem herdado do processo
 * principal: com `OPENAI_API_KEY` no ambiente, o Codex de uma conta ChatGPT
 * passa a cobrar pela chave, e com `ANTHROPIC_API_KEY` o Claude de uma conta
 * Max passa a cobrar por uso. Por isso um terminal com conta própria nasce
 * sem estas variáveis. O login do sistema (sem conta) não muda: continua com
 * o ambiente da pessoa, como antes.
 *
 * Os nomes foram conferidos nos pacotes instalados (Claude Code 2.1.283,
 * Codex 0.159.2, Gemini CLI 0.57.0). O Openia não entra: o perfil dele já
 * sobrescreve a própria chave (`OPENROUTER_API_KEY`).
 */
const CREDENCIAIS_HERDADAS = Object.freeze({
  claude: Object.freeze([
    'ANTHROPIC_API_KEY',
    'ANTHROPIC_AUTH_TOKEN',
    'CLAUDE_CODE_OAUTH_TOKEN',
    'CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR',
    'CLAUDE_CODE_OAUTH_REFRESH_TOKEN',
    'CLAUDE_CODE_SESSION_ACCESS_TOKEN',
    'CLAUDE_CODE_API_KEY_FILE_DESCRIPTOR',
    'ANTHROPIC_IDENTITY_TOKEN',
    'ANTHROPIC_IDENTITY_TOKEN_FILE',
    // Trocam o provedor de nuvem que cobra (Bedrock, Vertex, Foundry, AWS).
    'CLAUDE_CODE_USE_BEDROCK',
    'CLAUDE_CODE_USE_VERTEX',
    'CLAUDE_CODE_USE_FOUNDRY',
    'CLAUDE_CODE_USE_ANTHROPIC_AWS',
    'ANTHROPIC_FOUNDRY_API_KEY',
    'ANTHROPIC_FOUNDRY_AUTH_TOKEN',
    'ANTHROPIC_AWS_API_KEY',
  ]),
  codex: Object.freeze(['OPENAI_API_KEY', 'CODEX_API_KEY', 'CODEX_ACCESS_TOKEN']),
  gemini: Object.freeze([
    'GEMINI_API_KEY',
    'GOOGLE_API_KEY',
    'GOOGLE_APPLICATION_CREDENTIALS',
    'GOOGLE_GENAI_USE_VERTEXAI',
    'GOOGLE_GENAI_USE_GCA',
    'GOOGLE_CLOUD_ACCESS_TOKEN',
    'GEMINI_CLI_USE_COMPUTE_ADC',
  ]),
  openia: Object.freeze([]),
})

/** Variáveis que tiram o Claude do login claude.ai, sem o qual não há Remote Control. */
const SEM_REMOTE_CONTROL = Object.freeze([
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY',
])

/**
 * O Remote Control só existe com login claude.ai falando direto com a API da
 * Anthropic: chave, token longo, provedor de nuvem ou endereço próprio o
 * desligam. `env` é o do terminal; como na CLI, o bloco `env` do
 * settings.json da conta vale por cima dele.
 */
function isClaudeRemoteControlAvailable(env, { homeDir = os.homedir(), fileSystem = fs } = {}) {
  let settings = {}
  try {
    const configDir = env.CLAUDE_CONFIG_DIR || path.join(homeDir, '.claude')
    settings = JSON.parse(fileSystem.readFileSync(path.join(configDir, 'settings.json'), 'utf8')) ?? {}
  } catch {
    // Sem arquivo (ou ilegível): vale só o ambiente.
  }
  const efetivo = { ...env, ...settings.env }
  const ligada = (nome) => Boolean(efetivo[nome]) && !['0', 'false'].includes(String(efetivo[nome]))
  if (settings.apiKeyHelper || SEM_REMOTE_CONTROL.some(ligada)) return false
  if (!efetivo.ANTHROPIC_BASE_URL) return true
  try {
    return new URL(efetivo.ANTHROPIC_BASE_URL).hostname === 'api.anthropic.com'
  } catch {
    return false
  }
}

/**
 * Conta do Claude que entra por chave de API em vez de login.
 *
 * O Claude Code interativo cobra só o saldo comprado do Console; no modo
 * sem tela (`claude -p`, o mesmo motor do Agent SDK) a mesma chave também usa
 * crédito promocional do Agent SDK. Por isso essa conta não abre terminal: abre
 * o bloco de conversa, que roda o Claude sem tela. A pasta do perfil continua
 * existindo (`CLAUDE_CONFIG_DIR`) para histórico e retomada não se misturarem
 * com os de outras contas.
 */
const CLAUDE_API_KEY_AUTH_KIND = 'api-key'

function isClaudeApiKeyAccount(account) {
  return account?.providerId === 'claude' && account?.authKind === CLAUDE_API_KEY_AUTH_KIND
}

/**
 * Contas do Gemini que entram por chave. O valor de `authKind` é o mesmo nome de
 * tipo de login que a CLI grava em `security.auth.selectedType`. Diferente da
 * conta do Claude por chave, estas abrem terminal: a chave vai para o ambiente
 * dele (decisão do dono, 18/11/2026).
 */
const GEMINI_KEY_AUTH_KINDS = Object.freeze(['gemini-api-key', 'vertex-ai'])

function isGeminiKeyAccount(account) {
  return account?.providerId === 'gemini' && GEMINI_KEY_AUTH_KINDS.includes(account?.authKind)
}

function getIsolation(providerId) {
  return ISOLATION[providerId] ?? null
}

/** `true` quando a CLI aceita mais de uma conta ao mesmo tempo. */
function supportsProfiles(providerId) {
  return Boolean(ISOLATION[providerId])
}

/**
 * Pasta do perfil. O id entra no caminho, então precisa ser inerte: só o que
 * o app gera (uuid) passa, para nenhum nome de conta virar travessia de
 * diretório.
 *
 * No Windows, o TUI do Codex falha com SUN_LEN a partir de 65 caracteres nesta
 * pasta (o socket de controle soma 43; medido em 17/11/2026 no 0.159.2 e em
 * 18/11/2026 no 0.171.0-alpha.12), e o caminho do perfil do app passa disso
 * sempre. O PtyProcessManager contorna acrescentando `--no-daemon` ao Codex
 * quando a pasta é longa (`codexNoDaemonArgs`); a pasta não encurta porque as
 * contas já cadastradas guardam o login nela.
 */
function getProfileDir(userData, providerId, profileId) {
  if (!isSafeSegment(providerId) || !isSafeSegment(profileId)) {
    throw new Error('Identificador de perfil de conta inválido.')
  }

  return path.join(userData, PROFILES_DIRNAME, providerId, profileId)
}

function isSafeSegment(value) {
  return typeof value === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/i.test(value)
}

/**
 * Variáveis que fazem o processo nascer na conta escolhida.
 *
 * Devolve `{}` para o perfil padrão do sistema — nesse caso o terminal usa o
 * login que a pessoa já tem fora do app, que é o comportamento de antes.
 *
 * @param {object} options
 * @param {string} options.providerId
 * @param {string} [options.profileDir] - Pasta do perfil, já criada.
 * @param {string} [options.secret] - Chave da conta; nunca é registrada.
 * @param {string} [options.homeDir] - Home real, para o espelho do Gemini.
 * @param {string} [options.authKind] - Tipo da conta por chave (Claude ou Gemini).
 */
function buildProfileEnv({ providerId, profileDir, secret, homeDir, authKind }) {
  const isolation = getIsolation(providerId)

  if (!isolation) {
    return {}
  }

  if (isolation.kind === 'env-secret') {
    return secret ? { [isolation.variable]: secret } : {}
  }

  if (!profileDir) {
    return {}
  }

  if (isolation.kind === 'env-dir') {
    // A chave entra DEPOIS da remoção das credenciais herdadas
    // (`applyProfileEnv` espalha o perfil por cima), então sobrevive só aqui.
    if (isClaudeApiKeyAccount({ providerId, authKind })) {
      return secret
        ? { [isolation.variable]: profileDir, ANTHROPIC_API_KEY: secret }
        : { [isolation.variable]: profileDir }
    }
    return { [isolation.variable]: profileDir }
  }

  // `env-home`: além do HOME, o resto do ambiente que aponta para a home real
  // precisa acompanhar, senão ferramentas que leem XDG continuam na home
  // antiga e o isolamento fica pela metade.
  return {
    HOME: profileDir,
    USERPROFILE: profileDir,
    XDG_CONFIG_HOME: path.join(profileDir, '.config'),
    XDG_CACHE_HOME: path.join(profileDir, '.cache'),
    XDG_DATA_HOME: path.join(profileDir, '.local', 'share'),
    // Guardado para a interface poder avisar que aquele terminal está com
    // outra home; sem isso a pessoa descobre pelo git falhando.
    FELIXO_PROFILE_HOME: profileDir,
    ...(homeDir ? { FELIXO_REAL_HOME: homeDir } : {}),
    ...buildGitSshEnv(homeDir),
    // Entra depois da remoção das herdadas (`applyProfileEnv`): só esta conta a recebe.
    ...(secret && isGeminiKeyAccount({ providerId, authKind }) ? buildGeminiKeyEnv(authKind, secret) : {}),
  }
}

/** No Vertex é o modo expresso: a chave do Google Cloud dispensa projeto e região. */
function buildGeminiKeyEnv(authKind, secret) {
  return authKind === 'vertex-ai'
    ? { GOOGLE_API_KEY: secret, GOOGLE_GENAI_USE_VERTEXAI: 'true' }
    : { GEMINI_API_KEY: secret }
}

/** Chaves padrão que o ssh procuraria em `~/.ssh` se o HOME fosse o real. */
const DEFAULT_SSH_KEYS = ['id_ed25519', 'id_ecdsa', 'id_rsa']

/**
 * `GIT_SSH_COMMAND` que aponta o ssh do git para o `~/.ssh` REAL, em vez de
 * copiar a pasta (com as chaves privadas) para dentro do perfil. Só caminhos
 * são lidos; o conteúdo das chaves nunca passa pelo app. Sem `~/.ssh` real,
 * não define nada.
 */
function buildGitSshEnv(homeDir) {
  const sshDir = homeDir ? path.join(homeDir, '.ssh') : null

  if (!sshDir || !fs.existsSync(sshDir)) {
    return {}
  }

  const quote = (file) => `"${file.split('\\').join('/')}"`
  const args = ['ssh']
  const config = path.join(sshDir, 'config')
  const knownHosts = path.join(sshDir, 'known_hosts')

  if (fs.existsSync(config)) {
    args.push('-F', quote(config))
  }
  if (fs.existsSync(knownHosts)) {
    args.push('-o', `UserKnownHostsFile=${quote(knownHosts)}`)
  }
  for (const name of DEFAULT_SSH_KEYS) {
    const key = path.join(sshDir, name)
    if (fs.existsSync(key)) {
      args.push('-i', quote(key))
    }
  }

  return { GIT_SSH_COMMAND: args.join(' ') }
}

/** Nomes das credenciais herdadas que um perfil do provedor remove. */
function getInheritedCredentialNames(providerId) {
  return [...(CREDENCIAIS_HERDADAS[providerId] ?? [])]
}

/**
 * Credenciais que um shell não pode devolver a uma conta com perfil (o `-l -i` do macOS relê o
 * .zshrc depois da limpeza do ambiente): as herdadas do provedor, menos as que o próprio perfil
 * define. Sem perfil é o login do sistema: nenhuma.
 *
 * @param {{ providerId: string, profileEnv?: Record<string, string> }} profile
 * @returns {string[]}
 */
function listCredentialsToUnset({ providerId, profileEnv = {} }) {
  if (Object.keys(profileEnv ?? {}).length === 0) return []
  return getInheritedCredentialNames(providerId).filter((name) => !(name in profileEnv))
}

/**
 * Quais credenciais herdáveis estão definidas no ambiente do app, só pelo
 * NOME (nunca o valor). A cadeia de contas mostra esse fato para a pessoa
 * saber que um terminal no Login do sistema cobraria pela chave.
 *
 * @param {Record<string, string | undefined>} env
 * @param {string} [platformName]
 * @returns {string[]} Nomes em ordem, sem repetição.
 */
function listPresentInheritedCredentialNames(env, platformName = process.platform) {
  const caseInsensitive = platformName === 'win32'
  const present = new Set(
    Object.entries(env ?? {})
      .filter(([, value]) => typeof value === 'string' && value.trim() !== '')
      .map(([key]) => (caseInsensitive ? key.toUpperCase() : key)),
  )
  const names = []
  for (const list of Object.values(CREDENCIAIS_HERDADAS)) {
    for (const name of list) {
      if (present.has(caseInsensitive ? name.toUpperCase() : name) && !names.includes(name)) names.push(name)
    }
  }
  return names
}

/**
 * Ambiente de um processo que nasce numa conta com perfil: o ambiente base
 * sem as credenciais herdadas daquele provedor, mais as variáveis do perfil.
 *
 * Remover precisa acontecer aqui, na junção, e não devolvendo `undefined` no
 * objeto do perfil: o node-pty serializa o valor como o texto "undefined".
 * No Windows o nome de variável não diferencia maiúscula (`openai_api_key` é
 * a mesma variável para a CLI), então a comparação também não diferencia.
 *
 * @param {Record<string, string | undefined>} baseEnv - Ambiente já montado (PATH do app etc.).
 * @param {{ providerId: string, profileEnv?: Record<string, string> }} profile
 * @param {string} [platformName] - `process.platform` por padrão.
 * @returns {Record<string, string | undefined>} Objeto novo; `baseEnv` não é alterado.
 */
function applyProfileEnv(baseEnv, { providerId, profileEnv = {} }, platformName = process.platform) {
  const caseInsensitive = platformName === 'win32'
  const removed = new Set(
    getInheritedCredentialNames(providerId).map((name) => (caseInsensitive ? name.toUpperCase() : name)),
  )
  const env = {}

  for (const [key, value] of Object.entries(baseEnv ?? {})) {
    if (!removed.has(caseInsensitive ? key.toUpperCase() : key)) {
      env[key] = value
    }
  }

  return { ...env, ...profileEnv }
}

/**
 * Ambiente de um processo auxiliar de uma conta (status, uso ao vivo, créditos)
 * a partir do ambiente do app. Com perfil (`profileEnv` com alguma variável),
 * é o `applyProfileEnv`: a checagem precisa ver a conta como o terminal dela a
 * vê, sem as credenciais herdadas. Sem perfil é o login do sistema, e o
 * ambiente da pessoa segue intacto, como antes.
 *
 * @param {Record<string, string | undefined>} baseEnv
 * @param {{ providerId: string, profileEnv?: Record<string, string> }} profile
 * @param {string} [platformName]
 * @returns {Record<string, string | undefined>}
 */
function buildAccountProcessEnv(baseEnv, { providerId, profileEnv = {} }, platformName = process.platform) {
  if (!profileEnv || Object.keys(profileEnv).length === 0) {
    return { ...(baseEnv ?? {}) }
  }
  return applyProfileEnv(baseEnv, { providerId, profileEnv }, platformName)
}

/**
 * Arquivos da home real que devem existir dentro de um perfil `env-home`.
 *
 * Trocar HOME faz o git perder `user.name`, o ssh perder as chaves e o npm
 * perder o registro configurado. Espelhar esses dois é o que mantém o terminal
 * utilizável para o trabalho que o agente vai fazer ali. O `.ssh` NÃO é
 * espelhado (levaria as chaves privadas para a pasta de dados do app): o ssh do
 * git aponta para a pasta real por `GIT_SSH_COMMAND` (`buildGitSshEnv`).
 */
function getMirrorEntries(providerId) {
  const isolation = getIsolation(providerId)
  return isolation?.kind === 'env-home' ? [...isolation.mirror] : []
}

module.exports = {
  CLAUDE_API_KEY_AUTH_KIND,
  CREDENCIAIS_HERDADAS,
  ISOLATION,
  PROFILES_DIRNAME,
  applyProfileEnv,
  isClaudeRemoteControlAvailable,
  buildAccountProcessEnv,
  listCredentialsToUnset,
  buildProfileEnv,
  getInheritedCredentialNames,
  getIsolation,
  getMirrorEntries,
  getProfileDir,
  isClaudeApiKeyAccount,
  isGeminiKeyAccount,
  listPresentInheritedCredentialNames,
  supportsProfiles,
}
