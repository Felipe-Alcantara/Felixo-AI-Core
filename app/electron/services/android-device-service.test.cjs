'use strict'

require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const { execFile, spawn } = require('node:child_process')
const fs = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { promisify } = require('node:util')
const {
  createAndroidDeviceService,
  parseAdbDevices,
  registerAndroidDeviceIpcHandlers,
} = require('./android-device-service.cjs')
const { saveGeneratedImage } = require('./file-attachments-ipc-handlers.cjs')

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x0d, 0x0a]
const DEVICES = [
  '* daemon not running; starting now at tcp:5037',
  '* daemon started successfully',
  'List of devices attached',
  'R58M123ABC             device usb:1-1 product:a52 model:SM_A525M device:a52q transport_id:1',
  'emulator-5554          offline transport_id:2',
  '0123456789ABCDEF       unauthorized usb:1-2 transport_id:3',
  '????????????           no permissions (user in plugdev group; are your udev rules wrong?); see [http://x] usb:1-3',
  '192.168.0.10:5555      recovery',
  '',
].join('\n')

// O adb e o scrcpy falsos são scripts de verdade rodados pelo Node: o executável
// achado no PATH é só um arquivo vazio, e a chamada é desviada para o script.
const FAKE_ADB = `
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(['adb', ...args]) + '\\n')
if (args[0] === 'devices') process.stdout.write(process.env.FAKE_DEVICES)
else if (process.env.FAKE_SCREEN === 'fail') { process.stderr.write('error: closed\\n'); process.exit(1) }
else {
  process.stdout.write('[Warning] Multiple displays were found\\n')
  process.stdout.write(Buffer.from(${JSON.stringify(PNG)}))
}
`
const FAKE_SCRCPY = `
const fs = require('node:fs')
fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify(['scrcpy', ...process.argv.slice(2), 'ADB=' + process.env.ADB]) + '\\n')
if (process.env.FAKE_MIRROR === 'fail') { console.error('INFO: x\\nERROR: Could not find any ADB device'); process.exit(1) }
setTimeout(() => {}, 20_000)
`

// `startupMs` folgado onde o esperado é o fechamento: com a máquina carregada o Node
// falso demora a subir, e o prazo curto o daria como aberto.
async function bancada(t, extraEnv = {}, { startupMs = 1500 } = {}) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'felixo-android-'))
  const exe = process.platform === 'win32' ? '.exe' : ''
  const env = {
    PATH: dir,
    HOME: dir,
    SystemRoot: process.env.SystemRoot,
    FAKE_LOG: path.join(dir, 'chamadas.log'),
    FAKE_DEVICES: DEVICES,
    ...extraEnv,
  }
  await fs.writeFile(path.join(dir, 'adb.js'), FAKE_ADB)
  await fs.writeFile(path.join(dir, 'scrcpy.js'), FAKE_SCRCPY)
  await fs.writeFile(path.join(dir, `adb${exe}`), '')
  await fs.writeFile(path.join(dir, `scrcpy${exe}`), '')

  const children = []
  const images = []
  const script = (file) => path.join(dir, `${path.basename(file, exe)}.js`)
  const service = createAndroidDeviceService({
    getEnv: () => env,
    saveImage: (params) => saveGeneratedImage(params, path.join(dir, 'imagens')),
    notify: (artifact) => images.push(artifact),
    run: (file, args, options) => promisify(execFile)(process.execPath, [script(file), ...args], options),
    spawnImpl: (file, args, options) => {
      const child = spawn(process.execPath, [script(file), ...args], options)
      children.push(child)
      return child
    },
    startupMs,
  })
  t.after(async () => {
    for (const child of children) {
      if (child.exitCode !== null) continue
      const closed = new Promise((resolve) => child.once('close', resolve))
      child.kill()
      await closed
    }
    await fs.rm(dir, { recursive: true, force: true })
  })
  const calls = async () =>
    (await fs.readFile(env.FAKE_LOG, 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line))
  return { service, env, dir, exe, images, children, calls }
}

test('parseAdbDevices traduz os estados do adb e ignora cabeçalho e avisos do daemon', () => {
  assert.deepEqual(parseAdbDevices(DEVICES), [
    { serial: 'R58M123ABC', state: 'ready', model: 'SM A525M' },
    { serial: 'emulator-5554', state: 'offline', model: '' },
    { serial: '0123456789ABCDEF', state: 'unauthorized', model: '' },
    { serial: '????????????', state: 'no-permissions', model: '' },
    { serial: '192.168.0.10:5555', state: 'other', model: '' },
  ])
  assert.equal(parseAdbDevices('adb-ABC-xy (2)._adb-tls-connect._tcp device')[0].serial, 'adb-ABC-xy (2)._adb-tls-connect._tcp')
})

test('sem os programas, o estado diz o que falta e não roda nada', async (t) => {
  const { service, env, dir, calls } = await bancada(t)
  env.PATH = path.join(dir, 'vazio')

  const status = await service.status()

  assert.deepEqual([status.ok, status.adb, status.scrcpy, status.devices], [true, false, false, []])
  await assert.rejects(service.screenshot('R58M123ABC'), /adb não foi encontrado/)
  assert.deepEqual(await calls(), [])
})

test('acha o adb no SDK do Android mesmo fora do PATH', async (t) => {
  const { service, env, dir, exe } = await bancada(t)
  const tools = path.join(dir, 'sdk', 'platform-tools')
  await fs.mkdir(tools, { recursive: true })
  await fs.rename(path.join(dir, `adb${exe}`), path.join(tools, `adb${exe}`))
  await fs.rm(path.join(dir, `scrcpy${exe}`))
  env.ANDROID_HOME = path.join(dir, 'sdk')

  const status = await service.status()

  assert.deepEqual([status.adb, status.scrcpy, status.devices.length], [true, false, 5])
})

test('a captura vira imagem do canvas, sem o aviso que vem antes do PNG', async (t) => {
  const { service, images, calls } = await bancada(t)

  const result = await service.screenshot('R58M123ABC')

  assert.equal(result.ok, true)
  assert.equal(images.length, 1)
  assert.match(images[0].name, /android-SM-A525M/)
  assert.deepEqual([...(await fs.readFile(images[0].path))], PNG)
  assert.deepEqual((await calls()).at(-1), ['adb', '-s', 'R58M123ABC', 'exec-out', 'screencap', '-p'])
})

test('falha do adb na captura vira mensagem e nenhuma imagem', async (t) => {
  const { service, images } = await bancada(t, { FAKE_SCREEN: 'fail' })

  await assert.rejects(service.screenshot('R58M123ABC'), /O adb falhou: error: closed/)
  assert.equal(images.length, 0)
})

test('só age em aparelho pronto, listado agora e com serial válido', async (t) => {
  const { service, calls } = await bancada(t)

  for (const serial of ['-s', 'a;rm', 'x\ny', '', undefined]) {
    await assert.rejects(service.mirror(serial), /inválido/)
  }
  assert.deepEqual(await calls(), [], 'serial inválido não chega a nenhum programa')
  await assert.rejects(service.mirror('0123456789ABCDEF'), /não autorizado/)
  await assert.rejects(service.screenshot('emulator-5554'), /desconectado/)
  await assert.rejects(service.screenshot('que-ja-saiu'), /desconectado/)
  assert.ok((await calls()).every((call) => call[1] === 'devices'))
})

test('o espelhamento abre uma vez por aparelho, com o serial e o adb achado', { timeout: 30_000 }, async (t) => {
  const { service, children, calls, dir, exe } = await bancada(t)
  const launched = async () => (await calls()).filter((call) => call[0] === 'scrcpy')

  assert.match((await service.mirror('R58M123ABC')).message, /aberto em outra janela/)
  assert.match((await service.mirror('R58M123ABC')).message, /já está aberto/)

  assert.equal(children.length, 1)
  while ((await launched()).length === 0) await new Promise((resolve) => setTimeout(resolve, 50))
  assert.deepEqual(
    await launched(),
    [['scrcpy', '--serial=R58M123ABC', `ADB=${path.join(dir, `adb${exe}`)}`]],
  )
})

test('scrcpy que fecha com erro devolve a linha de erro dele e deixa tentar de novo', async (t) => {
  const { service, children } = await bancada(t, { FAKE_MIRROR: 'fail' }, { startupMs: 15_000 })

  const first = await service.mirror('R58M123ABC')
  await service.mirror('R58M123ABC')

  assert.deepEqual(first, { ok: false, message: 'O scrcpy fechou com erro. ERROR: Could not find any ADB device' })
  assert.equal(children.length, 2)
})

test('o canal IPC devolve o erro como resposta e passa só o serial adiante', async () => {
  const handlers = new Map()
  const received = []
  registerAndroidDeviceIpcHandlers({
    ipc: { handle: (channel, handler) => handlers.set(channel, handler) },
    service: {
      status: async () => ({ ok: true }),
      mirror: async (...args) => received.push(args),
      screenshot: async () => {
        throw new Error('quebrou')
      },
    },
  })

  await handlers.get('android:mirror')(null, { serial: 'abc', extra: 'ignorado' })

  assert.deepEqual(received, [['abc']])
  assert.deepEqual(await handlers.get('android:screenshot')(null), { ok: false, message: 'quebrou' })
})
