'use strict'

/**
 * @module pty-host-runtime
 * A cópia, fora da pasta de instalação, do que o serviço de terminais precisa
 * para rodar: o executável do app (que vira Node com `ELECTRON_RUN_AS_NODE`), o
 * node-pty e os arquivos do serviço. Sem ela o instalador do Windows fecha o
 * serviço junto com o app, e no AppImage ele para de responder quando a
 * montagem some.
 *
 * Uma pasta por conteúdo (`<raiz>/<carimbo>`), montada ao lado e renomeada só
 * depois de completa.
 */

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')

/** Tudo que `pty-host-server.cjs` importa, direta ou indiretamente (um teste confere). */
const SERVER_FILES = [
  'pty-host-server.cjs',
  'pty-host-wire.cjs',
  'pty-replay-buffer.cjs',
  'node-pty-windows-kill.cjs',
  'node-pty-unix-exit.cjs',
  'pty-native-assets.cjs',
]
const MARKER = 'runtime.json'
const STAGING_PREFIX = '.copiando-'
// Acima disto a cópia vai em pedaços, para o progresso andar durante o executável.
const STREAM_ABOVE = 8 * 1024 * 1024
/** O que o executável do Electron carrega mesmo rodando como Node (as que faltarem ficam de fora). */
const BESIDE_EXECUTABLE = {
  win32: ['ffmpeg.dll', 'icudtl.dat', 'v8_context_snapshot.bin', 'snapshot_blob.bin'],
  linux: ['libffmpeg.so', 'icudtl.dat', 'v8_context_snapshot.bin', 'snapshot_blob.bin'],
}

/** No processo do Electron o `fs` trata `.asar` como pasta; os binários são arquivos de verdade. */
function realDisk() {
  try {
    return require('original-fs')
  } catch {
    return fs
  }
}

function defaultNodePtyDir() {
  return path.dirname(require.resolve('node-pty/package.json')).replace(/app\.asar(?=[\\/])/, 'app.asar.unpacked')
}

/** Arquivos e links de uma pasta, com o caminho relativo. */
function walk(disk, root, relative = '') {
  let entries
  try {
    entries = disk.readdirSync(path.join(root, relative), { withFileTypes: true })
  } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
  return entries.flatMap((entry) => {
    const name = path.join(relative, entry.name)
    return entry.isDirectory() ? walk(disk, root, name) : [name]
  })
}

/** Do node-pty só o que roda: o JavaScript e os binários desta plataforma. */
function nodePtyFiles(disk, root, platformName, arch) {
  const binary = /\.(node|dll|exe)$|spawn-helper$/
  return [
    'package.json',
    ...walk(disk, root, 'lib').filter((name) => name.endsWith('.js') && !/\.test\.js$|testUtils/.test(name)),
    ...walk(disk, root, path.join('prebuilds', `${platformName}-${arch}`)).filter((name) => binary.test(name)),
    ...walk(disk, root, path.join('build', 'Release')).filter((name) => binary.test(name) && !name.includes('obj.target')),
  ]
}

/**
 * O que copiar, para onde e quanto ocupa. Não grava nada.
 *
 * @returns {{ stamp: string, exe: string, files: object[], totalBytes: number }}
 */
function planRuntime({
  platformName = process.platform,
  arch = process.arch,
  execPath = process.execPath,
  serverDir = __dirname,
  nodePtyDir = defaultNodePtyDir(),
  disk = realDisk(),
} = {}) {
  const exeName = platformName === 'win32' ? 'felixo-pty-host.exe' : 'felixo-pty-host'
  const files = []
  const add = (from, to) => {
    const stat = disk.lstatSync(from)
    if (stat.isSymbolicLink()) files.push({ to, link: disk.readlinkSync(from), size: 0 })
    else files.push({ from, to, size: stat.size })
  }

  let exe
  if (platformName === 'darwin') {
    // O executável carrega o Electron Framework pelo caminho relativo ao pacote.
    const contents = path.dirname(path.dirname(execPath))
    exe = path.join('bin', 'Contents', 'MacOS', exeName)
    add(execPath, exe)
    if (disk.existsSync(path.join(contents, 'Info.plist'))) add(path.join(contents, 'Info.plist'), path.join('bin', 'Contents', 'Info.plist'))
    const frameworks = path.join(contents, 'Frameworks')
    // Os apps auxiliares (GPU, renderer) não entram: como Node não há janela.
    for (const name of walk(disk, frameworks)) {
      if (!name.split(path.sep)[0].endsWith('.app')) add(path.join(frameworks, name), path.join('bin', 'Contents', 'Frameworks', name))
    }
  } else {
    exe = path.join('bin', exeName)
    add(execPath, exe)
    for (const name of BESIDE_EXECUTABLE[platformName] ?? []) {
      const from = path.join(path.dirname(execPath), name)
      if (disk.existsSync(from)) add(from, path.join('bin', name))
    }
  }

  for (const name of nodePtyFiles(disk, nodePtyDir, platformName, arch)) {
    add(path.join(nodePtyDir, name), path.join('app', 'node_modules', 'node-pty', name))
  }

  // Os arquivos do serviço estão dentro do `app.asar`: saem pelo `fs` do Electron, como texto.
  const hash = crypto.createHash('sha256').update(`${platformName}-${arch}-${process.versions.electron ?? ''}-${files[0].size}`)
  hash.update(disk.readFileSync(path.join(nodePtyDir, 'package.json')))
  for (const name of SERVER_FILES) {
    const content = fs.readFileSync(path.join(serverDir, name))
    hash.update(content)
    files.push({ to: path.join('app', name), content, size: content.length })
  }

  return { stamp: hash.digest('hex').slice(0, 16), exe, files, totalBytes: files.reduce((sum, file) => sum + file.size, 0) }
}

/** A cópia pronta em `dir`, ou `null` (sem marcador ela não terminou). */
function readRuntime(dir, disk = realDisk()) {
  try {
    const { exe } = JSON.parse(disk.readFileSync(path.join(dir, MARKER), 'utf8'))
    const found = { dir, exe: path.join(dir, exe), script: path.join(dir, 'app', 'pty-host-server.cjs') }
    return disk.existsSync(found.exe) && disk.existsSync(found.script) ? found : null
  } catch {
    return null
  }
}

async function removeDir(dir, disk = realDisk()) {
  // A versão assíncrona: a síncrona do Node falha calada em caminho com acento.
  await disk.promises.rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
}

async function assertFreeSpace(dir, needed, disk) {
  const stats = await disk.promises.statfs?.(dir).catch(() => null)
  if (stats && stats.bavail * stats.bsize < needed * 1.1) {
    throw Object.assign(new Error('Falta espaço no disco.'), { code: 'ENOSPC' })
  }
}

async function copyOne(file, to, disk, onBytes) {
  if (file.link !== undefined) return disk.promises.symlink(file.link, to)
  if (file.content !== undefined) await disk.promises.writeFile(to, file.content)
  else if (file.size <= STREAM_ABOVE) await disk.promises.copyFile(file.from, to)
  else {
    const counter = new Transform({
      transform(chunk, _encoding, done) {
        onBytes(chunk.length)
        done(null, chunk)
      },
    })
    const { mode } = await disk.promises.stat(file.from)
    await pipeline(disk.createReadStream(file.from), counter, disk.createWriteStream(to, { mode }))
    return undefined
  }
  onBytes(file.size)
  return undefined
}

/**
 * Faz a cópia (ou devolve a que já está pronta).
 *
 * @param {string} root Pasta das cópias.
 * @param {ReturnType<typeof planRuntime>} plan
 * @returns {Promise<string>} A pasta da cópia.
 */
async function installRuntime(root, plan, { onProgress = () => {}, disk = realDisk() } = {}) {
  const dir = path.join(root, plan.stamp)
  if (readRuntime(dir, disk)) return dir
  await disk.promises.mkdir(root, { recursive: true })
  await assertFreeSpace(root, plan.totalBytes, disk)

  const staging = path.join(root, `${STAGING_PREFIX}${crypto.randomUUID()}`)
  try {
    let done = 0
    const onBytes = (bytes) => onProgress((done += bytes), plan.totalBytes)
    for (const file of plan.files) {
      const to = path.join(staging, file.to)
      await disk.promises.mkdir(path.dirname(to), { recursive: true })
      await copyOne(file, to, disk, onBytes)
    }
    await disk.promises.writeFile(path.join(staging, MARKER), JSON.stringify({ exe: plan.exe }))
    await removeDir(dir, disk)
    // No Windows o antivírus segura por um instante o executável recém-gravado.
    for (let attempt = 1; ; attempt += 1) {
      try {
        await disk.promises.rename(staging, dir)
        break
      } catch (error) {
        if (attempt >= 20 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error
        await new Promise((resolve) => setTimeout(resolve, 250))
      }
    }
  } finally {
    await removeDir(staging, disk)
  }
  return dir
}

/** Apaga as cópias que não estão em `keep` (pastas) e as que ficaram pela metade. */
async function pruneRuntimes(root, keep, disk = realDisk()) {
  // O serviço informa a pasta dele já resolvida: comparar por fora de um link apagaria a que está em uso.
  const real = (dir) => {
    try {
      return disk.realpathSync(dir)
    } catch {
      return path.resolve(dir)
    }
  }
  const kept = new Set(keep.filter(Boolean).map(real))
  const names = await disk.promises.readdir(root).catch(() => [])
  for (const name of names) {
    const dir = path.join(root, name)
    // Sem parar nas outras: uma presa por outro processo sai na próxima abertura.
    if (!kept.has(real(dir))) await removeDir(dir, disk).catch(() => {})
  }
}

module.exports = { SERVER_FILES, installRuntime, planRuntime, pruneRuntimes, readRuntime, removeDir }
