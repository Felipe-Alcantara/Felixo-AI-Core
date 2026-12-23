#!/usr/bin/env node
'use strict'

/**
 * Perda de saída do PTY no app de verdade (Windows): N terminais abertos por
 * `window.felixo.pty`, cada um com o emissor da bancada (`buildEmitterCode`),
 * contando as linhas que chegam ao renderer por sessão. Passa pelo mesmo
 * caminho dos agentes (`cmd.exe /c`, ConPTY, lote do processo principal, IPC).
 *
 * Condições: `sem-carga`, `processos` (20 `Get-Process` a cada 250 ms saindo do
 * processo principal) e `instalacao` (rodada de instalação das CLIs do app, que
 * baixa do npm para o perfil temporário).
 *
 * Uso, em app/ e depois de `npx vite build`:
 *   node scripts/pty-output-loss-benchmark.cjs --cpus 4 --rounds 20 --out resultado.json
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { parseArgs } = require('node:util')
const ui = require('./ui-render-performance.cjs')
const { buildEmitterCode } = require('./terminal-scrollback-benchmark.cjs')
const { removeTreeSync } = require('./build-output.cjs')
const { stripAnsi } = require('../electron/services/cloud-session/cloud-session-output.cjs')

const CONDITIONS = ['sem-carga', 'processos', 'instalacao']
const INSTALLING = ['checking', 'installing']
const LAUNCH_TIMEOUT_MS = 90_000
// Sem dado nenhum por este tempo, a rodada acaba: o que faltou não vem mais.
const QUIET_MS = 30_000
const ROUND_TIMEOUT_MS = 120_000
const SETTLE_MS = 3_000

function readOptions(argv) {
  const { values } = parseArgs({
    args: argv,
    options: {
      sessions: { type: 'string', default: '20' },
      rounds: { type: 'string', default: '20' },
      lines: { type: 'string', default: '2000' },
      // Padrão sem a instalação, que baixa centenas de MB.
      conditions: { type: 'string', default: 'sem-carga,processos' },
      // 0 = todos; 4 imita o `windows-latest` numa máquina maior.
      cpus: { type: 'string', default: '0' },
      'min-free-mib': { type: 'string', default: '900' },
      out: { type: 'string' },
    },
  })
  const integer = (name, min) => {
    const number = Number(values[name])
    if (!Number.isInteger(number) || number < min) throw new Error(`--${name} inválido: ${values[name]}`)
    return number
  }
  const conditions = values.conditions.split(',')
  const unknown = conditions.find((condition) => !CONDITIONS.includes(condition))
  if (unknown !== undefined) throw new Error(`Condição desconhecida: ${unknown} (use ${CONDITIONS.join(', ')}).`)
  return {
    sessions: integer('sessions', 1),
    rounds: integer('rounds', 1),
    lines: integer('lines', 1),
    cpus: integer('cpus', 0),
    minFreeMiB: integer('min-free-mib', 0),
    conditions,
    out: values.out,
  }
}

/** Linhas distintas do emissor que chegaram: o ConPTY pode repintar (repete) e meter sequências no meio. */
function countReceivedLines(output, session) {
  const seen = new Set()
  for (const match of stripAnsi(output).matchAll(new RegExp(`session-${session} output-(\\d+) `, 'g'))) {
    seen.add(match[1])
  }
  return seen.size
}

function summarize(rounds) {
  return CONDITIONS.flatMap((condition) => {
    const own = rounds.filter((round) => round.condition === condition)
    if (own.length === 0) return []
    const incomplete = own.reduce((total, round) => total + round.incomplete.length, 0)
    // Rodada em que o app caiu não tem linhas para contar: fica fora da taxa de perda.
    const measured = own.filter((round) => !round.crashed).length
    return [{
      condition,
      rounds: measured,
      appCrashes: own.length - measured,
      sessions: own.reduce((total, round) => total + round.sessions, 0),
      incompleteSessions: incomplete,
      incompletePer100Rounds: measured ? Number(((incomplete / measured) * 100).toFixed(1)) : null,
      roundsWithLoss: own.filter((round) => round.incomplete.length > 0).length,
      spawnFailures: own.reduce((total, round) => total + round.spawnFailures, 0),
    }]
  })
}

/**
 * Ambiente do app medido. A casa é uma pasta temporária e o PATH perde as
 * entradas da pessoa: a rodada de instalação tem o que instalar e nunca
 * atualiza as CLIs de quem roda.
 */
function measurementEnv({ temp, flagFile, install, baseEnv = process.env, home = os.homedir(), nodeDir = path.dirname(process.execPath) }) {
  const pathKey = Object.keys(baseEnv).find((key) => key.toLowerCase() === 'path') ?? 'Path'
  const normal = (entry) => path.resolve(entry).toLowerCase()
  const inHome = (entry) => normal(entry).startsWith(`${normal(home)}${path.sep}`)
  const hook = path.join(__dirname, 'pty-output-loss-load.cjs').replace(/\\/g, '/')
  return {
    [pathKey]: (baseEnv[pathKey] ?? '').split(path.delimiter)
      .filter((entry) => entry && (normal(entry) === normal(nodeDir) || !inHome(entry)))
      .join(path.delimiter),
    USERPROFILE: temp,
    HOME: temp,
    APPDATA: path.join(temp, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(temp, 'AppData', 'Local'),
    NODE_OPTIONS: `--require "${hook}"`,
    FELIXO_MEDICAO_CARGA: flagFile,
    FELIXO_AUTO_INSTALL_CLIS: install ? '1' : '0',
    FELIXO_DEVTOOLS_MOCK_PTY: '0',
    FELIXO_DEVTOOLS_HEADLESS: '1',
  }
}

/** Como na bancada: a primeira metade emite aos poucos, a segunda de uma vez. */
function writeEmitters(dir, { sessions, lines }) {
  return Array.from({ length: sessions }, (_, index) => {
    const active = index < Math.ceil(sessions / 2)
    const code = buildEmitterCode({
      lines,
      burst: active ? 32 : lines,
      intervalMs: active ? 4 : 0,
      holdMs: 5_000,
      sessionIndex: index,
      lineWidth: 120,
      longPromptChars: 4_096,
      longEvery: 2_000,
    })
    const file = path.join(dir, `emissor-${index}.js`)
    // A primeira linha prova quantos núcleos o processo do terminal enxergou.
    fs.writeFileSync(file, `process.stdout.write('cpus=' + require('node:os').availableParallelism() + '\\n')\n${code}`)
    return file
  })
}

/** Roda dentro do renderer (serializada pelo Playwright): só usa o que recebe. */
async function roundInPage({ round, files, cwd, quietMs, timeoutMs, settleMs }) {
  const api = window.felixo.pty
  const ids = files.map((_, index) => `perda-${round}-${index}`)
  const chunks = new Map(ids.map((id) => [id, []]))
  const exited = new Set()
  let lastDataAt = Date.now()
  const offData = api.onData(({ sessionId, data }) => {
    if (!chunks.has(sessionId)) return
    chunks.get(sessionId).push(data)
    lastDataAt = Date.now()
  })
  const offExit = api.onExit(({ sessionId }) => {
    if (chunks.has(sessionId)) exited.add(sessionId)
  })
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const startedAt = Date.now()
  const spawned = await Promise.all(ids.map((sessionId, index) =>
    api.spawn({ sessionId, command: 'node', args: [files[index]], cwd, cols: 120, rows: 32 })))
  while (exited.size < ids.length && Date.now() - lastDataAt < quietMs && Date.now() - startedAt < timeoutMs) {
    await sleep(200)
  }
  await sleep(settleMs)
  await Promise.all(ids.map((sessionId) => api.kill({ sessionId })))
  await sleep(1_000)
  offData()
  offExit()
  return {
    ms: Date.now() - startedAt,
    sessions: ids.map((sessionId, index) => ({
      spawned: spawned[index]?.ok === true,
      message: spawned[index]?.message,
      exited: exited.has(sessionId),
      output: chunks.get(sessionId).join(''),
    })),
  }
}

async function waitFor(check, timeoutMs, pollMs = 1_000) {
  const deadline = Date.now() + timeoutMs
  while (!(await check())) {
    if (Date.now() > deadline) return false
    await new Promise((resolve) => setTimeout(resolve, pollMs))
  }
  return true
}

async function run(options) {
  if (process.platform !== 'win32') throw new Error('A medição é do ConPTY: rode no Windows.')
  if (options.cpus) {
    // Os filhos herdam a afinidade: Electron, terminais e carga ficam nos mesmos núcleos.
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${2 ** options.cpus - 1}`])
  }
  // Variáveis de um Felixo em volta (quem roda pode estar num terminal dele) apontariam para o perfil real.
  for (const key of Object.keys(process.env)) {
    if (key.startsWith('FELIXO_')) delete process.env[key]
  }
  const appDir = path.join(__dirname, '..')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-pty-loss-'))
  fs.mkdirSync(path.join(temp, 'AppData', 'Roaming'), { recursive: true })
  fs.mkdirSync(path.join(temp, 'AppData', 'Local'), { recursive: true })
  const flagFile = path.join(temp, 'carga')
  const files = writeEmitters(temp, options)
  const report = {
    startedAt: new Date().toISOString(),
    host: { release: os.release(), logicalCpus: os.cpus().length, totalMemGiB: Number((os.totalmem() / 1024 ** 3).toFixed(1)) },
    options,
    summary: [],
    rounds: [],
  }
  const install = options.conditions.includes('instalacao')
  let app
  let browser
  let page
  const open = async () => {
    app = await ui.launchApp({ appDir, gpu: 'padrao', launchTimeoutMs: LAUNCH_TIMEOUT_MS, env: measurementEnv({ temp, flagFile, install }) })
    app.exit = new Promise((resolve) => app.child.once('exit', (code, signal) => resolve(code ?? signal)))
    const { chromium } = require('playwright-core')
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${app.port}`)
    page = await ui.findAppPage(browser, LAUNCH_TIMEOUT_MS)
    await ui.waitHydrated(page, [], LAUNCH_TIMEOUT_MS)
  }
  const close = async () => {
    await browser?.close().catch(() => {})
    if (app) ui.stopApp(app)
  }
  try {
    await open()
    const installState = () => page.evaluate(async () => (await window.felixo.cliSetup.getStatus()).status.state)
    const processesCreated = () => (fs.existsSync(`${flagFile}.processos`) ? Number(fs.readFileSync(`${flagFile}.processos`, 'utf8')) : 0)

    const record = (round) => {
      report.rounds.push(round)
      report.summary = summarize(report.rounds)
      if (options.out) fs.writeFileSync(options.out, JSON.stringify(report, null, 2))
    }

    const measure = async (condition) => {
      const enoughMemory = await waitFor(() => os.freemem() >= options.minFreeMiB * 1024 ** 2, 5 * 60_000, 5_000)
      if (!enoughMemory) throw new Error(`Menos de ${options.minFreeMiB} MiB livres por 5 minutos: medição interrompida.`)
      if (condition === 'processos') fs.writeFileSync(flagFile, '')
      const before = processesCreated()
      const stateBefore = condition === 'instalacao' ? await installState() : undefined
      const number = report.rounds.length
      let result
      try {
        result = await page.evaluate(roundInPage, { round: number, files, cwd: temp, quietMs: QUIET_MS, timeoutMs: ROUND_TIMEOUT_MS, settleMs: SETTLE_MS })
      } catch (error) {
        // O app pode cair no meio da rodada: isso é resultado, conta e reabre.
        const exitCode = await Promise.race([app.exit, new Promise((resolve) => setTimeout(resolve, 10_000))])
        if (exitCode === undefined) throw error
        record({ condition, crashed: true, exitCode, sessions: 0, spawnFailures: 0, incomplete: [] })
        console.log(`[pty-loss] ${number} ${condition}: O APP CAIU (código ${exitCode} = 0x${(Number(exitCode) >>> 0).toString(16)})`)
        if (report.rounds.filter((round) => round.crashed).length > options.rounds) throw new Error('O app caiu vezes demais: medição interrompida.')
        await close()
        // O contador da carga recomeça com o processo novo.
        if (fs.existsSync(`${flagFile}.processos`)) fs.unlinkSync(`${flagFile}.processos`)
        await open()
        return false
      } finally {
        if (condition === 'processos') {
          fs.unlinkSync(flagFile)
          // A última leva ainda está no ar: não pode vazar para a rodada seguinte.
          await new Promise((resolve) => setTimeout(resolve, SETTLE_MS))
        }
      }
      const sessions = result.sessions.map((session, index) => ({
        session: index,
        spawned: session.spawned,
        message: session.message,
        exited: session.exited,
        lines: countReceivedLines(session.output, index),
        bytes: Buffer.byteLength(session.output),
      }))
      const round = {
        condition,
        ms: result.ms,
        sessions: sessions.length,
        spawnFailures: sessions.filter((session) => !session.spawned).length,
        incomplete: sessions.filter((session) => session.spawned && session.lines < options.lines),
        processesCreated: processesCreated() - before,
        installState: stateBefore && [stateBefore, await installState()],
        cpusSeen: Number(/cpus=(\d+)/.exec(stripAnsi(result.sessions[0].output))?.[1]) || null,
        freeMiB: Math.round(os.freemem() / 1024 ** 2),
      }
      record(round)
      console.log(`[pty-loss] ${number} ${condition}: ${round.incomplete.length} incompleta(s), ${round.spawnFailures} sem abrir, ${round.ms} ms, ` +
        `cpus=${round.cpusSeen}, processos=${round.processesCreated}, livre=${round.freeMiB} MiB${round.installState ? `, instalação=${round.installState.join('>')}` : ''}`)
      for (const session of round.incomplete) {
        console.log(`[pty-loss]   sessão ${session.session}: ${session.lines}/${options.lines} linhas, ${session.bytes} bytes, ${session.exited ? 'saiu' : 'viva'}`)
      }
      const failure = sessions.find((session) => !session.spawned)
      if (failure) console.log(`[pty-loss]   sessão ${failure.session} não abriu: ${failure.message}`)
      return true
    }

    if (install) {
      for (let done = 0; done < options.rounds;) {
        if (!INSTALLING.includes(await installState())) {
          // Sem o que já foi instalado (no perfil temporário), a rodada seguinte instala de novo.
          removeTreeSync(path.join(app.userData, 'clis'))
          await page.evaluate(() => { void window.felixo.cliSetup.retry() })
        }
        if (!(await waitFor(async () => (await installState()) === 'installing', 3 * 60_000, 500))) {
          throw new Error(`A instalação das CLIs não começou (estado: ${await installState()}).`)
        }
        if (await measure('instalacao')) done += 1
      }
      await waitFor(async () => !INSTALLING.includes(await installState()), 10 * 60_000)
    }
    // Alternadas, para a deriva da máquina pesar igual nas duas.
    for (let index = 0; index < options.rounds; index += 1) {
      for (const condition of options.conditions.filter((item) => item !== 'instalacao')) {
        // Vale a rodada que mediu: a que derrubou o app é contada e repetida.
        while (!(await measure(condition)));
      }
    }
  } finally {
    await close()
    try {
      removeTreeSync(temp)
    } catch (error) {
      console.warn(`[pty-loss] pasta temporária não removida (${error.code ?? error.message}): ${temp}`)
    }
  }
  console.table(report.summary)
  return report
}

if (require.main === module) {
  Promise.resolve()
    .then(() => run(readOptions(process.argv.slice(2))))
    .catch((error) => {
      console.error(`[pty-loss] ${error.stack ?? error.message}`)
      process.exitCode = 1
    })
}

module.exports = { countReceivedLines, measurementEnv, readOptions, summarize }
