'use strict'

/**
 * @module android-device-service
 * Ferramenta "Celular Android" do canvas: acha o `adb` e o `scrcpy` que a pessoa
 * já instalou, lista os aparelhos, abre o espelhamento e captura a tela.
 *
 * Nada é instalado nem baixado. Os comandos saem com os argumentos em lista, sem
 * shell, e só para um serial que o `adb` acabou de listar como pronto.
 */

const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { promisify } = require('node:util')
const { resolveCommandPath } = require('../core/cli-detector.cjs')
const platform = require('../core/platform/index.cjs')
const { toErrorResult } = require('./ipc-result.cjs')

// Sem `-` na frente (viraria opção). Espaço e parênteses aparecem em nome mDNS.
const SERIAL = /^[A-Za-z0-9[][A-Za-z0-9 ._:()\]-]{0,127}$/
const DEVICE_LINE =
  /^(.+?)\s+(device|unauthorized|authorizing|offline|connecting|no permissions|recovery|sideload|bootloader|rescue|host|detached)\b(.*)$/
const STATES = {
  device: 'ready',
  unauthorized: 'unauthorized',
  authorizing: 'unauthorized',
  offline: 'offline',
  connecting: 'offline',
  'no permissions': 'no-permissions',
}
const NOT_READY = {
  unauthorized: 'Aparelho não autorizado. Desbloqueie o celular e aceite "Permitir depuração USB".',
  offline: 'Aparelho desconectado. Reconecte o cabo e atualize a lista.',
  'no-permissions': 'O Linux não deu permissão para acessar este aparelho.',
  other: 'O aparelho não está no modo normal do Android.',
}
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/** Saída de `adb devices -l` → aparelhos. Cabeçalho e avisos do daemon não casam. */
function parseAdbDevices(output) {
  return String(output)
    .split(/\r?\n/)
    .flatMap((line) => {
      const match = DEVICE_LINE.exec(line.trim())
      if (!match || line.startsWith('*')) return []
      const [, serial, state, details] = match
      const model = /\bmodel:(\S+)/.exec(details)?.[1].replace(/_/g, ' ') ?? ''
      return [{ serial, state: STATES[state] ?? 'other', model }]
    })
}

/** Caminho do `adb` e do `scrcpy`: PATH do app mais os lugares onde os instaladores os põem. */
function findTools(env) {
  const windows = process.platform === 'win32'
  const home = env.HOME || env.USERPROFILE || os.homedir()
  const find = (name, extraDirs) =>
    resolveCommandPath(
      name,
      { PATH: [env[platform.getPathEnvKey(env)], ...extraDirs].filter(Boolean).join(path.delimiter) },
      // Só executável de verdade: um `.cmd` do PATH pediria shell.
      { exists: (file) => (!windows || file.endsWith('.exe')) && fs.statSync(file).isFile() },
    )
  // winget: o app já aberto não enxerga a pasta que a instalação pôs no PATH.
  const winget = windows && env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')
  const scrcpy = find('scrcpy', [winget])
  const sdks = [
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    windows
      ? env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Android', 'Sdk')
      : path.join(home, process.platform === 'darwin' ? 'Library/Android/sdk' : 'Android/Sdk'),
  ]
  const adb = find('adb', [
    winget,
    // O pacote oficial do scrcpy para Windows traz o `adb` ao lado.
    scrcpy && path.dirname(fs.realpathSync(scrcpy)),
    ...sdks.map((sdk) => sdk && path.join(sdk, 'platform-tools')),
  ])
  return { adb, scrcpy }
}

function lastLines(text, count = 2) {
  const lines = String(text ?? '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
  const errors = lines.filter((line) => line.includes('ERROR:'))
  return (errors.length ? errors : lines).slice(-count).join(' ')
}

/**
 * @param {object} deps
 * @param {() => Record<string, string | undefined>} deps.getEnv Ambiente do app, com o PATH montado.
 * @param {(params: object) => Promise<{ ok: boolean, artifact?: object, message?: string }>} deps.saveImage
 * @param {(artifact: object) => void} deps.notify Avisa o canvas de uma imagem nova.
 */
function createAndroidDeviceService({
  getEnv,
  saveImage,
  notify,
  run = promisify(execFile),
  spawnImpl = spawn,
  startupMs = 2500,
}) {
  /** Espelhamentos abertos por serial, para um segundo clique não abrir outra janela. */
  const mirrors = new Map()

  async function adb(file, args, env) {
    try {
      const { stdout } = await run(file, args, {
        env,
        encoding: 'buffer',
        maxBuffer: 32 * 1024 * 1024,
        timeout: 20_000,
        windowsHide: true,
      })
      return stdout
    } catch (error) {
      const reason = error.killed ? 'sem resposta no tempo esperado' : lastLines(error.stderr) || error.message
      throw new Error(`O adb falhou: ${reason}`, { cause: error })
    }
  }

  const listDevices = async (file, env) => parseAdbDevices(await adb(file, ['devices', '-l'], env))

  /** Fronteira com o renderer: só segue um serial válido, listado agora e pronto. */
  async function readyDevice(serial) {
    if (typeof serial !== 'string' || !SERIAL.test(serial)) throw new Error('Identificador de aparelho inválido.')
    const env = getEnv()
    const tools = findTools(env)
    if (!tools.adb) throw new Error('O adb não foi encontrado.')
    const device = (await listDevices(tools.adb, env)).find((item) => item.serial === serial)
    if (device?.state !== 'ready') throw new Error(NOT_READY[device?.state ?? 'offline'])
    return { env, tools, device }
  }

  return {
    async status() {
      const env = getEnv()
      const tools = findTools(env)
      return {
        ok: true,
        platform: process.platform,
        adb: Boolean(tools.adb),
        scrcpy: Boolean(tools.scrcpy),
        devices: tools.adb ? await listDevices(tools.adb, env) : [],
      }
    },

    async mirror(serial) {
      const { env, tools } = await readyDevice(serial)
      if (!tools.scrcpy) throw new Error('O scrcpy não foi encontrado.')
      if (mirrors.has(serial)) return { ok: true, message: 'O espelhamento deste aparelho já está aberto.' }

      // `windowsHide` esconde só o console: a janela SDL do scrcpy se mostra com SW_SHOW.
      const child = spawnImpl(tools.scrcpy, [`--serial=${serial}`], {
        env: { ...env, ADB: tools.adb },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
      mirrors.set(serial, child)
      let output = ''
      for (const stream of [child.stdout, child.stderr]) {
        stream?.on('data', (chunk) => {
          output = (output + chunk).slice(-4000)
        })
      }
      // Quem fecha logo em seguida deu erro; quem continua vivo abriu a janela.
      return new Promise((resolve) => {
        const timer = setTimeout(
          () => resolve({ ok: true, message: 'Espelhamento aberto em outra janela.' }),
          startupMs,
        )
        const end = (result) => {
          clearTimeout(timer)
          mirrors.delete(serial)
          resolve(result)
        }
        child.on('error', (error) => end({ ok: false, message: `Não foi possível abrir o scrcpy: ${error.message}` }))
        child.on('close', (code) =>
          end(
            code === 0
              ? { ok: true, message: 'Espelhamento encerrado.' }
              : { ok: false, message: `O scrcpy fechou com erro. ${lastLines(output)}`.trim() },
          ),
        )
      })
    },

    async screenshot(serial) {
      const { env, tools, device } = await readyDevice(serial)
      const stdout = await adb(tools.adb, ['-s', serial, 'exec-out', 'screencap', '-p'], env)
      // Em aparelho com mais de uma tela o `screencap` escreve um aviso antes do PNG.
      const start = stdout.indexOf(PNG_SIGNATURE)
      if (start < 0) throw new Error('O aparelho não devolveu uma imagem. Desbloqueie a tela e tente de novo.')
      const saved = await saveImage({
        type: 'image/png',
        data: stdout.subarray(start),
        name: `android-${device.model || serial}`,
      })
      if (!saved.ok) throw new Error(saved.message)
      notify(saved.artifact)
      return { ok: true, message: 'Captura adicionada ao canvas.' }
    },
  }
}

function registerAndroidDeviceIpcHandlers({ service, ipc = require('electron').ipcMain }) {
  const handle = (action, fallback) =>
    ipc.handle(`android:${action}`, async (_event, params) => {
      try {
        return await service[action](params?.serial)
      } catch (error) {
        return toErrorResult(error, fallback)
      }
    })

  handle('status', 'Não foi possível consultar os aparelhos.')
  handle('mirror', 'Não foi possível abrir o espelhamento.')
  handle('screenshot', 'Não foi possível capturar a tela.')
}

module.exports = { createAndroidDeviceService, parseAdbDevices, registerAndroidDeviceIpcHandlers }
