'use strict'

/**
 * Sessão longa real do Canvas com captura de heap snapshot DevTools —
 * a lacuna deixada pela task principal de performance (que mediu terminal/PTY
 * com performance.memory, mas não abriu o app de verdade com webviews e
 * observou snapshots DevTools reais). Ver task Notion "Performance — capturar
 * snapshots de heap do Canvas real em sessão longa no Linux".
 *
 * SEMPRE usa perfil descartável (nunca --real-profile) e NUNCA roda contra o
 * canvas de produção; o próprio "Limpar canvas" faz parte do roteiro, então
 * rodar aqui contra dados reais destruiria trabalho do usuário.
 *
 * Roteiro: baseline → fixture criada → carga estabilizada (cada terminal já
 * recebeu uma rajada) → estado degradado (fim da duração) → depois de remover
 * terminais/webviews → depois de "Limpar canvas". Em cada checkpoint, um
 * .heapsnapshot, as métricas CDP e o RSS da árvore de processos (`ps` no
 * Linux; `Win32_Process` pelo PowerShell no Windows); entre eles, uma amostra
 * por rajada em `samples.jsonl`, de onde sai a tendência por hora.
 *
 * A sessão inteira usa UMA conexão CDP. Cada conexão do Playwright cria no
 * renderer um mundo isolado (um contexto V8 completo) que só some quando a
 * página navega: um comando `felixo devtools` por ação, como o roteiro fazia
 * até 30/12/2026, somava quatro contextos por minuto ao heap que ele media.
 *
 * `--packaged=<executável>` mede o app como a pessoa o recebe. Pela fonte (sem
 * ele), o React de desenvolvimento grava um `PerformanceMeasure` por
 * componente renderizado e nunca os apaga: o heap cresce sem o app reter nada.
 */

const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const http = require('node:http')
const { execFileSync } = require('node:child_process')
const devtools = require('../electron/cli/felixo-devtools.cjs')
const { collectDescendantPids, fixtureWebpageHtml, parsePsOutput, summarizeRss } = require('./canvas-heap-session-fixtures.cjs')
const heapAnalysis = require('./heap-snapshot-analysis.cjs')

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function parseArgs(argv) {
  const options = { terminals: 6, webviews: 2, durationMinutes: 30, sampleIntervalMs: 60_000, outDir: null, packaged: '' }
  for (const arg of argv) {
    const [key, value] = arg.split('=')
    if (key === '--terminals') options.terminals = Number(value)
    else if (key === '--webviews') options.webviews = Number(value)
    else if (key === '--duration-minutes') options.durationMinutes = Number(value)
    else if (key === '--sample-interval-ms') options.sampleIntervalMs = Number(value)
    else if (key === '--out-dir') options.outDir = value
    else if (key === '--packaged') options.packaged = value
    else if (key !== undefined) throw new Error(`Opção desconhecida: ${arg}`)
  }
  if (!options.outDir) throw new Error('--out-dir é obrigatório.')
  if (!Number.isInteger(options.terminals) || options.terminals < 0) throw new Error('--terminals inválido.')
  if (!Number.isInteger(options.webviews) || options.webviews < 0) throw new Error('--webviews inválido.')
  if (!Number.isFinite(options.durationMinutes) || options.durationMinutes < 0) throw new Error('--duration-minutes inválido.')
  return options
}

/** Serve a mesma fixture autocontida em qualquer rota — uma webview por índice de URL (`/webview-0`, `/webview-1`...). */
function startFixtureServer() {
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const label = (req.url ?? '/').replace(/[^a-z0-9-]/gi, '') || 'raiz'
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end(fixtureWebpageHtml(`fixture-${label}`))
    })
    server.listen(0, '127.0.0.1', () => resolve({ server, port: server.address().port }))
  })
}

// Sem `ps` no Windows: a mesma tabela (pid, ppid, working set em KiB, nome) pelo CIM, no formato que `parsePsOutput` lê.
const WINDOWS_PROCESS_TABLE_COMMAND =
  "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, [math]::Round($_.WorkingSetSize / 1024), $_.Name }"

/** Tabela de processos para somar o RSS da árvore do Electron (renderers, GPU, utility e os shells dos PTYs). */
function readProcessTable(deps = {}) {
  const exec = deps.execFileSync ?? execFileSync
  const options = { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, windowsHide: true }
  const output = (deps.platform ?? process.platform) === 'win32'
    ? exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', WINDOWS_PROCESS_TABLE_COMMAND], options)
    : exec('ps', ['-eo', 'pid,ppid,rss,comm', '--no-headers'], options)
  return parsePsOutput(output)
}

/** Heap (depois de uma coleta forçada), nós e listeners do renderer, mais o RSS da árvore de processos. */
async function measure(session, { mainPid, deps }) {
  await session.send('HeapProfiler.collectGarbage')
  const { metrics } = await session.send('Performance.getMetrics')
  const processes = readProcessTable(deps)
  return {
    at: new Date().toISOString(),
    metrics: devtools.metricsListToObject(metrics),
    rss: summarizeRss(processes, collectDescendantPids(mainPid, processes)),
  }
}

async function captureCheckpoint(name, { outDir, page, session, mainPid, deps = {} }) {
  const heapFile = path.join(outDir, 'snapshots', `${name}.heapsnapshot`)
  await devtools.captureHeapSnapshot(page, heapFile)
  const checkpoint = { name, heapFile, ...(await measure(session, { mainPid, deps })) }
  const { metrics, rss } = checkpoint
  fs.mkdirSync(path.join(outDir, 'checkpoints'), { recursive: true })
  fs.writeFileSync(path.join(outDir, 'checkpoints', `${name}.json`), `${JSON.stringify(checkpoint, null, 2)}\n`)
  process.stdout.write(`[checkpoint] ${name}: heap ${(metrics.JSHeapUsedSize / 1024 / 1024).toFixed(1)} MiB · nós DOM ${metrics.Nodes} · listeners ${metrics.JSEventListeners} · RSS total ${rss.totalMiB} MiB (${rss.processCount} processos)\n`)
  return checkpoint
}

/** Ids gravados no canvas: com a virtualização, o DOM só tem os blocos à vista. */
async function listNodeIds(page, prefixes) {
  const ids = await page.evaluate(async () => (await window.felixo.canvas.list()).nodes.map((node) => node.id))
  return ids.filter((id) => prefixes.some((prefix) => id.startsWith(prefix)))
}

async function waitForNodeCount(page, prefixes, expected) {
  const deadline = Date.now() + 30_000
  let ids = await listNodeIds(page, prefixes)
  while (ids.length !== expected && Date.now() < deadline) {
    await sleep(250)
    ids = await listNodeIds(page, prefixes)
  }
  if (ids.length !== expected) throw new Error(`Esperava ${expected} bloco(s) ${prefixes.join('/')} no canvas e há ${ids.length}.`)
  return ids
}

/**
 * Força "Nenhum (shell)" antes de cada terminal: nunca uma CLI real, para não
 * acender uma sessão de agente de verdade só para gerar carga de fixture.
 */
async function createTerminals(page, count) {
  for (let index = 0; index < count; index += 1) {
    await page.locator('[aria-label="Configurar novo agente"]').first().click()
    await page.locator('[aria-label="Agente"]').first().click()
    await sleep(150)
    await page.getByText('Nenhum (shell)', { exact: true }).first().click()
    await page.getByText('Abrir agente', { exact: true }).first().click()
    await waitForNodeCount(page, ['terminal-'], index + 1)
  }
}

async function createWebviews(page, count, port) {
  for (let index = 0; index < count; index += 1) {
    await page.getByRole('button', { name: 'Página Web' }).first().click()
    await page.locator('input[aria-label="Endereço do site"]').fill(`http://127.0.0.1:${port}/webview-${index}`)
    await page.keyboard.press('Enter')
    await waitForNodeCount(page, ['webpage-'], index + 1)
  }
}

async function createMiscNodes(page) {
  for (const label of ['Novo bloco', 'Grupo']) {
    await page.getByText(label, { exact: true }).first().click()
    await sleep(150)
    await page.keyboard.press('Enter')
    await sleep(300)
  }
}

/** Todos os blocos à vista (e montados): sem isso a contagem de nós segue a virtualização, não a carga. */
async function fitView(page) {
  await page.getByRole('button', { name: 'Enquadrar', exact: true }).first().click()
  await sleep(1000)
}

const activityCommand = () => `echo sessao-longa-heap-${Date.now()}`

/** Uma linha a mais que o maior histórico visual do xterm (`TERMINAL_SCROLLBACK`, 20 mil). */
const FILL_LINES = 20_001

/**
 * Enche a tela e o histórico de cada terminal, como num canvas usado há horas.
 * Com eles vazios, cada `echo` da carga acrescenta linhas (DOM e buffer) que o
 * app deve mesmo guardar, e isso se confunde com retenção. A tela termina com o
 * próprio `echo` da carga: uma linha com o prompt colorido tem mais nós que uma
 * linha de número, e trocar uma pela outra também pareceria crescimento.
 */
async function fillTerminals(page, terminalIds) {
  const write = (id, data) => page.evaluate((input) => window.felixo.pty.write(input), { sessionId: `canvas:${id}`, data })
  for (const id of terminalIds) {
    await write(id, `seq ${FILL_LINES}\r`)
    await page.locator(`.react-flow__node[data-id="${id}"]`, { hasText: String(FILL_LINES - 1) }).waitFor({ timeout: 60_000 })
    await write(id, `${activityCommand()}\r`.repeat(40))
  }
}

/**
 * Digita um texto benigno num terminal, pela gaveta lateral, e fecha a gaveta:
 * só com ela fechada a cada rajada um DOM que cresce é retenção do ciclo
 * abrir/fechar, e não "ninguém fechou ainda".
 */
async function simulateActivityBurst(page, terminalId) {
  const drawer = page.locator('[data-canvas-terminal-drawer]')
  await page.locator(`[data-terminal-expand-trigger="${terminalId}"]`).first().dispatchEvent('click')
  await drawer.waitFor({ state: 'visible' })
  await drawer.locator('.xterm-helper-textarea').first().focus()
  await page.keyboard.type(activityCommand())
  await page.keyboard.press('Enter')
  await sleep(200)
  await drawer.locator('[aria-label="Fechar terminal"]').first().click()
  await drawer.waitFor({ state: 'hidden' })
}

/** Remove um a um pelo botão do bloco; quem abre a sessão aceita a confirmação de terminal vivo. */
async function removeAllTerminalAndWebviewNodes(page) {
  await fitView(page)
  const ids = await listNodeIds(page, ['terminal-', 'webpage-'])
  for (const id of ids) {
    await page.locator(`.react-flow__node[data-id="${id}"] button[aria-label="Remover nó"]`).first().dispatchEvent('click')
  }
  await waitForNodeCount(page, ['terminal-', 'webpage-'], 0)
  return ids
}

/** Aciona "Limpar" e confirma no diálogo. */
async function clearCanvasWithConfirm(page) {
  await page.getByText('Limpar', { exact: true }).first().click()
  await page.getByRole('button', { name: 'Limpar canvas', exact: true }).click()
  await waitForNodeCount(page, [''], 0)
}

/** Reta de mínimos quadrados sobre as amostras: valor ajustado no começo, no fim e variação por hora (absoluta e em %). */
function trend(samples, pick) {
  const start = Date.parse(samples[0]?.at)
  const points = samples.map((sample) => [(Date.parse(sample.at) - start) / 3_600_000, pick(sample)])
  const mean = (index) => points.reduce((sum, point) => sum + point[index], 0) / points.length
  const [meanX, meanY] = [mean(0), mean(1)]
  const spread = points.reduce((sum, [x]) => sum + (x - meanX) ** 2, 0)
  if (!(spread > 0)) return null
  const perHour = points.reduce((sum, [x, y]) => sum + (x - meanX) * (y - meanY), 0) / spread
  const first = meanY - perHour * meanX
  return { first, last: first + perHour * points.at(-1)[0], perHour, percentPerHour: (perHour / first) * 100 }
}

const MEASURES = [
  ['Heap JS (MiB)', (sample) => sample.metrics.JSHeapUsedSize / 1024 / 1024, 1],
  ['Nós DOM', (sample) => sample.metrics.Nodes, 0],
  ['Listeners', (sample) => sample.metrics.JSEventListeners, 0],
  ['Contextos V8', (sample) => sample.metrics.V8PerContextDatas, 0],
  ['RSS da árvore (MiB)', (sample) => sample.rss.totalMiB, 0],
  ['Processos', (sample) => sample.rss.processCount, 0],
]

/** Checkpoints lado a lado e a tendência na carga estabilizada, em Markdown. */
function formatSummary(checkpoints, trends) {
  const lines = [
    `| Checkpoint | ${MEASURES.map(([label]) => label).join(' | ')} |`,
    `| --- |${' ---: |'.repeat(MEASURES.length)}`,
    ...checkpoints.map((checkpoint) => `| ${checkpoint.name} | ${MEASURES.map(([, pick, digits]) => pick(checkpoint).toFixed(digits)).join(' | ')} |`),
  ]
  if (trends) {
    lines.push('', '| Carga estabilizada | começo | fim | por hora | % por hora |', '| --- | ---: | ---: | ---: | ---: |')
    for (const [label, , digits] of MEASURES) {
      const value = trends[label]
      if (value) lines.push(`| ${label} | ${value.first.toFixed(digits)} | ${value.last.toFixed(digits)} | ${value.perHour.toFixed(2)} | ${value.percentPerHour.toFixed(1)}% |`)
    }
  }
  return lines.join('\n')
}

async function runLongSession(options, deps = {}) {
  fs.mkdirSync(options.outDir, { recursive: true })
  const driver = deps.devtools ?? devtools
  const { server, port } = await startFixtureServer()
  const report = { options, startedAt: new Date().toISOString(), checkpoints: [], failedBursts: [] }
  const samples = []
  let browser
  try {
    const launchResult = await driver.executarDevtools(
      ['launch', ...(options.packaged ? ['--packaged', options.packaged] : [])],
      { env: { FELIXO_AUTO_INSTALL_CLIS: '0', FELIXO_DISABLE_AUTO_UPDATE: '1' } },
    )
    if (launchResult.codigo !== 0) throw new Error(`Falha ao abrir a sessão DevTools: ${launchResult.erro}`)
    const state = driver.readState({})
    const connection = await driver.connect(state, {})
    browser = connection.browser
    const { page } = connection
    page.on('dialog', (dialog) => void dialog.accept())
    const session = await page.context().newCDPSession(page)
    await session.send('Performance.enable')
    const context = { outDir: options.outDir, page, session, mainPid: state.pid, deps }
    const checkpoint = async (name) => report.checkpoints.push(await captureCheckpoint(name, context))

    await page.locator('.react-flow').first().waitFor({ state: 'visible' })
    await sleep(2000)
    await checkpoint('01-baseline')

    await createTerminals(page, options.terminals)
    await createWebviews(page, options.webviews, port)
    await createMiscNodes(page)
    await fitView(page)
    const terminalIds = await listNodeIds(page, ['terminal-'])
    await fillTerminals(page, terminalIds)
    await sleep(2000)
    await checkpoint('02-fixture-criada')

    const deadline = Date.now() + options.durationMinutes * 60_000
    const plannedBursts = Math.floor((options.durationMinutes * 60_000) / options.sampleIntervalMs)
    const stableAfter = Math.min(options.terminals, Math.floor(plannedBursts / 3))
    let burstCount = 0
    let stableFrom = 0
    while (Date.now() < deadline) {
      await sleep(Math.min(options.sampleIntervalMs, deadline - Date.now()))
      if (terminalIds.length > 0) {
        try {
          await simulateActivityBurst(page, terminalIds[burstCount % terminalIds.length])
        } catch (error) {
          report.failedBursts.push({ at: new Date().toISOString(), message: error.message })
          await page.keyboard.press('Escape').catch(() => {})
        }
        burstCount += 1
      }
      await sleep(1000)
      const sample = await measure(session, context)
      samples.push(sample)
      fs.appendFileSync(path.join(options.outDir, 'samples.jsonl'), `${JSON.stringify(sample)}\n`)
      if (stableFrom === 0 && samples.length === stableAfter) {
        await checkpoint('03-carga-estabilizada')
        stableFrom = samples.length
      }
    }
    report.activityBursts = burstCount
    const stable = samples.slice(stableFrom)
    report.trends = Object.fromEntries(MEASURES.map(([label, pick]) => [label, trend(stable, pick)]))

    await checkpoint('04-estado-degradado')

    report.removedNodeIds = await removeAllTerminalAndWebviewNodes(page)
    await sleep(2000)
    await checkpoint('05-apos-remocao')

    await clearCanvasWithConfirm(page)
    await sleep(2000)
    await checkpoint('06-apos-limpar-canvas')
  } finally {
    await browser?.close().catch(() => {})
    await driver.executarDevtools(['quit'])
    server.close()
  }

  report.finishedAt = new Date().toISOString()

  const summaries = report.checkpoints.map((checkpoint) => ({ name: checkpoint.name, summary: heapAnalysis.loadAndSummarize(checkpoint.heapFile) }))
  const diffs = []
  for (let index = 1; index < summaries.length; index += 1) {
    diffs.push({
      from: summaries[index - 1].name,
      to: summaries[index].name,
      diff: heapAnalysis.diffSummaries(summaries[index - 1].summary, summaries[index].summary),
    })
  }
  report.diffs = diffs
  fs.writeFileSync(path.join(options.outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)

  const markdown = ['# Sessão longa de heap do Canvas real', '', `Opções: ${JSON.stringify(options)}`, `Rajadas: ${report.activityBursts} (${report.failedBursts.length} com falha)`, '', formatSummary(report.checkpoints, report.trends), '']
  for (const { from, to, diff } of diffs) {
    markdown.push(heapAnalysis.formatDiff(diff, from, to, 512 * 1024), '')
  }
  fs.writeFileSync(path.join(options.outDir, 'report.md'), `${markdown.join('\n')}\n`)

  return report
}

async function main(argv) {
  const options = parseArgs(argv)
  const report = await runLongSession(options)
  process.stdout.write(`\nRelatório: ${path.join(options.outDir, 'report.md')}\n`)
  return report
}

module.exports = { formatSummary, parseArgs, readProcessTable, runLongSession, startFixtureServer, trend }

if (require.main === module) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.stack || error.message}\n`)
    process.exitCode = 1
  })
}
