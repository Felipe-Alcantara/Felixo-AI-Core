require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { registerTextFileIpcHandlers } = require('./text-file-ipc-handlers.cjs')

test('abrir no sistema só leva ao aplicativo padrão o áudio e o vídeo autorizados', async (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'midia-ipc-')))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const projeto = path.join(root, 'projeto')
  fs.mkdirSync(projeto)
  const video = path.join(projeto, 'corte final.MOV')
  const programa = path.join(projeto, 'instalar.bat')
  fs.writeFileSync(video, 'v')
  fs.writeFileSync(programa, 'echo')
  fs.writeFileSync(path.join(root, 'fora.mp3'), 'a')

  const handlers = new Map()
  const abertos = []
  let falhaDoSistema = ''
  registerTextFileIpcHandlers(() => null, {
    listProjectRoots: () => [projeto],
    ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) },
    openPath: async (alvo) => {
      abertos.push(alvo)
      return falhaDoSistema
    },
  })
  const abrir = (params) => handlers.get('text-file:open-in-system')(null, params)

  assert.deepEqual(await abrir({ path: video }), { ok: true })
  assert.match((await abrir({ path: programa })).message, /áudio ou vídeo/)
  assert.match((await abrir({ path: path.join(root, 'fora.mp3') })).message, /fora dos projetos/i)
  assert.equal((await abrir()).ok, false)
  assert.deepEqual(abertos, [video])

  falhaDoSistema = 'no application associated'
  assert.deepEqual(await abrir({ path: video }), { ok: false, message: 'O sistema não conseguiu abrir o arquivo.' })
})

test('abrir no sistema também vale para o áudio que um agente gerou na pasta do app', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sistema-gerado-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const gerado = path.join(root, 'generated-media', 'bloco', 'fala.mp3')
  fs.mkdirSync(path.dirname(gerado), { recursive: true })
  fs.writeFileSync(gerado, '1')

  const handlers = new Map()
  const abertos = []
  registerTextFileIpcHandlers(() => null, {
    listProjectRoots: () => [],
    appMediaDir: path.join(root, 'generated-media'),
    ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) },
    openPath: async (alvo) => {
      abertos.push(alvo)
      return ''
    },
  })

  assert.deepEqual(await handlers.get('text-file:open-in-system')(null, { path: gerado }), { ok: true })
  assert.equal(abertos.length, 1)
})

test('abrir no VS Code só leva ao editor o que está num projeto registrado', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'vscode-ipc-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))
  const projeto = path.join(root, 'projeto')
  fs.mkdirSync(projeto)
  const arquivo = path.join(projeto, 'a.ts')
  fs.writeFileSync(arquivo, '1')
  fs.writeFileSync(path.join(root, 'fora.txt'), '1')

  const handlers = new Map()
  const abertos = []
  registerTextFileIpcHandlers(() => null, {
    listProjectRoots: () => [projeto],
    ipcMain: { handle: (canal, fn) => handlers.set(canal, fn) },
    openInVsCode: async (pedido) => {
      abertos.push(pedido)
      return { ok: true }
    },
  })
  const abrir = (params) => handlers.get('text-file:open-in-vscode')(null, params)

  assert.deepEqual(await abrir({ path: arquivo, line: 7 }), { ok: true })
  assert.deepEqual(await abrir({ path: projeto }), { ok: true })
  const recusado = await abrir({ path: path.join(root, 'fora.txt') })
  assert.equal(recusado.ok, false)
  assert.match(recusado.message, /fora dos projetos/i)
  assert.deepEqual(abertos, [
    { target: fs.realpathSync(arquivo), line: 7, isDirectory: false },
    { target: fs.realpathSync(projeto), line: undefined, isDirectory: true },
  ])
})
