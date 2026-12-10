'use strict'

/**
 * Carrega o addon nativo do cofre (`native/felixo-vault`, napi-rs) com reserva em JS.
 *
 * O app NUNCA depende do addon para subir: se o `.node` não existe (pacote sem
 * ele, plataforma sem build), não carrega (antivírus, libc), tem outra ABI ou o
 * ambiente pede (`FELIXO_DISABLE_NATIVE=1`), o resultado é `{ addon: null, motivo }`
 * e quem chama segue pela reserva em JS. O loader só carrega e confere; quem decide
 * entre addon e reserva é a fachada `services/secret-vault.cjs` (R2). Registra, uma vez, qual caminho está em uso.
 *
 * Este arquivo não pode `require('electron')`: `scripts/build-native-vault.cjs`
 * reaproveita `nativeAddonFileName` para nomear o `.node`.
 */

const fs = require('node:fs')
const path = require('node:path')

/** Contrato com `ABI_VERSION` em `native/felixo-vault/src/lib.rs`. Sobe junto com ele. */
const ABI_ESPERADA = 2

const DIRETORIO_DO_ADDON = path.join(__dirname, '..', '..', 'native', 'felixo-vault')

/** `felixo-vault.<plataforma>-<arquitetura>.node`, o mesmo nome que o script de build grava. */
function nativeAddonFileName(platform = process.platform, arch = process.arch) {
  return `felixo-vault.${platform}-${arch}.node`
}

/** Dentro do app.asar o `.node` mora em `app.asar.unpacked` (`asarUnpack`); o `dlopen` precisa do arquivo real. */
function caminhoForaDoAsar(caminho) {
  return caminho.replace(/([\\/])app\.asar([\\/])/, '$1app.asar.unpacked$2')
}

function mensagemDe(erro) {
  return erro?.message ? String(erro.message).split('\n')[0] : String(erro)
}

/**
 * Tenta carregar o addon. Nunca lança. Cada chamada tenta de novo; o app usa
 * `obterCofreNativo`, que decide uma vez só.
 *
 * @returns {{ addon: object | null, motivo: string, abiVersion: number | null, abiEsperada: number }}
 *   `motivo`: `carregado`, `desativado-por-ambiente`, `ausente`,
 *   `falha-ao-carregar: …`, `sem-abiVersion`, `falha-na-abiVersion: …` ou
 *   `abi-incompativel (addon X, esperado Y)`.
 */
function carregarCofreNativo({
  env = process.env,
  platform = process.platform,
  arch = process.arch,
  dir = DIRETORIO_DO_ADDON,
  abiEsperada = ABI_ESPERADA,
  requireFn = require,
  existsSync = fs.existsSync,
} = {}) {
  const sem = (motivo, abiVersion = null) => ({ addon: null, motivo, abiVersion, abiEsperada })

  if (env.FELIXO_DISABLE_NATIVE === '1') return sem('desativado-por-ambiente')

  const arquivo = caminhoForaDoAsar(path.join(dir, nativeAddonFileName(platform, arch)))
  if (!existsSync(arquivo)) return sem('ausente')

  let addon
  try {
    addon = requireFn(arquivo)
  } catch (erro) {
    return sem(`falha-ao-carregar: ${mensagemDe(erro)}`)
  }

  if (typeof addon?.abiVersion !== 'function') return sem('sem-abiVersion')

  let abiVersion
  try {
    abiVersion = addon.abiVersion()
  } catch (erro) {
    return sem(`falha-na-abiVersion: ${mensagemDe(erro)}`)
  }

  if (abiVersion !== abiEsperada) {
    return sem(`abi-incompativel (addon ${abiVersion}, esperado ${abiEsperada})`, abiVersion)
  }

  return { addon, motivo: 'carregado', abiVersion, abiEsperada }
}

function descreverCaminho(resultado) {
  return resultado.addon
    ? `addon nativo em uso (abi ${resultado.abiVersion})`
    : `reserva em JS em uso (motivo: ${resultado.motivo})`
}

let resultadoUnico = null

/**
 * O resultado do processo: carrega na primeira chamada, registra UMA vez qual
 * caminho está em uso e devolve o mesmo objeto nas seguintes.
 */
function obterCofreNativo({ log = (mensagem) => console.info(mensagem), ...opcoes } = {}) {
  if (!resultadoUnico) {
    resultadoUnico = carregarCofreNativo(opcoes)
    log(`[felixo] cofre: ${descreverCaminho(resultadoUnico)}`)
  }
  return resultadoUnico
}

/** Só para teste: esquece o resultado do processo. */
function zerarCofreNativoParaTeste() {
  resultadoUnico = null
}

/** O que o release-smoke grava no relatório (sem o objeto do addon). */
function resumirCofreNativo(resultado = obterCofreNativo()) {
  return {
    carregado: Boolean(resultado.addon),
    motivo: resultado.motivo,
    abiVersion: resultado.abiVersion,
    abiEsperada: resultado.abiEsperada,
  }
}

module.exports = {
  ABI_ESPERADA,
  DIRETORIO_DO_ADDON,
  carregarCofreNativo,
  caminhoForaDoAsar,
  nativeAddonFileName,
  obterCofreNativo,
  resumirCofreNativo,
  zerarCofreNativoParaTeste,
}
