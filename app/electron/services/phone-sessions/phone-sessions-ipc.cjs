'use strict'

const { appText } = require('../../core/app-locale.cjs')

const isText = (value) => typeof value === 'string' && value !== ''
const PATCH = {
  enabled: (value) => typeof value === 'boolean',
  fullAccess: (value) => typeof value === 'boolean',
  accountId: (value) => value === null || isText(value),
  addFolder: isText,
  removeFolder: isText,
}
const isPatch = (patch) => {
  const entries = patch && typeof patch === 'object' ? Object.entries(patch) : []
  return entries.length > 0 && entries.every(([key, value]) => Object.hasOwn(PATCH, key) && PATCH[key](value))
}

/** @param {{ ipcMain: object, service: object, pickFolder: () => Promise<string | null> }} options */
function registerPhoneSessionsIpc({ ipcMain, service, pickFolder }) {
  const invalid = () => ({ ok: false, message: appText('Escolha inválida.', 'Invalid choice.') })
  const handle = (channel, isValid, run) =>
    ipcMain.handle(`phone-sessions:${channel}`, async (_event, payload) => {
      if (!isValid(payload)) return invalid()
      try {
        return (await run(payload)) ?? { ok: true }
      } catch (error) {
        return { ok: false, message: error instanceof Error ? error.message : String(error) }
      }
    })
  const always = () => true

  handle('status', always, () => service.status())
  handle('configure', isPatch, (patch) => service.configure(patch))
  handle('pick-folder', always, async () => {
    const addFolder = await pickFolder()
    return addFolder ? service.configure({ addFolder }) : { ok: true, cancelled: true }
  })
  handle('retry', isText, (folder) => service.retry(folder))
  handle('list', always, () => ({ ok: true, sessions: service.list() }))
  handle('placed', isText, (id) => service.placed(id))
  handle('conversation', isText, (id) => service.conversation(id))
}

module.exports = { registerPhoneSessionsIpc }
