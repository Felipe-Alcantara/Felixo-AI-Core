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
  const orphan = stay('remote-control', '--settings', '/dados do João/server-abc.json')
  const reused = stay('outro-programa')
  const otherProfile = stay('remote-control', '--settings', '/outro perfil/server-abc.json')
  await sleep(300)
  const { LC_ALL } = process.env
  process.env.LC_ALL = 'C' // como no app aberto pelo Finder: o `ps` não mostraria o "ã"
  t.after(() => (LC_ALL === undefined ? delete process.env.LC_ALL : (process.env.LC_ALL = LC_ALL)))

  await endOrphans([
    // Pelo atalho .cmd do Windows, o processo anotado (o cmd.exe) morre com o app e o servidor fica, com outro PID.
    { pid: 999_999, settings: '/dados do João/server-abc.json' },
    { pid: reused.pid, settings: '/dados do João/server-def.json' },
  ])
  for (let tries = 0; alive(orphan) && tries < 60; tries += 1) await sleep(50)
  assert.deepEqual([alive(orphan), alive(reused), alive(otherProfile)], [false, true, true])
})

test('sem sobra não roda comando nenhum, e registro estranho não derruba a abertura', async () => {
  const run = () => assert.fail('não devia listar processos')
  await endOrphans([], { run })
  await endOrphans(null, { run })
  await endOrphans([{ pid: 1, settings: 3 }, null], { run })
})
