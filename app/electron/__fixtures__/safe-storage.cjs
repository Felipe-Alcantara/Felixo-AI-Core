'use strict'

/**
 * Dá a um cofre falso (`isEncryptionAvailable`, `encryptString`, `decryptString`) a forma
 * assíncrona do `safeStorage`. Os métodos síncronos saem do objeto, como no Electron 46: código
 * que ainda os chamasse quebraria o teste.
 */
function assincrono({ isEncryptionAvailable, encryptString, decryptString, ...resto }) {
  return {
    ...resto,
    isAsyncEncryptionAvailable: async () => isEncryptionAvailable(),
    encryptStringAsync: async (texto) => Buffer.from(encryptString(texto)),
    decryptStringAsync: async (cifrado) => ({ shouldReEncrypt: false, result: decryptString(cifrado) }),
  }
}

module.exports = { assincrono }
