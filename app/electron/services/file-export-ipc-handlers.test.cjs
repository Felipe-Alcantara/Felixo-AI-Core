require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const assert = require('node:assert/strict')
const fs = require('fs/promises')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const Module = require('node:module')

const handlers = new Map()
const originalLoad = Module._load
Module._load = function patchedLoad(request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: { getPath: () => os.tmpdir() },
      BrowserWindow: { getFocusedWindow: () => null },
      dialog: {},
      ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    }
  }
  return originalLoad.call(this, request, parent, isMain)
}
const { MAX_XLSX_ROWS, registerFileExportIpcHandlers, textDefaultPath, writeTextFilesToFolder } = require('./file-export-ipc-handlers.cjs')
Module._load = originalLoad

/** Registra os canais com um "Salvar como" falso e devolve o que o diálogo recebeu. */
function registrar(resposta) {
  const pedidos = []
  registerFileExportIpcHandlers(() => null, {
    saveDialog: { showSaveDialog: async (options) => { pedidos.push(options); return resposta } },
  })
  return { pedidos, chamar: (canal, params) => handlers.get(canal)({}, params) }
}

test('textDefaultPath só põe em Downloads quem pede, e sem pasta vinda da tela', () => {
  const downloads = () => path.join('casa', 'Downloads')

  assert.equal(textDefaultPath({ defaultPath: 'conversa.md', inDownloads: true }, downloads), path.join('casa', 'Downloads', 'conversa.md'))
  assert.equal(textDefaultPath({ defaultPath: '../../fora.md', inDownloads: true }, downloads), path.join('casa', 'Downloads', 'fora.md'))
  assert.equal(textDefaultPath({ defaultPath: ' meu.fxmodule ' }, downloads), 'meu.fxmodule')
  assert.equal(textDefaultPath(undefined, downloads), 'felixo-export.txt')
})

test('writeTextFilesToFolder grava um arquivo por item e nunca sobrescreve', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'felixo-export-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  await fs.writeFile(path.join(folder, 'a.md'), 'ja existia', 'utf8')

  const result = await writeTextFilesToFolder(folder, [
    { name: 'a.md', content: 'novo a' },
    { name: 'b.md', content: 'ação 🚀' },
  ])

  assert.equal(result.ok, true)
  assert.deepEqual(result.fileNames, ['a-2.md', 'b.md'])
  assert.equal(await fs.readFile(path.join(folder, 'a.md'), 'utf8'), 'ja existia')
  assert.equal(await fs.readFile(path.join(folder, 'a-2.md'), 'utf8'), 'novo a')
  assert.equal(await fs.readFile(path.join(folder, 'b.md'), 'utf8'), 'ação 🚀')
})

test('writeTextFilesToFolder ignora separador de caminho e ponto inicial no nome', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'felixo-export-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))

  const result = await writeTextFilesToFolder(folder, [
    { name: '../../fora.md', content: 'x' },
    { name: ['..', '..', 'fora2.md'].join(String.fromCharCode(92)), content: 'x' },
    { name: '.oculto.md', content: 'x' },
  ])

  assert.deepEqual(result.fileNames, ['fora.md', 'fora2.md', 'oculto.md'])
  assert.deepEqual((await fs.readdir(folder)).sort(), ['fora.md', 'fora2.md', 'oculto.md'])
})

test('files:save-xlsx grava a planilha onde o diálogo mandar e conta as células cortadas', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'felixo-export-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const filePath = path.join(folder, 'tabela.xlsx')
  const { pedidos, chamar } = registrar({ canceled: false, filePath })

  const result = await chamar('files:save-xlsx', {
    defaultPath: 'Tarefas 2026-01-05.xlsx',
    sheetName: 'Tarefas',
    headers: ['Nome', 'Horas'],
    rows: [['z'.repeat(40_000), 3]],
    filePath: path.join(folder, 'ignorado.xlsx'),
  })

  assert.deepEqual(result, { ok: true, filePath, truncatedCells: 1 })
  assert.deepEqual(pedidos, [{ defaultPath: 'Tarefas 2026-01-05.xlsx', filters: [{ name: 'Excel', extensions: ['xlsx'] }] }])
  assert.deepEqual([...(await fs.readFile(filePath)).subarray(0, 4)], [0x50, 0x4b, 3, 4])
  assert.deepEqual(await fs.readdir(folder), ['tabela.xlsx'])
})

test('files:save-xlsx: cancelar não é erro, e falha de gravação volta com o motivo', async () => {
  const params = { defaultPath: 'a.xlsx', headers: ['a'], rows: [] }
  assert.deepEqual(await registrar({ canceled: true }).chamar('files:save-xlsx', params), { ok: false, canceled: true })

  const semPasta = path.join(os.tmpdir(), 'felixo-nao-existe', 'sub', 'a.xlsx')
  const result = await registrar({ canceled: false, filePath: semPasta }).chamar('files:save-xlsx', params)
  assert.equal(result.ok, false)
  assert.match(result.message, /ENOENT/)
})

test('files:save-xlsx recusa tabela fora do formato ou dos tetos sem abrir o diálogo', async () => {
  const { pedidos, chamar } = registrar({ canceled: true })
  const invalid = [
    undefined,
    { headers: [], rows: [] },
    { headers: ['a'], rows: 'x' },
    { headers: [1], rows: [] },
    { headers: ['a'], rows: [['1', '2']] },
    { headers: ['a'], rows: [[{ toString: () => 'x' }]] },
    { headers: ['a'], rows: [[Number.NaN]] },
    { headers: Array(501).fill('a'), rows: [] },
    { headers: ['a'], rows: Array(MAX_XLSX_ROWS + 1).fill(['x']) },
    { headers: ['a'], rows: Array(51).fill(['x'.repeat(1_000_000)]) },
  ]
  for (const params of invalid) {
    const result = await chamar('files:save-xlsx', params)
    assert.equal(result.ok, false)
    assert.ok(result.message)
  }
  assert.equal(pedidos.length, 0)
})

test('files:save-text continua com o mesmo diálogo e grava o texto como veio, com BOM e CRLF', async (t) => {
  const folder = await fs.mkdtemp(path.join(os.tmpdir(), 'felixo-export-'))
  t.after(() => fs.rm(folder, { recursive: true, force: true }))
  const filePath = path.join(folder, 'tabela.csv')
  const content = `${String.fromCharCode(0xfeff)}Nome\r\nação\r\n`

  const result = await registrar({ canceled: false, filePath }).chamar('files:save-text', { defaultPath: 'tabela.csv', content })

  assert.deepEqual(result, { ok: true, filePath })
  assert.equal(await fs.readFile(filePath, 'utf8'), content)
})
