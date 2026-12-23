'use strict'

/**
 * Prova, no app empacotado, de "Manter os agentes vivos quando o app atualiza ou
 * trava". Um `claude` de mentira no PATH conta sem parar; o roteiro mata,
 * reabre, atualiza e sai, e confere PID, contagem, tela e o que sobrou.
 *
 *   node scripts/agentes-vivos-smoke.cjs <cenario> --app <executável> [opções]
 *
 * Cenários: `matar` (matar à força e reabrir, depois "Sair"), `orfao` (matar e
 * não voltar), `atualizar` (botão de atualizar com um servidor local), `hoje`
 * (opção desligada: retrato do caminho de sempre, para comparar antes e depois).
 *
 * `--desligada` roda o cenário sem ligar a opção: é o controle, e `matar` TEM de
 * reprovar. Opções: `--user-data <pasta>`, `--saida <pasta>`, `--feed <pasta>`
 * (instalador novo, só em `atualizar`).
 *
 * Só para máquina descartável (CI): encerra processos e usa a pasta de dados.
 */

const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { chromium } = require('playwright-core')

// Portas novas a cada abertura: no Windows o serviço herda os soquetes de depuração do app que o subiu.
let PAGE_PORT = 9333
let MAIN_PORT = 9229
let launches = 0
const FEED_PORT = 8377
const WINDOWS = process.platform === 'win32'

const scenario = process.argv[2]
const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`)
  return index > 0 ? process.argv[index + 1] : fallback
}
// O atualizador do AppImage troca o arquivo por um com o nome da versão nova.
let APP = option('app')
const ENABLE = !process.argv.includes('--desligada')
const OUTPUT = path.resolve(option('saida', 'build/prova'))
const WORK = fs.mkdtempSync(path.join(os.tmpdir(), 'agentes-vivos-'))
const USER_DATA = scenario === 'atualizar' ? null : option('user-data', path.join(WORK, 'Usuário João', 'perfil'))
const LOG = path.join(WORK, 'agente.log')
const evidence = { scenario, ligada: ENABLE, platform: process.platform, passos: [] }

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const note = (text, data) => {
  evidence.passos.push(data === undefined ? text : { [text]: data })
  console.log(data === undefined ? `• ${text}` : `• ${text}: ${JSON.stringify(data)}`)
}

async function until(what, check, ms = 60_000) {
  const deadline = Date.now() + ms
  let last
  for (;;) {
    try {
      const found = await check()
      if (found) return found
    } catch (error) {
      last = error
    }
    if (Date.now() > deadline) throw new Error(`Passou o prazo esperando ${what}${last ? `: ${last.message}` : ''}`)
    await sleep(300)
  }
}

// ---------------------------------------------------------------- o agente

/** O agente de mentira e um PATH sem o Node do sistema, como o de quem nunca instalou um. */
function prepareAgent() {
  const bin = path.join(WORK, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  fs.writeFileSync(path.join(bin, 'agente.cjs'), `
const fs = require('node:fs')
if (process.argv.includes('--version')) { console.log('2.1.0 (Claude Code)'); process.exit(0) }
// O app também abre o \`claude\` em terminais dele (consulta de uso): só o do bloco conta.
if (process.env.FELIXO_TERMINAL_ID !== 'canvas:vivo') process.exit(0)
const log = ${JSON.stringify(LOG)}
const say = (text) => { process.stdout.write(text + '\\r\\n'); fs.appendFileSync(log, text + '\\n') }
fs.writeFileSync(log + '.ambiente', JSON.stringify({ chaves: Object.keys(process.env).sort(), execPath: process.execPath }))
say('INICIO pid ' + process.pid)
let n = 0
setInterval(() => say('tick ' + (++n) + ' pid ' + process.pid), 1500)
process.stdin.on('data', (data) => fs.appendFileSync(log, 'stdin ' + JSON.stringify(String(data)) + '\\n'))
`)
  // O app acrescenta pastas conhecidas ao PATH: o atalho tira o Node do sistema na hora, para o agente rodar no do app.
  if (WINDOWS) {
    fs.writeFileSync(path.join(bin, 'claude.cmd'), '@set "PATH=%PATH:C:\\Program Files\\nodejs=%"\r\n@node "%~dp0agente.cjs" %*\r\n')
  } else {
    fs.writeFileSync(path.join(bin, 'claude'), [
      '#!/bin/sh',
      'PATH=$(printf %s "$PATH" | tr : "\\n" | while IFS= read -r d || [ -n "$d" ]; do case "$d" in (/usr/bin|/bin) echo "$d";; (*) [ -x "$d/node" ] && ! grep -q Felixo "$d/node" 2>/dev/null || echo "$d";; esac; done | paste -sd: -)',
      'exec node "$(dirname "$0")/agente.cjs" "$@"',
      '',
    ].join('\n'), { mode: 0o755 })
  }

  const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH')
  const node = WINDOWS ? 'node.exe' : 'node'
  const entries = process.env[key].split(path.delimiter)
    .filter((entry) => entry && (['/usr/bin', '/bin'].includes(entry) || !fs.existsSync(path.join(entry, node))))
  const env = { ...process.env, [key]: [bin, ...entries].join(path.delimiter) }
  delete env.ELECTRON_RUN_AS_NODE
  env.FELIXO_AUTO_INSTALL_CLIS = '0'
  // Sem Node no PATH quem responde é o atalho `node` do app, que ele só grava se a pasta já existir.
  fs.mkdirSync(path.join(USER_DATA ?? realUserData(), 'clis', 'runtime-bin'), { recursive: true })
  return env
}

/** A pasta de dados do app instalado, usada só por `atualizar` (o atualizador não roda em perfil isolado). */
function realUserData() {
  const base = WINDOWS ? process.env.APPDATA : path.join(os.homedir(), process.platform === 'darwin' ? 'Library/Application Support' : '.config')
  return path.join(base, 'felixo-ai-core')
}

const lines = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').split('\n').filter(Boolean) : [])
const ticks = () => lines().flatMap((line) => {
  const match = /^tick (\d+) pid (\d+)$/.exec(line)
  return match ? [{ n: Number(match[1]), pid: Number(match[2]) }] : []
})
const lastTick = () => ticks().at(-1)?.n ?? 0
/** O que o app digitou no agente (o bloco gravado pelo roteiro conta como vindo do disco e ganha `/resume` ao subir). */
const typed = () => lines().filter((line) => line.startsWith('stdin'))

/** Uma contagem só, sem buraco nem repetição, de um único processo que nasceu uma vez. */
function assertContinuous(pid) {
  const all = ticks()
  assert.deepEqual([...new Set(all.map((tick) => tick.pid))], [pid], 'o contador tem de ser de um processo só')
  assert.deepEqual(all.map((tick) => tick.n), all.map((_, index) => index + 1), 'contador com buraco ou repetição')
  assert.equal(lines().filter((line) => line.startsWith('INICIO')).length, 1, 'o agente nasceu mais de uma vez')
}

// ---------------------------------------------------------------- processos

function processes() {
  if (WINDOWS) {
    const script = 'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine | ConvertTo-Json -Compress'
    return JSON.parse(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }))
      .map((item) => ({ pid: item.ProcessId, ppid: item.ParentProcessId, exe: item.ExecutablePath || item.Name || '', line: item.CommandLine || '' }))
  }
  return execFileSync('ps', ['-axww', '-o', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    .split('\n').filter(Boolean).map((row) => {
      const [, pid, ppid, line] = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(row)
      return { pid: Number(pid), ppid: Number(ppid), exe: line, line }
    })
}

const APP_PROCESS = /felixo-pty-host|Felixo AI Core\.exe|Felixo AI Core\.app|linux-unpacked\/felixo-ai-core|\.mount_[^/]*\/felixo-ai-core|\.AppImage/i
const appProcesses = () => processes().filter((item) => APP_PROCESS.test(item.exe) && item.pid !== process.pid && !item.line.includes('agentes-vivos-smoke'))
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
const short = (item) => `${item.pid}<${item.ppid} ${item.line.slice(0, 220)}`

/** O que o serviço ainda segura do app: descritores e bibliotecas. No AppImage, o que apontar para a montagem a mantém viva. */
function serviceHandles() {
  const service = appProcesses().find((item) => item.line.includes('pty-host-server'))
  if (!service) return null
  const root = `/proc/${service.pid}`
  const fds = fs.readdirSync(`${root}/fd`).map((fd) => {
    try {
      return `${fd} -> ${fs.readlinkSync(`${root}/fd/${fd}`)}`
    } catch {
      return `${fd} -> ?`
    }
  })
  const mapped = fs.readFileSync(`${root}/maps`, 'utf8').split('\n').filter((line) => line.includes('/tmp/.mount_')).map((line) => line.split(/\s+/).pop())
  return { fds, daMontagem: [...new Set(mapped)] }
}

const installers = () => processes().filter((item) => /felixo-ai-core-updater|Felixo-AI-Core-[\d.]+-win-x64\.exe/i.test(item.exe))

function desktopShot(name) {
  const file = path.join(OUTPUT, `${scenario}-${name}.png`).replace(/'/g, "''")
  execFileSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $i.Save('${file}')`])
}

/**
 * O "Atualizar" abre o assistente do NSIS, que espera cliques como para a pessoa:
 * Enter no botão padrão (avançar, concluir) até ele fechar.
 */
async function clickThroughInstaller() {
  await until('o assistente abrir', () => installers().length > 0, 60_000)
  for (let step = 1; step <= 40; step += 1) {
    const [installer] = installers()
    if (!installer) return note('assistente fechado depois de apertar Enter', step - 1)
    if (step <= 6) desktopShot(`assistente-${step}`)
    execFileSync('powershell', ['-NoProfile', '-Command', `$w = New-Object -ComObject WScript.Shell; if ($w.AppActivate(${installer.pid})) { Start-Sleep -Milliseconds 400; $w.SendKeys('~') }`])
    await sleep(6_000)
  }
  throw new Error('o assistente não fechou')
}

// ---------------------------------------------------------------- o app

/** O inspetor do processo principal: PID de verdade e o "Sair" que a bandeja faz. */
async function mainProcess() {
  const [target] = await until('o inspetor do processo principal', async () => (await fetch(`http://127.0.0.1:${MAIN_PORT}/json/list`)).json())
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('inspetor recusou'))
  })
  let id = 0
  const replies = new Map()
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    replies.get(message.id)?.(message)
  }
  return {
    run: (expression) => new Promise((resolve) => {
      id += 1
      replies.set(id, (message) => resolve(message.result?.result?.value))
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true, awaitPromise: true } }))
    }),
    close: () => socket.close(),
  }
}

async function openApp(env) {
  PAGE_PORT = 9333 + launches
  MAIN_PORT = 9229 + launches
  launches += 1
  const args = [`--remote-debugging-port=${PAGE_PORT}`, `--inspect=127.0.0.1:${MAIN_PORT}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]
  const output = fs.openSync(path.join(OUTPUT, `app-${scenario}.log`), 'a')
  const started = Date.now()
  const child = spawn(APP, args, { env: { ...env, ...(USER_DATA ? { FELIXO_USER_DATA_DIR: USER_DATA } : {}) }, stdio: ['ignore', output, output], detached: !WINDOWS })
  child.unref()
  const browser = await until('a janela do app', () => chromium.connectOverCDP(`http://127.0.0.1:${PAGE_PORT}`), 120_000)
  // Há janelas descartáveis antes (a migração de origem): vale a que desenha o canvas, procurada de novo a cada vez.
  const page = await until('o canvas do app', async () => {
    // Perfil novo abre perguntando o idioma: o roteiro responde português, como a pessoa responderia.
    for (const aberta of browser.contexts().flatMap((contexto) => contexto.pages())) {
      await aberta.locator('[data-felixo-language-question] button[lang="pt-BR"]').click({ timeout: 200 }).catch(() => {})
    }
    for (const item of browser.contexts()[0].pages()) {
      if (await item.evaluate(() => Boolean(window.felixo?.canvas && document.querySelector('.react-flow'))).catch(() => false)) return item
    }
    return null
  }, 90_000)
  const main = await mainProcess()
  const pid = await main.run('process.pid')
  return { page, browser, main, pid, started }
}

/** Trava o app: no Windows, encerra a árvore inteira, o jeito mais duro. */
async function forceKill(app) {
  app.main.close()
  if (WINDOWS) execFileSync('taskkill', ['/F', '/T', '/PID', String(app.pid)], { stdio: 'inherit' })
  else process.kill(app.pid, 'SIGKILL')
  await until('o app morrer', () => !alive(app.pid))
  // Sem esperar: fechar a conexão com um navegador morto demora, e o relógio do prazo está correndo.
  void app.browser.close().catch(() => {})
}

const portFree = (port) => new Promise((resolve) => {
  const server = http.createServer()
  server.once('error', () => resolve(false))
  server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)))
})

/** Só o serviço sobra: nada do app morto preso por um descritor que ele tenha herdado. */
async function assertOnlyServiceLeft(pid) {
  const others = () => appProcesses().filter((item) => !item.line.includes('felixo-pty-host') && item.pid !== pid)
  if (!WINDOWS) {
    await until('os processos do app morto saírem', () => others().length === 0, 20_000).catch((error) => {
      note('sobraram do app morto', others().map(short))
      throw error
    })
  }
  note('porta de depuração do app morto livre', await portFree(PAGE_PORT))
}

/** "Sair" como o da bandeja: `app.quit()` e, na pergunta, o botão que encerra os agentes. */
async function quit(app) {
  await app.main.run("(() => { const { app, dialog } = require('electron'); dialog.showMessageBox = async () => ({ response: 1 }); setTimeout(() => app.quit(), 50) })()")
  app.main.close()
  await until('o app sair', () => !alive(app.pid), 40_000)
  await app.browser.close().catch(() => {})
}

async function createBlock(app) {
  const saved = await app.page.evaluate(() => window.felixo.canvas.save({
    id: 'vivo',
    type: 'terminal',
    position: { x: 0, y: 0 },
    width: 560,
    height: 380,
    data: { label: 'Agente de mentira', command: 'claude', args: [], cwd: '', launchMode: 'agent' },
  }))
  assert.ok(saved?.ok, `o bloco não foi gravado: ${saved?.message}`)
  // O tutorial do primeiro uso cobriria a gaveta nesta abertura e na seguinte.
  await app.page.evaluate(() => window.felixo.onboarding?.setAutoOpen?.(false))
  await app.page.reload()
}

async function openDrawer(app) {
  // O bloco tem dois gatilhos (o botão do cabeçalho e a prévia): qualquer um abre a gaveta.
  const trigger = app.page.locator('.react-flow__node[data-id="vivo"] [data-terminal-expand-trigger="vivo"]').first()
  await trigger.waitFor({ state: 'attached', timeout: 60_000 })
  await trigger.dispatchEvent('click')
  await app.page.locator(`${PANE} .xterm-rows`).first().waitFor({ state: 'attached', timeout: 30_000 })
}

const PANE = '[data-canvas-terminal-drawer] [data-felixo-terminal-pane="vivo"]'
const screen = (app) => app.page.evaluate((pane) =>
  [...document.querySelectorAll(`${pane} .xterm-rows > div`)].map((row) => row.textContent.replace(/\u00a0/g, ' ')).join('\n'), PANE)

async function scroll(app, delta) {
  const box = await app.page.locator(`${PANE} .xterm`).boundingBox()
  await app.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await app.page.mouse.wheel(0, delta)
  await sleep(500)
}

const shot = (app, name) => app.page.screenshot({ path: path.join(OUTPUT, `${scenario}-${name}.png`) }).catch(() => {})

async function enable(app) {
  const before = await app.page.evaluate(() => window.felixo.ptyHost.status())
  note('tamanho dito antes de ligar (MB)', Math.round(before.sizeBytes / 1024 / 1024))
  assert.equal(before.enabled, false, 'a opção tem de nascer desligada')
  const seen = app.page.evaluate(async () => {
    const percents = []
    const timer = setInterval(async () => {
      const { progress } = await window.felixo.ptyHost.status()
      if (progress?.total) percents.push(Math.floor((progress.done / progress.total) * 100))
    }, 100)
    const result = await window.felixo.ptyHost.setEnabled(true)
    clearInterval(timer)
    return { result, percents: [...new Set(percents)] }
  })
  const { result, percents } = await seen
  assert.ok(result.ok && result.enabled, `não ligou: ${result.message ?? result.problem}`)
  note('andamento da cópia (%)', percents.slice(0, 20))
}

/** Abre o app, liga (ou não), cria o bloco e espera o agente contar. Devolve o PID dele. */
async function startWorking(env) {
  const app = await openApp(env)
  // O perfil pode vir de um cenário anterior (`atualizar` usa o de verdade): sem bloco, sem agente e com a opção desligada.
  await app.page.evaluate(async () => {
    await window.felixo.pty.kill({ sessionId: 'canvas:vivo', force: true })
    await window.felixo.canvas.clear()
    if ((await window.felixo.ptyHost?.status())?.enabled) await window.felixo.ptyHost.setEnabled(false)
  })
  await sleep(1_000)
  fs.writeFileSync(LOG, '')
  if (ENABLE) await enable(app)
  await createBlock(app)
  await until('o agente contar', () => lastTick() >= 3, 90_000)
  const pid = ticks()[0].pid
  await openDrawer(app)
  await until('a tela mostrar a contagem', async () => (await screen(app)).includes(`pid ${pid}`))
  const agent = processes().find((item) => item.pid === pid)
  note('agente', { pid, pai: agent?.ppid, exe: agent?.exe.slice(0, 160), node: JSON.parse(fs.readFileSync(`${LOG}.ambiente`, 'utf8')).execPath })
  note('processos do app', appProcesses().map(short))
  await shot(app, 'antes')
  return { app, pid }
}

/** O bloco voltou preso ao mesmo processo, com a tela de antes e sem faixa de retomada. */
async function assertReattached(app, pid, killedAt, typedBefore) {
  const survivors = await app.page.evaluate(() => window.felixo.pty.survivors?.() ?? null)
  note('adotados na abertura', survivors?.sessionIds)
  assert.deepEqual(survivors?.sessionIds, ['canvas:vivo'])
  await openDrawer(app)
  await until('a saída continuar', async () => {
    const shown = [...(await screen(app)).matchAll(/tick (\d+) pid/g)].map((match) => Number(match[1]))
    return shown.length > 0 && shown.at(-1) > killedAt + 2
  })
  await shot(app, 'depois')
  assert.equal(await app.page.locator('[data-terminal-resume-banner]').count(), 0, 'apareceu faixa de retomada')
  // A roda pode andar só parte do caminho de cada vez: repete até o topo parar de mudar.
  let top = ''
  for (let turn = 0, previous = null; turn < 15 && top !== previous; turn += 1) {
    previous = top
    await scroll(app, -4_000)
    top = await screen(app)
  }
  note('começo da tela ao rolar para cima', top.split('\n').slice(0, 4))
  await shot(app, 'depois-topo')
  assert.match(top, new RegExp(`INICIO pid ${pid}`), 'a tela de antes não voltou')
  const shown = [...top.matchAll(/tick (\d+) pid/g)].map((match) => Number(match[1]))
  assert.deepEqual(shown, shown.map((_, index) => shown[0] + index), 'a tela reconstruída tem buraco ou repetição')
  for (let turn = 0; turn < 15; turn += 1) await scroll(app, 4_000)
  assert.deepEqual(typed().slice(typedBefore), [], 'o app digitou num agente que já estava trabalhando')
  assertContinuous(pid)
  note('mesmo PID, contador sem buraco até', lastTick())
}

async function assertNothingLeft(pid) {
  await until('o agente encerrar', () => !alive(pid), 30_000)
  await until('nenhum processo do app sobrar', () => appProcesses().length === 0, 30_000).catch((error) => {
    note('sobraram', appProcesses().map(short))
    throw error
  })
  const count = lastTick()
  await sleep(4_000)
  assert.equal(lastTick(), count, 'alguém continuou contando')
  note('não sobrou processo nenhum')
}

// ---------------------------------------------------------------- cenários

const scenarios = {
  async matar() {
    const env = prepareAgent()
    const { app, pid } = await startWorking(env)
    await sleep(8_000) // o que o app tinha a digitar na subida já foi
    const typedBefore = typed().length
    const killedAt = lastTick()
    await forceKill(app)
    note('app morto à força no tick', killedAt)
    await sleep(8_000)
    assert.ok(alive(pid), 'o agente morreu junto com o app')
    assert.ok(lastTick() >= killedAt + 3, 'o agente parou de trabalhar sem o app')
    await assertOnlyServiceLeft(pid)
    note('processos sem o app', appProcesses().map(short))

    const again = await openApp(env)
    await assertReattached(again, pid, killedAt, typedBefore)
    await quit(again)
    await assertNothingLeft(pid)
  },

  async orfao() {
    const env = { ...prepareAgent(), FELIXO_PTY_HOST_ORPHAN_MS: '20000' }
    const { app, pid } = await startWorking(env)
    const killed = Date.now()
    await forceKill(app)
    assert.ok(alive(pid), 'encerrou junto com o app')
    await until('o prazo encerrar o agente', () => !alive(pid), 60_000)
    const seconds = Math.round((Date.now() - killed) / 1000)
    note('encerrado sem o app depois de (s)', seconds)
    assert.ok(seconds >= 15 && seconds <= 35, 'fora do prazo de 20 s')
    await assertNothingLeft(pid)
  },

  /** A opção nas Configurações, nos dois temas: ligar e desligar pela própria chave. */
  async tela() {
    const app = await openApp(prepareAgent())
    const section = app.page.locator('[data-settings-id="agentes-sempre-vivos"]')
    const toggle = section.getByRole('switch', { name: 'Manter os agentes vivos quando o app atualiza ou trava' })
    const checked = async () => (await toggle.getAttribute('aria-checked')) === 'true'
    for (const theme of ['light', 'dark']) {
      await app.page.evaluate(async (value) => {
        localStorage.setItem('felixo-ai-core.theme', value)
        await window.felixo.onboarding?.setAutoOpen?.(false)
      }, theme)
      await app.page.reload()
      await app.page.locator('.react-flow').waitFor({ timeout: 60_000 })
      await app.page.evaluate(() => window.dispatchEvent(new CustomEvent('felixo:abrir-configuracoes', { detail: { topico: 'agentes', configuracao: 'agentes-sempre-vivos' } })))
      await section.getByText(/cerca de \d+ MB/).waitFor({ timeout: 30_000 })
      assert.equal(await checked(), false, 'a opção tem de nascer desligada')
      note(`cartão (${theme})`, (await section.innerText()).replace(/\s+/g, ' '))
      await section.screenshot({ path: path.join(OUTPUT, `tela-${theme}.png`) })
    }
    await toggle.click()
    await until('a chave ligar', checked, 120_000)
    await section.screenshot({ path: path.join(OUTPUT, 'tela-ligada.png') })
    const copy = path.join(USER_DATA, 'pty-host', 'runtime')
    note('cópia na pasta de dados', fs.readdirSync(copy))
    await toggle.click()
    await until('a chave desligar', async () => !(await checked()), 60_000)
    await until('a cópia sair', () => !fs.existsSync(copy), 30_000)
    note('desligar apagou a cópia')
    await until('o serviço sair', () => !appProcesses().some((item) => item.line.includes('pty-host-server')), 30_000)
    note('desligar encerrou o serviço')
    await quit(app)
  },

  async hoje() {
    assert.ok(!ENABLE, 'este cenário é o da opção desligada')
    const env = prepareAgent()
    const { app, pid } = await startWorking(env)
    const firstTick = Date.now() - app.started
    const all = processes()
    const ancestors = []
    for (let item = all.find((entry) => entry.pid === pid); item && ancestors.length < 5; item = all.find((entry) => entry.pid === item.ppid)) {
      ancestors.push(path.basename(item.exe.split(' ')[0]))
      if (item.pid === app.pid) break
    }
    const environment = JSON.parse(fs.readFileSync(`${LOG}.ambiente`, 'utf8'))
    evidence.retrato = {
      cadeiaDoAgente: ancestors.map((name) => name.replace(/\.mount_.*/, 'mount')),
      executavelDoAgente: path.basename(environment.execPath),
      variaveisDoAgente: environment.chaves,
      pastasDaPastaDeDados: fs.readdirSync(USER_DATA).sort(),
      tiposDeProcesso: [...new Set(appProcesses().map((item) => /--type=([\w-]+)/.exec(item.line)?.[1] ?? 'principal'))].sort(),
      temSurvivors: await app.page.evaluate(() => typeof window.felixo.pty.survivors),
    }
    note('primeiro tick visível desde a abertura (ms, informativo)', firstTick)
    note('retrato', evidence.retrato)
    await quit(app)
    await assertNothingLeft(pid)
  },

  async atualizar() {
    const env = prepareAgent()
    const feed = startFeed(option('feed'))
    try {
      const { app, pid } = await startWorking(env)
      const from = await app.page.evaluate(() => window.felixo.getVersion())
      await until('a atualização baixar', async () => {
        const { status } = await app.page.evaluate(() => window.felixo.updates.getStatus())
        if (status.state === 'idle' || status.state === 'error') await app.page.evaluate(() => window.felixo.updates.check())
        return status.state === 'downloaded'
      }, 300_000)
      const typedBefore = typed().length
      const updatedAt = lastTick()
      note('baixada; instalando pelo botão, da versão', from)
      // A pergunta de encerrar agentes, se vier, é respondida "sim" e anotada: com a opção ligada não pode vir.
      const asked = path.join(WORK, 'perguntas.txt')
      await app.main.run(`(() => { const { dialog } = require('electron'); const fs = require('node:fs'); dialog.showMessageBox = async (...args) => { fs.appendFileSync(${JSON.stringify(asked)}, args.at(-1).title + '\\n'); return { response: 1 } } })()`)
      app.main.close()
      // A resposta pode não chegar: o app sai no meio dela.
      app.page.evaluate(() => void window.felixo.updates.install()).catch(() => {})
      await until('o app antigo sair', () => !alive(app.pid), 120_000)
      await app.browser.close().catch(() => {})
      const questions = fs.existsSync(asked) ? fs.readFileSync(asked, 'utf8').split('\n').filter(Boolean) : []
      note('perguntas antes de instalar', questions)
      assert.ok(alive(pid), 'o agente morreu na atualização')
      assert.deepEqual(questions, [], 'perguntou se podia encerrar agentes que sobrevivem')
      if (WINDOWS) await clickThroughInstaller()
      // O instalador troca os arquivos e reabre o app sozinho, sem as portas deste roteiro.
      const reopened = () => appProcesses().filter((item) => !item.line.includes('felixo-pty-host') && !item.line.includes('--type='))
      await until('o app reaberto pelo atualizador', () => reopened().some((item) => !/setup|win-x64\.exe|__update__|installer/i.test(item.line)), 240_000).catch((error) => note('não reabriu sozinho', error.message))
      await sleep(20_000)
      note('processos depois da instalação', appProcesses().map(short))
      if (process.platform === 'linux') {
        note('o que o serviço segura', serviceHandles())
        APP = fs.readdirSync(path.dirname(APP)).filter((name) => name.endsWith('.AppImage')).map((name) => path.join(path.dirname(APP), name))
          .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0]
        note('arquivo depois da atualização', path.basename(APP))
      }
      assert.ok(alive(pid), 'o agente morreu com o app novo no ar')
      for (const item of reopened()) {
        try {
          process.kill(item.pid, 'SIGKILL')
        } catch {
          // Já saiu (processo filho do que acabou de ser encerrado).
        }
      }
      await sleep(5_000)

      const again = await openApp(env)
      const to = await again.page.evaluate(() => window.felixo.getVersion())
      note('versão nova', to)
      assert.notEqual(to, from, 'a versão não mudou')
      await assertReattached(again, pid, updatedAt, typedBefore)
      await quit(again)
      await assertNothingLeft(pid)
    } finally {
      feed.close()
    }
  },
}

/** Servidor local do instalador novo, com faixas de bytes (o baixador diferencial as usa). */
function startFeed(folder) {
  return http.createServer((request, response) => {
    const file = path.join(folder, path.basename(decodeURIComponent(request.url.split('?')[0])))
    if (!fs.existsSync(file)) return response.writeHead(404).end()
    const { size } = fs.statSync(file)
    const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '')
    if (!range) {
      response.writeHead(200, { 'content-length': size })
      return fs.createReadStream(file).pipe(response)
    }
    const start = Number(range[1])
    const end = range[2] ? Number(range[2]) : size - 1
    response.writeHead(206, { 'content-length': end - start + 1, 'content-range': `bytes ${start}-${end}/${size}` })
    return fs.createReadStream(file, { start, end }).pipe(response)
  }).listen(FEED_PORT, '127.0.0.1')
}

async function main() {
  assert.ok(scenarios[scenario] && APP, 'uso: agentes-vivos-smoke.cjs <matar|orfao|hoje|atualizar> --app <executável>')
  fs.mkdirSync(OUTPUT, { recursive: true })
  const name = `${scenario}${ENABLE || scenario === 'hoje' ? '' : '-controle'}${option('rotulo') ? `-${option('rotulo')}` : ''}`
  try {
    await scenarios[scenario]()
    evidence.resultado = 'passou'
  } catch (error) {
    evidence.resultado = `reprovou: ${error.message}`
    process.exitCode = 1
  } finally {
    evidence.agente = lines().slice(-60)
    try {
      evidence.servico = fs.readFileSync(path.join(USER_DATA ?? realUserData(), 'pty-host', 'servico.log'), 'utf8').split('\n').slice(-40)
      console.log(evidence.servico.join('\n'))
    } catch {
      evidence.servico = []
    }
    fs.writeFileSync(path.join(OUTPUT, `${name}.json`), JSON.stringify(evidence, null, 2))
    console.log(`== ${name}: ${evidence.resultado}`)
    // Só o que este roteiro abriu: o agente e os processos do app desta máquina descartável.
    for (const item of [...appProcesses(), ...(WINDOWS ? installers() : []), ...ticks().slice(-1)]) {
      try {
        process.kill(item.pid, 'SIGKILL')
      } catch {
        // Já saiu.
      }
    }
  }
  process.exit(process.exitCode ?? 0)
}

void main()
