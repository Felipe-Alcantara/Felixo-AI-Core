'use strict'

/**
 * Única porta do app para o `safeStorage`, só pela API assíncrona (o Electron 46 remove a síncrona).
 *
 * Gravar é assíncrono. Ler (`ler`) é síncrono e sai da memória, porque o terminal nasce de forma
 * síncrona e precisa da chave da conta: o texto é decifrado antes de a janela abrir
 * (`aquecerCofres`) e a cada gravação, e só vale enquanto os bytes do arquivo forem os mesmos.
 */

const fs = require('node:fs')
const path = require('node:path')
const { writeFileAtomically } = require('./atomic-write.cjs')
const { appText } = require('./app-locale.cjs')

/** Arquivos que as lojas leem, relativos ao `userData`: os que `aquecerCofres` decifra na abertura. */
const ARQUIVOS_CIFRADOS = Object.freeze([
  'config/cli-account-secrets.bin',
  'config/notion-connection-secrets.bin',
  'config/speech-key.bin',
  'mcp/secrets.bin',
  'addons/n8n/api-key.bin',
  'config/agent-permissions.bin',
])

/** Por cofre: `caminho → { cifrado, texto }`. */
const memorias = new WeakMap()

const semChaveiro = () =>
  appText('O chaveiro do sistema está indisponível. Desbloqueie-o: nada foi gravado sem cifra.', 'The system keychain is unavailable. Unlock it: nothing was saved unencrypted.')

// No Linux sem chaveiro a API assíncrona não recusa: cifra com a chave fixa do Chromium
// (prefixo `v10`), que só ofusca. No Windows o prefixo `v10` é o DPAPI, cifra de verdade.
function soOfusca(cifrado, platform) {
  return platform === 'linux' && Buffer.from(cifrado).subarray(0, 3).toString('latin1') === 'v10'
}

/** `true` só quando o sistema cifra de verdade. */
async function cifraDisponivel(safeStorage, platform = process.platform) {
  try {
    if ((await safeStorage?.isAsyncEncryptionAvailable?.()) !== true) return false
    return platform !== 'linux' || !soOfusca(await safeStorage.encryptStringAsync('sonda'), platform)
  } catch {
    return false
  }
}

function createEncryptedFile({ safeStorage, fileSystem = fs, filePath, platform = process.platform }) {
  let fim = Promise.resolve()

  function memoria() {
    if (!memorias.has(safeStorage)) memorias.set(safeStorage, new Map())
    return memorias.get(safeStorage)
  }

  function lembrado(cifrado) {
    const guardado = memoria().get(filePath)
    return guardado && guardado.cifrado.equals(cifrado) ? guardado.texto : null
  }

  async function decifrar(cifrado) {
    // `shouldReEncrypt` fica para a próxima gravação: a leitura nunca escreve no arquivo.
    const { result } = await safeStorage.decryptStringAsync(cifrado)
    memoria().set(filePath, { cifrado, texto: result })
    return result
  }

  return {
    /** Lê do disco e decifra. Arquivo ausente (`ENOENT`) e falha ao decifrar sobem: quem grava decide. */
    async carregar() {
      const cifrado = Buffer.from(fileSystem.readFileSync(filePath))
      return lembrado(cifrado) ?? decifrar(cifrado)
    },

    /** Só o que já foi decifrado. O resto lança, como um cofre ilegível, e é decifrado em segundo plano. */
    ler() {
      const cifrado = Buffer.from(fileSystem.readFileSync(filePath))
      const texto = lembrado(cifrado)
      if (texto !== null) return texto
      decifrar(cifrado).catch(() => {})
      throw new Error('O arquivo cifrado ainda não foi decifrado.')
    },

    /** Solta o texto decifrado: a próxima leitura decifra de novo. */
    esquecer() {
      memoria().delete(filePath)
    },

    async gravar(texto, options) {
      let cifrado
      try {
        cifrado = await safeStorage.encryptStringAsync(texto)
      } catch (cause) {
        // É o que chega quando a pessoa cancela o pedido do Keychain no macOS, com texto cru em inglês.
        throw new Error(semChaveiro(), { cause })
      }
      if (soOfusca(cifrado, platform)) throw new Error(semChaveiro())
      writeFileAtomically(fileSystem, filePath, cifrado, options)
      memoria().set(filePath, { cifrado: Buffer.from(cifrado), texto })
    },

    /** Uma tarefa por vez: ler, mudar e gravar o arquivo não pode intercalar com outra gravação. */
    emFila(tarefa) {
      const resultado = fim.then(tarefa)
      fim = resultado.then(() => {}, () => {})
      return resultado
    },
  }
}

/**
 * Decifra o que já existe, antes de a janela abrir. Um chaveiro que demora (pergunta na tela)
 * não segura o app: passado o prazo ele abre, e a chave aparece quando a decifragem terminar.
 */
async function aquecerCofres({ userData, safeStorage, fileSystem = fs, prazoMs = 5000, fora = [] }) {
  const cargas = ARQUIVOS_CIFRADOS.filter((relativo) => !fora.includes(relativo)).map((relativo) =>
    createEncryptedFile({ safeStorage, fileSystem, filePath: path.join(userData, relativo) })
      .carregar()
      .catch(() => {}),
  )
  let prazo
  await Promise.race([Promise.all(cargas), new Promise((resolve) => { prazo = setTimeout(resolve, prazoMs) })])
  clearTimeout(prazo)
}

module.exports = { ARQUIVOS_CIFRADOS, aquecerCofres, cifraDisponivel, createEncryptedFile }
