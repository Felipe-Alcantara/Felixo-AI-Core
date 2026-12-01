'use strict'

/**
 * Ambiente de um processo na sessão do GitHub escolhida.
 *
 * Tudo vai por variável de ambiente, só neste processo: nada é gravado no
 * `~/.gitconfig` nem no keyring da pessoa. `GIT_CONFIG_*` tem precedência de
 * linha de comando, então vale mesmo que o repositório diga outra coisa.
 * O token nunca passa por aqui: quem o lê é o `gh`, na pasta da sessão.
 */

/** Variáveis que o `gh` leria ANTES da pasta da sessão e que venceriam o `GH_CONFIG_DIR`. */
const GITHUB_TOKEN_VARIABLES = Object.freeze([
  'GH_TOKEN',
  'GITHUB_TOKEN',
  'GH_ENTERPRISE_TOKEN',
  'GITHUB_ENTERPRISE_TOKEN',
])

/**
 * @param {{
 *   profileDir: string,
 *   ghPath: string,
 *   commitName?: string | null,
 *   commitEmail?: string | null,
 *   inheritedEnv?: Record<string, string | undefined>,
 * }} options
 * @returns {Record<string, string>}
 */
function buildGithubSessionEnv({ profileDir, ghPath, commitName, commitEmail, inheritedEnv = {} }) {
  // Aspas por causa de "C:\Program Files\..."; barras normais porque o git
  // passa o helper por um shell sh, que trataria `\` como escape.
  const helperPath = String(ghPath).replace(/\\/g, '/')
  const entradas = [
    ['credential.https://github.com.helper', ''],
    ['credential.https://github.com.helper', `!"${helperPath}" auth git-credential`],
    ['url.https://github.com/.insteadOf', 'git@github.com:'],
    ['url.https://github.com/.insteadOf', 'ssh://git@github.com/'],
  ]
  // O app pode ter sido aberto num ambiente que já usa GIT_CONFIG_COUNT (VS
  // Code, por exemplo): acrescenta depois das entradas dele, nunca por cima.
  const inicio = Number(inheritedEnv?.GIT_CONFIG_COUNT) || 0

  const patch = { GH_CONFIG_DIR: profileDir }

  if (commitName) {
    patch.GIT_AUTHOR_NAME = commitName
    patch.GIT_COMMITTER_NAME = commitName
  }

  if (commitEmail) {
    patch.GIT_AUTHOR_EMAIL = commitEmail
    patch.GIT_COMMITTER_EMAIL = commitEmail
  }

  patch.GIT_CONFIG_COUNT = String(inicio + entradas.length)
  entradas.forEach(([chave, valor], indice) => {
    patch[`GIT_CONFIG_KEY_${inicio + indice}`] = chave
    patch[`GIT_CONFIG_VALUE_${inicio + indice}`] = valor
  })

  return patch
}

/**
 * Devolve uma cópia de `env` sem os tokens do GitHub e com o `patch` por cima.
 * No Windows os nomes de variável não diferenciam maiúsculas.
 *
 * @param {Record<string, string | undefined>} env
 * @param {Record<string, string>} patch
 * @param {string} [platform]
 */
function applyGithubSessionEnv(env, patch, platform = process.platform) {
  const proibidas = new Set(
    GITHUB_TOKEN_VARIABLES.map((nome) => (platform === 'win32' ? nome.toUpperCase() : nome)),
  )
  const resultado = {}

  for (const [nome, valor] of Object.entries(env ?? {})) {
    if (proibidas.has(platform === 'win32' ? nome.toUpperCase() : nome)) continue
    resultado[nome] = valor
  }

  return { ...resultado, ...patch }
}

module.exports = {
  GITHUB_TOKEN_VARIABLES,
  applyGithubSessionEnv,
  buildGithubSessionEnv,
}
