'use strict'

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')
const { Readable, Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')


/**
 * @module managed-uv
 * `uv` sob demanda (decisão do Felipe de 30/11/2026): versão e SHA-256 fixos,
 * baixado para a pasta do app só quando um MCP em Python precisa, e o `uv`
 * instala o Python de cada pacote. Nada entra no PATH nem no registro do
 * sistema.
 */

const UV_VERSION = '0.13.10'
// Do `.sha256` publicado ao lado de cada arquivo e do `digest` da API do GitHub,
// iguais entre si (conferidos em 30/11/2026).
const UV_ARTIFACTS = Object.freeze({
  'win32-x64': ['uv-x86_64-pc-windows-msvc.zip', '297b3881fe1adfb922becc2c1613202abb41dc83ea5ff43d472aa087ca1f8683'],
  'win32-arm64': ['uv-aarch64-pc-windows-msvc.zip', 'f223bcd3fa010174ffeeb885cc1d5334bb81388640c65baa5b8b42b47017337e'],
  'darwin-x64': ['uv-x86_64-apple-darwin.tar.gz', '153e03197588204c04fc4c81cc4bafbfa4280222a385e4ee36a87aeec0ae63b4'],
  'darwin-arm64': ['uv-aarch64-apple-darwin.tar.gz', 'e419bf07533bdbf48795fc793601c834dd79db57a8c49ce8e25cfe3a8639958d'],
  'linux-x64': ['uv-x86_64-unknown-linux-gnu.tar.gz', 'bf65ac1a0af10f92c522d91ac096c7c0a39657647b155577e7836c2cbbb4526c'],
  'linux-arm64': ['uv-aarch64-unknown-linux-gnu.tar.gz', '14590f644805a6234ffe071154340669e38137f38e60aa9629690119704107d2'],
})
const DOWNLOAD_BASE = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}`
const DOWNLOAD_TIMEOUT_MS = 5 * 60_000
const COMMAND_TIMEOUT_MS = 5 * 60_000
// A versão assíncrona: a `rmSync` do Node 25 não apaga caminho com acento.
const removeTree = (target) => fs.promises.rm(target, { recursive: true, force: true })

/**
 * Ambiente do `uv`: tudo dentro da pasta do app, sem ler a configuração da
 * pessoa, sem criar atalho em `~/.local/bin` nem registrar o Python no Windows.
 */
function createUvEnv(baseDir, env = process.env) {
  const limpo = Object.fromEntries(
    Object.entries(env).filter(([key]) => !/^(UV_|PIP_|PYTHON)|^VIRTUAL_ENV$|^CONDA_/i.test(key)),
  )
  return {
    ...limpo,
    UV_CACHE_DIR: path.join(baseDir, 'uv-cache'),
    UV_PYTHON_INSTALL_DIR: path.join(baseDir, 'python'),
    UV_PYTHON_PREFERENCE: 'only-managed',
    UV_PYTHON_INSTALL_BIN: '0',
    UV_PYTHON_INSTALL_REGISTRY: '0',
    UV_NO_CONFIG: '1',
  }
}

/**
 * @param {object} options
 * @param {string} options.baseDir pasta do app para o uv, o cache e os Pythons.
 * @param {typeof fetch} [options.fetchImpl] no app, `net.fetch` (respeita o proxy do sistema).
 * @param {Function} options.runCommand de `managed-cli-installer` (prazo, cancelamento e árvore).
 * @param {Function} options.spawn `cross-spawn`.
 */
function createManagedUv({
  baseDir,
  runCommand,
  spawn,
  fetchImpl = fetch,
  platformName = process.platform,
  arch = process.arch,
  env = process.env,
  artifacts = UV_ARTIFACTS,
  extract = extractWithSystemTar,
}) {
  const versionDir = path.join(baseDir, 'uv', UV_VERSION)
  const binary = path.join(versionDir, platformName === 'win32' ? 'uv.exe' : 'uv')
  let pending = null

  /** Caminho do `uv`, baixando e conferindo na primeira vez. */
  function ensureUv(options = {}) {
    if (fs.existsSync(binary)) return Promise.resolve(binary)
    // Duas instalações ao mesmo tempo esperam o mesmo download.
    pending ??= download(options).finally(() => {
      pending = null
    })
    return pending
  }

  async function download({ signal, onLog } = {}) {
    const artifact = artifacts[`${platformName}-${arch}`]
    if (!artifact) throw new Error(`O app não tem o uv para este sistema (${platformName} ${arch}).`)
    const [file, expected] = artifact
    const work = path.join(baseDir, 'uv', `baixando-${process.pid}`)
    await removeTree(work)
    fs.mkdirSync(work, { recursive: true })
    try {
      const archive = path.join(work, file)
      onLog?.(`Baixando o uv ${UV_VERSION}…\n`)
      const actual = await fetchToFile(`${DOWNLOAD_BASE}/${file}`, archive, { fetchImpl, signal, what: 'o uv' })
      if (actual !== expected) {
        throw new Error('O arquivo baixado do uv não confere com a assinatura esperada (SHA-256). Nada foi executado.')
      }
      const unpacked = path.join(work, 'conteudo')
      fs.mkdirSync(unpacked)
      await extract({ archive, destination: unpacked, platformName, env, runCommand, spawn, signal })
      // O zip do Windows traz o uv.exe na raiz; os tar.gz, numa pasta com o nome do alvo.
      const name = path.basename(binary)
      const source = [path.join(unpacked, name), path.join(unpacked, file.replace(/\.(zip|tar\.gz)$/, ''), name)].find(
        (candidate) => fs.existsSync(candidate),
      )
      if (!source) throw new Error('O pacote do uv não trouxe o executável esperado.')
      fs.mkdirSync(versionDir, { recursive: true })
      fs.renameSync(source, binary)
      if (platformName !== 'win32') fs.chmodSync(binary, 0o755)
      return binary
    } finally {
      await removeTree(work)
    }
  }

  /** Roda o `uv` já garantido, no ambiente isolado, com prazo e cancelamento. */
  async function run(args, { cwd = baseDir, signal, onLog, timeoutMs = COMMAND_TIMEOUT_MS, failureMessage = 'O uv falhou.' } = {}) {
    const command = await ensureUv({ signal, onLog })
    return runCommand({
      command,
      args,
      cwd,
      env: createUvEnv(baseDir, env),
      signal,
      onLog,
      spawn,
      timeoutMs,
      platformName,
      successMessage: 'Concluído.',
      failureMessage,
    })
  }

  return { ensureUv, run, binary }
}

/** Baixa para um arquivo e devolve o SHA-256 do que chegou; quem chama confere antes de usar. */
async function fetchToFile(url, destination, { fetchImpl = fetch, signal, what = 'o arquivo' } = {}) {
  const deadline = AbortSignal.timeout(DOWNLOAD_TIMEOUT_MS)
  const combined = signal ? AbortSignal.any([signal, deadline]) : deadline
  let response
  try {
    response = await fetchImpl(url, { signal: combined, redirect: 'follow' })
  } catch (error) {
    if (signal?.aborted) throw new Error('A instalação foi cancelada.', { cause: error })
    throw new Error(`Não foi possível baixar ${what}. Confira a internet (ou o proxy) e tente de novo.`, { cause: error })
  }
  if (!response.ok || !response.body) {
    throw new Error(`Não foi possível baixar ${what} (resposta ${response.status}).`)
  }
  const hash = crypto.createHash('sha256')
  const measure = new Transform({
    transform(chunk, _encoding, done) {
      hash.update(chunk)
      done(null, chunk)
    },
  })
  await pipeline(Readable.fromWeb(response.body), measure, fs.createWriteStream(destination), { signal: combined })
  return hash.digest('hex')
}

// O Windows 10+ traz o bsdtar, que abre zip; o `tar` do PATH poderia ser o do Git, que não abre.
async function extractWithSystemTar({ archive, destination, platformName, env, runCommand, spawn, signal, failureMessage = 'Não foi possível abrir o pacote do uv.' }) {
  const command =
    platformName === 'win32' ? path.join(env.SystemRoot || env.SYSTEMROOT || 'C:\\Windows', 'System32', 'tar.exe') : 'tar'
  const result = await runCommand({
    command,
    args: ['-xf', archive, '-C', destination],
    cwd: destination,
    env,
    signal,
    spawn,
    timeoutMs: COMMAND_TIMEOUT_MS,
    platformName,
    successMessage: 'Extraído.',
    failureMessage,
  })
  if (!result.ok) throw new Error(result.message)
}

module.exports = { createManagedUv, createUvEnv, extractWithSystemTar, fetchToFile, UV_VERSION, UV_ARTIFACTS }
