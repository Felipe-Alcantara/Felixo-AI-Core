'use strict'

/**
 * Compila `native/felixo-vault` e grava o `.node` ao lado do crate, com o nome que
 * `electron/core/native-loader.cjs` procura (`felixo-vault.<plataforma>-<arq>.node`).
 *
 *   node scripts/build-native-vault.cjs                 # cargo build --release + cópia (plataforma deste processo)
 *   node scripts/build-native-vault.cjs --verify        # depois da cópia, carrega o .node como o app e confere abiVersion()
 *   node scripts/build-native-vault.cjs --no-cargo      # só copia o que o cargo já gerou
 *   node scripts/build-native-vault.cjs --target aarch64-unknown-linux-gnu   # cruzada (AppImage arm64 gerado no x64)
 *   node scripts/build-native-vault.cjs -- -j 2         # o que vem depois de `--` vai ao cargo
 *
 * Sem `@napi-rs/cli`: o napi-rs só precisa que a biblioteca dinâmica (`.dll`,
 * `.so`, `.dylib`) seja renomeada para `.node`. Um `.node` é uma biblioteca
 * dinâmica comum; o napi-build já liga os símbolos do Node-API.
 * `CARGO_TARGET_DIR` é respeitado; `RUSTUP_TOOLCHAIN` escolhe o toolchain.
 */

const fs = require('node:fs')
const path = require('node:path')
const { spawnSync } = require('node:child_process')
const { carregarCofreNativo, nativeAddonFileName } = require('../electron/core/native-loader.cjs')

const CRATE_DIR = path.join(__dirname, '..', 'native', 'felixo-vault')
const NOME_DA_BIBLIOTECA = 'felixo_vault'

/** O arquivo que `cargo build` gera para um crate `cdylib`. */
function cargoLibraryFileName(platform = process.platform) {
  if (platform === 'win32') return `${NOME_DA_BIBLIOTECA}.dll`
  if (platform === 'darwin') return `lib${NOME_DA_BIBLIOTECA}.dylib`
  return `lib${NOME_DA_BIBLIOTECA}.so`
}

/** Triple do rustc -> o par `process.platform`/`process.arch` que o loader usa no nome. */
function describeTarget(triple) {
  const arch = { aarch64: 'arm64', x86_64: 'x64' }[triple.split('-')[0]]
  const platform = triple.includes('-linux-') ? 'linux' : triple.includes('-apple-') ? 'darwin' : triple.includes('-windows-') ? 'win32' : null
  if (!arch || !platform) throw new Error(`Alvo não suportado: ${triple}`)
  return { platform, arch }
}

function parseArgs(argv) {
  const options = { cargo: true, target: null, verify: false, cargoArgs: [] }
  const separador = argv.indexOf('--')
  const proprios = separador === -1 ? argv : argv.slice(0, separador)
  if (separador !== -1) options.cargoArgs = argv.slice(separador + 1)

  for (let indice = 0; indice < proprios.length; indice += 1) {
    const argumento = proprios[indice]
    if (argumento === '--no-cargo') {
      options.cargo = false
    } else if (argumento === '--verify') {
      options.verify = true
    } else if (argumento === '--target') {
      options.target = proprios[indice + 1]
      if (!options.target || options.target.startsWith('--')) throw new Error('--target exige um valor.')
      indice += 1
    } else {
      throw new Error(`Argumento desconhecido: ${argumento}`)
    }
  }
  if (options.verify && options.target) throw new Error('--verify carrega o addon neste processo; não combina com --target (outra arquitetura).')
  return options
}

function build(
  { cargo, target, verify, cargoArgs },
  { env = process.env, platform = process.platform, arch = process.arch, outDir = CRATE_DIR } = {},
) {
  if (target) ({ platform, arch } = describeTarget(target))

  if (cargo) {
    const resultado = spawnSync('cargo', ['build', '--release', ...(target ? ['--target', target] : []), ...cargoArgs], {
      cwd: CRATE_DIR,
      stdio: 'inherit',
      env,
    })
    if (resultado.error) throw new Error(`Não consegui rodar o cargo (Rust instalado?): ${resultado.error.message}`)
    if (resultado.status !== 0) throw new Error(`cargo build falhou (código ${resultado.status}).`)
  }

  const origem = path.join(
    env.CARGO_TARGET_DIR || path.join(CRATE_DIR, 'target'),
    ...(target ? [target] : []),
    'release',
    cargoLibraryFileName(platform),
  )
  if (!fs.existsSync(origem)) throw new Error(`Biblioteca não encontrada: ${origem}`)

  const destino = path.join(outDir, nativeAddonFileName(platform, arch))
  fs.copyFileSync(origem, destino)

  if (verify) {
    // O mesmo caminho do app: loader, existência, `dlopen`, `abiVersion() === ABI_ESPERADA`.
    const carregado = carregarCofreNativo({ env: {}, platform, arch, dir: outDir })
    if (!carregado.addon) throw new Error(`O addon gerado não carregou (motivo: ${carregado.motivo}).`)
    process.stdout.write(`[felixo] addon carregado: abiVersion() = ${carregado.abiVersion}\n`)
  }
  return destino
}

module.exports = { build, cargoLibraryFileName, describeTarget, parseArgs }

if (require.main === module) {
  try {
    const destino = build(parseArgs(process.argv.slice(2)))
    process.stdout.write(`[felixo] addon nativo gerado: ${path.relative(process.cwd(), destino)}\n`)
  } catch (erro) {
    process.stderr.write(`[felixo] ${erro.message}\n`)
    process.exitCode = 1
  }
}
