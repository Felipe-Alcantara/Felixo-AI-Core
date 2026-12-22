'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/**
 * `cli:stop` com os handlers de verdade: só o Electron e o gerenciador de processos
 * são dublês. O processo "morto" continua entregando saída, como o real entre o
 * sinal e o `close`.
 */

const test = require('node:test')
const assert = require('node:assert/strict')
const { EventEmitter } = require('node:events')
const Module = require('node:module')
const { PassThrough } = require('node:stream')

const handlers = new Map()
const spawned = []

class FakeCliProcessManager {
  processes = new Map()

  spawn(sessionId) {
    const child = Object.assign(new EventEmitter(), {
      pid: spawned.length + 1,
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      stderr: new PassThrough(),
    })
    this.processes.set(sessionId, child)
    spawned.push({ threadId: sessionId, child })
    return child
  }

  get(sessionId) {
    return this.processes.get(sessionId) ?? null
  }

  has(sessionId) {
    return this.processes.has(sessionId)
  }

  write(sessionId) {
    return this.has(sessionId)
  }

  kill(sessionId) {
    return this.has(sessionId)
  }

  killAll() {}
}

const originalLoad = Module._load
Module._load = function (request, ...rest) {
  if (request === 'electron') {
    return { app: { getPath: () => process.cwd(), once: () => {} }, ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) } }
  }
  const loaded = originalLoad.call(this, request, ...rest)
  return request === './cli-process-manager.cjs' ? { ...loaded, CliProcessManager: FakeCliProcessManager } : loaded
}
const { registerCliIpcHandlers } = require('./ipc-handlers.cjs')
Module._load = originalLoad

const assistantText = (event) => ({
  type: 'stream_event',
  event: { type: 'content_block_delta', delta: { type: 'text_delta', text: JSON.stringify(event) } },
})
const spawnAgent = (agentId) => assistantText({ type: 'spawn_agent', agentId, cliType: 'claude', prompt: 'Revise.' })
const turnDone = { type: 'result', subtype: 'success', result: 'Feito.', session_id: 'sessao-claude' }

async function emit(process, payload) {
  process.child.stdout.write(`${JSON.stringify(payload)}\n`)
  await new Promise((resolve) => setTimeout(resolve, 50))
}

test('cli:stop: o que o turno reinvocado e a conversa ainda emitem não abre sub-agente nem vira erro no chat', async (t) => {
  const stream = []
  const webContents = {
    isDestroyed: () => false,
    send: (channel, payload) => channel === 'cli:stream' && stream.push(payload),
  }
  registerCliIpcHandlers(() => ({ isDestroyed: () => false, webContents }))
  const invoke = (channel, params) => handlers.get(channel)({ sender: webContents }, params)
  t.after(async () => {
    await invoke('cli:reset-thread', { threadId: 'thread-chat' })
    // Sem o `close`, os timers de cada processo seguram o fim do teste.
    for (const { child } of spawned) child.emit('close', 0, null)
  })

  const sent = await invoke('cli:send', {
    sessionId: 'sessao-chat',
    threadId: 'thread-chat',
    prompt: 'Peça uma revisão.',
    model: { id: 'claude', name: 'Claude', cliType: 'claude', command: 'claude' },
  })
  assert.equal(sent.ok, true, sent.message)

  const [conversation] = spawned
  await emit(conversation, spawnAgent('reviewer-1'))
  await emit(conversation, assistantText({ type: 'awaiting_agents', agentIds: ['reviewer-1'] }))
  await emit(conversation, turnDone)
  await emit(spawned[1], turnDone)
  assert.equal(spawned.length, 3, 'o sub-agente terminou e o orquestrador foi reinvocado')
  const reinvoked = spawned[2]
  assert.match(reinvoked.threadId, /:orchestrator-turn-2$/)

  assert.deepEqual(await invoke('cli:stop', { sessionId: 'sessao-chat', threadId: 'thread-chat' }), { ok: true })
  const afterStop = stream.length

  await emit(reinvoked, spawnAgent('writer-1'))
  await emit(conversation, spawnAgent('writer-2'))

  assert.equal(spawned.length, 3, 'nada novo roda depois do Parar')
  assert.deepEqual(stream.slice(afterStop), [], 'o chat não recebe erro nem sub-agente depois do Parar')
})
