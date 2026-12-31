require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { setTimeout: sleep } = require('node:timers/promises')
const { classifyFailure, createPhoneServer } = require('./phone-server.cjs')

const FAKE = path.join(__dirname, '../../__fixtures__/claude-de-mentira.cjs')
const settle = () => new Promise((resolve) => setImmediate(resolve))

/** Relógio na mão: `advance` dispara o que venceu, na ordem. */
function clock() {
  let now = 0
  let next = 1
  const timers = new Map()
  return {
    setTimeoutFn: (run, ms) => (timers.set(next, { run, at: now + ms }), next++),
    clearTimeoutFn: (id) => timers.delete(id),
    now: () => now,
    pending: () => [...timers.values()].map(({ at }) => at - now),
    async advance(ms) {
      const end = now + ms
      for (;;) {
        const due = [...timers].filter(([, { at }]) => at <= end).sort((a, b) => a[1].at - b[1].at)[0]
        if (!due) break
        timers.delete(due[0])
        now = due[1].at
        due[1].run()
        await settle()
      }
      now = end
    },
  }
}

function harness(t, options = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'pasta-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const time = clock()
  const children = []
  const killed = []
  const states = []
  const server = createPhoneServer({
    folder,
    prepare: () => ({ command: 'claude', args: ['remote-control'], env: {} }),
    onChange: () => states.push(server.status().state),
    spawn: (command, args, spawnOptions) => {
      const child = Object.assign(new EventEmitter(), { pid: 100 + children.length, stdout: new EventEmitter(), stderr: new EventEmitter(), command, args, spawnOptions })
      children.push(child)
      return child
    },
    killTree: async ({ pid }) => {
      killed.push(pid)
      children.find((child) => child.pid === pid).emit('close', null, 'SIGTERM')
    },
    ...time,
    ...options,
  })
  const exit = async (text = '') => {
    const child = children.at(-1)
    if (text) child.stderr.emit('data', text)
    child.emit('close', 1, null)
    await settle()
  }
  return { folder, time, children, killed, states, server, exit }
}

test('cada recusa do Claude vira um motivo que a tela sabe explicar', () => {
  const cases = {
    trust: 'Error: Workspace not trusted. Please run `claude` in /projeto first to review and accept the workspace trust dialog.',
    consent: 'Remote Control did not start: "Enable Remote Control?" got no answer. Run `claude remote-control` at a terminal and answer y once; it won\'t ask again.',
    settings: 'Error: Remote Control did not start, because sessions would skip part or all of the --settings file ./rc.json: Invalid or malformed JSON',
  }
  for (const [reason, output] of Object.entries(cases)) assert.equal(classifyFailure(output), reason)
  for (const output of [
    'You must be logged in to use Remote Control. Remote Control is only available with claude.ai subscriptions.',
    'Remote Control requires claude.ai subscription auth. ANTHROPIC_API_KEY is set, so this session is using API-key auth',
    'Remote Control requires a full-scope login token.',
    'Poll: Authentication failed (401)',
  ]) assert.equal(classifyFailure(output), 'login', output)
  assert.equal(classifyFailure('fetch failed'), null)
})

test('sobe na pasta e conta como no ar depois de 4 segundos vivo', async (t) => {
  const { server, children, time, folder } = harness(t)
  server.start()
  // O PID já vale aqui: se o app cair agora, a próxima abertura precisa saber o que encerrar.
  assert.deepEqual([server.status().state, server.status().pid], ['starting', 100])
  assert.equal(children[0].spawnOptions.cwd, folder)
  await time.advance(4_000)
  assert.deepEqual([server.status().state, server.status().pid], ['running', 100])
})

test('servidor que cai volta com espera crescente, e um minuto no ar zera a espera', async (t) => {
  const { server, children, time, exit } = harness(t)
  server.start()
  for (const delay of [5_000, 15_000, 60_000, 300_000, 300_000]) {
    await exit('fetch failed')
    assert.equal(server.status().state, 'retrying')
    assert.match(server.status().message, /fetch failed/)
    assert.deepEqual(time.pending(), [delay])
    await time.advance(delay)
  }
  assert.equal(children.length, 6)
  await time.advance(60_000)
  await exit()
  assert.deepEqual(time.pending(), [5_000])
})

test('à espera da resposta da pessoa: tenta de novo a cada 15 segundos, por 10 minutos', async (t) => {
  const { server, children, time } = harness(t, {})
  server.start()
  for (let index = 0; index < 41; index += 1) {
    children.at(-1).stderr.emit('data', 'Error: Workspace not trusted.')
    children.at(-1).emit('close', 1, null)
    await settle()
    assert.deepEqual([server.status().state, server.status().reason], ['blocked', 'trust'])
    await time.advance(15_000)
  }
  assert.equal(children.length, 41)
  assert.deepEqual(time.pending(), [])
  server.retry()
  assert.equal(children.length, 42)
  assert.equal(server.status().state, 'starting')
})

test('a tentativa automática não tira da tela a pergunta nem o botão de responder', async (t) => {
  const { server, time, exit, states } = harness(t)
  server.start()
  await exit('Error: Workspace not trusted.')
  states.length = 0
  await time.advance(15_000)
  assert.deepEqual([server.status().state, server.status().reason, server.status().pid], ['blocked', 'trust', 101])
  await exit('Error: Workspace not trusted.')
  await time.advance(15_000 + 20_000)
  assert.deepEqual([...new Set(states)], ['blocked', 'running'])
})

test('"Tentar de novo" com a tentativa automática já no ar não sobe um segundo servidor', async (t) => {
  const { server, children, time, exit } = harness(t)
  server.start()
  await exit('Error: Workspace not trusted.')
  await time.advance(15_000)
  server.retry()
  assert.equal(children.length, 2)
})

test('depois de uma pergunta, só conta como no ar com a conexão feita ou 20 segundos vivo: recusa lenta não encerra o terminal da resposta', async (t) => {
  const { server, children, time, exit } = harness(t)
  server.start()
  await exit('Error: Workspace not trusted.')
  await time.advance(15_000 + 6_000)
  assert.equal(server.status().state, 'blocked')
  await exit('Error: Workspace not trusted.')
  server.retry()
  await time.advance(6_000)
  assert.equal(server.status().state, 'starting')
  children.at(-1).stdout.emit('data', 'Continue coding in the Claude app or https://claude.ai/code/session_1')
  assert.equal(server.status().state, 'running')
})

test('sem login não fica tentando: espera a pessoa', async (t) => {
  const { server, time, exit } = harness(t)
  server.start()
  await exit('You must be logged in to use Remote Control.')
  assert.deepEqual([server.status().state, server.status().reason, time.pending().length], ['blocked', 'login', 0])
})

test('pasta que sumiu: não chama o Claude, avisa e tenta de novo depois (disco de rede que ainda não montou)', async (t) => {
  const { server, folder, children, time } = harness(t)
  fs.rmdirSync(folder)
  server.start()
  assert.deepEqual([children.length, server.status().state, server.status().reason], [0, 'retrying', 'folder'])
  fs.mkdirSync(folder)
  await time.advance(5_000)
  assert.equal(children.length, 1)
})

test('pasta de rede fora do ar (o sistema devolve erro, não "não existe") também espera e tenta de novo', async (t) => {
  let offline = true
  const { server, children, time } = harness(t, {
    isDirectory: () => {
      if (offline) throw Object.assign(new Error('UNKNOWN: unknown error, stat'), { code: 'UNKNOWN' })
      return true
    },
  })
  server.start()
  assert.deepEqual([server.status().state, server.status().reason], ['retrying', 'folder'])
  await time.advance(5_000)
  assert.equal(server.status().state, 'retrying')
  offline = false
  await time.advance(15_000)
  assert.equal(children.length, 1)
})

test('parar encerra o processo e nada nasce depois, nem com uma nova tentativa marcada', async (t) => {
  const { server, children, killed, time, exit } = harness(t)
  server.start()
  await server.stop()
  assert.deepEqual([killed, server.status().state], [[100], 'off'])

  server.start()
  await exit('fetch failed')
  await server.stop()
  await time.advance(600_000)
  server.retry()
  assert.equal(children.length, 2)
  assert.equal(server.status().state, 'off')
})

test('Claude que não abre: explica e tenta de novo, sem derrubar o app', async (t) => {
  const { server, children, time } = harness(t)
  server.start()
  children[0].emit('error', Object.assign(new Error('spawn claude ENOENT'), { code: 'ENOENT' }))
  await settle()
  assert.equal(server.status().state, 'retrying')
  assert.match(server.status().message, /ENOENT/)
  assert.deepEqual(time.pending(), [5_000])
})

const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

test('de verdade, com o claude de mentira: parar leva junto o servidor e as conversas dele', { timeout: 30_000 }, async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'servidor-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 }))
  const settings = path.join(folder, 'settings.json')
  fs.writeFileSync(settings, '{}')
  const server = createPhoneServer({
    folder,
    prepare: () => ({
      command: process.execPath,
      args: [FAKE, 'remote-control', '--settings', settings, '--permission-mode', 'default'],
      env: { ...process.env, FELIXO_FAKE_CLAUDE_DIR: folder, CLAUDE_CONFIG_DIR: path.join(folder, 'config') },
    }),
    onChange: () => {},
  })
  server.start()
  const log = path.join(folder, 'servidores.log')
  const born = () => (fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').map((line) => JSON.parse(line)) : [])
  while (born().length < 2) await sleep(50)
  const pids = born().map(({ pid }) => pid)
  assert.deepEqual(born().map(({ papel }) => papel), ['servidor', 'sessao'])
  assert.deepEqual(pids.map(alive), [true, true])

  await server.stop()
  for (let tries = 0; pids.some(alive) && tries < 60; tries += 1) await sleep(50)
  assert.deepEqual(pids.map(alive), [false, false])
})
