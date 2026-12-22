'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { listExternalClaudeSessions, listProcesses } = require('./claude-external-sessions.cjs')

const APP = 100
const STARTED = 1_000_000

function claudeDir(t, records) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-externas-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'sessions'))
  for (const record of records) {
    fs.writeFileSync(path.join(dir, 'sessions', `${record.pid}.json`), JSON.stringify(record))
  }
  return dir
}

const proc = (ppid, startedMs = STARTED - 5000) => ({ ppid, startedMs })

test('só a sessão aberta fora do app aparece, e some ao encerrar', async (t) => {
  const record = (pid, extra) => ({ pid, startedAt: STARTED, cwd: path.join('base', 'projeto'), ...extra })
  const dir = claudeDir(t, [
    record(1, { name: 'fora', status: 'busy', messagingSocketPath: 'segredo' }),
    record(2, { name: 'bloco do app' }),
    record(3, { status: 'idle' }),
    record(4, { name: 'PID reaproveitado' }),
    record(5, { name: 'arquivo que sobrou' }),
  ])
  fs.writeFileSync(path.join(dir, 'sessions', '1.abc.key'), 'chave')
  fs.writeFileSync(path.join(dir, 'sessions', '6.json'), '{pela metade')

  const processes = new Map([
    [APP, proc(1000, 1000)],
    [20, proc(APP, 2000)], // o shell do bloco
    [2, proc(20)],
    [1, proc(50)],
    [3, proc(0)],
    [4, proc(0, STARTED + 3_600_000)],
  ])
  let listed = 0
  const options = {
    roots: [{ dir, accountId: 'conta-a' }, { dir: path.join(dir, 'nao-existe'), accountId: null }],
    appPid: APP,
    readProcesses: async () => {
      listed += 1
      return processes
    },
    alive: (pid) => processes.has(pid),
  }

  assert.deepEqual(await listExternalClaudeSessions(options), [
    { pid: 1, accountId: 'conta-a', name: 'fora', idle: false },
    { pid: 3, accountId: 'conta-a', name: 'projeto', idle: true },
  ])

  processes.delete(1)
  processes.delete(3)
  assert.deepEqual(await listExternalClaudeSessions(options), [])

  listed = 0
  assert.deepEqual(await listExternalClaudeSessions({ ...options, alive: () => false }), [])
  assert.equal(listed, 0, 'sem sessão viva, os processos da máquina não são listados')
})

test('lê pai e nascimento de cada processo no Windows e no ps', async () => {
  const windows = await listProcesses({ platform: 'win32', run: async () => ({ stdout: '10 4 123456\r\n\r\n' }) })
  assert.deepEqual([...windows], [[10, { ppid: 4, startedMs: 123456 }]])

  const unix = await listProcesses({
    platform: 'linux',
    now: () => 100_000_000,
    run: async () => ({ stdout: '   10     4       01:05\n   11    10  1-00:00:02\n' }),
  })
  assert.deepEqual([...unix], [
    [10, { ppid: 4, startedMs: 100_000_000 - 65_000 }],
    [11, { ppid: 10, startedMs: 100_000_000 - 86_402_000 }],
  ])
})
