'use strict'

/**
 * @module pty-host-keeper
 * Lado do app de "Manter os agentes vivos quando o app atualiza ou trava":
 * liga o serviço de terminais (`pty-host-server.cjs`), faz os terminais novos
 * nascerem nele, adota na abertura os que continuaram vivos e decide o que
 * acontece com eles ao sair. Desligado e sem sobra de quando esteve ligado, não
 * cria pasta, não abre processo e não atrasa nada.
 */

const fs = require('node:fs')
const path = require('node:path')
const runtimeModule = require('./pty-host-runtime.cjs')
const wire = require('./pty-host-wire.cjs')
const { connectPtyHost, launchPtyHost } = require('./pty-host-client.cjs')
const { appText } = require('../core/app-locale.cjs')
const { ensureManagedCliRuntime } = require('./managed-cli-runtime.cjs')

const SETTING_KEY = 'app.keepAgentsAlive'
const CONNECT_MS = 10_000
// O antivírus examina o executável recém-copiado antes de deixá-lo abrir.
const START_MS = 60_000
// Um serviço que caiu é reaberto, mas não em laço.
const RESTART_GAP_MS = 60_000
const ABSENT = new Set(['ENOENT', 'ECONNREFUSED'])
/** Listas de caminhos em que o AppImage põe a própria montagem, que some junto com o app. */
const MOUNT_LISTS = ['LD_LIBRARY_PATH', 'XDG_DATA_DIRS', 'GSETTINGS_SCHEMA_DIR']
const denied = () =>
  appText('O sistema não deixou gravar ou abrir os arquivos (um antivírus costuma fazer isso).', "The system didn't allow writing or opening the files (an antivirus often does this).")
const REASONS = {
  ENOSPC: () => appText('Falta espaço no disco para a cópia.', "There isn't enough disk space for the copy."),
  EPERM: denied,
  EACCES: denied,
  EBUSY: denied,
}

/**
 * O ambiente de um terminal que vai viver além do app: o `node` do app (que o
 * instalador fecharia) troca pelo da cópia, e saem os caminhos da montagem do
 * AppImage.
 */
function terminalEnv(env = {}, { platformName, runtimeBin, shimDir }) {
  const windows = platformName === 'win32'
  const delimiter = windows ? ';' : ':'
  const normal = (value) => {
    const resolved = (windows ? path.win32 : path.posix).resolve(value)
    return windows ? resolved.toLowerCase() : resolved
  }
  const mount = platformName === 'linux' ? env.APPDIR : ''
  const result = { ...env }
  for (const key of Object.keys(result)) {
    const isPath = key.toUpperCase() === 'PATH'
    if (!isPath && !(mount && MOUNT_LISTS.includes(key))) continue
    result[key] = String(result[key])
      .split(delimiter)
      .map((entry) => (isPath && shimDir && runtimeBin && entry && normal(entry) === normal(runtimeBin) ? shimDir : entry))
      .filter((entry) => !mount || (entry !== mount && !entry.startsWith(`${mount}/`)))
      .join(delimiter)
  }
  return result
}

/**
 * @param {object} options
 * @param {string} options.userData Um serviço por pasta de dados.
 * @param {{ get: (key: string) => unknown, set: (key: string, value: unknown) => void }} options.settings
 * @param {string} [options.runtimeBin] Pasta do atalho `node` do app (`managed-cli-paths.cjs`).
 * @param {() => Set<string> | null} [options.listScreens] Sessões que têm bloco no canvas; `null` = não se sabe.
 * @param {(question: object) => Promise<number>} [options.ask] Pergunta nativa; devolve o botão.
 * @param {(sessionIds: string[]) => void} [options.onAdopted] O que continuou vivo (vazio = nada).
 */
function createPtyHostKeeper({
  userData,
  settings,
  runtimeBin,
  platformName = process.platform,
  env = process.env,
  listScreens = () => null,
  ask = async () => 0,
  onAdopted = () => {},
  logger = console,
  runtime = runtimeModule,
  connect = connectPtyHost,
  launch = launchPtyHost,
  address = wire.hostAddress(userData),
}) {
  const home = path.join(userData, 'pty-host')
  const runtimes = path.join(home, 'runtime')
  const tokenFile = path.join(home, 'token')
  // A variável encurta o prazo de um app que não volta; existe para os testes.
  const orphanMs = Number(env.FELIXO_PTY_HOST_ORPHAN_MS) > 0 ? Number(env.FELIXO_PTY_HOST_ORPHAN_MS) : undefined

  let enabled = readEnabled()
  let manager = null
  let client = null
  let shimDir = null
  let pending = null
  let changing = null
  let restarting = false
  let restartedAt = 0
  let survivors = []
  let progress = null
  let problem = ''
  let sizeBytes = 0

  function readEnabled() {
    try {
      return settings?.get(SETTING_KEY) === true
    } catch {
      return false
    }
  }

  const mayHaveSessions = () => enabled || fs.existsSync(home)

  function describe(error) {
    logger.warn(`[felixo] serviço de terminais: ${error.code ?? error.message}`)
    return REASONS[error.code]?.() ?? error.message
  }

  async function install() {
    progress = { done: 0, total: 0 }
    try {
      const plan = runtime.planRuntime()
      return await runtime.installRuntime(runtimes, plan, { onProgress: (done, total) => (progress = { done, total }) })
    } finally {
      progress = null
    }
  }

  /** Conecta ao serviço desta pasta de dados; com `start`, prepara a cópia e o sobe se preciso. */
  async function reach({ start }) {
    if (!start) {
      if (!fs.existsSync(tokenFile)) return null
      try {
        return await connect({ address, token: wire.readToken(tokenFile), timeoutMs: CONNECT_MS })
      } catch (error) {
        if (ABSENT.has(error.code)) return null
        throw error
      }
    }
    const installed = runtime.readRuntime(await install())
    fs.mkdirSync(home, { recursive: true })
    const token = wire.readOrCreateToken(tokenFile)
    const logFd = fs.openSync(path.join(home, 'servico.log'), 'w', 0o600)
    try {
      return await connect({
        address,
        token,
        timeoutMs: START_MS,
        // Sem a montagem também no serviço: uma biblioteca carregada de lá some com o app.
        launch: () => launch({ address, tokenFile, execPath: installed.exe, script: installed.script, orphanMs, env: terminalEnv(env, { platformName }), logFd }),
      })
    } finally {
      fs.closeSync(logFd)
    }
  }

  /** Passa a usar `next`: atalho do `node` ao lado da cópia dele e reabertura se cair. */
  function use(next) {
    client = next
    shimDir = null
    const installed = runtime.readRuntime(next.server.runtime)
    if (installed) {
      try {
        const folder = path.join(installed.dir, 'shims')
        ensureManagedCliRuntime({ layout: { runtimeBin: folder }, nodeExecutable: installed.exe, platformName })
        shimDir = folder
      } catch (error) {
        describe(error)
      }
    }
    next.onClose(() => {
      if (client !== next) return
      client = null
      logger.warn('[felixo] o serviço de terminais caiu; os agentes que rodavam nele foram junto.')
      if (!enabled || restarting || Date.now() - restartedAt < RESTART_GAP_MS) return
      restartedAt = Date.now()
      void begin(async () => use(await reach({ start: true })))
    })
  }

  /**
   * Um serviço com que esta versão não se entende: quem usa decide se ele segue
   * até o prazo ou se encerra agora.
   *
   * @returns {Promise<boolean>} Se ele foi encerrado.
   */
  async function endIncompatible(old) {
    const choice = await ask({
      titulo: appText('Agentes de outra versão do app', 'Agents from another version of the app'),
      mensagem: appText('Há agentes rodando num serviço de terminais de outra versão do Felixo AI Core.', 'There are agents running in a terminal service from another version of Felixo AI Core.'),
      detalhe: appText(
        'Esta versão não consegue mostrá-los. Se ficarem, seguem rodando por até 30 minutos sem aparecer aqui e então são encerrados. Retomar a conversa agora abriria uma segunda cópia do mesmo agente.',
        "This version can't show them. If they stay, they keep running for up to 30 minutes without appearing here and are then ended. Resuming the conversation now would open a second copy of the same agent.",
      ),
      botoes: [appText('Deixar rodando', 'Leave them running'), appText('Encerrar esses agentes', 'End these agents')],
    })
    if (choice === 1) {
      await old.shutdown()
      return true
    }
    // Conectado, o app contaria como alguém olhando e o prazo não correria.
    old.close()
    return false
  }

  /** O serviço que já roda, ou um novo; `null` quando há um de outra versão que fica. */
  async function connectOrStart() {
    const found = await reach({ start: false })
    if (found && !found.server.compatible) {
      if (!(await endIncompatible(found))) return null
    } else if (found) {
      return found
    }
    return reach({ start: true })
  }

  async function adoptSessions() {
    const screens = listScreens()
    const adopted = []
    for (const session of await client.list()) {
      const pty = await client.attach(session.id)
      if (!pty) continue
      const sessionId = pty.meta?.sessionId
      // Um agente nunca fica vivo sem tela: sem bloco no canvas, ou repetido, encerra.
      if (!sessionId || (screens && !screens.has(sessionId)) || !manager.adopt(sessionId, pty)) {
        pty.kill('SIGKILL')
        continue
      }
      adopted.push({ sessionId, contextFiles: pty.meta.contextFiles ?? [] })
    }
    survivors = adopted
    onAdopted(adopted.map(({ sessionId }) => sessionId))
  }

  /** Apaga as cópias de versões antigas que nenhum serviço está usando. */
  async function prune() {
    try {
      await runtime.pruneRuntimes(runtimes, [client?.server.runtime, path.join(runtimes, runtime.planRuntime().stamp)])
    } catch (error) {
      describe(error)
    }
  }

  /** Encerra o serviço e apaga a cópia: opção desligada e nada rodando nele. */
  async function stop() {
    const current = client
    client = null
    await current?.shutdown()
    await runtime.removeDir(home).catch(describe)
  }

  async function boot() {
    if (!enabled) {
      // Sobra de quando esteve ligada: o que ainda roda aparece; sem nada, some tudo.
      const found = await reach({ start: false })
      if (found && !found.server.compatible) {
        if (!(await endIncompatible(found))) return
      } else if (found) {
        use(found)
        await adoptSessions()
        if (survivors.length === 0) await stop()
        return
      }
      await runtime.removeDir(home)
      onAdopted([])
      return
    }
    const connected = await connectOrStart()
    if (!connected) return
    use(connected)
    await adoptSessions()
    void prune()
  }

  /** Enquanto `task` roda, os pedidos de terminal esperam (`pending`). */
  function begin(task) {
    pending = task()
      .catch((error) => {
        problem = describe(error)
        if (client || !enabled) return
        void ask({
          titulo: appText('Os agentes não vão sobreviver desta vez', "Agents won't survive this time"),
          mensagem: appText('O programa que mantém os agentes vivos não abriu. Os terminais abrem como antes.', "The program that keeps agents alive didn't open. Terminals open as before."),
          detalhe: problem,
          botoes: [appText('Entendi', 'Got it')],
        })
      })
      .finally(() => {
        pending = null
      })
    return pending
  }

  function status() {
    if (!sizeBytes) {
      try {
        sizeBytes = runtime.planRuntime().totalBytes
      } catch (error) {
        describe(error)
      }
    }
    return { enabled, sizeBytes, progress, problem, sessions: manager?.sessoesNoServico().length ?? 0 }
  }

  async function change(value) {
    await pending
    problem = ''
    try {
      if (value === enabled) return { ok: true, ...status() }
      if (value) {
        if (!client) {
          const connected = await connectOrStart()
          if (!connected) throw new Error(appText('Um serviço de outra versão ainda está rodando.', 'A service from another version is still running.'))
          use(connected)
        }
        settings.set(SETTING_KEY, true)
        enabled = true
      } else {
        settings.set(SETTING_KEY, false)
        enabled = false
        // Com agente nele, fica até o app sair; a cópia sai então ou na próxima abertura.
        if (client && manager.sessoesNoServico().length === 0) await stop()
      }
      return { ok: true, ...status() }
    } catch (error) {
      problem = describe(error)
      if (value) {
        client?.close()
        client = null
      }
      return { ok: false, message: problem, ...status() }
    }
  }

  return {
    enabled: () => enabled,
    mayHaveSessions,
    status,
    /** @param {object} target O `PtyProcessManager` que adota e usa os terminais. */
    start(target) {
      manager = target
      if (mayHaveSessions()) void begin(boot)
    },
    pending: () => pending,
    /** O que continuou vivo, depois de a abertura terminar. */
    whenAdopted: () => Promise.resolve(pending).then(() => survivors),
    survivors: () => survivors.map(({ sessionId }) => sessionId),
    /** A fábrica de PTY do serviço, ou `null` para o terminal nascer no próprio app. */
    spawn() {
      if (!enabled || !client) return null
      const connected = client
      return (file, args, options = {}) =>
        connected.spawnPty(file, args, { ...options, env: terminalEnv(options.env, { platformName, runtimeBin, shimDir }) })
    },
    setEnabled(value) {
      changing ??= change(value).finally(() => {
        changing = null
      })
      return changing
    },
    /** Blocos saíram do canvas: um adotado que nunca foi reanexado não tem quem o encerre. */
    dropRemoved() {
      if (survivors.length === 0) return
      const screens = listScreens()
      if (!screens) return
      for (const sessionId of manager.sessoesSemTela()) {
        if (!screens.has(sessionId)) manager.kill(sessionId, { force: true })
      }
    },
    /** O app vai sair para voltar (atualização, reinício): os agentes do serviço ficam. */
    markRestarting() {
      restarting = true
    },
    keepsSessions: () => restarting && enabled && Boolean(client),
    /** `will-quit`: no "Sair" o serviço é encerrado antes de o app terminar. */
    holdQuit(event, app) {
      // Saindo no meio da abertura também: o que ela ainda ia adotar precisa encerrar.
      if ((restarting && enabled) || (!client && !pending)) return false
      event.preventDefault()
      void Promise.resolve(pending)
        .then(() => {
          const ending = client
          client = null
          return ending?.shutdown()
        })
        .finally(() => app.quit())
      return true
    },
    disconnect() {
      client?.close()
      client = null
    },
  }
}

function registerPtyHostIpc({ ipcMain, keeper }) {
  ipcMain.handle('pty-host:status', () => ({ ok: true, ...keeper.status() }))
  ipcMain.handle('pty-host:set-enabled', (_event, value) =>
    typeof value === 'boolean' ? keeper.setEnabled(value) : { ok: false, message: appText('Escolha inválida.', 'Invalid choice.') })
}

module.exports = { SETTING_KEY, createPtyHostKeeper, registerPtyHostIpc, terminalEnv }
