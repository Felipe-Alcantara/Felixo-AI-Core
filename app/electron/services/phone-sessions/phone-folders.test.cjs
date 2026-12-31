require('../../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')
const { countProjects, folderProblem, sameFolder, suggestPhoneFolders } = require('./phone-folders.cjs')

const windows = { homeDir: 'C:\\Users\\Ana', platformName: 'win32' }
const linux = { homeDir: '/home/ana', platformName: 'linux' }

test('a pasta que agrupa vários projetos vale mais que uma entrada por projeto', () => {
  assert.deepEqual(suggestPhoneFolders(['P:\\Github\\loja', 'P:\\Github\\site', 'D:\\solto\\um'], windows), [
    { path: 'P:\\Github', projects: 2 },
    { path: 'D:\\solto\\um', projects: 1 },
  ])
})

test('projeto dentro de uma pasta já sugerida conta nela e não repete', () => {
  assert.deepEqual(suggestPhoneFolders(['/dados/git/a', '/dados/git/b', '/dados/git/org/c'], linux), [
    { path: '/dados/git', projects: 3 },
  ])
})

test('pasta pessoal, raiz do disco e quem contém a pasta pessoal nunca são sugeridas', () => {
  assert.deepEqual(suggestPhoneFolders(['C:\\Users\\Ana\\loja', 'C:\\Users\\Ana\\site'], windows), [
    { path: 'C:\\Users\\Ana\\loja', projects: 1 },
    { path: 'C:\\Users\\Ana\\site', projects: 1 },
  ])
  assert.deepEqual(suggestPhoneFolders(['/loja', '/site', '/home/ana', '/home'], linux), [
    { path: '/loja', projects: 1 },
    { path: '/site', projects: 1 },
  ])
})

test('a mesma pasta escrita de outro jeito é a mesma, e no Windows a caixa não conta', () => {
  assert.equal(sameFolder('P:\\Github\\', 'p:\\github', 'win32'), true)
  assert.equal(sameFolder('/dados/Git', '/dados/git', 'linux'), false)
  // O disco do macOS também não diferencia: seriam dois servidores na mesma pasta.
  assert.equal(sameFolder('/Users/ana/Proj', '/Users/ana/proj', 'darwin'), true)
  assert.equal(countProjects('P:\\Github', ['p:\\github\\loja', 'P:\\Github2\\outro', 'P:\\Github'], 'win32'), 2)
})

test('ao adicionar: recusa a pasta pessoal e a que não existe', (t) => {
  const homeDir = fs.mkdtempSync(path.join(os.tmpdir(), 'casa-'))
  t.after(() => fs.rmSync(homeDir, { recursive: true, force: true }))
  const project = path.join(homeDir, 'Meus projetos')
  fs.mkdirSync(project)
  const options = { homeDir, platformName: process.platform }
  assert.equal(folderProblem(project, options), null)
  assert.match(folderProblem(homeDir, options), /pasta pessoal/)
  assert.match(folderProblem(path.join(homeDir, 'sumiu'), options), /não existe/)
  assert.match(folderProblem('relativa', options), /não existe/)
  const offline = { statSync: () => { throw Object.assign(new Error('UNKNOWN'), { code: 'UNKNOWN' }) } }
  assert.match(folderProblem(project, { ...options, fileSystem: offline }), /não existe/)
})
