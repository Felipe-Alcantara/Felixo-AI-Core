'use strict'

/**
 * O ajudante de janelas do Linux: o mesmo binário do app rodando como Node
 * (`ELECTRON_RUN_AS_NODE`), um pedido JSON por linha. Fica num processo à parte
 * para devolver as janelas quando o Felixo sai, mesmo de repente: a entrada
 * fecha e ele solta tudo antes de terminar.
 */

const { execFile } = require('node:child_process')
const readline = require('node:readline')
const { appText, setAppLocale } = require('../../../core/app-locale.cjs')
const { createLinuxDock } = require('./core.cjs')
const { detectSession } = require('./session.cjs')
const { createGnomeDriver } = require('./drivers/gnome.cjs')
const { createHyprlandDriver } = require('./drivers/hyprland.cjs')
const { createKdeDriver } = require('./drivers/kde.cjs')
const { createSwayDriver } = require('./drivers/sway.cjs')
const { createX11Driver } = require('./drivers/x11.cjs')

// Processo à parte: o idioma do app chega pelo ambiente.
setAppLocale(process.env.FELIXO_IDIOMA)

const semDriver = () =>
  appText(
    'Este ambiente não deixa um programa mexer na janela de outro: no Wayland, o encaixe funciona no sway, no Hyprland, no KDE e no GNOME.',
    "This environment doesn't let one program touch another's window: on Wayland, docking works on sway, Hyprland, KDE and GNOME.",
  )

const exec = (file, args) =>
  new Promise((resolve, reject) => {
    execFile(file, args, { timeout: 5000, maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => (error ? reject(error) : resolve(String(stdout))))
  })

function createDriver(session) {
  if (session === 'sway') return createSwayDriver({ exec })
  if (session === 'hyprland') return createHyprlandDriver({ exec })
  if (session === 'kde') return createKdeDriver()
  if (session === 'gnome') return createGnomeDriver()
  if (session === 'x11') return createX11Driver({})
  return {
    relative: false,
    availability: async () => ({ available: false, reason: semDriver() }),
    windows: async () => [],
  }
}

function main({ input = process.stdin, output = process.stdout, env = process.env } = {}) {
  const session = detectSession(env)
  const driver = createDriver(session)
  const send = (value) => output.write(`${JSON.stringify(value)}\n`)
  // O Felixo morto fecha o cano de saída: isso não pode derrubar o ajudante antes de ele devolver as janelas.
  output.on?.('error', () => {})
  const dock = createLinuxDock({ driver, emit: send })
  readline
    .createInterface({ input })
    .on('line', async (line) => {
      const { seq, cmd, ...fields } = JSON.parse(line)
      try {
        const result = await dock.handle(cmd, fields)
        send({ seq, ok: true, result: cmd === 'availability' ? { ...result, session } : result })
      } catch (error) {
        send({ seq, ok: false, error: error.message })
      }
    })
    .on('close', () => void dock.dispose().finally(() => process.exit(0)))
}

if (require.main === module) main()

module.exports = { createDriver, main }
