require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const Module = require('node:module')

const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { once() {}, getPath: () => os.tmpdir() },
      ipcMain: { handle: (name, handler) => handlers.set(name, handler), on() {} },
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const { registerCliIpcHandlers } = require('./ipc-handlers.cjs')
Module._load = originalLoad

// `gemini` de mentira: anota os argumentos e, com o arquivo `perdida`, recusa o `--resume` como a CLI real.
const FAKE_GEMINI = `
const fs = require('node:fs')
const path = require('node:path')
const args = process.argv.slice(2)
const log = path.join(__dirname, 'calls.log')
fs.appendFileSync(log, JSON.stringify(args) + '\\n')
if (args[0] === '--resume' && fs.existsSync(path.join(__dirname, 'perdida'))) {
  process.stderr.write('Error resuming session: No previous sessions found for this project.\\n')
  process.exit(42)
}
const id = args[0] === '--resume' ? args[1] : 'sessao-' + fs.readFileSync(log, 'utf8').trim().split('\\n').length
const lines = [{ type: 'init', session_id: id }]
// Resposta que entra no orquestrador (o mesmo protocolo de uma delegação).
if (args.some((arg) => arg.endsWith('-orquestra'))) lines.push({ type: 'message', role: 'assistant', content: JSON.stringify({ type: 'final_answer', content: 'ok' }) })
lines.push({ type: 'result' })
process.stdout.write(lines.map((line) => JSON.stringify(line)).join('\\n') + '\\n')
`

test('chat do Gemini no -p: retoma pelo ID e volta ao histórico se a conversa sumiu ou passou pelo orquestrador', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gemini-retoma-'))
  fs.writeFileSync(path.join(dir, 'falso.cjs'), FAKE_GEMINI)
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(dir, 'gemini.cmd'), `@"${process.execPath}" "%~dp0falso.cjs" %*\r\n`)
  } else {
    fs.writeFileSync(path.join(dir, 'gemini'), `#!/bin/sh\nexec '${process.execPath}' '${path.join(dir, 'falso.cjs')}' "$@"\n`, { mode: 0o755 })
  }
  const previousPaths = process.env.FELIXO_CLI_PATHS
  process.env.FELIXO_CLI_PATHS = dir
  t.after(() => {
    if (previousPaths === undefined) delete process.env.FELIXO_CLI_PATHS
    else process.env.FELIXO_CLI_PATHS = previousPaths
  })

  const events = []
  const webContents = { isDestroyed: () => false, send: (channel, event) => events.push({ channel, ...event }) }
  registerCliIpcHandlers(() => ({ webContents }), { getCliVersion: () => '0.74.1' })
  let turn = 0
  async function send({ suffix = '' } = {}) {
    turn += 1
    const sessionId = `turno-${turn}`
    await handlers.get('cli:send')({ sender: webContents }, {
      sessionId,
      threadId: 'conversa',
      prompt: `completo-${turn}${suffix}`,
      resumePrompt: `curto-${turn}${suffix}`,
      model: { cliType: 'gemini', name: 'Gemini' },
      cwd: dir,
    })
    const deadline = Date.now() + 15_000
    const ended = () => events.find((e) => e.channel === 'cli:stream' && e.sessionId === sessionId && ['done', 'final_answer', 'error'].includes(e.type))
    while (!ended()) {
      assert.ok(Date.now() < deadline, `o turno ${turn} não terminou`)
      await new Promise((resolve) => setTimeout(resolve, 25))
    }
    assert.notEqual(ended().type, 'error', ended().message)
  }
  const calls = () => fs.readFileSync(path.join(dir, 'calls.log'), 'utf8').trim().split('\n').map((line) => {
    const args = JSON.parse(line)
    return `${args[0] === '--resume' ? `${args[1]} ` : ''}${args[args.indexOf('--prompt') + 1]}`
  })

  await send()
  await send()
  fs.writeFileSync(path.join(dir, 'perdida'), '')
  await send() // a CLI recusa: o mesmo pedido volta inteiro, sem erro na tela
  fs.rmSync(path.join(dir, 'perdida'))
  await send()
  await send({ suffix: '-orquestra' })
  await send()

  assert.deepEqual(calls(), [
    'completo-1',
    'sessao-1 curto-2',
    'sessao-1 curto-3',
    'completo-3',
    'sessao-4 curto-4',
    'sessao-4 curto-5-orquestra',
    'completo-6',
  ])
})
