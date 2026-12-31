'use strict'

/**
 * @module phone-server-settings
 * O `--settings` do servidor do Remote Control: os ganchos que avisam o app e as regras que todo agente
 * do app recebe. O arquivo não pode mudar com o servidor no ar (o Claude para de abrir sessões novas).
 */

const { compareCliVersions } = require('../cli-auto-install-plan.cjs')
const { googlePermissions } = require('../claude-google-connectors.cjs')
const { EVENTS } = require('./phone-events.cjs')

/** Primeira versão em que `claude remote-control` aceita `--settings`. */
const MINIMUM_VERSION = '2.1.321'
// Evento que a versão não conhece faz o servidor recusar o arquivo inteiro.
const INTERRUPT_VERSION = '2.1.335'

function serverSettings({ command, fullAccess, gmailComEnvio, version }) {
  // Só avisa: falhando, a ação segue (sem isto, no Windows sem Git Bash, a permissão seria negada).
  const hook = { type: 'command', command, timeout: 10, onFailure: 'continue' }
  const knowsInterrupt = [0, 1].includes(compareCliVersions(version, INTERRUPT_VERSION))
  const events = knowsInterrupt ? EVENTS : EVENTS.filter((event) => event !== 'Interrupt')
  return {
    permissions: { ...googlePermissions(gmailComEnvio), defaultMode: fullAccess ? 'bypassPermissions' : 'default' },
    hooks: Object.fromEntries(events.map((event) => [event, [{ hooks: [hook] }]])),
  }
}

module.exports = { MINIMUM_VERSION, serverSettings }
