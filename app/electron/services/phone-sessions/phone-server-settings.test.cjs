const assert = require('node:assert/strict')
const test = require('node:test')
const { googlePermissions } = require('../claude-google-connectors.cjs')
const { serverSettings } = require('./phone-server-settings.cjs')

const build = (options) => serverSettings({ command: 'node "gancho.cjs"', fullAccess: false, gmailComEnvio: false, version: '2.1.358', ...options })

// Sem o `continue`, um gancho que falha no Windows sem Git Bash nega a permissão que a pessoa daria.
test('cada momento da conversa avisa o app', () => {
  const { hooks } = build()
  assert.deepEqual(Object.keys(hooks), [
    'SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'SessionEnd', 'Interrupt',
  ])
  assert.deepEqual(hooks.Stop, [{ hooks: [{ type: 'command', command: 'node "gancho.cjs"', timeout: 10, onFailure: 'continue' }] }])
})

test('Interrupt só entra na versão que o conhece: evento desconhecido faria o servidor recusar o arquivo', () => {
  assert.equal('Interrupt' in build({ version: '2.1.334' }).hooks, false)
  assert.equal('Interrupt' in build({ version: '2.1.335' }).hooks, true)
})

test('o modo segue o acesso total, e as regras do Google valem nos dois', () => {
  for (const [fullAccess, defaultMode] of [[true, 'bypassPermissions'], [false, 'default']]) {
    assert.deepEqual(build({ fullAccess }).permissions, { ...googlePermissions(false), defaultMode })
  }
  assert.deepEqual(build({ gmailComEnvio: true }).permissions.ask, googlePermissions(true).ask)
})
