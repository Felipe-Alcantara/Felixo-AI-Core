require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { createGeneratedMediaWatcher } = require('./generated-media-watcher.cjs')
const { registerFileAttachmentIpcHandlers, removeGeneratedImage } = require('./file-attachments-ipc-handlers.cjs')
const { readImageReceipt } = require('./openia-image-service.cjs')
const { registerTextFileIpcHandlers } = require('./text-file-ipc-handlers.cjs')

const SETTLE_MS = 60
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-midia-'))

async function until(check, label) {
  const limit = Date.now() + 5000
  while (!check()) {
    if (Date.now() > limit) assert.fail(`tempo esgotado: ${label}`)
    await new Promise((resolve) => setTimeout(resolve, 20))
  }
}

test('mídia nova na pasta do bloco é avisada uma vez, com o bloco que a gerou', async (t) => {
  const root = path.join(tempDir(), 'generated-media')
  const notified = []
  const media = createGeneratedMediaWatcher({ root, settleMs: SETTLE_MS, notify: (artifact) => notified.push(artifact) })
  t.after(() => media.dispose())

  // Sobra de antes de o app abrir: já teve o bloco dela, não volta.
  const folder = media.folderFor('canvas:terminal-1')
  assert.equal(folder, path.join(root, 'terminal-1'))
  fs.writeFileSync(path.join(folder, 'antiga.mp3'), 'x')
  const empty = media.folderFor('canvas:terminal-sem-midia')
  media.start()
  assert.equal(fs.existsSync(empty), false)

  fs.writeFileSync(path.join(folder, 'notas.txt'), 'não é mídia')
  fs.writeFileSync(path.join(folder, 'vazio.mp3'), '')
  fs.writeFileSync(path.join(folder, 'narração.mp3'), 'ID3 audio')
  await until(() => notified.length > 0, 'aviso do MP3')
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS * 4))

  assert.deepEqual(notified, [
    {
      kind: 'generated-media',
      path: fs.realpathSync(path.join(folder, 'narração.mp3')),
      name: 'narração.mp3',
      mimeType: 'audio/mpeg',
      size: 9,
      agentNodeId: 'terminal-1',
    },
  ])

  // Remover o bloco temporário apaga o arquivo; o mesmo nome gerado de novo volta a aparecer.
  const removed = await removeGeneratedImage({ path: notified[0].path }, path.join(root, '..', 'generated-images'), root)
  assert.equal(removed.ok, true)
  assert.equal(fs.existsSync(notified[0].path), false)
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS * 4))
  fs.writeFileSync(path.join(folder, 'narração.mp3'), 'ID3 outra')
  await until(() => notified.length > 1, 'aviso do arquivo refeito')
})

test('imagem do openia mcp: o recibo vira um bloco com modelo e custo, e só o que confere entra', async (t) => {
  const userData = tempDir()
  const root = path.join(userData, 'generated-media')
  const notified = []
  const media = createGeneratedMediaWatcher({ root, settleMs: SETTLE_MS, readReceipt: readImageReceipt, notify: (artifact) => notified.push(artifact) })
  t.after(() => media.dispose())
  media.start()
  const folder = media.folderFor('canvas:terminal-1')

  const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)])
  const image = path.join(folder, 'openia-image-a1-1.png')
  const outside = path.join(userData, 'fora.png')
  const fake = path.join(folder, 'openia-image-c3-1.png')
  fs.writeFileSync(outside, PNG)
  fs.writeFileSync(fake, '<html>não é imagem</html>')
  const receipt = (id, filePath, extra = {}) =>
    fs.writeFileSync(
      path.join(folder, `openia-image-${id}.json`),
      JSON.stringify({ version: 1, ok: true, requestId: id, model: 'acme/pincel', prompt: 'um gato', completedAt: '2026-12-23T04:00:00.000Z', outputs: [{ path: filePath }], ...extra }),
    )
  receipt('b2', outside)
  receipt('c3', fake)
  fs.writeFileSync(path.join(folder, 'openia-image-d4.json'), 'isto não é JSON')
  fs.writeFileSync(image, PNG)
  receipt('a1', image, { custoUsd: 0.0385 })

  const receipts = () => fs.readdirSync(folder).filter((name) => name.endsWith('.json'))
  await until(() => notified.length > 0 && receipts().length === 0, 'aviso da imagem e recibos lidos')
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS * 4))
  assert.deepEqual(notified, [
    {
      kind: 'generated-image',
      path: fs.realpathSync.native(image),
      name: 'openia-image-a1-1.png',
      type: 'image/png',
      mimeType: 'image/png',
      size: PNG.length,
      prompt: 'um gato',
      model: 'acme/pincel',
      requestId: 'a1',
      createdAt: '2026-12-23T04:00:00.000Z',
      cost: 0.0385,
      temporary: true,
      agentNodeId: 'terminal-1',
    },
  ])

  // O bloco lê o arquivo onde ele está; remover o bloco temporário o apaga.
  const handlers = new Map()
  registerFileAttachmentIpcHandlers({ userData }, { ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) } })
  const read = (target) => handlers.get('files:read-image-attachment')(null, { path: target, type: 'image/png' })
  assert.equal((await read(notified[0].path)).ok, true)
  assert.equal((await read(outside)).ok, false)
  assert.equal((await handlers.get('files:remove-generated-image')(null, { path: notified[0].path })).ok, true)
  assert.equal(fs.existsSync(image), false)
})

// No macOS o `fs.watch` volta antes de o FSEvents começar a avisar: aqui o evento nunca chega.
test('mídia escrita antes de o vigia começar a avisar ainda é vista', async (t) => {
  const root = path.join(tempDir(), 'generated-media')
  t.mock.method(fs, 'watch', () => ({ on() {}, close() {} }))
  const notified = []
  const media = createGeneratedMediaWatcher({ root, settleMs: SETTLE_MS, notify: (artifact) => notified.push(artifact.name) })
  t.after(() => media.dispose())
  media.start()
  fs.writeFileSync(path.join(media.folderFor('canvas:terminal-1'), 'voz.mp3'), 'ID3')

  await until(() => notified.length > 0, 'aviso sem evento')
  assert.deepEqual(notified, ['voz.mp3'])
})

test('a pasta só nasce para terminal do canvas, e um id não escapa dela', () => {
  const root = tempDir()
  const media = createGeneratedMediaWatcher({ root, notify: () => {} })
  for (const sessionId of ['chat-1', 'canvas:', 'canvas:..', 'canvas:../fora', 'canvas:a/b', 'canvas:a\\b', undefined]) {
    assert.equal(media.folderFor(sessionId), '', String(sessionId))
  }
  assert.deepEqual(fs.readdirSync(root), [])
})

test('o reprodutor abre a mídia gerada sem projeto registrado; ler como texto e o resto seguem recusados', async () => {
  const base = tempDir()
  const appMediaDir = path.join(base, 'generated-media')
  fs.mkdirSync(path.join(appMediaDir, 'terminal-1'), { recursive: true })
  const generated = path.join(appMediaDir, 'terminal-1', 'voz.mp3')
  const outside = path.join(base, 'fora.mp3')
  fs.writeFileSync(generated, 'audio')
  fs.writeFileSync(outside, 'audio')
  const handlers = new Map()
  registerTextFileIpcHandlers(() => null, {
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    listProjectRoots: () => [],
    appMediaDir,
  })
  const call = (channel, filePath) => handlers.get(channel)(null, { path: filePath })

  assert.match((await call('text-file:media-url', generated)).url, /^app:\/\/felixo\/__midia\//)
  assert.equal((await call('text-file:media-url', outside)).ok, false)
  assert.equal((await call('text-file:read', generated)).ok, false)
})

test('remover temporário recusa arquivo fora das pastas geradas', async () => {
  const base = tempDir()
  const outside = path.join(base, 'projeto.mp3')
  fs.writeFileSync(outside, 'da pessoa')
  fs.mkdirSync(path.join(base, 'generated-media'))
  const result = await removeGeneratedImage({ path: outside }, path.join(base, 'nao-existe'), path.join(base, 'generated-media'))
  assert.equal(result.ok, false)
  assert.equal(fs.existsSync(outside), true)
})
