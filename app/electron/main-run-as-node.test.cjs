const test = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const { spawnSync } = require('node:child_process')

test('main.cjs aberto com ELECTRON_RUN_AS_NODE diz o motivo e sai com erro', () => {
  const result = spawnSync(process.execPath, [path.join(__dirname, 'main.cjs')], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    encoding: 'utf8',
    timeout: 30_000,
  })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /^\[felixo\].*ELECTRON_RUN_AS_NODE/)
})
