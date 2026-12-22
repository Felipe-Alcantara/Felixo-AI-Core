require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { registerTextFileIpcHandlers } = require('./text-file-ipc-handlers.cjs')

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
