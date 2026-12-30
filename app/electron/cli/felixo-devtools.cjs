'use strict'

/**
 * Automação de uma instância de desenvolvimento isolada do Felixo.
 *
 * O comando é propositalmente Node puro: cada chamada abre uma conexão CDP,
 * executa uma ação e se desconecta. O Electron continua destacado, portanto um
 * agente não precisa manter REPL, tmux ou uma janela visível para testar UI.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const net = require('node:net')
const { spawn, execFileSync } = require('node:child_process')
const { randomUUID, createHash } = require('node:crypto')
const { getAppPaths } = require('../core/app-paths.cjs')
const { probeFelixoVite, waitForFelixoVite, fetchMarker, APP_DIR } = require('../../scripts/dev-runner.cjs')

const STATE_ROOT = path.join(os.tmpdir(), 'felixo-ai-core-devtools')
const ROOT_PATH = '/__felixo_dev_root'
const VITE_PORT_BASE = 5200
const VITE_PORT_SPAN = 700
const VITE_PORT_TRIES = 25

/** Identidade da worktree: hash do caminho da pasta app/ (sem diferenciar maiúsculas onde o disco não diferencia). */
function worktreeHash(appDir = APP_DIR) {
  const normalized = path.resolve(appDir)
  const key = process.platform === 'win32' || process.platform === 'darwin' ? normalized.toLowerCase() : normalized
  return createHash('sha1').update(key).digest('hex')
}
/** Pasta de estado própria da worktree: sessão e perfis isolados não se misturam entre agentes. */
function stateDir(deps = {}) { return path.join(STATE_ROOT, worktreeHash(deps.appDir ?? APP_DIR).slice(0, 12)) }
/** Porta de partida do Vite da worktree (fora da 5173 do `npm run dev`); se ocupada, ensureVite tenta as seguintes. */
function viteBasePort(appDir = APP_DIR) { return VITE_PORT_BASE + (parseInt(worktreeHash(appDir).slice(0, 8), 16) % VITE_PORT_SPAN) }
const DEFAULT_TIMEOUT = 15_000
const BRIDGE_TIMEOUT = 60_000
// Prazo do Vite: com a máquina carregada ele já levou 122 s para escutar (o `npm run dev` segue com 60 s).
const VITE_TIMEOUT = 180_000
// Teto de cada pedido ao CDP: só serve para largar um socket mudo. Com 1 s, um app sob carga nunca respondia a tempo.
const CDP_REQUEST_TIMEOUT = 10_000

const AJUDA_DEVTOOLS = `felixo devtools — dirige uma instância isolada e invisível do Felixo AI Core.

  felixo devtools launch [--visible] [--real-profile] [--reuse-profile] [--port N] [--timeout MS] [--packaged <executável>]
  felixo devtools status | screenshot [--out arquivo] | buttons | windows | quit
  felixo devtools <comando> --janela <título|índice>   escolhe a janela (veja \`windows\`); sem ela, a principal
  felixo devtools click <seletor> | click-text <texto> | type <texto> | press <tecla>
  felixo devtools text [seletor] | eval <expressão JavaScript> | main <expressão JavaScript>
  felixo devtools heap-snapshot <arquivo.heapsnapshot> | metrics

Estado da sessão e porta do Vite (FELIXO_VITE_PORT, a partir de 5200) são derivados do caminho da worktree:
agentes em worktrees diferentes rodam lado a lado, e \`status\`/\`quit\` só enxergam a sessão da própria worktree.
Por padrão a sessão usa um userData temporário e uma janela invisível, e sobe da fonte
(o mesmo \`electron .\` do \`npm run dev\`, contra o Vite dev server). --real-profile é
deliberadamente excepcional e é recusado se o perfil aparentar estar em uso.

--reuse-profile reabre o perfil isolado da sessão anterior desta worktree quando o app dela
já morreu (queda, kill): é o jeito de conferir o que o app faz na abertura seguinte. Sem ele,
o launch apaga esse perfil e começa do zero.

--timeout MS troca só o prazo de espera pela porta CDP abrir (padrão 15000ms), depois que
o Vite já respondeu. Útil quando o boot do Electron sob Xvfb é mais lento que o padrão,
como em runners de CI Linux. O prazo do Vite é outro: 180s, ou FELIXO_DEVTOOLS_VITE_TIMEOUT_MS.
Um launch que falha encerra o Vite que ele mesmo subiu.

Sem o binário do Electron o launch falha na hora: o devtools não baixa nem reinstala nada
(\`npx --no install-electron\` em app/). A saída do Electron vai sempre para \`electron.log\`, na
pasta de estado da worktree (FELIXO_DEVTOOLS_DEBUG_LOG troca o arquivo).

--packaged <executável> dirige o BINÁRIO EMPACOTADO no lugar da fonte — sem servidor
Vite, carregando o \`dist\` real do instalador/CI. É o que prova UI clicada dentro do
artefato que a pessoa de fato instala, não de uma aproximação de desenvolvimento.`

function parseArgs(args) {
  const options = { visible: false, realProfile: false, port: null, out: '', packaged: '', timeout: null, janela: '' }
  if (args[0] === '--help') return { command: 'help', positional: [], options }
  const positional = []
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index]
    if (value === '--visible') options.visible = true
    else if (value === '--real-profile') options.realProfile = true
    else if (value === '--reuse-profile') options.reuseProfile = true
    else if (value === '--port' || value === '--out' || value === '--packaged' || value === '--timeout' || value === '--janela') {
      const next = args[++index]
      if (!next) throw new Error(`${value} exige um valor.`)
      if (value === '--port') options.port = Number(next)
      else if (value === '--out') options.out = next
      else if (value === '--timeout') options.timeout = Number(next)
      else if (value === '--janela') options.janela = next
      else options.packaged = next
    } else if (value.startsWith('--')) {
      throw new Error(`Opção desconhecida: ${value}`)
    } else positional.push(value)
  }
  return { command: positional.shift() ?? '', positional, options }
}

function statePath(deps = {}) { return deps.stateFile ?? path.join(stateDir(deps), 'session.json') }
function readState(deps = {}) {
  try { return JSON.parse((deps.fs ?? fs).readFileSync(statePath(deps), 'utf8')) } catch { return null }
}
function writeState(state, deps = {}) {
  const fileSystem = deps.fs ?? fs
  const file = statePath(deps)
  fileSystem.mkdirSync(path.dirname(file), { recursive: true })
  fileSystem.writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
}
function removeState(deps = {}) {
  try { (deps.fs ?? fs).rmSync(statePath(deps), { force: true }) } catch {}
}
async function removeIsolatedProfile(userData, deps = {}) {
  const fileSystem = deps.fs ?? fs
  const exists = deps.existsSync ?? ((value) => fileSystem.existsSync(value))
  const sleep = deps.sleep ?? ((delay) => new Promise((resolve) => setTimeout(resolve, delay)))
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try { fileSystem.rmSync(userData, { recursive: true, force: true }) } catch {}
    if (!exists(userData)) return true
    await sleep(100)
  }
  return false
}
function isProcessAlive(pid, deps = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try { (deps.kill ?? process.kill)(pid, 0); return true } catch { return false }
}
function profileLooksInUse(userData, deps = {}) {
  const exists = deps.existsSync ?? fs.existsSync
  return ['SingletonLock', 'SingletonSocket', 'SingletonCookie'].some((name) => exists(path.join(userData, name)))
}
function findFreePort({ listen = net.createServer, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = listen()
    server.once('error', reject)
    server.listen(0, host, () => {
      const address = server.address()
      server.close((error) => error ? reject(error) : resolve(address.port))
    })
  })
}
function assertPortAvailable(port, { listen = net.createServer, host = '127.0.0.1' } = {}) {
  return new Promise((resolve, reject) => {
    const server = listen()
    let settled = false
    const finish = (error) => {
      if (settled) return
      settled = true
      if (server.listening) {
        server.close(() => error ? reject(error) : resolve())
      } else if (error) {
        reject(error)
      } else {
        resolve()
      }
    }
    server.once('error', () => finish(new Error(`A porta ${port} do DevTools j\u00e1 est\u00e1 em uso.`)))
    server.listen(port, host, () => finish())
  })
}
function requirePort(port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('A porta deve estar entre 1 e 65535.')
  return port
}
/**
 * Espera o app estar pronto para o Playwright conectar: porta do CDP aberta E uma página que já saiu do
 * `about:blank`. Com a máquina cheia a primeira navegação às vezes se perde, a página fica em branco para sempre e o
 * `connectOverCDP` estoura em 30 s. Com `startUrl`, ela é pedida de novo a cada `renavigateMs` (medido em
 * 22/12/2026: o segundo pedido destrava na hora).
 */
async function waitForCdp(port, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), startUrl = '', renavigateMs = 20_000, navigate = navigateTarget } = {}) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  let blankSince = 0
  while (Date.now() < deadline) {
    const controller = new AbortController()
    const requestTimeout = setTimeout(() => controller.abort(), Math.min(CDP_REQUEST_TIMEOUT, deadline - Date.now()))
    try {
      const response = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: controller.signal })
      if (response.ok) {
        const alvos = await response.json()
        if (alvos.some(({ type, url }) => type === 'page' && url && url !== 'about:blank')) return
        lastError = new Error('A porta abriu, mas nenhuma página carregou.')
        blankSince ||= Date.now()
        const parada = alvos.find(({ type, webSocketDebuggerUrl }) => type === 'page' && webSocketDebuggerUrl)
        if (startUrl && parada && Date.now() - blankSince >= renavigateMs) {
          blankSince = Date.now()
          navigate(parada.webSocketDebuggerUrl, startUrl)
        }
      }
    } catch (error) { lastError = error }
    finally { clearTimeout(requestTimeout) }
    await sleep(Math.min(150, Math.max(0, deadline - Date.now())))
  }
  throw new Error(`O Electron não abriu CDP na porta ${port}. ${lastError?.message ?? ''}`.trim())
}
function navigateTarget(debuggerUrl, url) {
  const socket = new WebSocket(debuggerUrl)
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Page.navigate', params: { url } }))
  socket.onmessage = () => socket.close()
  socket.onerror = () => {} // A próxima volta da espera tenta de novo.
}
function createDetached(command, args, options, deps = {}) {
  // `debugLog`: caminho de um arquivo que recebe stdout+stderr do processo. O Electron
  // sempre tem um; o Vite só com FELIXO_DEVTOOLS_VITE_LOG (sem ele, `stdio: 'ignore'`).
  const { debugLog, ...spawnOptions } = options
  const fileSystem = deps.fs ?? fs
  const logFd = debugLog ? fileSystem.openSync(debugLog, 'a') : null
  try {
    const child = (deps.spawn ?? spawn)(command, args, {
      ...spawnOptions,
      detached: true,
      stdio: logFd === null ? 'ignore' : ['ignore', logFd, logFd],
      windowsHide: options.windowsHide ?? true,
    })
    child.unref?.()
    return child
  } finally {
    // O filho já herdou o descritor; o pai não precisa mantê-lo aberto.
    if (logFd !== null) fileSystem.closeSync(logFd)
  }
}
/** Fim do arquivo de log do Electron, para a mensagem de erro do launch (vazio se não houver). */
function readLogTail(debugLog, deps = {}, maxChars = 4000) {
  if (!debugLog) return ''
  try {
    const text = (deps.fs ?? fs).readFileSync(debugLog, 'utf8')
    return text.length > maxChars ? `…${text.slice(-maxChars)}` : text
  } catch { return '' }
}
/** Sonda o Vite da porta: só é 'felixo' se responde o marcador E serve a pasta app/ desta worktree. */
async function probeViteDaWorktree(port, appDir) {
  const probe = await probeFelixoVite({ port })
  if (probe.status !== 'felixo') return probe
  try {
    const { body } = await fetchMarker({ port, path: ROOT_PATH })
    return path.resolve(body.trim()).toLowerCase() === path.resolve(appDir).toLowerCase() ? probe : { status: 'foreign' }
  } catch { return { status: 'down' } } // raiz sem resposta sob carga: tentar de novo, não é outro programa
}
/**
 * Acha o Vite desta worktree: reaproveita o que já serve esta pasta app/ ou sobe um numa porta livre,
 * começando pela porta derivada do caminho. Vite de outra worktree (ou outro programa) é pulado, nunca encerrado.
 */
async function ensureVite(deps = {}) {
  const appDir = deps.appDir ?? APP_DIR
  const probeAt = (port) => (deps.probeVite ? deps.probeVite(port) : probeViteDaWorktree(port, appDir))
  const base = viteBasePort(appDir)
  for (let attempt = 0; attempt < VITE_PORT_TRIES; attempt += 1) {
    const port = VITE_PORT_BASE + ((base - VITE_PORT_BASE + attempt) % VITE_PORT_SPAN)
    const current = await probeAt(port)
    if (current.status === 'felixo') return { pid: null, reused: true, port }
    if (current.status === 'foreign') continue
    try { await (deps.assertPortAvailable ?? assertPortAvailable)(port) } catch { continue }
    // FELIXO_DEVTOOLS_VITE_LOG: arquivo que recebe a saída do Vite (sem ele, silencioso).
    const env = { ...process.env, ...(deps.env ?? {}), FELIXO_VITE_PORT: String(port) }
    const child = deps.spawnVite
      ? deps.spawnVite(port)
      : createDetached(process.execPath, [path.join(APP_DIR, 'node_modules', 'vite', 'bin', 'vite.js'), '--host', '127.0.0.1'], { cwd: APP_DIR, env, debugLog: env.FELIXO_DEVTOOLS_VITE_LOG || '' }, deps)
    let exited = ''
    child.once?.('exit', (code, signal) => { exited = `código ${code ?? 'nenhum'}, sinal ${signal ?? 'nenhum'}` })
    try {
      await (deps.waitForVite ?? waitForFelixoVite)({
        port,
        timeoutMs: Number(env.FELIXO_DEVTOOLS_VITE_TIMEOUT_MS) || VITE_TIMEOUT,
        probe: () => {
          if (exited) throw new Error(`O Vite encerrou antes de escutar na porta ${port} (${exited}). FELIXO_DEVTOOLS_VITE_LOG=<arquivo> guarda a saída dele.`)
          return probeAt(port)
        },
      })
    } catch (error) {
      // O Vite é destacado: sem isto ele continua vivo depois que a CLI sai.
      killTree(child.pid, deps)
      throw error
    }
    return { pid: child.pid ?? null, reused: false, port }
  }
  throw new Error(`Nenhuma porta livre para o Vite desta worktree (${VITE_PORT_TRIES} tentadas a partir de ${viteBasePort(appDir)}).`)
}
/**
 * Binário do Electron SEM `require('electron')`: quando o binário falta, o index.js do pacote
 * roda o install.js e reescreve um node_modules que outras worktrees usam ao mesmo tempo.
 */
function electronPath(deps = {}) {
  const override = deps.env?.ELECTRON_OVERRIDE_DIST_PATH ?? process.env.ELECTRON_OVERRIDE_DIST_PATH
  const packageDir = deps.electronDir ?? path.dirname(require.resolve('electron/package.json'))
  let name = ''
  try { name = fs.readFileSync(path.join(packageDir, 'path.txt'), 'utf8').trim() } catch {}
  const executable = path.join(override || path.join(packageDir, 'dist'), name || 'electron')
  if ((!name && !override) || !fs.existsSync(executable)) {
    throw new Error(`Binário do Electron ausente: "${executable}". O devtools não baixa nem reinstala nada, porque o node_modules pode estar em uso por outra worktree. Quando ninguém estiver usando, rode \`npx --no install-electron\` em app/.`)
  }
  return executable
}
/**
 * Confere que o caminho aponta para um executável de verdade antes de tentar
 * abrir a sessão — sem isso, um caminho errado só falharia depois, no timeout
 * de `waitForCdp`, sem dizer o motivo real (executável ausente/errado).
 */
function requirePackagedExecutable(execPath, deps = {}) {
  const fileSystem = deps.fs ?? fs
  let stats
  try {
    stats = fileSystem.statSync(execPath)
  } catch {
    throw new Error(`--packaged: executável não encontrado em "${execPath}".`)
  }
  if (!stats.isFile() && !stats.isDirectory()) {
    throw new Error(`--packaged: "${execPath}" não é um arquivo executável.`)
  }
  return execPath
}
async function launch(options, deps = {}) {
  const old = readState(deps)
  if (old?.pid && isProcessAlive(old.pid, deps)) throw new Error('Já existe uma sessão DevTools ativa. Use `felixo devtools status` ou `quit`.')
  const reused = options.reuseProfile && !options.realProfile && old && !old.realProfile ? old.userData : ''
  if (options.reuseProfile && !reused) throw new Error('--reuse-profile: não há sessão isolada anterior para reabrir nesta worktree.')
  if (old) removeState(deps)
  if (old && !old.realProfile && old.userData && !reused) await removeIsolatedProfile(old.userData, deps)
  const port = options.port === null ? await (deps.findFreePort ?? findFreePort)() : requirePort(options.port)
  if (options.port !== null) await (deps.assertPortAvailable ?? assertPortAvailable)(port)
  const realUserData = (deps.getAppPaths ?? getAppPaths)().userData
  if (options.realProfile && (deps.profileLooksInUse ?? profileLooksInUse)(realUserData, deps)) {
    throw new Error('O perfil real parece estar em uso por outra instância. Feche o app antes de usar --real-profile.')
  }
  const userData = options.realProfile ? realUserData : reused || path.join(stateDir(deps), `profile-${randomUUID()}`)
  const packaged = options.packaged ? requirePackagedExecutable(options.packaged, deps) : ''
  // Antes do Vite: sem binário não há o que dirigir, e nada pode ficar no ar.
  const binary = packaged || (deps.electronPath ?? electronPath(deps))

  // --packaged dirige o binário real: sem Vite (o dist já está dentro do
  // pacote) e sem VITE_DEV_SERVER_URL (a flag que o main process usa para
  // saber se está em modo desenvolvimento — presente, ele tentaria abrir o
  // dev server que não existe ali).
  const vite = packaged ? { pid: null, reused: true, port: null } : await ensureVite(deps)
  const vitePid = packaged ? null : (vite.pid ?? (old?.vitePid && isProcessAlive(old.vitePid, deps) ? old.vitePid : null))
  const env = {
    ...process.env,
    ...(deps.env ?? {}),
    ...(packaged ? {} : { VITE_DEV_SERVER_URL: `http://127.0.0.1:${vite.port}` }),
    FELIXO_DEVTOOLS_PORT: String(port),
    FELIXO_USER_DATA_DIR: userData,
    FELIXO_DEVTOOLS_HEADLESS: options.visible ? '0' : '1',
  }
  delete env.ELECTRON_RUN_AS_NODE
  // Sem locale UTF-8 (ex.: `env -i`) o Electron 41 não carrega o preload de caminho com
  // acento e a ponte `window.felixo` some sem erro algum. Só o ambiente que o devtools
  // monta recebe o ajuste; o app instalado da pessoa nunca é tocado. Windows não usa locale.
  const semUtf8 = (deps.platform ?? process.platform) !== 'win32' && !/utf-?8/i.test(env.LC_ALL || env.LC_CTYPE || env.LANG || '')
  if (semUtf8) { env.LC_ALL = 'C.UTF-8'; env.LANG = 'C.UTF-8' }
  // O Vite já está no ar: daqui em diante toda falha derruba o que este launch subiu.
  let child
  const descartar = async () => {
    if (child) killTree(child.pid, deps)
    if (vitePid) killTree(vitePid, deps)
    if (!options.realProfile) await removeIsolatedProfile(userData, deps)
    removeState(deps)
  }
  // A saída do Electron é capturada desde o início: sem isso um launch que falha não deixa
  // pista. O arquivo padrão guarda só o último launch; o escolhido por variável acumula.
  let debugLog = env.FELIXO_DEVTOOLS_DEBUG_LOG
  // Linux: o Chromium checa o sandbox SUID ao iniciar o processo do navegador, ANTES
  // do main.cjs — sem `chrome-sandbox` root/4755 (contêiner, CI, AppImage) ele aborta com
  // "SUID sandbox helper binary was found, but is not configured correctly" e o CDP nunca
  // abre (log real do CI, 20/09, ubuntu-latest e ubuntu-24.04-arm). O appendSwitch do
  // main.cjs chega tarde; a flag tem de ir na linha de comando. Só nesta instância de
  // automação: o app normal da pessoa nunca recebe isto.
  const platform = deps.platform ?? process.platform
  const sandboxArgs = platform === 'linux' ? ['--no-sandbox'] : []
  let state
  try {
    if (!debugLog) {
      debugLog = path.join(stateDir(deps), 'electron.log')
      fs.mkdirSync(path.dirname(debugLog), { recursive: true })
      fs.writeFileSync(debugLog, '')
    }
    child = createDetached(binary, packaged ? sandboxArgs : ['.', ...sandboxArgs], { cwd: deps.appDir ?? APP_DIR, env, windowsHide: !options.visible, debugLog }, deps)
    state = { pid: child.pid, port, userData, realProfile: options.realProfile, packaged: packaged || null, vitePid, vitePort: vite.port, worktree: path.resolve(deps.appDir ?? APP_DIR), debugLog, createdAt: new Date().toISOString() }
    writeState(state, deps)
  } catch (error) {
    await descartar()
    throw error
  }
  // Distingue "o Electron morreu ao subir" de "ficou vivo e mudo": sem isso os dois
  // viravam o mesmo 'fetch failed' no fim do timeout (task de CDP sob Xvfb, 20/09).
  let exited = null
  child.once?.('exit', (code, signal) => { exited = { code, signal } })
  try {
    await (deps.waitForCdp ?? waitForCdp)(port, { timeoutMs: options.timeout ?? DEFAULT_TIMEOUT, startUrl: packaged ? '' : env.VITE_DEV_SERVER_URL })
  } catch (error) {
    const tail = readLogTail(debugLog, deps)
    const detalhes = [
      exited ? `O processo do Electron ENCERROU antes de abrir o CDP (código ${exited.code ?? 'nenhum'}, sinal ${exited.signal ?? 'nenhum'}).` : (child.once ? 'O processo do Electron seguia vivo, mas não abriu o CDP.' : ''),
      tail ? `Saída do Electron (${debugLog}):\n${tail}` : `Log do Electron vazio (${debugLog}).`,
    ].filter(Boolean)
    if (detalhes.length) error.message = `${error.message}\n${detalhes.join('\n')}`
    await descartar()
    throw error
  }
  const bridge = await (deps.checkBridge ?? checkBridge)(state, deps)
  if (bridge === false) {
    await descartar()
    throw new Error(`O app abriu, mas a ponte do preload (window.felixo) não carregou. Causa conhecida: locale sem UTF-8 (LANG/LC_ALL=${env.LC_ALL || env.LANG || 'vazio'}) com caminho de app acentuado (${deps.appDir ?? APP_DIR}). Rode com LANG=C.UTF-8.`)
  }
  // Perfil novo abre perguntando o idioma; a automação responde português, como a pessoa responderia.
  if (!options.realProfile && !reused) await (deps.answerLanguageQuestion ?? answerLanguageQuestion)(state, deps)
  state.aviso = [
    semUtf8 && 'Locale sem UTF-8 no ambiente: o devtools forçou LANG/LC_ALL=C.UTF-8 para o Electron.',
    bridge === null && `A página não respondeu à conferência do launch. Se o próximo comando travar, ela morreu: veja a saída do Electron em ${debugLog}.`,
  ].filter(Boolean).join('\n')
  return state
}
/** Clica em "Português (Brasil)" na pergunta da primeira abertura. Sem conseguir conferir, não reprova o launch. */
async function answerLanguageQuestion(state, deps = {}) {
  let conn
  try { conn = await connect(state, deps) } catch { return }
  try {
    await conn.page.waitForFunction(() => document.documentElement.dataset.felixoAppReady === 'true', null, { timeout: DEFAULT_TIMEOUT })
    const botao = conn.page.locator('[data-felixo-language-question] button[lang="pt-BR"]')
    if (await botao.count()) await botao.click()
  } catch (error) {
    console.warn(`[devtools] não foi possível responder a pergunta de idioma: ${error.message}`)
  } finally { await conn.browser.close().catch(() => {}) }
}
/** true/false se a ponte existe no renderer; null se não deu para conferir (não reprova o launch). */
async function checkBridge(state, deps = {}) {
  let conn
  try { conn = await connect(state, deps) } catch { return null }
  const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)))
  const conferir = async () => {
    for (let i = 0; i < 30; i += 1) {
      if (await conn.page.evaluate(() => typeof window.felixo === 'object')) return true
      await sleep(500)
    }
    return false
  }
  // Com a página morta depois da conexão, o `evaluate` nunca volta e o launch esperava para sempre.
  let prazo
  try {
    return await Promise.race([conferir(), new Promise((resolve) => { prazo = setTimeout(resolve, deps.bridgeTimeoutMs ?? BRIDGE_TIMEOUT, null) })])
  } catch { return null } finally { clearTimeout(prazo); await conn.browser.close().catch(() => {}) }
}
async function connect(state, deps = {}) {
  if (!state?.port || !isProcessAlive(state.pid, deps)) throw new Error('Nenhuma sessão DevTools ativa. Rode `felixo devtools launch`.')
  let chromium
  try { ({ chromium } = deps.playwright ?? require('playwright-core')) } catch { throw new Error('playwright-core não está instalado. Rode `npm install` dentro de app/.') }
  let browser
  try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${state.port}`) } catch (error) {
    // A porta é do processo principal: com a página morta ela segue aberta e o Playwright só diz "Timeout", o que em
    // 14/09/2026 pareceu defeito dele (a causa está em main.cjs, no `no-sandbox`).
    if (error.name === 'TimeoutError') {
      const tail = readLogTail(state.debugLog, deps)
      error.message = `O app está aberto, mas a página não responde: ela morreu ou travou. Rode \`felixo devtools quit\` e \`launch\` de novo.\n${error.message}${tail ? `\nSaída do Electron (${state.debugLog}):\n${tail}` : ''}`
    }
    throw error
  }
  const pages = browser.contexts().flatMap((context) => context.pages()).filter((page) => !page.url().startsWith('devtools://'))
  const page = await escolherPagina(pages, deps.janela)
  if (!page) { await browser.close(); throw new Error(deps.janela ? `Nenhuma janela casa com "${deps.janela}". Veja \`felixo devtools windows\`.` : 'A sessão não expôs uma página do Felixo.') }
  return { browser, page }
}
/**
 * Escolhe a página pelo seletor de `--janela`: número = índice (0 é a primeira da lista de
 * `windows`), texto = trecho do título. Sem seletor, a principal: a janela auxiliar nasce em
 * `about:blank`, então a primeira página com outro endereço (cai na primeira se não houver).
 */
async function escolherPagina(pages, seletor) {
  if (!seletor) return pages.find((page) => page.url() !== 'about:blank') ?? pages[0]
  if (/^\d+$/.test(seletor)) return pages[Number(seletor)]
  for (const page of pages) { if ((await page.title()).toLowerCase().includes(seletor.toLowerCase())) return page }
  return undefined
}
/** Todas as janelas da sessão, na ordem em que `--janela <índice>` as enxerga. */
async function listarJanelas(deps) {
  const state = readState(deps)
  const { browser, page } = await connect(state, { ...deps, janela: '0' })
  try {
    const pages = browser.contexts().flatMap((context) => context.pages()).filter((item) => !item.url().startsWith('devtools://'))
    return await Promise.all(pages.map(async (item, indice) => ({ indice, titulo: await item.title(), url: item.url(), principal: item.url() !== 'about:blank' })))
  } finally { await browser.close() }
}
async function withPage(deps, action) { const state = readState(deps); const { browser, page } = await connect(state, deps); try { return await action(page, state) } finally { await browser.close() } }

/**
 * Achata a lista `{name, value}[]` do CDP `Performance.getMetrics` num objeto
 * simples — mais fácil de comparar entre snapshots (JSON.stringify de listas
 * ordena por posição, não por nome, e dificulta o diff manual).
 */
function metricsListToObject(list) {
  const result = {}
  for (const entry of list ?? []) {
    if (entry && typeof entry.name === 'string') result[entry.name] = entry.value
  }
  return result
}

/**
 * Captura um heap snapshot real via CDP (`HeapProfiler.takeHeapSnapshot`) e
 * grava no formato `.heapsnapshot` que o DevTools do Chrome abre nativamente
 * — os chunks chegam via evento e precisam ser concatenados na ordem em que
 * chegam, o protocolo não os numera.
 */
async function captureHeapSnapshot(page, outputPath, deps = {}) {
  const session = await (deps.newCDPSession ?? ((p) => p.context().newCDPSession(p)))(page)
  const chunks = []
  session.on('HeapProfiler.addHeapSnapshotChunk', (event) => chunks.push(event.chunk))
  try {
    await session.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false, captureNumericValue: true })
  } finally {
    await session.detach().catch(() => {})
  }
  const fileSystem = deps.fs ?? fs
  fileSystem.mkdirSync(path.dirname(outputPath), { recursive: true })
  fileSystem.writeFileSync(outputPath, chunks.join(''), 'utf8')
  return { arquivo: outputPath, bytes: Buffer.byteLength(chunks.join('')) }
}
function killTree(pid, deps = {}) {
  if (!isProcessAlive(pid, deps)) return false
  try {
    if ((deps.platform ?? process.platform) === 'win32') (deps.execFileSync ?? execFileSync)('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
    else (deps.kill ?? process.kill)(pid, 'SIGTERM')
    return true
  } catch { return false }
}
function formatState(state, alive) { return [`sessão: ${alive ? 'ativa' : 'encerrada'}`, `pid: ${state.pid}`, `porta CDP: ${state.port}`, `perfil: ${state.realProfile ? 'real (explícito)' : 'isolado'}`, `origem: ${state.packaged ? `empacotado (${state.packaged})` : 'fonte (dev)'}`, `iniciada: ${state.createdAt}`, ...(state.vitePort ? [`porta Vite: ${state.vitePort}`] : []), ...(state.worktree ? [`worktree: ${state.worktree}`] : [])].join('\n') }
async function executarDevtools(args, deps = {}) {
  let parsed
  try { parsed = parseArgs(args) } catch (error) { return { saida: '', erro: error.message, codigo: 2 } }
  const { command, positional, options } = parsed
  deps = { ...deps, janela: options.janela }
  try {
    if (!command || command === 'help' || command === '--help') return { saida: AJUDA_DEVTOOLS, codigo: 0 }
    if (command === 'launch') { const state = await launch(options, deps); return { saida: `Sessão DevTools ativa na porta ${state.port}.\nPerfil: ${state.realProfile ? 'real (explícito)' : 'isolado'}.\nOrigem: ${state.packaged ? `empacotado (${state.packaged})` : 'fonte (dev)'}.${state.aviso ? `
${state.aviso}` : ''}`, codigo: 0 } }
    const state = readState(deps)
    if (command === 'status') return state ? { saida: formatState(state, isProcessAlive(state.pid, deps)), codigo: isProcessAlive(state.pid, deps) ? 0 : 1 } : { saida: 'Nenhuma sessão DevTools registrada para esta worktree.', codigo: 1 }
    if (command === 'quit') {
      if (!state) return { saida: 'Nenhuma sessão DevTools registrada para esta worktree.', codigo: 0 }
      killTree(state.pid, deps); if (state.vitePid) killTree(state.vitePid, deps)
      if (!state.realProfile) await removeIsolatedProfile(state.userData, deps)
      removeState(deps); return { saida: 'Sessão DevTools encerrada.', codigo: 0 }
    }
    if (command === 'screenshot') { const output = options.out ? path.resolve(options.out) : path.resolve('felixo-devtools.png'); await withPage(deps, async (page) => { const dataUrl = await page.evaluate(() => window.felixo?.devtools?.capturePage()); if (!dataUrl?.startsWith('data:image/png;base64,')) throw new Error('A captura nativa DevTools não está disponível. Reinicie a sessão.'); (deps.fs ?? fs).mkdirSync(path.dirname(output), { recursive: true }); (deps.fs ?? fs).writeFileSync(output, Buffer.from(dataUrl.slice('data:image/png;base64,'.length), 'base64')) }); return { saida: output, codigo: 0 } }
    if (command === 'buttons') { const value = await withPage(deps, (page) => page.locator('button').allTextContents()); return { saida: value.map((item, i) => `${i + 1}. ${item.trim()}`).join('\n'), codigo: 0 } }
    if (command === 'windows') { return { saida: JSON.stringify(await listarJanelas(deps), null, 2), codigo: 0 } }
    if (command === 'click') { if (!positional.length) throw new Error('click exige um seletor.'); await withPage(deps, (page) => page.locator(positional.join(' ')).first().click()); return { saida: 'Clique executado.', codigo: 0 } }
    if (command === 'click-text') { if (!positional.length) throw new Error('click-text exige um texto.'); await withPage(deps, (page) => page.getByText(positional.join(' '), { exact: true }).first().click()); return { saida: 'Clique executado.', codigo: 0 } }
    if (command === 'type') { if (!positional.length) throw new Error('type exige um texto.'); await withPage(deps, (page) => page.keyboard.type(positional.join(' '))); return { saida: 'Texto digitado.', codigo: 0 } }
    if (command === 'press') { if (positional.length !== 1) throw new Error('press exige uma tecla.'); await withPage(deps, (page) => page.keyboard.press(positional[0])); return { saida: 'Tecla enviada.', codigo: 0 } }
    if (command === 'text') { const selector = positional.join(' ') || 'body'; const value = await withPage(deps, (page) => page.locator(selector).first().innerText()); return { saida: value, codigo: 0 } }
    if (command === 'eval') { if (!positional.length) throw new Error('eval exige uma expressão JavaScript.'); const value = await withPage(deps, (page) => page.evaluate(positional.join(' '))); return { saida: typeof value === 'string' ? value : JSON.stringify(value, null, 2), codigo: 0 } }
    if (command === 'main') { if (!positional.length) throw new Error('main exige uma expressão JavaScript.'); const expression = positional.join(' '); const value = await withPage(deps, (page) => page.evaluate((source) => window.felixo?.devtools?.mainEval(source), expression)); return { saida: typeof value === 'string' ? value : JSON.stringify(value, null, 2), codigo: 0 } }
    if (command === 'heap-snapshot') { if (!positional.length) throw new Error('heap-snapshot exige um arquivo de saída.'); const output = path.resolve(positional.join(' ')); const result = await withPage(deps, (page) => captureHeapSnapshot(page, output, deps)); return { saida: `${result.arquivo} (${result.bytes} bytes)`, codigo: 0 } }
    if (command === 'metrics') { const value = await withPage(deps, async (page) => { const session = await (deps.newCDPSession ?? ((p) => p.context().newCDPSession(p)))(page); try { await session.send('Performance.enable'); const { metrics } = await session.send('Performance.getMetrics'); return metricsListToObject(metrics) } finally { await session.detach().catch(() => {}) } }); return { saida: JSON.stringify(value, null, 2), codigo: 0 } }
    return { saida: AJUDA_DEVTOOLS, erro: `Comando DevTools desconhecido: ${command}`, codigo: 2 }
  } catch (error) { return { saida: '', erro: error?.message ?? 'Falha no DevTools.', codigo: 1 } }
}

module.exports = { AJUDA_DEVTOOLS, STATE_ROOT, stateDir, viteBasePort, worktreeHash, assertPortAvailable, captureHeapSnapshot, connect, escolherPagina, executarDevtools, findFreePort, formatState, isProcessAlive, metricsListToObject, parseArgs, profileLooksInUse, readState, requirePackagedExecutable, waitForCdp, writeState }
