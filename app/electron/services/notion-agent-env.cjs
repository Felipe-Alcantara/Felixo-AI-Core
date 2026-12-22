'use strict'

const { execFile } = require('node:child_process')
const os = require('node:os')
const crossSpawn = require('cross-spawn')
const { compareCliVersions } = require('./cli-auto-install-plan.cjs')
const { createCliEnv } = require('./cli-process-manager.cjs')
const { INSTALL_TIMEOUT_MS, runCommand } = require('./managed-cli-installer.cjs')

const CLI_NAME = 'notion-tasks'
const CLI_TIMEOUT_MS = 15000
const PACKAGE = 'notion-automacoes'
const INSTALL_HINT = `pipx install ${PACKAGE}`
const UPGRADE_HINT = `pipx install --force ${PACKAGE}`
// A mais nova publicada no PyPI quando a conferência entrou (22/12/2026).
const MIN_VERSION = '0.5.0'

/**
 * Credencial do Notion para o terminal de um agente: o token da conexão que o
 * app já guarda (cofre `safeStorage` de `notion-connection-store.cjs`) vira a
 * variavel `NOTION_TOKEN` so no ambiente daquele terminal, que e onde a CLI
 * `notion-tasks` o le. O renderer so manda o id da conexao; o valor nunca
 * atravessa a ponte, nunca vai para argv, log nem arquivo de contexto.
 * Conexao inexistente ou sem token = `null` (o terminal nasce sem credencial).
 */
function createNotionAgentEnv({ getConnectionStore } = {}) {
  return function buildNotionEnv(connectionId) {
    if (typeof connectionId !== 'string' || !connectionId.trim()) return null
    const credential = getConnectionStore?.()?.getCredential(connectionId.trim())
    // NOTION_SEM_PERFIL: sem ela, o perfil ativo salvo na CLI venceria a conexao escolhida no app.
    return credential?.token ? { NOTION_TOKEN: credential.token, NOTION_SEM_PERFIL: '1' } : null
  }
}

/**
 * Diagnostico da CLI sem token: `perfis listar` so le o arquivo local de perfis
 * (o token sai mascarado e nem e repassado). A CLI que respeita `NOTION_SEM_PERFIL`
 * responde sem perfil ativo; na antiga ele aparece, e vence o `NOTION_TOKEN` do app.
 * O PATH e o mesmo dos terminais (`createCliEnv`), onde o agente vai roda-la.
 */
async function checkNotionCli({ run = runCli, env = createCliEnv() } = {}) {
  const cleanEnv = { ...env, NOTION_SEM_PERFIL: '1' }
  delete cleanEnv.NOTION_TOKEN
  const status = { installed: true, activeProfile: null, version: null, minVersion: MIN_VERSION, outdated: false, installHint: INSTALL_HINT }
  try {
    status.activeProfile = parseActiveProfile(await run(CLI_NAME, ['--json', 'perfis', 'listar'], cleanEnv))
  } catch (error) {
    return { ...status, installed: error?.code === 'ENOENT' ? false : null }
  }
  // `notion-tasks` nao tem --version; quem responde e a outra entrada do mesmo pacote.
  // Sem ela (instalacao pelo codigo-fonte) a versao fica desconhecida e nao e recusada.
  status.version = await run(PACKAGE, ['--version'], cleanEnv).then(parseVersion, () => null)
  if (compareCliVersions(status.version, MIN_VERSION) === -1) {
    return { ...status, outdated: true, installHint: UPGRADE_HINT }
  }
  return status
}

let installing = null

/** Instala (ou atualiza) a CLI pelo pipx; dois pedidos ao mesmo tempo esperam a mesma instalacao. */
function installNotionCli(options) {
  installing ??= runInstall(options).finally(() => {
    installing = null
  })
  return installing
}

async function runInstall({ run = runCli, command = runCommand, getEnv = createCliEnv, platformName = process.platform } = {}) {
  const env = getEnv()
  const pipx = await findPipx(run, env, platformName)
  if (!pipx) {
    throw new Error('O pipx não foi encontrado neste computador. Instale-o (https://pipx.pypa.io, precisa do Python 3.10 ou mais novo) e envie de novo.')
  }
  const [bin, ...args] = pipx
  const result = await command({
    command: bin,
    // `--force` serve para a primeira instalacao e para trocar uma versao antiga.
    args: [...args, 'install', '--force', PACKAGE],
    env: { ...env, PYTHONUTF8: '1' },
    cwd: os.homedir(),
    spawn: crossSpawn,
    timeoutMs: INSTALL_TIMEOUT_MS,
    platformName,
    successMessage: 'Instalado.',
    failureMessage: 'O pipx não conseguiu instalar a CLI do Notion.',
  })
  if (!result.ok) throw new Error([result.message, result.output?.slice(-600)].filter(Boolean).join('\n'))

  // PATH montado de novo: a pasta do pipx pode ter nascido agora.
  const cli = await checkNotionCli({ run, env: getEnv() })
  if (cli.outdated) {
    throw new Error(`O pipx terminou, mas o app continua na versão ${cli.version}: outra instalação vem antes no PATH. Remova-a e envie de novo.`)
  }
  if (cli.installed !== true) {
    throw new Error('O pipx terminou, mas o app não consegue rodar o notion-tasks. Rode "pipx ensurepath", reabra o app e envie de novo.')
  }
  return cli
}

/** `pipx` no PATH ou, sem o atalho, o modulo do Python. */
async function findPipx(run, env, platformName) {
  for (const candidate of [['pipx'], [platformName === 'win32' ? 'py' : 'python3', '-m', 'pipx']]) {
    const [bin, ...args] = candidate
    if (await run(bin, [...args, '--version'], env).then(() => true, () => false)) return candidate
  }
  return null
}

function parseVersion(stdout) {
  return /notion-automacoes\s+(\d+\.\d+\.\d+)/.exec(String(stdout))?.[1] ?? null
}

function parseActiveProfile(stdout) {
  try {
    const active = JSON.parse(stdout)?.dados?.ativo
    return typeof active === 'string' && active ? active : null
  } catch {
    return null
  }
}

function runCli(command, args, env) {
  return new Promise((resolve, reject) => {
    execFile(
      command,
      args,
      // Sem shell: o .exe do pipx resolve pelo PATH e ENOENT vira "nao instalada".
      // `cwd` fixo: `py -m pipx` importaria um `pipx` solto na pasta atual.
      { env, cwd: os.homedir(), timeout: CLI_TIMEOUT_MS, windowsHide: true },
      (error, stdout) => (error ? reject(error) : resolve(stdout)),
    )
  })
}

module.exports = { checkNotionCli, createNotionAgentEnv, installNotionCli }
