const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const test = require('node:test')
const { setTimeout: sleep } = require('node:timers/promises')
const { endOrphans } = require('./phone-orphans.cjs')

const alive = (child) => child.exitCode === null && child.signalCode === null

test('servidor que sobrou de uma queda do app é encerrado; PID que virou outro programa, não', { timeout: 60_000 }, async (t) => {
  const stay = (...args) => {
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', ...args], { detached: process.platform !== 'win32', stdio: 'ignore', windowsHide: true })
    t.after(() => child.kill('SIGKILL'))
    return child
  }
  const orphan = stay('remote-control', '--settings', '/dados do app/server-abc.json')
  const other = stay('outro-programa')
  await sleep(300)

  await endOrphans([
    { pid: orphan.pid, settings: '/dados do app/server-abc.json' },
    { pid: other.pid, settings: '/dados do app/server-def.json' },
  ])
  for (let tries = 0; alive(orphan) && tries < 60; tries += 1) await sleep(50)
  assert.deepEqual([alive(orphan), alive(other)], [false, true])
})

test('sem sobra não roda comando nenhum, e registro estranho não derruba a abertura', async () => {
  const run = () => assert.fail('não devia listar processos')
  await endOrphans([], { run })
  await endOrphans(null, { run })
  await endOrphans([{ pid: 'x; rm', settings: 'server-a.json' }, null], { run })
})
