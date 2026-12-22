'use strict'

/**
 * @module pty-cli-health-gate
 * Confere, antes de abrir um terminal de Claude ou Codex, se a CLI que vai
 * abrir está inteira. Sem isso a pessoa via o erro cru do sistema ("não é
 * compatível com a versão do Windows") quando a instalação ficou pela metade
 * e a reinstalação da abertura do app falhou ou ainda não rodou.
 *
 * - Cópia do app incompleta: dispara o reparo (a instalação automática, que
 *   ignora o registro de falhas). Se é ela que o terminal abriria, o terminal
 *   não abre e a mensagem diz o que está acontecendo. Com a instalação automática
 *   desligada (`canRepair`) não há reparo, e a mensagem diz onde ligá-la.
 * - CLI do sistema com o executável quebrado: só avisa no terminal; o app não
 *   mexe nela fora da rodada de atualização do sistema.
 * - OpenCode ou Hermes ausente: o app não os instala, então diz o comando oficial.
 */

const path = require('node:path')
const fs = require('node:fs')
const { resolveCommandPath } = require('../core/cli-detector.cjs')
const { describeNativeExecutableProblem, inspectNativeExecutable } = require('../core/native-executable.cjs')
const { resolveProviderIdForCommand } = require('./pty-account-validation.cjs')

const CLI_NAMES = { claude: 'Claude', codex: 'Codex' }
/** CLIs que o app só abre: quem instala é a pessoa, com o comando oficial de cada uma. */
const EXTERNAL_CLIS = {
  opencode: {
    name: 'OpenCode',
    windows: 'npm install -g @opencode/cli',
    unix: 'curl -fsSL https://opencode.ai/v2/install | bash',
    docs: 'https://opencode.ai/docs/',
  },
  hermes: {
    name: 'Hermes Agent',
    windows: 'iex (irm https://hermesagent.com/install.ps1)',
    unix: 'curl -fsSL https://hermesagent.com/install.sh | bash',
    docs: 'https://hermesagent.com/docs/getting-started/installation',
  },
}
/** Um reparo por CLI neste intervalo: abrir vários agentes não reinstala a cada um. */
const REPAIR_COOLDOWN_MS = 10 * 60 * 1000

/**
 * @param {object} options
 * @param {() => ({ inspectManaged: Function, run: Function, layout: { root: string } } | null)} options.getInstaller
 * @param {() => Record<string, string>} options.getEnv - PATH das CLIs (`createCliEnv`).
 * @param {() => boolean} [options.canRepair] - A instalação automática está ligada?
 * @returns {{ check: (request: { command?: string, providerId?: string }) => null | { block?: boolean, warn?: boolean, message: string } }}
 */
function createPtyCliHealthGate({
  getInstaller,
  getEnv,
  canRepair = () => true,
  resolvePath = resolveCommandPath,
  inspect = inspectNativeExecutable,
  now = Date.now,
  platformName = process.platform,
  arch = process.arch,
  fileSystem = fs,
}) {
  const lastRepair = new Map()

  function startRepair(installer, providerId) {
    const last = lastRepair.get(providerId)
    if (last !== undefined && now() - last < REPAIR_COOLDOWN_MS) return
    lastRepair.set(providerId, now())
    // A instalação nunca derruba o spawn; o estado dela vai para a interface pelo status.
    Promise.resolve(installer.run('repair')).catch(() => {})
  }

  function resolve(command) {
    try {
      return resolvePath(command, getEnv(), { platform: platformName }) || null
    } catch {
      return null
    }
  }

  function checkExternal(command, cli) {
    if (resolve(command)) return null
    const how = platformName === 'win32' ? `no PowerShell: ${cli.windows}` : `no terminal: ${cli.unix}`
    return {
      // No macOS o terminal abre pelo shell de login, que pode achar o que o app não vê: ali só avisa.
      [platformName === 'darwin' ? 'warn' : 'block']: true,
      message: `O Felixo não encontrou o ${cli.name} neste computador. Instale ${how} (guia: ${cli.docs}) e reinicie este bloco.`,
    }
  }

  function check({ command, providerId } = {}) {
    if (Object.hasOwn(EXTERNAL_CLIS, command)) return checkExternal(command, EXTERNAL_CLIS[command])
    const id = providerId ?? resolveProviderIdForCommand(command)
    const name = CLI_NAMES[id]
    const installer = name ? getInstaller() : null
    if (!installer || typeof command !== 'string' || !command.trim()) return null

    const resolved = resolve(command)
    const platformPath = platformName === 'win32' ? path.win32 : path
    const root = platformPath.resolve(installer.layout.root).toLowerCase()
    const isManaged = Boolean(resolved) && platformPath.resolve(resolved).toLowerCase().startsWith(root + platformPath.sep)

    const managed = installer.inspectManaged(id)
    if (managed.incomplete) {
      const repairing = canRepair()
      if (repairing) startRepair(installer, id)
      if (isManaged) {
        return {
          block: true,
          message: repairing
            ? `A instalação do ${name} ficou incompleta; reinstalando. Abra este agente de novo em alguns instantes.`
            : `A instalação do ${name} ficou incompleta e a instalação automática está desligada. Ligue em Configurações → Geral para o Felixo reinstalar.`,
        }
      }
    }

    if (resolved && !isManaged && /\.exe$/i.test(resolved)) {
      const inspection = inspect(resolved, { platformName, arch, fileSystem })
      if (!inspection.ok) {
        return {
          warn: true,
          message: `O ${name} instalado no sistema está incompleto: ${describeNativeExecutableProblem(inspection.reason)}. O Felixo não mexe nele; reinstale-o pelo instalador oficial.`,
        }
      }
    }
    return null
  }

  return { check }
}

module.exports = { createPtyCliHealthGate }
