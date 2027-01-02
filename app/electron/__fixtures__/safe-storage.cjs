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

/**
 * O mesmo cofre com o pedido de senha do chaveiro na tela: tudo espera até `responder`, e a resposta
 * vale até o app fechar. Ao permitir, o Electron entrega o que foi cifrado na espera antes do que foi decifrado.
 */
function comPedidoAberto(cofre) {
  let permitido
  const naFila = { isAsyncEncryptionAvailable: [], encryptStringAsync: [], decryptStringAsync: [] }
  const executar = async (metodo, valor) => {
    if (!permitido && metodo !== 'isAsyncEncryptionAvailable') throw new Error('A pessoa negou o chaveiro.')
    return cofre[metodo](valor)
  }
  const aguardar = (metodo) => (valor) =>
    permitido === undefined
      ? new Promise((resolve, reject) => naFila[metodo].push(() => executar(metodo, valor).then(resolve, reject)))
      : executar(metodo, valor)
  return {
    safeStorage: Object.fromEntries(Object.keys(naFila).map((metodo) => [metodo, aguardar(metodo)])),
    responder(resposta) {
      permitido = resposta
      for (const fila of Object.values(naFila)) for (const executarPedido of fila) executarPedido()
    },
  }
}

module.exports = { assincrono, comPedidoAberto }
