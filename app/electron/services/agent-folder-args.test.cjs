require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)
const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { checkAgentFolderArgs } = require('./agent-folder-args.cjs')

/** fs de mentira: cada caminho escolhido resolve para onde o caso mandar. */
const linkedTo = (targets) => ({
  realpathSync: { native: (folder) => targets[folder] ?? assert.fail(`não era para abrir ${folder}`) },
  statSync: () => ({ isDirectory: () => true }),
})

test('passa a pasta que existe e tira a que sumiu ou é arquivo, deixando o resto', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'Imagens com espaço '))
  const file = path.join(folder, 'foto.txt')
  fs.writeFileSync(file, 'x')
  const gone = path.join(folder, 'sumiu')

  const result = checkAgentFolderArgs([
    '--model', 'x', `--add-dir=${folder}`, `--add-dir=${gone}`, `--include-directories=${file}`, '--yolo',
  ])

  assert.deepEqual(result.args, ['--model', 'x', `--add-dir=${folder}`, '--yolo'])
  assert.deepEqual(result.rejected.map((item) => item.folder), [gone, file])
})

test('recusa rede (sem abrir o caminho) e atalho que leva à rede, ao sistema ou à raiz', () => {
  const targets = {
    'C:\\atalho-rede': '\\\\servidor\\pasta',
    'C:\\atalho-sistema': 'C:\\Windows\\System32',
    'C:\\atalho-raiz': 'D:\\',
    '/atalho-etc': '/private/etc',
  }
  const folders = ['\\\\servidor\\pasta', '//servidor/pasta', ...Object.keys(targets)]

  const result = checkAgentFolderArgs(folders.map((folder) => `--add-dir=${folder}`), linkedTo(targets))

  assert.deepEqual(result.args, [])
  assert.equal(result.rejected.length, folders.length)
})

test('atalho em "só ler": a proibição de editar vale também para o destino', () => {
  const deny = '--disallowedTools=Edit(//c/x/Imagens/**)'
  const fake = linkedTo({ 'C:\\x\\Imagens': 'D:\\Fotos [2024]' })

  const result = checkAgentFolderArgs(['--add-dir=C:\\x\\Imagens', deny], fake)

  assert.deepEqual(result.args, ['--add-dir=C:\\x\\Imagens', deny, '--disallowedTools=Edit(//d/Fotos ?2024?/**)'])
})
