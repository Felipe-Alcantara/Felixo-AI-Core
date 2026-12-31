const assert = require('node:assert/strict')
const test = require('node:test')
const { measureMemory } = require('./phone-memory.cjs')

test('mede a memória de um processo de verdade, em MB', async () => {
  const mb = await measureMemory(process.pid)
  assert.ok(mb > 5 && mb < 4000, String(mb))
})

test('processo que já saiu ou sem PID: sem número, sem erro', async () => {
  assert.equal(await measureMemory(null), null)
  assert.equal(await measureMemory(1, { run: async () => ({ stdout: 'INFO: nenhuma tarefa' }) }), null)
  assert.equal(await measureMemory(1, { run: async () => { throw new Error('saiu') } }), null)
})

test('atalho .cmd: o PID é do cmd.exe, e a memória dele não diz nada do Claude', async () => {
  const run = async () => ({ stdout: '"cmd.exe","42","Console","1","6.144 K"\r\n' })
  assert.equal(await measureMemory(42, { run, platformName: 'win32' }), null)
})

test('entende o milhar do tasklist em qualquer idioma', async () => {
  for (const memory of ['253.440 K', '253,440 K', '253 440 K']) {
    const run = async () => ({ stdout: `"claude.exe","42","Console","1","${memory}"\r\n` })
    assert.equal(await measureMemory(42, { run, platformName: 'win32' }), 248)
  }
})
