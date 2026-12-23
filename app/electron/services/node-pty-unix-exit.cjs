/**
 * Fim de sessão do node-pty no Linux e no macOS.
 *
 * Quando o processo termina, o `UnixTerminal` do node-pty (também na 1.2.0-beta.19) espera o socket
 * fechar e, 200 ms depois, o destrói (`DESTROY_SOCKET_TIMEOUT_MS`). Com o socket
 * pausado pelo controle de fluxo ninguém está lendo, e o que ainda está no buffer do
 * sistema (o fim da saída) é jogado fora. Aqui, nesse caso, o socket volta a ler
 * antes de fechar. `pty-saida-final.integration.test.cjs` falha se uma atualização
 * do node-pty mudar esse caminho.
 *
 * No macOS há mais um caminho: quando fecha a última ponta do terminal (a do
 * programa que acabou), o sistema descarta o que ainda não foi lido. O node-pty
 * 1.1.0 esquecia uma ponta aberta e por isso não perdia nada; o 1.2 fecha a dele, e
 * um programa que terminava com o app ocupado por 1,5 s perdia a saída (16 de 16).
 * Aqui o app segura uma ponta até o socket fechar, e então a solta.
 */

const fs = require('node:fs')

// Com o processo morto só resta o buffer do sistema; o prazo vale para um neto que segure o terminal aberto.
const DRAIN_LIMIT_MS = 1_000

/**
 * @param {object} session Um `IPty` do node-pty.
 * @param {{ platformName?: string }} [options]
 * @returns {boolean} Se a sessão foi alterada.
 */
function readPausedOutputBeforeClose(session, { platformName = process.platform } = {}) {
  const socket = session?._socket
  if (platformName === 'win32' || typeof socket?.destroy !== 'function' || typeof socket.isPaused !== 'function') {
    return false
  }

  const destroy = socket.destroy.bind(socket)
  socket.destroy = (error) => {
    if (error || socket.destroyed || !socket.isPaused()) return destroy(error)
    // O processo acabou: um pedido de pausa que ainda esteja a caminho não vale mais.
    socket.pause = () => socket
    socket.resume()
    // O setImmediate garante uma volta de leitura mesmo que o laço fique preso além do prazo.
    setTimeout(() => setImmediate(destroy), DRAIN_LIMIT_MS).unref()
    return socket
  }
  return true
}

/**
 * @param {object} session Um `IPty` do node-pty, recém-criado.
 * @param {{ platformName?: string, files?: Pick<typeof fs, 'openSync' | 'closeSync'> }} [options]
 * @returns {boolean} Se o app ficou com uma ponta do terminal aberta.
 */
function holdTerminalUntilRead(session, { platformName = process.platform, files = fs } = {}) {
  const socket = session?._socket
  if (platformName !== 'darwin' || !session.ptsName || typeof socket?.once !== 'function') return false

  let descriptor
  try {
    // O_NOCTTY: sem ele o terminal do agente poderia virar o terminal de controle do app.
    descriptor = files.openSync(session.ptsName, fs.constants.O_RDWR | fs.constants.O_NOCTTY)
  } catch {
    return false // o programa já acabou: fica o comportamento do node-pty
  }
  socket.once('close', () => files.closeSync(descriptor))
  return true
}

module.exports = { holdTerminalUntilRead, readPausedOutputBeforeClose }
