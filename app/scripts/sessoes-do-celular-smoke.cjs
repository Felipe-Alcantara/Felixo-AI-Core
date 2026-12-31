'use strict'

/**
 * Prova das sessões do celular no app empacotado, com um `claude` de mentira no lugar do celular e do Claude
 * (`electron/__fixtures__/claude-de-mentira.cjs`): nada fala com serviço nenhum nem com conta de ninguém.
 *
 *   node scripts/sessoes-do-celular-smoke.cjs --app <executável> [--saida <pasta>]
 *
 * Só para máquina descartável (CI): encerra processos e escreve em `~/.claude/projects`.
 */

const assert = require('node:assert/strict')
const { execFileSync, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { chromium } = require('playwright-core')

const WINDOWS = process.platform === 'win32'
const option = (name, fallback) => (process.argv.includes(`--${name}`) ? process.argv[process.argv.indexOf(`--${name}`) + 1] : fallback)
const APP = option('app')
const OUTPUT = path.resolve(option('saida', 'build/prova'))
// Espaço e acento em tudo: é o caminho de quem se chama João.
const WORK = path.join(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'celular-'))), 'Usuário João')
const CONTROL = path.join(WORK, 'controle')
const PROJECTS = path.join(WORK, 'Meus projetos')
const FAKE = path.resolve(__dirname, '../electron/__fixtures__/claude-de-mentira.cjs')
const TRUST = 'Error: Workspace not trusted. Please run `claude` in this folder first to review and accept the workspace trust dialog.'

fs.mkdirSync(OUTPUT, { recursive: true })
fs.mkdirSync(path.join(CONTROL, 'celular'), { recursive: true })
for (const name of ['loja', 'site']) fs.mkdirSync(path.join(PROJECTS, name), { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const note = (text, data) => console.log(`• ${text}${data === undefined ? '' : `: ${JSON.stringify(data)}`}`)
async function until(what, check, ms = 60_000) {
  const deadline = Date.now() + ms
  let last
  while (Date.now() < deadline) {
    try {
      const found = await check()
      if (found) return found
    } catch (error) {
      last = error
    }
    await sleep(200)
  }
  throw new Error(`Passou o prazo esperando ${what}${last ? `: ${last.message}` : ''}`)
}

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
/** Cada servidor e cada conversa que nasceu, na ordem. */
const born = (role) =>
  (fs.existsSync(path.join(CONTROL, 'servidores.log')) ? fs.readFileSync(path.join(CONTROL, 'servidores.log'), 'utf8') : '')
    .split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((item) => !role || item.papel === role)
/** Só o último registro de cada PID: o Windows reaproveita o número de um processo que já saiu. */
const living = (role) => {
  const latest = new Map(born().map((item) => [item.pid, item]))
  return [...latest.values()].filter((item) => (!role || item.papel === role) && alive(item.pid))
}

/** O celular: cada chamada é o que a pessoa escreveu, ou o que o Claude fez, numa conversa. */
let messages = 0
function phone(session, ...steps) {
  const name = String((messages += 1)).padStart(3, '0')
  const file = path.join(CONTROL, 'celular', name)
  fs.writeFileSync(`${file}.tmp`, JSON.stringify({ cwd: PROJECTS, sessao: session, passos: steps }))
  fs.renameSync(`${file}.tmp`, `${file}.json`)
}

function environment() {
  const bin = path.join(WORK, 'bin')
  fs.mkdirSync(bin, { recursive: true })
  if (WINDOWS) fs.writeFileSync(path.join(bin, 'claude.cmd'), `@"${process.execPath}" "${FAKE}" %*\r\n`)
  else fs.writeFileSync(path.join(bin, 'claude'), `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 })
  const key = Object.keys(process.env).find((name) => name.toUpperCase() === 'PATH')
  // Sem o Node do sistema no PATH: o gancho tem de rodar com o do app, como em quem nunca instalou um.
  const rest = process.env[key].split(path.delimiter)
    .filter((entry) => entry && (['/usr/bin', '/bin'].includes(entry) || !fs.existsSync(path.join(entry, WINDOWS ? 'node.exe' : 'node'))))
  const env = {
    ...process.env,
    [key]: [bin, ...rest].join(path.delimiter),
    FELIXO_AUTO_INSTALL_CLIS: '0',
    FELIXO_USER_DATA_DIR: path.join(WORK, 'perfil'),
    FELIXO_FAKE_CLAUDE_DIR: CONTROL,
    ...(WINDOWS ? { FELIXO_FAKE_CLAUDE_BASH: 'C:\\Program Files\\Git\\bin\\bash.exe' } : {}),
  }
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

let launches = 0
async function openApp(env) {
  const [pagePort, mainPort] = [9433 + launches, 9329 + launches]
  launches += 1
  const output = fs.openSync(path.join(OUTPUT, 'app.log'), 'a')
  const args = [`--remote-debugging-port=${pagePort}`, `--inspect=127.0.0.1:${mainPort}`, ...(process.platform === 'linux' ? ['--no-sandbox'] : [])]
  spawn(APP, args, { env, stdio: ['ignore', output, output], detached: !WINDOWS }).unref()
  const browser = await until('a janela do app', () => chromium.connectOverCDP(`http://127.0.0.1:${pagePort}`), 120_000)
  const page = await until('o canvas', async () => {
    for (const item of browser.contexts().flatMap((context) => context.pages())) {
      await item.locator('[data-felixo-language-question] button[lang="pt-BR"]').click({ timeout: 200 }).catch(() => {})
      if (await item.evaluate(() => Boolean(window.felixo?.canvas && document.querySelector('.react-flow'))).catch(() => false)) return item
    }
    return null
  }, 90_000)

  const [target] = await until('o inspetor', async () => (await fetch(`http://127.0.0.1:${mainPort}/json/list`)).json())
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => Object.assign(socket, { onopen: resolve, onerror: () => reject(new Error('inspetor recusou')) }))
  let id = 0
  const replies = new Map()
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data)
    replies.get(message.id)?.(message.result?.result?.value)
  }
  const main = (expression) =>
    new Promise((resolve) => {
      replies.set((id += 1), resolve)
      socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, includeCommandLineAPI: true, returnByValue: true, awaitPromise: true } }))
    })
  return { browser, page, main, detach: () => socket.close(), pid: await main('process.pid') }
}

/** O botão da próxima pergunta nativa, e quantas já apareceram. */
const answerWith = (app, button) =>
  app.main(`(() => { const { dialog } = require('electron'); globalThis.asked ??= 0; dialog.showMessageBox = async () => { globalThis.asked += 1; return { response: ${button} } }; return true })()`)
const asked = (app) => app.main('globalThis.asked ?? 0')

/** O app segura a suspensão do computador? O número do bloqueio muda a cada vez que ele liga. */
const awake = (app) => app.main("[...Array(100).keys()].some((id) => require('electron').powerSaveBlocker.isStarted(id))")

const block = (app, title) => app.page.locator('.react-flow__node-phone-session').filter({ has: app.page.locator(`input[value*="${title}"]`) })
/** O canvas só desenha o que está à vista: o bloco novo nasce num lugar livre, que pode ficar fora dela. */
const blockAppears = (app, title) =>
  until(`o bloco "${title}"`, async () => {
    if (await block(app, title).count()) return true
    await app.page.getByRole('button', { name: 'Enquadrar todos os blocos' }).dispatchEvent('click')
    await sleep(600)
    return false
  }, 30_000)
const savedBlocks = async (app, type) => (await app.page.evaluate(() => window.felixo.canvas.list())).nodes.filter((node) => node.type === type)
const inBlock = (app, title, text) => block(app, title).getByText(text).first().waitFor({ state: 'attached', timeout: 20_000 })
const shot = (app, name) => app.page.screenshot({ path: path.join(OUTPUT, `${name}.png`) }).catch(() => {})
const settings = (app) => app.page.locator('[data-settings-id="sessoes-do-celular"]')
const openSettings = (app) =>
  app.page.evaluate(() => window.dispatchEvent(new CustomEvent('felixo:abrir-configuracoes', { detail: { topico: 'agentes', configuracao: 'sessoes-do-celular' } })))
const closeSettings = (app) => app.page.evaluate(() => window.dispatchEvent(new Event('felixo:fechar-configuracoes')))
const toggle = (app) => settings(app).getByRole('switch', { name: 'Sessões do celular' })

async function quit(app) {
  await sleep(2_000) // os ganchos da abertura terminam: interrompidos pela saída, contariam como erro
  const before = living().map(({ pid }) => pid)
  // O `require` do inspetor só existe durante a avaliação: o `app` sai dela antes do relógio.
  await app.main("(() => { const { app } = require('electron'); setTimeout(() => app.quit(), 50); return true })()")
  app.detach() // com o inspetor ligado, o Node espera por ele antes de sair
  await until('o app sair', () => !alive(app.pid), 40_000)
  await app.browser.close().catch(() => {})
  assert.deepEqual(before.filter(alive), [], 'sobrou servidor ou conversa depois de sair do app')
  assert.deepEqual(living(), [], 'nasceu processo durante a saída')
}

async function run() {
  const env = environment()
  let app = await openApp(env)
  await answerWith(app, 1)
  await app.page.evaluate(() => window.felixo.onboarding?.setAutoOpen?.(false))
  await app.page.reload()
  await app.page.locator('.react-flow').waitFor()

  for (const name of ['loja', 'site']) {
    const folder = path.join(PROJECTS, name)
    await app.main(`(() => { require('electron').dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [${JSON.stringify(folder)}] }); return true })()`)
    const saved = await app.page.evaluate(async ([id, target]) => {
      await window.felixo.projects.pickFolder()
      return window.felixo.projects.save({ id, name: id, path: target })
    }, [name, folder])
    assert.ok(saved.ok, saved.message)
  }
  assert.deepEqual(born(), [], 'desligada, a função não pode abrir processo')

  // --- Ligar, com o Claude pedindo a confiança na pasta ---
  fs.writeFileSync(path.join(CONTROL, 'recusar.txt'), TRUST)
  await openSettings(app)
  assert.equal(await toggle(app).getAttribute('aria-checked'), 'false')
  await toggle(app).click()
  await settings(app).getByText('2 projetos').waitFor()
  await settings(app).getByRole('button', { name: `Adicionar ${PROJECTS}` }).click()
  await settings(app).getByText('confia nesta pasta').waitFor()
  await shot(app, '1-precisa-de-voce')
  await settings(app).getByRole('button', { name: 'Responder no terminal' }).click()
  const terminal = app.page.locator('[data-canvas-terminal-drawer] .xterm').first()
  await until('a pergunta no terminal', async () => (await app.page.locator('[data-canvas-terminal-drawer] .xterm-rows').first().innerText()).includes('[y/N]'))
  await terminal.click()
  await app.page.keyboard.type('y')
  await app.page.keyboard.press('Enter')
  await until('o servidor do terminal subir', () => born('servidor').length >= 1)
  await until('só o servidor do app no ar', () => born('servidor').length === 2 && living('servidor').length === 1, 60_000)
  assert.equal(living('servidor')[0].pid, born('servidor')[1].pid, 'quem fica é o do app')
  await until('o bloco do terminal sair do canvas', async () => (await savedBlocks(app, 'terminal')).length === 0)
  const { args, cwd } = living('servidor')[0]
  assert.equal(fs.realpathSync(cwd), fs.realpathSync(PROJECTS))
  assert.deepEqual([args[0], args[args.indexOf('--permission-mode') + 1]], ['remote-control', 'default'])
  await until('o app segurar a suspensão', () => awake(app))
  await openSettings(app)
  // No Windows o Claude de mentira é um .cmd: o PID seria o do cmd.exe, e o app não mostra a memória dele.
  await settings(app).getByText(WINDOWS ? '2 projetos · No ar' : /2 projetos · No ar · \d+ MB de memória/).waitFor()
  await shot(app, '2-no-ar')
  note('estado da pasta', await settings(app).locator('li').first().innerText())
  await closeSettings(app)
  assert.deepEqual(await savedBlocks(app, 'phone-session'), [], 'sessão vazia não vira bloco')

  // --- A conversa ao vivo ---
  phone('conversa-1', { pessoa: 'Arrume o login' })
  await blockAppears(app, 'Arrume o login')
  await inBlock(app, 'Arrume o login', 'Trabalhando')
  phone('conversa-1', { claude: 'Vou olhar o **arquivo**.' }, { ferramenta: 'Read', entrada: { file_path: 'auth/login.ts' } }, { gancho: 'PermissionRequest' })
  await inBlock(app, 'Arrume o login', 'Leu auth/login.ts')
  await inBlock(app, 'Arrume o login', 'Esperando você no celular')
  phone('conversa-1', { resultado: 'ok' })
  await inBlock(app, 'Arrume o login', 'Trabalhando')
  phone('conversa-1', { claude: 'Pronto, o login funciona.' }, { gancho: 'Stop' })
  await inBlock(app, 'Arrume o login', 'Pronto, o login funciona.')
  await inBlock(app, 'Arrume o login', 'Parado')
  await shot(app, '3-conversa')
  assert.equal(await block(app, 'Arrume o login').locator('textarea').count(), 0, 'no PC é só leitura')

  // --- Bloco fechado não volta ---
  phone('conversa-2', { pessoa: 'Outra coisa' })
  await blockAppears(app, 'Outra coisa')
  const doomed = await block(app, 'Outra coisa').getAttribute('data-id')
  await block(app, 'Outra coisa').locator('[data-felixo-remover-bloco]').dispatchEvent('click')
  await app.page.locator(`.react-flow__node[data-id="${doomed}"]`).waitFor({ state: 'detached' })
  phone('conversa-2', { pessoa: 'Ainda aí?' })
  await sleep(4_000)
  assert.equal((await savedBlocks(app, 'phone-session')).length, 1, 'o bloco fechado voltou')
  await blockAppears(app, 'Arrume o login')

  // --- O servidor cai e volta ---
  const [crashed] = living('servidor')
  process.kill(crashed.pid, 'SIGKILL')
  await inBlock(app, 'Arrume o login', 'Encerrado')
  await until('o servidor voltar', () => living('servidor').length === 1, 30_000)
  phone('conversa-1', { pessoa: 'Continuando' })
  await inBlock(app, 'Arrume o login', 'Continuando')
  await inBlock(app, 'Arrume o login', 'Trabalhando')

  // --- Desligar com conversa aberta ---
  const before = await asked(app)
  await answerWith(app, 0)
  await openSettings(app)
  await toggle(app).click()
  await until('a pergunta', async () => (await asked(app)) === before + 1)
  await sleep(1_000)
  assert.equal(living('servidor').length, 1, '"Voltar" não pode encerrar nada')
  assert.equal(await toggle(app).getAttribute('aria-checked'), 'true')
  await answerWith(app, 1)
  await toggle(app).click()
  await until('o servidor encerrar', () => living().length === 0, 20_000)
  await until('a chave desligar', async () => (await toggle(app).getAttribute('aria-checked')) === 'false')
  assert.equal(await awake(app), false, 'desligada, o computador pode dormir')
  await closeSettings(app)
  await inBlock(app, 'Arrume o login', 'Encerrado')
  await inBlock(app, 'Arrume o login', 'Pronto, o login funciona.')
  note('desligar encerrou o servidor e as conversas; o bloco segue legível')

  // --- Religar e sair: nada sobra ---
  await openSettings(app)
  await toggle(app).click()
  await until('o servidor subir de novo', () => living('servidor').length === 1 && living('sessao').length >= 1, 30_000)
  await quit(app)
  note('sair do app não deixou processo')

  // --- Reabrir: o bloco volta com o que está no disco, o fechado não, e a queda do app não deixa órfão ---
  app = await openApp(env)
  await answerWith(app, 1)
  await blockAppears(app, 'Arrume o login')
  await inBlock(app, 'Arrume o login', 'Pronto, o login funciona.')
  assert.equal((await savedBlocks(app, 'phone-session')).length, 1)
  await until('o servidor subir na abertura', () => living('servidor').length === 1, 30_000)
  await sleep(5_000)
  const [orphan] = living('servidor')
  if (WINDOWS) execFileSync('taskkill', ['/F', '/PID', String(app.pid)])
  else process.kill(app.pid, 'SIGKILL')
  await until('o app morrer', () => !alive(app.pid))
  await app.browser.close().catch(() => {})
  assert.equal(alive(orphan.pid), true, 'sem órfão não há o que provar aqui')
  app = await openApp(env)
  await answerWith(app, 1)
  await until('o órfão sair e o novo subir', () => !alive(orphan.pid) && living('servidor').length === 1, 60_000)
  await quit(app)
  note('a queda do app não deixou servidor para trás')

  const hookErrors = path.join(CONTROL, 'ganchos-com-erro.log')
  assert.equal(fs.existsSync(hookErrors) ? fs.readFileSync(hookErrors, 'utf8') : '', '', 'gancho com erro')
  console.log('SESSÕES DO CELULAR: OK')
}

run().catch(async (error) => {
  console.error(error)
  console.error('nasceram', born().map(({ papel, pid }) => [papel, pid, alive(pid)]))
  for (const { pid } of living()) process.kill(pid, 'SIGKILL')
  process.exit(1)
}).then(() => process.exit(0))
