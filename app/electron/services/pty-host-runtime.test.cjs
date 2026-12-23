'use strict'
require('../../scripts/test-support/pasta-do-teste.cjs') // isola o temporário deste arquivo (ver pasta-do-teste.cjs)

/** A cópia do runtime fora da instalação: o que entra, quando vale e o que sai. */

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const test = require('node:test')

const { SERVER_FILES, installRuntime, planRuntime, pruneRuntimes, readRuntime } = require('./pty-host-runtime.cjs')
const { removeTreeSync } = require('../../scripts/build-output.cjs')

/** Instalação falsa numa pasta com acento: é onde o `rmSync` do Node falha calado. */
function fakeInstall(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'Usuário João '))
  t.after(() => removeTreeSync(base))
  const write = (name, content = name) => {
    const file = path.join(base, name)
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, content)
    return file
  }
  const execPath = write('instalado/Felixo AI Core.exe', Buffer.alloc(9 * 1024 * 1024, 1))
  write('instalado/ffmpeg.dll')
  write('instalado/outro.dll')
  for (const name of ['package.json', 'lib/index.js', 'lib/index.js.map', 'lib/a.test.js', 'src/conpty.cc', 'prebuilds/win32-x64/conpty.node', 'prebuilds/win32-x64/conpty.pdb', 'prebuilds/win32-x64/conpty/OpenConsole.exe', 'prebuilds/darwin-arm64/pty.node']) {
    write(`node-pty/${name}`)
  }
  const plan = () => planRuntime({ platformName: 'win32', arch: 'x64', execPath, nodePtyDir: path.join(base, 'node-pty'), disk: fs })
  return { base, plan, write }
}

test('copia só o que o serviço usa, com o executável renomeado e o progresso até o fim', async (t) => {
  const { base, plan } = fakeInstall(t)
  const root = path.join(base, 'runtime')
  const seen = []

  const dir = await installRuntime(root, plan(), { disk: fs, onProgress: (done, total) => seen.push([done, total]) })

  const copied = fs.readdirSync(dir, { recursive: true }).map((name) => name.replaceAll('\\', '/')).filter((name) => fs.statSync(path.join(dir, name)).isFile())
  assert.deepEqual(copied.filter((name) => !name.startsWith('app/pty-') && !name.startsWith('app/node-pty-')).sort(), [
    'app/node_modules/node-pty/lib/index.js',
    'app/node_modules/node-pty/package.json',
    'app/node_modules/node-pty/prebuilds/win32-x64/conpty.node',
    'app/node_modules/node-pty/prebuilds/win32-x64/conpty/OpenConsole.exe',
    'bin/felixo-pty-host.exe',
    'bin/ffmpeg.dll',
    'runtime.json',
  ])
  assert.equal(fs.statSync(path.join(dir, 'bin', 'felixo-pty-host.exe')).size, 9 * 1024 * 1024)
  assert.ok(seen.length > 3 && seen.every(([done], index) => done > (seen[index - 1]?.[0] ?? 0)))
  assert.deepEqual(seen.at(-1), [plan().totalBytes, plan().totalBytes])
  assert.equal(readRuntime(dir, fs).exe, path.join(dir, 'bin', 'felixo-pty-host.exe'))
  assert.equal(await installRuntime(root, plan(), { disk: fs, onProgress: () => assert.fail('já estava pronta') }), dir)
  assert.deepEqual(fs.readdirSync(root), [path.basename(dir)])
})

test('cópia que falha no meio não fica para trás nem vale', async (t) => {
  const { base, plan } = fakeInstall(t)
  const root = path.join(base, 'runtime')
  const broken = plan()
  broken.files.push({ from: path.join(base, 'nao-existe'), to: 'bin/x', size: 1 })

  await assert.rejects(installRuntime(root, broken, { disk: fs }), { code: 'ENOENT' })
  assert.deepEqual(fs.readdirSync(root), [])
})

test('conteúdo novo é outra cópia, e a limpeza tira só as que ninguém usa', async (t) => {
  const { base, plan, write } = fakeInstall(t)
  const root = path.join(base, 'runtime')
  const first = await installRuntime(root, plan(), { disk: fs })
  write('node-pty/package.json', '{"version":"2"}')
  const second = await installRuntime(root, plan(), { disk: fs })
  write('runtime/.copiando-sobra/bin/x')

  assert.notEqual(first, second)
  // A pasta em uso chega por outro caminho: aqui um link (junção no Windows) para a raiz.
  const link = path.join(base, 'atalho')
  fs.symlinkSync(root, link, 'junction')
  await pruneRuntimes(root, [path.join(link, path.basename(first)), undefined], fs)
  assert.deepEqual(fs.readdirSync(root), [path.basename(first)])
})

test('tudo que o serviço importa vai na cópia', () => {
  const needed = new Set()
  const visit = (name) => {
    if (needed.has(name)) return
    needed.add(name)
    const source = fs.readFileSync(path.join(__dirname, name), 'utf8')
    for (const [, local] of source.matchAll(/require\('\.\/([^']+)'\)/g)) visit(local)
    assert.doesNotMatch(source, /require\('\.\.\//, `${name} importa de fora da pasta de serviços`)
  }
  visit('pty-host-server.cjs')
  assert.deepEqual([...needed].sort(), [...SERVER_FILES].sort())
})
