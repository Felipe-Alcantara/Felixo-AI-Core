require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { isOpenableFile, readOpenedFile } = require('./opened-file.cjs')
const { build } = require('../../package.json')

test('o instalador associa exatamente o que o app abre', () => {
  assert.deepEqual(build.fileAssociations.map(({ ext }) => ext), ['fxcanvas'])
  assert.equal(isOpenableFile('C:\\Users\\ana\\Meu canvas.FXCANVAS'), true)
  assert.equal(isOpenableFile('/home/ana/projeto.fxai'), false)
  assert.equal(isOpenableFile('--allow-file-access-from-files'), false)
})

test('lê o arquivo aberto e devolve o erro em vez de lançar', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'felixo-opened-file-'))
  const file = path.join(dir, 'backup.fxcanvas')
  t.after(() => {
    fs.unlinkSync(file)
    fs.rmdirSync(dir)
  })
  fs.writeFileSync(file, '{"ok":"ção"}')

  assert.deepEqual(await readOpenedFile(file), { name: 'backup.fxcanvas', content: '{"ok":"ção"}' })
  assert.match((await readOpenedFile(file, 4)).error, /excede o limite/)
  assert.match((await readOpenedFile(path.join(dir, 'sumiu.fxcanvas'))).error, /Não foi possível ler/)
})
