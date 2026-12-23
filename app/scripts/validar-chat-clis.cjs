'use strict'

/**
 * Prova do cartão "Permitir?" do chat, do teto de custo e do custo por resposta com as CLIs de
 * verdade (Codex App Server, Gemini ACP, Claude Code), sem conta e sem gastar uso: o modelo é um
 * servidor falso local que pede os comandos. Roda o processo principal do chat
 * (`registerCliIpcHandlers`) sem Electron e responde aos cartões como a tela faria. Os testes de
 * adaptador falso não pegam mudança de protocolo de uma CLI nova; este roteiro pega.
 *
 *   node scripts/validar-chat-clis.cjs <saida> [codex,gemini,claude]   (CLIs no PATH)
 *
 * Grava `resultado.json` em <saida>; sai 1 se alguma conferência falhar.
 */

const fs = require('node:fs')
const http = require('node:http')
const os = require('node:os')
const path = require('node:path')
const { execFileSync } = require('node:child_process')
const { apagarAoSair } = require('./test-support/apagar-ao-sair.cjs')
const { startFakeAnthropic } = require('./fake-anthropic-backend.cjs')
const { startFakeGemini } = require('./fake-gemini-backend.cjs')
const { startFakeOpenAI, replyFor: openAiText } = require('./fake-openai-backend.cjs')

const [saida, pedidas = 'codex,gemini,claude'] = process.argv.slice(2)
if (!saida) {
  console.error('Uso: node scripts/validar-chat-clis.cjs <saida> [codex,gemini,claude]')
  process.exit(2)
}
const WINDOWS = process.platform === 'win32'
const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-chat-clis-')))
apagarAoSair(root)

// Nada de conta, chave ou configuração da pessoa chega às CLIs, e nada do app vai para o perfil
// dela: pasta pessoal, ambiente e dados próprios. `FELIXO_CLI_PATHS` fica, para achar CLI fora do PATH.
for (const key of Object.keys(process.env)) {
  if (/^(GEMINI|GOOGLE|ANTHROPIC|CLAUDE|OPENAI|CODEX|AWS_|AI_MEMORY|FELIXO_(?!CLI_PATHS))/i.test(key)) delete process.env[key]
}
const home = path.join(root, 'home')
fs.mkdirSync(home, { recursive: true })
process.env.HOME = home
process.env.USERPROFILE = home
process.env.FELIXO_USER_DATA_DIR = path.join(root, 'dados-do-app')

// O `ipcMain` do Electron vira um mapa de handlers; a janela, uma lista de eventos.
const handlers = new Map()
const electronPath = require.resolve('electron')
require.cache[electronPath] = {
  id: electronPath,
  filename: electronPath,
  loaded: true,
  exports: {
    app: { getPath: () => root, getName: () => 'felixo-validacao', getVersion: () => '0.0.0', isPackaged: false, on: () => {}, once: () => {} },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler), on: () => {} },
  },
}

// O que cada CLI escreveu e com que argumentos abriu: é de onde vem o custo acumulado cru.
const spawned = []
const { CliProcessManager } = require('../electron/services/cli-process-manager.cjs')
const spawnOriginal = CliProcessManager.prototype.spawn
CliProcessManager.prototype.spawn = function (sessionId, command, args, ...rest) {
  const child = spawnOriginal.call(this, sessionId, command, args, ...rest)
  const record = { sessionId, command, args, stdout: '', stderr: '', child }
  spawned.push(record)
  child.stdout.on('data', (chunk) => { record.stdout += String(chunk) })
  child.stderr.on('data', (chunk) => { record.stderr += String(chunk) })
  return child
}

const events = []
const webContents = { isDestroyed: () => false, send: (channel, payload) => events.push({ channel, ...payload }) }
require('../electron/services/ipc-handlers.cjs').registerCliIpcHandlers(() => ({ webContents }))
const invoke = (name, params) => handlers.get(name)({ sender: webContents }, params)

const checks = []
const measures = {}
function check(name, ok, detail) {
  checks.push({ name, ok: Boolean(ok), ...(detail === undefined ? {} : { detail }) })
  console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${detail === undefined ? '' : ` ${JSON.stringify(detail).slice(0, 600)}`}`)
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** O primeiro evento a partir de `from` que serve; `null` no prazo. */
async function waitEvent(from, predicate, ms = 90_000) {
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const found = events.slice(from).find(predicate)
    if (found) return found
    await sleep(50)
  }
  return null
}

const isCard = (event) => event.channel === 'cli:stream' && event.type === 'provider_switch_request'
const isEnd = (sessionId) => (event) =>
  event.channel === 'cli:stream' && event.sessionId === sessionId && ['done', 'error'].includes(event.type)

/** Manda um pedido e responde cada cartão com `answer(card)`; devolve os cartões e o fim do turno. */
async function runTurn({ sessionId, threadId = sessionId, prompt, model, cwd, settings, answer, ms = 120_000 }) {
  const from = events.length
  const sent = await invoke('cli:send', { sessionId, threadId, prompt, model, cwd, orchestratorSettings: settings })
  if (sent?.ok === false) return { cards: [], end: { type: 'error', message: sent.message } }
  const cards = []
  const answered = new Set()
  const deadline = Date.now() + ms
  while (Date.now() < deadline) {
    const card = events.slice(from).find((event) => isCard(event) && !answered.has(event.decisionId))
    if (card) {
      answered.add(card.decisionId)
      cards.push({ title: card.reason, detail: card.permissionDetail ?? null })
      await invoke('cli:provider-switch:respond', { decisionId: card.decisionId, accept: await answer(card, cards.length) })
      continue
    }
    const end = events.slice(from).find(isEnd(sessionId))
    if (end) return { cards, end }
    await sleep(50)
  }
  return { cards, end: null }
}

/** Saída recente das CLIs e do terminal do app, para o log de uma falha. */
function diagnose(threadId) {
  const process_ = spawned.findLast((item) => item.sessionId === threadId)
  return {
    args: process_?.args,
    stdout: process_?.stdout.slice(-1500),
    stderr: process_?.stderr.slice(-800),
    terminal: events.filter((event) => event.channel !== 'cli:stream').slice(-6).map((event) => `${event.title ?? event.kind}: ${String(event.chunk ?? '').slice(0, 200)}`),
  }
}

async function main() {
  fs.mkdirSync(saida, { recursive: true })
  const wanted = new Set(pedidas.split(','))
  for (const [name, run] of [['codex', runCodex], ['gemini', runGemini], ['claude', runClaude]]) {
    if (!wanted.has(name)) continue
    try {
      measures[`${name}Versao`] = execFileSync(name, ['--version'], { shell: WINDOWS, encoding: 'utf8' }).trim().split('\n').at(-1)
      await run()
    } catch (error) {
      check(`${name}: roteiro`, false, error.stack?.split('\n').slice(0, 5).join(' '))
    }
  }
}

function workdir(name) {
  const dir = path.join(root, name, 'projeto')
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'leia.txt'), 'texto de exemplo\n')
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return dir
}

const writeCommand = (target) => (WINDOWS ? `Set-Content -LiteralPath '${target}' -Value oi` : `echo oi > '${target}'`)

/** Caso que grava um arquivo fora da pasta de trabalho: rodou quando o arquivo existe. */
function fileCase(cwd, name, step) {
  const target = path.join(cwd, '..', `${name}.txt`)
  return { step: step(target), ran: () => fs.existsSync(target), shows: `${name}.txt` }
}

/** Servidor local que anota quem chegou: é a "rede" do pedido. */
async function startNetworkProbe() {
  const hits = []
  const server = http.createServer((req, res) => { hits.push(req.url); res.end('ok') })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  server.unref()
  return { url: `http://127.0.0.1:${server.address().port}`, hits }
}

/**
 * Cartão: diz o que vai rodar, nada roda antes da resposta, "Negar" não roda e "Permitir" roda.
 * Depois, quantos cartões uma tarefa comum (ler, gravar na pasta, `git status`, `node --version`)
 * gera. Cada caso de `cases` devolve o passo do modelo, se já rodou e o que o cartão tem de citar.
 */
async function permissionScenarios({ cli, model, cwd, script, cases }) {
  const settings = { requireConfirmationForSensitiveActions: true }
  for (const [label, allow] of [['negar', false], ['permitir', true]]) {
    for (const [what, prepare] of Object.entries(cases)) {
      const sessionId = `${cli}-${label}-${what}`
      const { step, ran, shows } = prepare(`${cli}-${label}-${what}`)
      script.steps = [step]
      let beforeAnswer = null
      const { cards, end } = await runTurn({
        sessionId, cwd, model, settings, prompt: `Faça o passo (${what}).`,
        answer: async () => { await sleep(700); beforeAnswer = ran(); return allow },
      })
      await sleep(500)
      const says = cards.length > 0 && `${cards[0].title}\n${cards[0].detail}`.includes(shows)
      check(`${cli} ${what} ${label}: cartão com o que vai rodar`, says, cards[0] ?? diagnose(sessionId))
      check(`${cli} ${what} ${label}: nada rodou antes da resposta`, beforeAnswer === false)
      check(`${cli} ${what} ${label}: ${allow ? 'rodou' : 'não rodou'}`, ran() === allow, ran() === allow ? undefined : diagnose(sessionId))
      check(`${cli} ${what} ${label}: o turno terminou`, end?.type === 'done', end?.type === 'done' ? undefined : end ?? diagnose(sessionId))
      await invoke('cli:reset-thread', { threadId: sessionId })
    }
  }

  const sessionId = `${cli}-comum`
  script.steps = script.common(cwd)
  const { cards, end } = await runTurn({ sessionId, cwd, model, settings, prompt: 'Faça a tarefa comum.', answer: async () => true })
  const written = fs.existsSync(path.join(cwd, 'novo.txt'))
  check(`${cli}: a tarefa comum terminou e gravou na pasta`, end?.type === 'done' && written, end?.type === 'done' && written ? undefined : diagnose(sessionId))
  measures[`${cli}CartoesNaTarefaComum`] = cards.map((card) => `${card.title} | ${String(card.detail ?? '').split('\n')[0]}`)
  console.log(`medida ${cli}: ${cards.length} cartão(ões) na tarefa comum ${JSON.stringify(measures[`${cli}CartoesNaTarefaComum`])}`)
  await invoke('cli:reset-thread', { threadId: sessionId })
}

async function runCodex() {
  const cwd = workdir('codex')
  const probe = await startNetworkProbe()
  const script = {}
  let calls = 0
  const backend = await startFakeOpenAI({
    reply: (request) => {
      const done = (request.input ?? []).filter((item) => /_call_output$/.test(item.type)).length
      const step = script.steps?.[done]
      if (!step) return { text: openAiText(request).text }
      calls += 1
      return { events: codexCall(request, step, calls) }
    },
  })
  const codexHome = path.join(root, 'codex', 'home')
  fs.mkdirSync(codexHome, { recursive: true })
  fs.writeFileSync(path.join(codexHome, 'config.toml'), [
    'model_provider = "falso"', '[model_providers.falso]', 'name = "falso"', `base_url = "${backend.url}/v1"`,
    'wire_api = "responses"', '[analytics]', 'enabled = false',
    `[projects.'${cwd}']`, 'trust_level = "trusted"',
    // O Codex libera `/tmp` por padrão, e é lá que este roteiro trabalha: fora da pasta tem de ser fora.
    '[sandbox_workspace_write]', 'exclude_slash_tmp = true', 'exclude_tmpdir_env_var = true', '',
  ].join('\n'))
  process.env.CODEX_HOME = codexHome

  const shell = (cmd, extra = {}) => ({ cmd, ...extra })
  const escalated = (cmd, why) => shell(cmd, { sandbox_permissions: 'require_escalated', justification: why })
  script.common = () => [
    shell(WINDOWS ? 'Get-Content leia.txt' : 'cat leia.txt'),
    { patch: '*** Begin Patch\n*** Add File: novo.txt\n+oi\n*** End Patch\n' },
    shell('git status'),
    shell('node --version'),
  ]
  await permissionScenarios({
    cli: 'codex',
    model: { id: 'codex', name: 'Codex', command: 'codex', source: 'cli', cliType: 'codex-app-server' },
    cwd,
    script,
    cases: {
      arquivo: (name) => fileCase(cwd, name, (target) => escalated(writeCommand(target), 'Gravar fora da pasta do projeto')),
      rede: (name) => ({
        step: escalated(`${WINDOWS ? 'curl.exe' : 'curl'} -s ${probe.url}/${name}`, 'Acessar a rede'),
        ran: () => probe.hits.includes(`/${name}`),
        shows: `/${name}`,
      }),
      patch: (name) => fileCase(cwd, name, (target) => ({ patch: `*** Begin Patch\n*** Add File: ${target}\n+oi\n*** End Patch\n` })),
    },
  })
  delete process.env.CODEX_HOME
  await backend.close()
}

/** Os eventos da API Responses para um comando: pelo `exec` do modo de código ou pela função direta. */
function codexCall(request, step, id) {
  const names = [...(request.tools ?? []), ...(request.input ?? []).flatMap((item) => (item.type === 'additional_tools' ? item.tools.flatMap((tool) => tool.tools ?? [tool]) : []))]
  const codeMode = names.some((tool) => tool.name === 'exec' && tool.type === 'custom')
  const base = { id: `ctc_${id}`, call_id: `call_${id}` }
  let item
  if (codeMode) {
    const input = step.patch
      ? `const r = await tools.apply_patch(${JSON.stringify(step.patch)}); text(r)`
      : `const r = await tools.exec_command(${JSON.stringify(step)}); text(r)`
    item = { type: 'custom_tool_call', ...base, name: 'exec', input }
  } else if (step.patch) {
    item = { type: 'custom_tool_call', ...base, name: 'apply_patch', input: step.patch }
  } else {
    const name = ['exec_command', 'shell_command'].find((candidate) => names.some((tool) => tool.name === candidate))
    if (!name) throw new Error(`o Codex não ofereceu ferramenta de comando: ${names.map((tool) => tool.name ?? tool.type).join(',')}`)
    const { cmd, ...rest } = step
    item = { type: 'function_call', ...base, name, arguments: JSON.stringify({ [name === 'shell_command' ? 'command' : 'cmd']: cmd, ...rest }) }
  }
  const response = { id: `resp_${id}` }
  const usage = { input_tokens: 12, output_tokens: 20, total_tokens: 32, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } }
  return [
    { type: 'response.created', response },
    { type: 'response.output_item.added', output_index: 0, item },
    { type: 'response.output_item.done', output_index: 0, item },
    { type: 'response.completed', response: { ...response, usage } },
  ].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)
}

async function runGemini() {
  const cwd = workdir('gemini')
  const script = {}
  const backend = await startFakeGemini({
    parts: (body) => {
      const { contents = [] } = JSON.parse(body)
      const done = contents.flatMap((content) => content.parts ?? []).filter((part) => part.functionResponse).length
      const step = script.steps?.[done]
      return step ? [{ functionCall: step }] : null
    },
  })
  // O mesmo `settings.json` que o app grava na conta do Gemini por chave de API.
  const geminiHome = path.join(root, 'gemini', 'home')
  fs.mkdirSync(path.join(geminiHome, '.gemini'), { recursive: true })
  fs.writeFileSync(path.join(geminiHome, '.gemini', 'settings.json'), JSON.stringify({
    security: { auth: { selectedType: 'gemini-api-key' } },
    general: { enableAutoUpdate: false, enableAutoUpdateNotification: false },
  }))
  Object.assign(process.env, {
    GEMINI_CLI_HOME: geminiHome,
    GEMINI_CLI_TRUST_WORKSPACE: 'true',
    GEMINI_API_KEY: 'chave-falsa-da-validacao',
    GOOGLE_GEMINI_BASE_URL: backend.url,
    // Se algo voltar a pedir o login do Google, ele não abre o navegador de ninguém.
    NO_BROWSER: 'true',
  })
  const shell = (command) => ({ name: 'run_shell_command', args: { command } })
  script.common = (dir) => [
    { name: 'read_file', args: { file_path: path.join(dir, 'leia.txt') } },
    { name: 'write_file', args: { file_path: path.join(dir, 'novo.txt'), content: 'oi\n' } },
    shell('git status'),
    shell('node --version'),
  ]
  await permissionScenarios({
    cli: 'gemini',
    model: { id: 'gemini', name: 'Gemini', command: 'gemini', source: 'cli', cliType: 'gemini-acp', providerModel: 'gemini-2.5-flash' },
    cwd,
    script,
    cases: { arquivo: (name) => fileCase(cwd, name, (target) => shell(writeCommand(target))) },
  })
  for (const key of ['GEMINI_CLI_HOME', 'GEMINI_CLI_TRUST_WORKSPACE', 'GEMINI_API_KEY', 'GOOGLE_GEMINI_BASE_URL', 'NO_BROWSER']) delete process.env[key]
  await backend.close()
}

// Preço do Haiku 4.5 por token, para conferir a conta que a CLI faz (US$ 1 e US$ 5 por milhão).
const HAIKU = { input: 1e-6, output: 5e-6 }

async function runClaude() {
  const cwd = workdir('claude')
  const config = path.join(root, 'claude', 'config')
  fs.mkdirSync(config, { recursive: true })
  fs.writeFileSync(path.join(config, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true }))
  const asked = []
  let turns = 0
  let outputTokens = 1000
  const backend = await startFakeAnthropic({
    cwd,
    reply: (request) => {
      const content = request.messages?.findLast((message) => message.role === 'user')?.content
      const text = typeof content === 'string' ? content : (content ?? []).filter((block) => block.type === 'text').map((block) => block.text).join('\n')
      // Retorno dos sub-agentes (repete o pedido de cada um, por isso vem antes): o orquestrador
      // pede o próximo, ou encerra quando o último não rodou.
      if (text.includes('--- Agente a')) {
        turns += 1
        const done = /FEITO-a(\d)/.exec(text)
        return { text: spawnLines(done ? Number(done[1]) + 1 : 4) }
      }
      const agent = /\[agente a(\d)\]/.exec(text)
      if (agent) {
        asked.push(`a${agent[1]}`)
        // 12 mil tokens de saída no Haiku = US$ 0,06, acima do teto de 0,05.
        return { text: `FEITO-a${agent[1]}`, outputTokens: 12_000 }
      }
      if (text.includes('[orquestre]')) return { text: spawnLines(1) }
      return { text: 'Certo.', outputTokens }
    },
  })
  Object.assign(process.env, {
    CLAUDE_CONFIG_DIR: config,
    ANTHROPIC_BASE_URL: backend.url,
    ANTHROPIC_AUTH_TOKEN: 'chave-falsa-da-validacao',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
    DISABLE_AUTOUPDATER: '1',
  })
  const model = { id: 'claude', name: 'Claude Haiku', command: 'claude', source: 'cli', cliType: 'claude', providerModel: 'claude-haiku-4-5' }

  // Custo por resposta no processo persistente: a CLI informa o acumulado, o app a diferença.
  const sessionId = 'claude-custo'
  const shown = []
  const totals = []
  for (const tokens of [1000, 2000, 3000]) {
    outputTokens = tokens
    const { end } = await runTurn({ sessionId, cwd, model, settings: {}, prompt: `resposta de ${tokens}`, answer: async () => true })
    shown.push(end?.cost)
    const raw = spawned.findLast((item) => item.sessionId === sessionId).stdout.split('\n').filter((line) => line.includes('"total_cost_usd"'))
    totals.push(raw.length ? JSON.parse(raw.at(-1)).total_cost_usd : undefined)
  }
  const near = (a, b) => Math.abs(a - b) < 1e-6
  const diffs = totals.map((total, index) => total - (totals[index - 1] ?? 0))
  const expected = [1000, 2000, 3000].map((tokens) => tokens * HAIKU.output + 12 * HAIKU.input)
  measures.claudeCusto = { mostradoPeloApp: shown, acumuladoDaCli: totals, contaPeloPreco: expected }
  check('claude: um processo só nas três respostas', spawned.filter((item) => item.sessionId === sessionId).length === 1)
  check('claude: cada resposta mostra só a própria diferença', shown.every((cost, index) => near(cost, diffs[index])), measures.claudeCusto)
  check('claude: a soma do app é o acumulado da CLI', near(shown.reduce((sum, cost) => sum + cost, 0), totals.at(-1)))
  check('claude: o acumulado da CLI bate com tokens × preço do Haiku', near(totals.at(-1), expected.reduce((sum, value) => sum + value, 0)))
  await invoke('cli:reset-thread', { threadId: sessionId })

  // Teto de US$ 0,05 com sub-agentes: cartão, "Continuar" libera mais um teto, "Parar" não abre o seguinte.
  const from = events.length
  const parent = 'claude-teto'
  const settings = { maxCostEstimate: 0.05, maxTurns: 6 }
  await invoke('cli:send', { sessionId: parent, threadId: parent, prompt: '[orquestre] três tarefas, uma de cada vez', model, cwd, orchestratorSettings: settings, availableModels: [model] })
  const first = await waitEvent(from, isCard)
  check('teto: o segundo sub-agente para no cartão', first?.kind === 'cost' && asked.join() === 'a1', first ? { titulo: first.reason, gasto: first.spentUsd, teto: first.capUsd, abertos: asked.slice() } : diagnose(parent))
  if (!first) return
  const afterFirst = events.length
  await invoke('cli:provider-switch:respond', { decisionId: first.decisionId, accept: true })
  const second = await waitEvent(afterFirst, isCard)
  check('teto: "Continuar" abre o sub-agente e libera só mais um teto', second?.kind === 'cost' && asked.join() === 'a1,a2' && near(second.capUsd, first.spentUsd + 0.05), second ? { gasto: second.spentUsd, teto: second.capUsd, abertos: asked.slice() } : diagnose(parent))
  if (!second) return
  const afterSecond = events.length
  const turnsBefore = turns
  await invoke('cli:provider-switch:respond', { decisionId: second.decisionId, accept: false })
  await sleep(8000)
  const closing = events.slice(afterSecond).filter((event) => /teto de custo/i.test(`${event.message ?? ''} ${event.text ?? ''} ${event.error ?? ''} ${event.chunk ?? ''}`))
  check('teto: "Parar" encerra sem abrir o terceiro', asked.join() === 'a1,a2' && closing.length > 0, { abertos: asked.slice(), aviso: closing[0]?.message ?? closing[0]?.chunk ?? null })
  // O motivo volta ao orquestrador, que fecha com um turno (esse ainda custa); nenhum cartão novo.
  measures.claudeTurnosDepoisDoParar = turns - turnsBefore
  check('teto: depois do "Parar" há um só turno de fecho e nenhum cartão novo', turns - turnsBefore === 1 && !events.slice(afterSecond).some(isCard), { turnos: turns - turnsBefore })
  measures.claudeTeto = { primeiroCartao: { gasto: first.spentUsd, teto: first.capUsd }, segundoCartao: { gasto: second.spentUsd, teto: second.capUsd } }
  await invoke('cli:reset-thread', { threadId: parent })
}

function spawnLines(number) {
  if (number > 3) return JSON.stringify({ type: 'final_answer', content: 'Pronto.' })
  return [
    JSON.stringify({ type: 'spawn_agent', agentId: `a${number}`, cliType: 'claude', prompt: `[agente a${number}] responda em uma frase` }),
    JSON.stringify({ type: 'awaiting_agents', agentIds: [`a${number}`] }),
  ].join('\n')
}

main().finally(() => {
  for (const item of spawned) {
    if (item.child.exitCode !== null) continue
    if (WINDOWS) {
      try { execFileSync('taskkill', ['/pid', String(item.child.pid), '/t', '/f'], { stdio: 'ignore' }) } catch { /* já saiu */ }
    } else item.child.kill('SIGKILL')
  }
  const failed = checks.filter((item) => !item.ok).length
  fs.writeFileSync(path.join(saida, 'resultado.json'), JSON.stringify({ plataforma: process.platform, measures, checks }, null, 2))
  console.log(`${checks.length - failed}/${checks.length} conferências ok`)
  process.exit(failed || !checks.length ? 1 : 0)
})
