'use strict'

/**
 * Confere, no Claude Code instalado, o que o app precisa dele no terminal: os modos de tela e de
 * mouse (com e sem o Modo clássico), as teclas e a roda que a barra de rolagem manda e o que ela lê
 * na tela (`terminal-agent-scrollbar.ts`). O Claude se atualiza sozinho: sem isto, uma mudança dele
 * só aparece quando alguém reclama.
 *
 * Sem login nem rede: token falso, pastas temporárias e um servidor local que responde 404. A
 * conversa é enchida pelo modo `!`, que roda o comando na própria máquina.
 *
 * Uso: node scripts/claude-terminal-modes.cjs
 * Devolve JSON no stdout. Sai com 0 se está tudo no lugar, 2 se uma dessas dependências mudou e 1 se
 * não deu para medir (o Claude não chegou à conversa).
 */

const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const ts = require('typescript')
const { createScreen } = require('./record-terminal-fixture.cjs')
const { cleanEnv, cliVersion, launchPlan, spawnSpec } = require('./record-limit-banner.cjs')
const { createNodePtySpawn } = require('../electron/services/node-pty-windows-kill.cjs')
const { ensureNodePtySpawnHelperExecutable } = require('../electron/services/pty-native-assets.cjs')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')

const SCROLLBAR = path.join(__dirname, '../src/features/canvas/terminal/terminal-agent-scrollbar.ts')
const COLS = 110
const ROWS = 36
const BLOCKS = 3
const LINES_PER_BLOCK = 100
const LAST_LINE = BLOCKS * LINES_PER_BLOCK
const MARKER = 'felixo linha'

/** O módulo da barra como o app o usa: as mesmas teclas e a mesma leitura da tela. */
function loadScrollbar() {
  const { outputText } = ts.transpileModule(fs.readFileSync(SCROLLBAR, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  })
  const exports = {}
  // O único import do módulo (a marca do provedor) só serve a `scrollsOwnConversation`, que não é usada aqui.
  new Function('exports', 'require', outputText)(exports, () => ({}))
  return exports
}

/** Os modos privados (`ESC[?…h` liga, `ESC[?…l` desliga) que ficaram ligados ao fim da saída. */
function privateModes(output) {
  const on = new Set()
  for (const [, list, action] of output.matchAll(/\u001b\[\?([\d;]+)([hl])/g)) {
    for (const mode of list.split(';')) {
      if (action === 'h') on.add(mode)
      else on.delete(mode)
    }
  }
  return [...on].sort((a, b) => a - b)
}

/** A primeira e a última linha da conversa de teste que estão na tela (0: nenhuma). */
function markers(viewport) {
  const lines = [...viewport.matchAll(new RegExp(`${MARKER} (\\d+)`, 'g'))].map((match) => Number(match[1]))
  return lines.length > 0 ? { firstLine: Math.min(...lines), lastLine: Math.max(...lines) } : { firstLine: 0, lastLine: 0 }
}

/** Os gestos da barra, na ordem: para onde a tela tem de ir e o que o app tem de ler nela. */
function scrollSteps({ AGENT_SCROLL_INPUT, wheelInput }) {
  return [
    { name: 'Antes dos gestos', input: '', at: 'end', expected: 'end' },
    { name: 'PageUp', input: AGENT_SCROLL_INPUT.pageUp, at: 'above', expected: 'middle' },
    { name: 'PageDown', input: AGENT_SCROLL_INPUT.pageDown, at: 'end', expected: 'end' },
    { name: 'Roda para cima', input: wheelInput(-5, 25, 8), at: 'above', expected: 'middle' },
    { name: 'Roda para baixo', input: wheelInput(5, 25, 8), at: 'end', expected: 'end' },
    { name: 'Ctrl+Home', input: AGENT_SCROLL_INPUT.start, at: 'above', expected: 'start' },
    { name: 'Ctrl+End', input: AGENT_SCROLL_INPUT.end, at: 'end', expected: 'end' },
  ]
}

/**
 * A tela do passo chegou onde devia? Pela primeira linha visível: a roda sobe poucas linhas, e a
 * última pode continuar na tela.
 */
function reached({ at, firstLine }, bottom) {
  return at === 'end' ? firstLine === bottom : firstLine > 0 && firstLine < bottom
}

/** O que mudou no Claude, em frases para quem vai consertar. Lista vazia: tudo no lugar. */
function findFailures({ modes, scroll }) {
  const failures = []
  // 1006: a roda que a barra manda vai no formato SGR.
  for (const mode of ['1049', '1000', '1006']) {
    if (!modes.default.includes(mode)) {
      failures.push(`Sem CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN o Claude não liga mais ?${mode}; a barra de rolagem depende dele.`)
    }
  }
  for (const mode of ['1049', '1000', '1002', '1003']) {
    if (modes.classic.includes(mode)) {
      failures.push(`Com CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1 o Claude passou a ligar ?${mode}; o Modo clássico depende do contrário.`)
    }
  }
  const bottom = scroll[0]?.firstLine
  for (const step of scroll) {
    const { name, at, expected, firstLine, position } = step
    if (!reached(step, bottom)) {
      const goal = at === 'end' ? 'no fim' : 'acima do fim'
      failures.push(`${name}: a tela devia estar ${goal} e começa na linha ${firstLine} (no fim, na ${bottom}); o gesto deixou de rolar.`)
    } else if (position !== expected) {
      failures.push(
        `${name}: a tela rolou, mas o app leu "${position}" em vez de "${expected}"; mudou o aviso "Jump to bottom" ou o cabeçalho "Claude Code v".`,
      )
    }
  }
  return failures
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() > deadline) return false
    await sleep(100)
  }
  return true
}

/**
 * Abre o Claude, enche a conversa e devolve os modos ligados; fora do Modo clássico, faz também os
 * gestos. Lança se a conversa não aparecer: sem ela, "não ligou o mouse" seria a tela de abertura.
 */
async function measure({ classic, baseUrl, scrollbar, spawnPty }) {
  // Caminho longo (`realpath.native`): é o que a CLI compara com a pasta confiada no `.claude.json`.
  const tmp = fs.realpathSync.native(os.tmpdir())
  const home = apagarAoSair(fs.mkdtempSync(path.join(tmp, 'felixo-modos-home-')))
  const workdir = apagarAoSair(fs.mkdtempSync(path.join(tmp, 'felixo-modos-pasta-')))
  fs.writeFileSync(
    path.join(workdir, 'linhas.js'),
    `for (let i = 0; i < ${LINES_PER_BLOCK}; i++) console.log('${MARKER} ' + (Number(process.argv[2]) + i))\n`,
  )
  const plan = launchPlan('claude', { baseUrl, home, workdir })
  const env = cleanEnv({ ...plan.env, HOME: home, USERPROFILE: home })
  if (classic) env.CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN = '1'
  const spec = spawnSpec(plan.command, [])
  const screen = createScreen(COLS, ROWS)
  let output = ''
  let lastData = Date.now()
  let exited = false

  const child = spawnPty(spec.file, spec.args, { name: 'xterm-256color', cols: COLS, rows: ROWS, cwd: workdir, env })
  child.onData((data) => {
    output += data
    lastData = Date.now()
    void screen.write(data)
  })
  child.onExit(() => {
    exited = true
  })
  // Respostas do terminal às perguntas da CLI: sem elas a TUI espera para sempre.
  screen.terminal.onData((data) => {
    if (!exited) child.write(data)
  })
  // A tela parou de mudar (ou o prazo acabou, se houver animação).
  const settle = (quietMs, timeoutMs) => waitFor(() => output !== '' && Date.now() - lastData >= quietMs, timeoutMs)

  try {
    // O cabeçalho diz que a TUI já está de pé. Se ele mudar, segue assim mesmo: quem decide é a conversa.
    await waitFor(() => /Claude Code v\d/.test(screen.viewport()), 30_000)
    await settle(2_000, 30_000)
    for (let block = 0; block < BLOCKS; block += 1) {
      const first = block * LINES_PER_BLOCK + 1
      const last = first + LINES_PER_BLOCK - 1
      // O `!` sozinho troca a linha de entrada para o modo de comando antes do texto chegar.
      for (const input of ['!', `node linhas.js ${first}`, '\r']) {
        const before = output.length
        child.write(input)
        await waitFor(() => output.length > before, 5_000)
        await sleep(300)
      }
      if (!(await waitFor(() => markers(screen.viewport()).lastLine === last, 60_000))) {
        throw new Error(
          `O Claude não chegou à conversa${classic ? ' no Modo clássico' : ''} (parou na abertura ou o modo "!" mudou). Tela:\n${screen.viewport()}`,
        )
      }
      await settle(1_000, 10_000)
    }

    const scroll = []
    // Antes do primeiro gesto a tela tem de estar quieta: é dela que sai a linha do fim.
    await settle(2_000, 10_000)
    for (const { input, ...step } of classic ? [] : scrollSteps(scrollbar)) {
      const read = () => {
        const viewport = screen.viewport()
        return { ...step, ...markers(viewport), position: scrollbar.readAgentScrollPosition(viewport) }
      }
      const bottom = scroll[0]?.firstLine ?? read().firstLine
      if (input) child.write(input)
      // Espera a tela do passo, não um prazo curto: com a máquina carregada a CLI demora a
      // redesenhar, e ler cedo mostraria o passo anterior. Se o Claude mudou, o prazo acaba.
      await waitFor(() => {
        const now = read()
        return reached(now, bottom) && now.position === step.expected
      }, 10_000)
      scroll.push(read())
    }
    return { modes: privateModes(output), scroll }
  } finally {
    if (!exited) child.kill()
    // No Windows o `kill` com sinal lança, e o primeiro já fecha o console inteiro.
    if (!(await waitFor(() => exited, 3_000)) && process.platform !== 'win32') child.kill('SIGKILL')
  }
}

async function main() {
  ensureNodePtySpawnHelperExecutable()
  const spawnPty = createNodePtySpawn(require('node-pty'))
  const scrollbar = loadScrollbar()
  const version = cliVersion('claude') ?? 'desconhecida'
  const server = http.createServer((req, res) => {
    req.resume()
    res.writeHead(404, { 'content-type': 'application/json' })
    res.end('{}')
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const baseUrl = `http://127.0.0.1:${server.address().port}`
  let report
  try {
    const normal = await measure({ classic: false, baseUrl, scrollbar, spawnPty })
    const classic = await measure({ classic: true, baseUrl, scrollbar, spawnPty })
    const modes = { default: normal.modes, classic: classic.modes }
    report = { version, platform: process.platform, modes, scroll: normal.scroll }
    report.failures = findFailures(report)
  } finally {
    server.closeAllConnections()
    server.close()
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`)
  publish(report.version, report.failures)
  return report.failures.length > 0 ? 2 : 0
}

/** No GitHub Actions: cada falha vira anotação e o resumo do job registra a versão do Claude. */
function publish(version, failures) {
  if (!process.env.GITHUB_ACTIONS) return
  for (const failure of failures) process.stderr.write(`::error title=Claude Code ${version}::${failure}\n`)
  const lines = failures.length > 0 ? failures.map((failure) => `- ${failure}`) : ['Modos, teclas e aviso no lugar.']
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Claude Code ${version} no terminal\n\n${lines.join('\n')}\n`)
  }
}

if (require.main === module) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      process.stderr.write(`${error.message}\n`)
      publish(cliVersion('claude') ?? 'desconhecida', [`Não deu para medir: ${error.message.split('\n')[0]}`])
      process.exit(1)
    },
  )
}

module.exports = { findFailures, loadScrollbar, markers, privateModes, scrollSteps }
