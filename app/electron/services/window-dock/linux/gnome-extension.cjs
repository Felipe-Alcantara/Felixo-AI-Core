'use strict'

/**
 * Instala e remove a extensão do GNOME do encaixe. Só quem chama é o processo
 * principal, depois de a pessoa confirmar no diálogo. O GNOME só carrega
 * extensão nova no próximo login.
 */

const childProcess = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const UUID = 'janelas@felixo-ai-core'
const SOURCE = path.join(__dirname, 'gnome-extension')
const FILES = ['metadata.json', 'extension.js']
const SETTINGS = ['org.gnome.shell', 'enabled-extensions']

const extensionDirectory = (env = process.env) =>
  path.join(env.XDG_DATA_HOME || path.join(env.HOME || os.homedir(), '.local', 'share'), 'gnome-shell', 'extensions', UUID)

const isInstalled = (env) => fs.existsSync(path.join(extensionDirectory(env), 'metadata.json'))

const run = (args) =>
  new Promise((resolve, reject) => {
    childProcess.execFile('gsettings', args, { timeout: 5000 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))))
  })

/** `['a', 'b']` (ou `@as []`) do gsettings com o UUID posto ou tirado. */
async function setEnabled(enabled, gsettings) {
  const current = [...(await gsettings(['get', ...SETTINGS])).matchAll(/'([^']*)'/g)].map((match) => match[1])
  const others = current.filter((uuid) => uuid !== UUID)
  const next = enabled ? [...others, UUID] : others
  await gsettings(['set', ...SETTINGS, `[${next.map((uuid) => `'${uuid}'`).join(', ')}]`])
}

async function installExtension({ env = process.env, execPath = process.execPath, gsettings = run } = {}) {
  const directory = extensionDirectory(env)
  fs.mkdirSync(directory, { recursive: true })
  for (const file of FILES) fs.writeFileSync(path.join(directory, file), fs.readFileSync(path.join(SOURCE, file)))
  // Quem pode chamar a extensão: este executável (no AppImage, o de dentro da montagem).
  const allowed = { exe: fs.realpathSync(execPath), appImage: Boolean(env.APPIMAGE) }
  fs.writeFileSync(path.join(directory, 'allowed.json'), JSON.stringify(allowed), { mode: 0o600 })
  await setEnabled(true, gsettings)
}

async function removeExtension({ env = process.env, gsettings = run } = {}) {
  // Desligar primeiro: a extensão devolve as janelas ao ser desligada.
  await setEnabled(false, gsettings)
  const directory = extensionDirectory(env)
  for (const file of [...FILES, 'allowed.json']) {
    const target = path.join(directory, file)
    if (fs.existsSync(target)) fs.unlinkSync(target)
  }
  if (fs.existsSync(directory) && fs.readdirSync(directory).length === 0) fs.rmdirSync(directory)
}

module.exports = { UUID, extensionDirectory, installExtension, isInstalled, removeExtension }
