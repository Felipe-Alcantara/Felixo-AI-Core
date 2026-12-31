'use strict'

/**
 * @module phone-events
 * O lado do app dos ganchos: instala o script e recolhe os eventos que ele grava. Arquivo, e não porta
 * local: nada fica escutando na máquina, e o que chegar com o app ocupado espera na pasta.
 */

const fs = require('node:fs')
const path = require('node:path')
const { isSafeSessionId } = require('../agent-session-discovery.cjs')

const EVENTS = ['SessionStart', 'UserPromptSubmit', 'PermissionRequest', 'Notification', 'Stop', 'StopFailure', 'SessionEnd', 'Interrupt']

function installPhoneHook(baseDir) {
  const eventsDir = path.join(baseDir, 'eventos')
  const script = path.join(baseDir, 'felixo-phone-hook.cjs')
  fs.mkdirSync(eventsDir, { recursive: true })
  fs.writeFileSync(script, fs.readFileSync(path.join(__dirname, 'phone-hook.cjs'), 'utf8'), 'utf8')
  return {
    eventsDir,
    commandFor: (server) => ['node', JSON.stringify(script), JSON.stringify(eventsDir), server].join(' '),
  }
}

const isText = (value) => typeof value === 'string' && value !== ''
const isValid = (event) =>
  EVENTS.includes(event?.event) &&
  isText(event.server) &&
  isSafeSessionId(event.sessionId) &&
  isText(event.cwd) &&
  isText(event.file) &&
  path.isAbsolute(event.file) &&
  event.file.endsWith('.jsonl') &&
  Number.isFinite(event.at)

/** Os eventos que chegaram, na ordem, apagando cada arquivo lido (o inválido também). */
function takePhoneEvents(eventsDir) {
  let names
  try {
    names = fs.readdirSync(eventsDir)
  } catch {
    return []
  }
  return names
    .filter((name) => name.endsWith('.json'))
    .sort()
    .flatMap((name) => {
      const file = path.join(eventsDir, name)
      try {
        const event = JSON.parse(fs.readFileSync(file, 'utf8'))
        return isValid(event) ? [event] : []
      } catch {
        return []
      } finally {
        try {
          fs.unlinkSync(file)
        } catch {
          // Já saiu, ou o sistema ainda o segura: a próxima leitura tenta de novo.
        }
      }
    })
}

module.exports = { EVENTS, installPhoneHook, takePhoneEvents }
