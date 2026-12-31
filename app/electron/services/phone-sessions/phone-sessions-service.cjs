'use strict'

/**
 * @module phone-sessions-service
 * Sessões do celular: um `claude remote-control` por pasta escolhida, e as conversas que a pessoa começa
 * no **+** do app do Claude, lidas do arquivo que o próprio Claude grava. Só leitura: nada daqui escreve
 * na conversa. Desligado (o padrão), não abre processo, não cria pasta e não segura a suspensão.
 */

const { createHash } = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { appText } = require('../../core/app-locale.cjs')
const { getPathEnvKey } = require('../../core/platform/base.cjs')
const { observeAgentRequests } = require('../agent-request-watcher.cjs')
const { createConversationReader } = require('../claude-conversation-transcript.cjs')
const { compareCliVersions } = require('../cli-auto-install-plan.cjs')
const { installPhoneHook, takePhoneEvents } = require('./phone-events.cjs')
const { countProjects, folderProblem, sameFolder, suggestPhoneFolders } = require('./phone-folders.cjs')
const { measureMemory: measureProcessMemory } = require('./phone-memory.cjs')
const { endOrphans: endLeftoverServers } = require('./phone-orphans.cjs')
const { MINIMUM_VERSION, serverSettings } = require('./phone-server-settings.cjs')
const { createPhoneServer } = require('./phone-server.cjs')

const CONFIG_KEY = 'app.phoneSessions'
const KNOWN_KEY = 'app.phoneSessionsKnown'
const PIDS_KEY = 'app.phoneServers'
const MAX_KNOWN = 200
const TICK_MS = 1_000
const VERSION_RETRY_MS = 60_000
// O gancho da mensagem dispara antes de o Claude gravar a primeira linha do arquivo.
const FILE_GRACE_MS = 10_000

/** O `Notification` também avisa de coisas que não esperam ninguém (`idle_prompt`, `auth_success`). */
const WAITING_NOTIFICATIONS = new Set(['permission_prompt', 'elicitation_dialog', 'elicitation_url_dialog', 'agent_needs_input'])
const NEXT_STATE = { UserPromptSubmit: 'working', PermissionRequest: 'waiting', Stop: 'idle', StopFailure: 'idle', Interrupt: 'idle', SessionEnd: 'ended' }

/**
 * @param {object} options
 * @param {{ get: (key: string) => unknown, set: (key: string, value: unknown) => void }} options.settings
 * @param {string} options.baseDir - Pasta do app para o gancho, os eventos e os `--settings`.
 * @param {() => string[]} options.listProjects - Pastas dos projetos da pessoa.
 * @param {(accountId: string) => { ok: boolean, message?: string }} options.validateAccount
 * @param {(accountId: string | null) => Record<string, string>} options.buildEnv - Sem credencial herdada: só o login serve.
 * @param {() => Promise<string | null>} options.getVersion - Versão do Claude Code instalado.
 * @param {() => string | null} options.nodeDir - Pasta com o `node` do app, para o gancho rodar sem Node no computador.
 * @param {(env: object) => string} options.resolveClaude
 * @param {(question: object) => Promise<number>} options.ask - Pergunta nativa; devolve o botão.
 * @param {(channel: string, payload: object) => void} options.emit
 * @param {(settingsFile: string) => void} [options.endAnswerTerminal] - Encerra o terminal em que a pessoa
 *   respondeu ao Claude: lá o mesmo comando deixou outro servidor no ar, na mesma pasta.
 */
function createPhoneSessions({
  settings,
  baseDir,
  homeDir,
  listProjects,
  validateAccount,
  buildEnv,
  getVersion,
  gmailComEnvio,
  nodeDir,
  resolveClaude,
  ask,
  powerSaveBlocker,
  emit,
  endAnswerTerminal = () => {},
  measureMemory = measureProcessMemory,
  endOrphans = endLeftoverServers,
  observe = observeAgentRequests,
  createServer = createPhoneServer,
  setIntervalFn = setInterval,
  clearIntervalFn = clearInterval,
  now = Date.now,
}) {
  let config = { enabled: false, accountId: null, folders: [], fullAccess: false, ...settings.get(CONFIG_KEY) }
  /** @type {Map<string, { key: string, folder: string, settingsFile: string, fullAccess: boolean, args: string[], server: ReturnType<typeof createPhoneServer> }>} */
  const servers = new Map()
  /** Por id. `state`: working, waiting, idle ou ended. */
  const sessions = new Map(
    (settings.get(KNOWN_KEY) ?? []).map((session) => [session.id, { ...session, state: 'ended', promptAt: 0 }]),
  )
  let version = null
  let versionReadAt = 0
  let hook = null
  let watcher = null
  let interval = null
  let blocker = null
  let closing = false
  let changes = Promise.resolve()
  let ticks = Promise.resolve()

  const supported = () => [0, 1].includes(compareCliVersions(version, MINIMUM_VERSION))
  const enqueue = (run) => {
    const result = changes.then(run)
    changes = result.catch(() => {})
    return result
  }

  // --- Conversas ---

  const openSessions = (key) => [...sessions.values()].filter((session) => session.state !== 'ended' && (!key || session.server === key))
  const announce = (session) => emit('phone-sessions:session', { id: session.id })

  function saveSessions() {
    const known = [...sessions.values()].sort((a, b) => a.at - b.at)
    for (const old of known.splice(0, Math.max(0, known.length - MAX_KNOWN))) sessions.delete(old.id)
    settings.set(KNOWN_KEY, known.map(({ id, server, file, title, placed, at }) => ({ id, server, file, title, placed, at })))
  }

  function endSessions(key) {
    for (const session of openSessions(key)) {
      session.state = 'ended'
      announce(session)
    }
  }

  /** @returns a sessão que o evento mudou, ou `null`. */
  function apply({ event, server, sessionId, file, title, mode, kind, at }) {
    let session = sessions.get(sessionId)
    // Sem mensagem não há conversa: o servidor abre uma sessão vazia por pasta.
    if (!session && event !== 'UserPromptSubmit') return null
    if (!session) {
      session = { id: sessionId, title: title ?? '', placed: false, state: 'idle', at }
      sessions.set(sessionId, session)
    }
    if (session.file !== file) Object.assign(session, { file, reader: null, size: null, readable: false })
    Object.assign(session, { server, at, ...(mode ? { mode } : {}) })
    if (event === 'UserPromptSubmit') Object.assign(session, { promptAt: now(), late: false })
    // Atrasado: o servidor desta conversa já saiu do ar (`blocked` é o do terminal em que a pessoa responde).
    if (!['starting', 'running', 'blocked'].includes(servers.get(server)?.server.status().state)) {
      session.state = 'ended'
      return session
    }
    if (event === 'SessionStart') {
      if (session.state === 'ended') session.state = 'idle'
    } else if (event === 'Notification') {
      if (WAITING_NOTIFICATIONS.has(kind)) Object.assign(session, { state: 'waiting', waitedAt: null })
    } else {
      Object.assign(session, { state: NEXT_STATE[event], waitedAt: null })
    }
    return session
  }

  async function read(session) {
    session.reader ??= createConversationReader(session.file)
    const reading = await session.reader.read()
    session.readable = reading.items.length > 0
    session.asking = reading.asking
    if (session.state === 'waiting') {
      // Resposta da pessoa ou resultado de ferramenta depois da espera: o Claude voltou a trabalhar.
      session.waitedAt ??= reading.results
      if (reading.results > session.waitedAt) session.state = 'working'
    }
    return reading
  }

  function takeEvents() {
    const changed = new Set((hook ? takePhoneEvents(hook.eventsDir) : []).map(apply).filter(Boolean))
    if (changed.size > 0) saveSessions()
    return changed
  }

  async function doTick() {
    const changed = takeEvents()
    for (const session of openSessions()) {
      const size = fs.statSync(session.file, { throwIfNoEntry: false })?.size ?? null
      if (size !== null && size !== session.size) changed.add(session)
      session.size = size
      if (!session.readable && !session.late && now() - session.promptAt >= FILE_GRACE_MS) {
        session.late = true
        changed.add(session)
      }
    }
    for (const session of changed) {
      await read(session).catch(() => {})
      announce(session)
    }
    if (config.enabled && !supported() && now() - versionReadAt >= VERSION_RETRY_MS) await enqueue(sync)
    if (outdated().some((entry) => openSessions(entry.key).length === 0)) await enqueue(applyRules)
  }

  const tick = () => {
    ticks = ticks.then(doTick).catch(() => {})
    return ticks
  }

  // --- Servidores ---

  /** Servidores que subiram com regras que já mudaram (acesso total, enviar e-mail). */
  const outdated = () => [...servers.values()].filter((entry) => entry.fullAccess !== config.fullAccess || entry.sendsMail !== gmailComEnvio())

  function prepare(entry) {
    entry.fullAccess = config.fullAccess
    entry.sendsMail = gmailComEnvio()
    // Mudar o arquivo com um servidor no ar impede sessões novas: só escreve o que mudou, e com ele parado.
    const content = JSON.stringify(
      serverSettings({ command: hook.commandFor(entry.key), fullAccess: entry.fullAccess, gmailComEnvio: entry.sendsMail, version }),
    )
    const current = fs.existsSync(entry.settingsFile) ? fs.readFileSync(entry.settingsFile, 'utf8') : null
    if (current !== content) fs.writeFileSync(entry.settingsFile, content, 'utf8')
    const env = buildEnv(config.accountId)
    const pathKey = getPathEnvKey(env)
    env[pathKey] = [env[pathKey], nodeDir()].filter(Boolean).join(path.delimiter)
    entry.args = [
      'remote-control',
      '--spawn', 'same-dir',
      '--permission-mode', entry.fullAccess ? 'bypassPermissions' : 'default',
      '--settings', entry.settingsFile,
      '--name', `Felixo - ${path.basename(entry.folder) || entry.folder}`,
    ]
    return { command: resolveClaude(env), args: entry.args, env }
  }

  function savePids() {
    const running = [...servers.values()].map((entry) => ({ pid: entry.server.status().pid, settings: entry.settingsFile }))
    settings.set(PIDS_KEY, running.filter(({ pid }) => pid))
  }

  function addServer(folder) {
    const key = createHash('sha256').update(`${config.accountId}\n${folder}`).digest('hex').slice(0, 12)
    const entry = { key, folder, settingsFile: path.join(baseDir, `server-${key}.json`), fullAccess: config.fullAccess, sendsMail: gmailComEnvio(), args: [] }
    entry.server = createServer({
      folder,
      prepare: () => prepare(entry),
      onChange: () => {
        const { state } = entry.server.status()
        if (!['starting', 'running'].includes(state)) endSessions(key)
        if (closing) return
        if (state === 'running') endAnswerTerminal(entry.settingsFile)
        savePids()
        holdSleep()
        emit('phone-sessions:changed', {})
      },
    })
    servers.set(key, entry)
    entry.server.start()
  }

  async function removeServer(entry) {
    await entry.server.stop()
    servers.delete(entry.key)
    if (!closing) savePids()
  }

  /** Deixa no ar o que a configuração pede, e só isso. */
  async function sync() {
    if (config.enabled) {
      // Leitura que falhou agora (o Claude sendo atualizado) não derruba quem está no ar.
      version = (await getVersion()) ?? version
      versionReadAt = now()
    }
    const wanted = !closing && config.enabled && supported() ? config.folders : []
    for (const entry of [...servers.values()]) if (!wanted.includes(entry.folder)) await removeServer(entry)
    if (config.enabled && config.folders.length > 0 && !closing) open()
    else close()
    for (const folder of wanted) if (![...servers.values()].some((entry) => entry.folder === folder)) addServer(folder)
    holdSleep()
    emit('phone-sessions:changed', {})
  }

  /** As regras novas entram em quem está sem conversa; quem tem espera ela acabar. */
  async function applyRules() {
    for (const entry of outdated()) {
      if (openSessions(entry.key).length > 0) continue
      await entry.server.stop()
      if (closing) return
      entry.server.start()
    }
  }

  function open() {
    if (hook) return
    hook = installPhoneHook(baseDir)
    watcher = observe(hook.eventsDir, () => void tick())
    interval = setIntervalFn(() => void tick(), TICK_MS)
  }

  function close() {
    watcher?.close()
    clearIntervalFn(interval)
    hook = watcher = interval = null
  }

  /** Acordado só com pasta de pé, ou voltando de uma queda; bloqueada à espera da pessoa, não. */
  function holdSleep() {
    const wanted = !closing && [...servers.values()].some((entry) => ['starting', 'running', 'retrying'].includes(entry.server.status().state))
    if (wanted && blocker === null) blocker = powerSaveBlocker.start('prevent-app-suspension')
    if (!wanted && blocker !== null) {
      powerSaveBlocker.stop(blocker)
      blocker = null
    }
  }

  // --- O que a tela pede ---

  async function change(patch) {
    const next = { ...config, folders: [...config.folders] }
    if (patch.enabled !== undefined) next.enabled = patch.enabled
    if (patch.fullAccess !== undefined) next.fullAccess = patch.fullAccess
    if (patch.accountId !== undefined) {
      const valid = patch.accountId ? validateAccount(patch.accountId) : { ok: true }
      if (!valid.ok) return valid
      next.accountId = patch.accountId || null
    }
    if (patch.addFolder !== undefined) {
      const folder = path.resolve(patch.addFolder)
      const message = folderProblem(folder, { homeDir })
      if (message) return { ok: false, message }
      if (!next.folders.some((item) => sameFolder(item, folder))) next.folders.push(folder)
    }
    if (patch.removeFolder !== undefined) next.folders = next.folders.filter((item) => !sameFolder(item, patch.removeFolder))

    const stopping = [...servers.values()].filter(
      (entry) =>
        !next.enabled ||
        !next.folders.includes(entry.folder) ||
        next.accountId !== config.accountId ||
        (entry.fullAccess && !next.fullAccess),
    )
    const open = stopping.flatMap((entry) => openSessions(entry.key)).length
    if (open > 0 && (await ask(interruptQuestion(open))) !== 1) return { ok: true, cancelled: true }

    config = next
    settings.set(CONFIG_KEY, config)
    for (const entry of stopping) await removeServer(entry)
    await sync()
    await applyRules()
    return { ok: true }
  }

  async function status() {
    const projects = listProjects()
    if (config.enabled && version === null) version = await getVersion()
    const memory = await Promise.all([...servers.values()].map((entry) => measureMemory(entry.server.status().pid)))
    const entries = [...servers.values()].map((entry, index) => ({ entry, memoryMb: memory[index] }))
    return {
      ok: true,
      enabled: config.enabled,
      accountId: config.accountId,
      fullAccess: config.fullAccess,
      version,
      versionOk: !config.enabled || supported(),
      minimumVersion: MINIMUM_VERSION,
      folders: config.folders.map((folder) => {
        const { entry, memoryMb = null } = entries.find((item) => item.entry.folder === folder) ?? {}
        const { state, reason, message } = entry?.server.status() ?? { state: 'off', reason: null, message: '' }
        return {
          path: folder,
          projects: countProjects(folder, projects),
          state,
          reason,
          message,
          memoryMb,
          open: entry ? openSessions(entry.key).length : 0,
          accessPending: Boolean(entry) && entry.fullAccess !== config.fullAccess,
          // O mesmo comando, para a pessoa responder num terminal o que o Claude só pergunta lá.
          ...(reason === 'trust' || reason === 'consent' ? { terminalArgs: entry.args } : {}),
        }
      }),
      suggestions: suggestPhoneFolders(projects, { homeDir }).filter((item) => !config.folders.some((folder) => sameFolder(folder, item.path))),
    }
  }

  return {
    start: () =>
      enqueue(async () => {
        const leftovers = settings.get(PIDS_KEY) ?? []
        if (leftovers.length > 0) {
          await endOrphans(leftovers)
          settings.set(PIDS_KEY, [])
        }
        if (!config.enabled) return
        if (config.folders.length > 0) {
          open()
          takeEvents() // os que ficaram da última vez
        }
        await sync()
      }),
    status,
    configure: (patch) => enqueue(() => change(patch)),
    retry(folder) {
      const entry = [...servers.values()].find((item) => sameFolder(item.folder, folder))
      entry?.server.retry()
    },
    /** A conta não pode sumir com o servidor do celular usando o login dela. */
    usesAccount: (accountId) => config.enabled && config.accountId === accountId,
    /**
     * Um terminal com o nosso comando só vale enquanto o Claude espera a resposta: o bloco gravado no canvas
     * o rodaria de novo na abertura seguinte, com o acesso daquele dia e mesmo com a função desligada.
     */
    mayRunInTerminal(args) {
      const settingsFile = args.find((arg) => path.dirname(String(arg)) === baseDir)
      if (!settingsFile) return true
      const { state, reason } = [...servers.values()].find((entry) => entry.settingsFile === settingsFile)?.server.status() ?? {}
      return state === 'blocked' && (reason === 'trust' || reason === 'consent')
    },
    /** As conversas que ainda não viraram bloco. */
    list: () => [...sessions.values()].filter((session) => !session.placed).map(({ id, title }) => ({ id, title })),
    /** O bloco nasceu: fechado pela pessoa, ele não volta. */
    placed(id) {
      const session = sessions.get(id)
      if (!session || session.placed) return
      session.placed = true
      saveSessions()
    },
    async conversation(id) {
      const session = sessions.get(id)
      if (!session) {
        return { ok: false, state: 'ended', message: appText('Esta conversa não está neste computador.', "This conversation isn't on this computer.") }
      }
      const reading = await read(session).catch(() => ({ items: [], omitted: 0 }))
      if (session.state === 'ended') session.reader = null
      const state = session.state === 'working' && session.asking ? 'waiting' : session.state
      if (reading.items.length === 0 && now() - session.promptAt >= FILE_GRACE_MS) {
        return {
          ok: false,
          state,
          message: appText('Não consegui ler esta conversa. Ela continua normal no celular.', "I couldn't read this conversation. It continues as usual on your phone."),
        }
      }
      return { ok: true, state, mode: session.mode ?? null, items: reading.items, omitted: reading.omitted }
    },
    tick,
    /** Segura a saída do app até os servidores encerrarem. */
    holdQuit(event, app) {
      this.dispose()
      const live = [...servers.values()]
      if (live.length === 0) return false
      event.preventDefault()
      void Promise.allSettled(live.map(removeServer)).then(() => {
        settings.set(PIDS_KEY, [])
      }).finally(() => app.quit())
      return true
    },
    dispose() {
      closing = true
      close()
      holdSleep()
    },
  }
}

function interruptQuestion(open) {
  return {
    titulo: appText('Sessões do celular', 'Phone sessions'),
    mensagem:
      open === 1
        ? appText('Há uma conversa do celular aberta.', 'There is one phone conversation open.')
        : appText(`Há ${open} conversas do celular abertas.`, `There are ${open} phone conversations open.`),
    detalhe: appText(
      'Esta mudança vale na hora e encerra o que elas estiverem fazendo. O que já foi conversado continua no bloco do canvas.',
      'This change takes effect right away and stops whatever they are doing. What was already said stays in the canvas block.',
    ),
    botoes: [appText('Voltar', 'Go back'), appText('Mudar e encerrar', 'Change and end them')],
  }
}

module.exports = { createPhoneSessions }
